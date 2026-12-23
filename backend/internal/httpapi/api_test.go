package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"

	"dalang/internal/auth"
	"dalang/internal/game"
	"dalang/internal/mind"
	"dalang/internal/room"
	"dalang/internal/store"
)

const origin = "https://dalang.example"

type server struct {
	*httptest.Server
	stop func()
}

func serve(t *testing.T, db string, speedup int, brain room.Brain, speech room.Voice) *server {
	t.Helper()
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	s, err := store.Open(db)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	t0 := time.Now()
	clock := room.Clock{Tick: 5 * time.Millisecond, Now: func() time.Time {
		return t0.Add(time.Since(t0) * time.Duration(speedup))
	}}
	m, err := room.NewManager(ctx, s, log, clock, brain, speech)
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(New(Config{Origins: []string{origin}, DevLogin: true}, s, m, auth.NewGoogle(""), log))
	return &server{srv, func() { srv.CloseClientConnections(); cancel(); m.Wait(); srv.Close(); s.Close() }}
}

type client struct {
	t    *testing.T
	http *http.Client
	url  string
	id   string
}

func (c *client) call(method, path string, in, out any) int {
	c.t.Helper()
	body, _ := json.Marshal(in)
	req, _ := http.NewRequest(method, c.url+path, bytes.NewReader(body))
	req.Header.Set("Origin", origin)
	resp, err := c.http.Do(req)
	if err != nil {
		c.t.Fatal(err)
	}
	defer resp.Body.Close()
	if out != nil {
		if err := json.NewDecoder(resp.Body).Decode(out); err != nil {
			c.t.Fatal(err)
		}
	}
	return resp.StatusCode
}

func login(t *testing.T, url, name string) *client {
	t.Helper()
	jar, _ := cookiejar.New(nil)
	c := &client{t: t, http: &http.Client{Jar: jar}, url: url}
	var u store.User
	if code := c.call("POST", "/api/auth/dev", map[string]string{"name": name}, &u); code != 200 {
		t.Fatalf("login %d", code)
	}
	c.id = u.ID
	return c
}

func (c *client) dial(ctx context.Context, code string) (*websocket.Conn, error) {
	ws, _, err := websocket.Dial(ctx, c.url+"/ws/"+code, &websocket.DialOptions{HTTPClient: c.http, HTTPHeader: http.Header{"Origin": {origin}}})
	if err == nil {
		ws.SetReadLimit(1 << 20)
	}
	return ws, err
}

func send(ctx context.Context, ws *websocket.Conn, v any) {
	data, _ := json.Marshal(v)
	_ = ws.Write(ctx, websocket.MessageText, data)
}

// fakeBrain answers like a model that sometimes breaks the rules; the game must go on regardless.
type fakeBrain struct{}

func (fakeBrain) Ask(_ context.Context, system, user string) (mind.Answer, error) {
	if strings.Contains(system, "opus") || !strings.Contains(user, "KEADAAN") {
		return mind.Answer{}, errors.New("bad prompt")
	}
	return mind.Answer{Action: json.RawMessage(`["Tidak Ada"]`), Say: "Aku curiga pada Ayu.",
		Mood: map[string]float64{"Ayu": 1.5, "Hantu": 2}}, nil
}

type fakeVoice struct{}

func (fakeVoice) Say(_ context.Context, text, voice string) ([]byte, error) {
	if voice != "andi" && voice != "gadis" {
		return nil, errors.New("unknown voice")
	}
	return []byte("mp3 " + text), nil
}

