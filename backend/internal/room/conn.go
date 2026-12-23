package room

import (
	"context"
	"encoding/json"
	"time"

	"github.com/coder/websocket"

	"dalang/internal/store"
)

type packet struct {
	kind websocket.MessageType
	data []byte
}

// bucket is a token bucket: burst messages at once, then one per every.
type bucket struct {
	burst  float64
	every  time.Duration
	tokens float64
	last   time.Time
}

func (b *bucket) allow(now time.Time) bool {
	if b.last.IsZero() {
		b.tokens = b.burst
	} else {
		b.tokens = min(b.burst, b.tokens+float64(now.Sub(b.last))/float64(b.every))
	}
	b.last = now
	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}

type Conn struct {
	user   store.User
	ws     *websocket.Conn
	out    chan packet
	voice  chan packet // voice frames may be dropped, state may not
	cancel context.CancelCauseFunc
	relay  map[string]bool
	talk   bucket
	fun    bucket
}

type closing struct {
	code   websocket.StatusCode
	reason string
}

func (c closing) Error() string { return c.reason }

func (c *Conn) json(v any) {
	data, err := json.Marshal(v)
	if err != nil {
		return
	}
	select {
	case c.out <- packet{websocket.MessageText, data}:
	default: // the phone is asleep or gone; it reconnects and gets the full state
		c.drop(4002, "koneksi terlalu lambat")
	}
}

func (c *Conn) binary(data []byte) {
	select {
	case c.voice <- packet{websocket.MessageBinary, data}:
	default:
	}
}

func (c *Conn) drop(code websocket.StatusCode, reason string) { c.cancel(closing{code, reason}) }

// Serve runs one connection until it ends.
func (r *Room) Serve(ctx context.Context, ws *websocket.Conn, u store.User) {
	ctx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	ws.SetReadLimit(32 << 10)
	c := &Conn{user: u, ws: ws, out: make(chan packet, 128), voice: make(chan packet, 64), cancel: cancel,
		talk: bucket{burst: 5, every: 1200 * time.Millisecond}, fun: bucket{burst: 4, every: 1500 * time.Millisecond}}
	if err := r.join(c); err != nil {
		ws.Close(4003, err.Error())
		return
	}
	defer r.leave(c)
	go c.reader(ctx, r)
	c.writer(ctx)
}

func (c *Conn) reader(ctx context.Context, r *Room) {
	control := bucket{burst: 200, every: 30 * time.Millisecond}
	frames := bucket{burst: 100, every: 15 * time.Millisecond}
	for {
		kind, data, err := c.ws.Read(ctx)
		if err != nil {
			c.cancel(err)
			return
		}
		if kind == websocket.MessageBinary {
			if len(data) <= 1500 && frames.allow(time.Now()) {
				r.audio(c, data)
			}
			continue
		}
		if !control.allow(time.Now()) {
			c.drop(4008, "terlalu banyak pesan")
			return
		}
		var m Message
		if json.Unmarshal(data, &m) != nil {
			continue
		}
		if err := r.handle(c, m); err != nil {
			c.json(map[string]any{"t": "error", "about": m.T, "text": err.Error()})
		}
	}
}

func (c *Conn) writer(ctx context.Context) {
	ping := time.NewTicker(25 * time.Second) // below Cloudflare's idle limit
	defer ping.Stop()
	send := func(p packet) error {
		wctx, cancel := context.WithTimeout(ctx, 10*time.Second)
		defer cancel()
		return c.ws.Write(wctx, p.kind, p.data)
	}
	for {
		var err error
		select {
		case <-ctx.Done():
			if why, ok := context.Cause(ctx).(closing); ok {
				c.ws.Close(why.code, why.reason)
			} else {
				c.ws.CloseNow()
			}
			return
		case p := <-c.out:
			err = send(p)
		case p := <-c.voice:
			err = send(p)
		case <-ping.C:
			pctx, cancel := context.WithTimeout(ctx, 10*time.Second)
			err = c.ws.Ping(pctx)
			cancel()
		}
		if err != nil {
			c.cancel(err)
		}
	}
}
