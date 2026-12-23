// Package mind asks a language model (any OpenAI-compatible endpoint) how an AI player thinks and
// what it says. It never decides on its own that a move is legal, and every caller has a fallback:
// a slow, broken or missing model only makes the AI players quieter.
package mind

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"
)

var (
	ErrBudget = errors.New("daily AI budget used up")
	ErrAnswer = errors.New("unusable answer")
)

// Answer is what the model returns: an optional move, an optional line to say, and impressions.
type Answer struct {
	Action json.RawMessage    `json:"aksi"`
	Say    string             `json:"kata"`
	Mood   map[string]float64 `json:"kesan"`
}

type Client struct {
	URL, Key, Model string
	Daily           int // requests per day
	HTTP            *http.Client

	slots chan struct{}
	mu    sync.Mutex
	day   string
	used  int
}

// New returns nil without a key, which switches the feature off.
func New(url, key, model string, daily int) *Client {
	if url == "" || key == "" || model == "" {
		return nil
	}
	return &Client{URL: strings.TrimRight(url, "/") + "/chat/completions", Key: key, Model: model, Daily: daily,
		HTTP: &http.Client{Timeout: 30 * time.Second}, slots: make(chan struct{}, 5)}
}

func (c *Client) spend() error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if d := time.Now().UTC().Format(time.DateOnly); d != c.day {
		c.day, c.used = d, 0
	}
	if c.used >= c.Daily {
		return ErrBudget
	}
	c.used++
	return nil
}

func (c *Client) Ask(ctx context.Context, system, user string) (Answer, error) {
	select {
	case c.slots <- struct{}{}:
		defer func() { <-c.slots }()
	case <-ctx.Done():
		return Answer{}, ctx.Err()
	}
	if err := c.spend(); err != nil {
		return Answer{}, err
	}
	body, err := json.Marshal(map[string]any{
		"model": c.Model, "temperature": 0.9, "max_tokens": 1200, "stream": false,
		"messages": []map[string]string{{"role": "system", "content": system}, {"role": "user", "content": user}},
	})
	if err != nil {
		return Answer{}, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.URL, bytes.NewReader(body))
	if err != nil {
		return Answer{}, err
	}
	req.Header.Set("Authorization", "Bearer "+c.Key)
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return Answer{}, err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return Answer{}, err
	}
	if resp.StatusCode != http.StatusOK {
		return Answer{}, fmt.Errorf("model: HTTP %d", resp.StatusCode)
	}
	var out struct {
		Choices []struct {
			Message struct{ Content string }
		}
	}
	if err := json.Unmarshal(raw, &out); err != nil || len(out.Choices) == 0 {
		return Answer{}, ErrAnswer
	}
	return parse(out.Choices[0].Message.Content)
}

// parse finds the JSON object in the text; models like to wrap it in prose or code fences.
func parse(text string) (Answer, error) {
	from, to := strings.Index(text, "{"), strings.LastIndex(text, "}")
	if from < 0 || to < from {
		return Answer{}, ErrAnswer
	}
	var fields map[string]json.RawMessage
	if json.Unmarshal([]byte(text[from:to+1]), &fields) != nil {
		return Answer{}, ErrAnswer
	}
	a := Answer{Action: fields["aksi"]}
	_ = json.Unmarshal(fields["kata"], &a.Say) // a wrong type in one field must not lose the others
	var mood map[string]any
	_ = json.Unmarshal(fields["kesan"], &mood)
	for name, v := range mood {
		if f, ok := v.(float64); ok {
			if a.Mood == nil {
				a.Mood = map[string]float64{}
			}
			a.Mood[name] = f
		}
	}
	return a, nil
}
