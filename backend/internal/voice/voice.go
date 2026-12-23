// Package voice turns a line into speech through the small tts service next to this server
// (see /tts). Lines are cached because AI players repeat short answers.
package voice

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"sync"
	"time"
)

const cacheLimit = 12 << 20

type Client struct {
	URL  string
	HTTP *http.Client

	mu    sync.Mutex
	cache map[string][]byte
	size  int
}

// New returns nil without an address, which switches server-side speech off.
func New(url string) *Client {
	if url == "" {
		return nil
	}
	return &Client{URL: url, HTTP: &http.Client{Timeout: 15 * time.Second}, cache: map[string][]byte{}}
}

// Say returns an MP3 in one of the voices of the service ("andi" or "gadis").
func (c *Client) Say(ctx context.Context, text, voice string) ([]byte, error) {
	key := voice + " " + text
	c.mu.Lock()
	hit := c.cache[key]
	c.mu.Unlock()
	if hit != nil {
		return hit, nil
	}
	body, err := json.Marshal(map[string]string{"text": text, "voice": voice})
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.URL+"/tts", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	audio, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK || len(audio) < 500 {
		return nil, fmt.Errorf("tts: HTTP %d, %d bytes", resp.StatusCode, len(audio))
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.size > cacheLimit {
		c.cache, c.size = map[string][]byte{}, 0
	}
	c.cache[key] = audio
	c.size += len(audio)
	return audio, nil
}

// Length is how long an MP3 from the service plays (48 kbit/s constant bit rate).
func Length(audio []byte) time.Duration {
	return time.Duration(len(audio)) * time.Second / 6000
}