func TestDoors(t *testing.T) {
	s := serve(t, filepath.Join(t.TempDir(), "a.sqlite"), 1, nil, nil)
	defer s.stop()
	resp, err := http.Post(s.URL+"/api/auth/dev", "application/json", strings.NewReader(`{"name":"x"}`))
	if err != nil || resp.StatusCode != 403 {
		t.Fatalf("a request without a known origin is refused: %v %v", resp.StatusCode, err)
	}
	anon := &client{t: t, http: http.DefaultClient, url: s.URL}
	if code := anon.call("GET", "/api/me", nil, nil); code != 401 {
		t.Fatalf("anonymous profile: %d", code)
	}
	a := login(t, s.URL, "Ayu")
	if code := a.call("PATCH", "/api/me", map[string]any{"name": "  Ayu\u202e \n Sari ", "puppet": 4}, nil); code != 200 {
		t.Fatalf("profile: %d", code)
	}
	var u store.User
	a.call("GET", "/api/me", nil, &u)
	if u.Name != "Ayu Sari" || u.Puppet != 4 {
		t.Fatalf("name is cleaned: %+q", u.Name)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	ws, err := a.dial(ctx, "ZZZZ")
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := ws.Read(ctx); websocket.CloseStatus(err) != 4004 {
		t.Fatalf("unknown room: %v", err)
	}
	if _, _, err := websocket.Dial(ctx, s.URL+"/ws/ZZZZ", &websocket.DialOptions{HTTPClient: a.http}); err == nil {
		t.Fatal("a socket without a known origin must fail")
	}
}

// TestWholeNight plays one full game with three people over real sockets plus bots, restarts the
// server in the middle, and checks chat, voice relay and the saved result.
func TestWholeNight(t *testing.T) {
	db := filepath.Join(t.TempDir(), "b.sqlite")
	s := serve(t, db, 60, fakeBrain{}, fakeVoice{})
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Second)
	defer cancel()
	var people []*client
	for _, n := range []string{"Ayu", "Budi", "Citra"} {
		people = append(people, login(t, s.URL, n))
	}
	var made struct{ Code string }
	if code := people[0].call("POST", "/api/rooms", map[string]any{"public": true, "speed": "normal"}, &made); code != 201 {
		t.Fatalf("room: %d", code)
	}

	restarted, over := make(chan struct{}), make(chan string, 3)
	var once sync.Once
	var voiceOK, chatOK, speechOK sync.WaitGroup
	voiceOK.Add(1)
	chatOK.Add(1)
	speechOK.Add(1)
	var voiceOnce, chatOnce, speechOnce sync.Once

	table := func(me *client, idx int, url string, stopAt int) {
		me.url = url
		ws, err := me.dial(ctx, made.Code)
		if err != nil {
			t.Errorf("dial: %v", err)
			return
		}
		defer ws.CloseNow()
		sent := map[string]bool{}
		for {
			kind, data, err := ws.Read(ctx)
			if err != nil {
				return
			}
			if kind == websocket.MessageBinary {
				switch {
				case data[0] == 2 && string(data[9:]) == "mp3 Aku curiga pada Ayu.":
					speechOnce.Do(speechOK.Done)
				case data[0] == 1 && fmt.Sprintf("%x", data[1:9]) == people[0].id && string(data[9:]) == "opus":
					voiceOnce.Do(voiceOK.Done)
				default:
					t.Errorf("binary message %x", data)
				}
				continue
			}
			var m struct {
				room.State
				Msg room.ChatMsg `json:"msg"`
			}
			if err := json.Unmarshal(data, &m); err != nil {
				t.Error(err)
				return
			}
			if m.T == "chat" && m.Msg.Text == "halo semua" {
				chatOnce.Do(chatOK.Done)
			}
			if m.T == "voice" && len(m.Voice) == 3 && idx == 0 {
				send(ctx, ws, map[string]any{"t": "relay", "ids": []string{people[1].id}})
				_ = ws.Write(ctx, websocket.MessageBinary, []byte("opus"))
			}
			if m.T != "state" {
				continue
			}
			if m.Game == nil {
				if idx == 0 && len(m.Seats) == 3 && !sent["start"] {
					sent["start"] = true
					send(ctx, ws, map[string]any{"t": "start"}) // refused: three seats
					for range 3 {                               // the third voice is refused
						send(ctx, ws, map[string]any{"t": "bot", "kind": "sulit", "on": true})
					}
					send(ctx, ws, map[string]any{"t": "bot", "kind": "mudah"})
					send(ctx, ws, map[string]any{"t": "start"})
				}
				continue
			}
			if !sent["hello"] {
				sent["hello"] = true
				send(ctx, ws, map[string]any{"t": "voice", "on": true})
				if idx == 1 {
					send(ctx, ws, map[string]any{"t": "chat", "text": "halo semua"})
				}
			}
			g := m.Game
			if stopAt > 0 && len(g.Rounds) >= stopAt {
				once.Do(func() { close(restarted) })
				return
			}
			if len(m.Seats) != 6 || m.Seats[5].Voice != "" || m.Seats[4].Voice != "gadis" {
				t.Errorf("want three people, two voices and one writer: %+v", m.Seats)
			}
			if g.Phase == game.Over {
				over <- string(g.Winner)
				return
			}
			act(ctx, ws, g, me.id, sent)
		}
	}

	for i, p := range people {
		go table(p, i, s.URL, 3)
	}
	select {
	case <-restarted:
	case <-ctx.Done():
		t.Fatal("the game did not reach round three")
	}
	voiceOK.Wait()
	chatOK.Wait()
	speechOK.Wait()
	time.Sleep(50 * time.Millisecond)
	s.stop()

	s = serve(t, db, 60, fakeBrain{}, fakeVoice{})
	defer s.stop()
	for i, p := range people {
		go table(p, i, s.URL, 0)
	}
	for range people {
		select {
		case <-over:
		case <-ctx.Done():
			t.Fatal("the game did not end after the restart")
		}
	}
	time.Sleep(50 * time.Millisecond)
	var st store.Stats
	people[0].call("GET", "/api/stats", nil, &st)
	if st.Games != 1 || len(st.Top) != 3 {
		t.Fatalf("result not saved: %+v", st)
	}
}

// act answers whatever the table waits for, once per step.
func act(ctx context.Context, ws *websocket.Conn, g *game.View, me string, sent map[string]bool) {
	waiting := false
	for _, id := range g.Pending {
		waiting = waiting || id == me
	}
	key := fmt.Sprint(g.Phase, len(g.Rounds), g.Lurah, len(g.Powers))
	if g.You != nil && g.Phase == game.Enact {
		key += fmt.Sprint(g.You.CanVeto)
	}
	if !waiting || sent[key] {
		return
	}
	sent[key] = true
	switch g.Phase {
	case game.Reveal, game.Outcome:
		send(ctx, ws, map[string]any{"t": "ready"})
	case game.Nominate:
		send(ctx, ws, map[string]any{"t": "draft", "ids": g.Choices[:1]})
		send(ctx, ws, map[string]any{"t": "pick", "id": g.Choices[0]})
	case game.Voting:
		send(ctx, ws, map[string]any{"t": "vote", "yes": true})
	case game.Discard:
		send(ctx, ws, map[string]any{"t": "remove", "side": g.You.Hand[0]})
	case game.Enact:
		if g.You.CanVeto {
			send(ctx, ws, map[string]any{"t": "veto"})
			return
		}
		send(ctx, ws, map[string]any{"t": "stage", "side": g.You.Hand[0]})
	case game.Veto:
		send(ctx, ws, map[string]any{"t": "answer", "yes": false})
	case game.Power:
		id := ""
		if len(g.Choices) > 0 {
			id = g.Choices[0]
		}
		send(ctx, ws, map[string]any{"t": "use", "id": id})
	}
}
