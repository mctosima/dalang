package room

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"math/rand/v2"
	"sync"
	"time"

	"dalang/internal/store"
)

const maxRooms = 200

// Clock is the time source; tests run a faster one.
type Clock struct {
	Now  func() time.Time
	Tick time.Duration
}

var RealTime = Clock{Now: time.Now, Tick: 250 * time.Millisecond}

var ErrBusy = errors.New("semua ruang sedang terpakai, coba lagi sebentar")

type Manager struct {
	ctx   context.Context
	store *store.Store
	log   *slog.Logger
	now   func() time.Time
	brain Brain
	voice Voice
	jobs  chan func(*store.Store) error
	done  chan struct{}

	mu    sync.Mutex
	rooms map[string]*Room
}

// NewManager restores saved rooms and starts the clock and the writer. Both stop with ctx;
// Wait returns when the last write is on disk.
func NewManager(ctx context.Context, s *store.Store, log *slog.Logger, clock Clock, brain Brain, voice Voice) (*Manager, error) {
	m := &Manager{ctx: context.WithoutCancel(ctx), store: s, log: log, now: clock.Now, brain: brain, voice: voice,
		jobs: make(chan func(*store.Store) error, 512), done: make(chan struct{}), rooms: map[string]*Room{}}
	saved, err := s.Rooms(ctx, 6*time.Hour)
	if err != nil {
		return nil, err
	}
	for _, data := range saved {
		var snap snapshot
		if err := json.Unmarshal(data, &snap); err != nil || snap.Code == "" {
			log.Warn("skipping a damaged room snapshot", "err", err)
			continue
		}
		m.rooms[snap.Code] = newRoom(m, snap, m.now())
	}
	go m.writer(ctx)
	go m.clock(ctx, clock.Tick)
	return m, nil
}

func (m *Manager) Wait() { <-m.done }

// write queues a database job so that a table never waits for the disk.
func (m *Manager) write(job func(*store.Store) error) {
	select {
	case m.jobs <- job:
	default:
		m.log.Error("database queue full, dropping a write")
	}
}

func (m *Manager) writer(ctx context.Context) {
	defer close(m.done)
	run := func(job func(*store.Store) error) {
		if err := job(m.store); err != nil {
			m.log.Error("database write", "err", err)
		}
	}
	for {
		select {
		case job := <-m.jobs:
			run(job)
		case <-ctx.Done():
			for {
				select {
				case job := <-m.jobs:
					run(job)
				default:
					return
				}
			}
		}
	}
}

func (m *Manager) clock(ctx context.Context, every time.Duration) {
	t := time.NewTicker(every)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			for _, r := range m.list() {
				if !r.tick(m.now()) {
					m.mu.Lock()
					delete(m.rooms, r.Code)
					m.mu.Unlock()
				}
			}
		}
	}
}

func (m *Manager) list() []*Room {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]*Room, 0, len(m.rooms))
	for _, r := range m.rooms {
		out = append(out, r)
	}
	return out
}

const letters = "BCDFGHJKLMNPRSTVWXYZ" // no vowels, so codes do not spell words

// Create opens a room for its host. If the host never shows up, the seat of host moves on after
// the same grace period as for a player who lost the connection.
func (m *Manager) Create(host string, public bool, speed string) (string, error) {
	if _, ok := speeds[speed]; !ok {
		speed = "normal"
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if len(m.rooms) >= maxRooms {
		return "", ErrBusy
	}
	for {
		b := make([]byte, 4)
		for i := range b {
			b[i] = letters[rand.IntN(len(letters))]
		}
		code := string(b)
		if m.rooms[code] == nil {
			r := newRoom(m, snapshot{Code: code, Host: host, Public: public, Speed: speed}, m.now())
			r.offline[host] = m.now()
			m.rooms[code] = r
			return code, nil
		}
	}
}

func (m *Manager) Get(code string) *Room {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.rooms[code]
}

// Public lists open tables that anybody may join.
func (m *Manager) Public() []Lobby {
	out := []Lobby{}
	for _, r := range m.list() {
		if l, ok := r.lobbyInfo(); ok && len(out) < 20 {
			out = append(out, l)
		}
	}
	return out
}

// Talks reports whether the AI players can hold a conversation.
func (m *Manager) Talks() bool { return m.brain != nil }

// Load reports open rooms and connected people for the health check.
func (m *Manager) Load() (rooms, people int) {
	for _, r := range m.list() {
		r.mu.Lock()
		people += len(r.conns)
		r.mu.Unlock()
		rooms++
	}
	return rooms, people
}
