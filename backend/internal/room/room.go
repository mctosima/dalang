// Package room runs the tables: who sits where, clocks, bots, chat, voice signalling and the
// WebSocket connections. One mutex per room guards everything; writes to a connection go through a
// buffered channel, so a slow phone never blocks a table.
package room

import (
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math/rand/v2"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"dalang/internal/game"
	"dalang/internal/store"
)

// Puppets is the number of puppet designs in the front end (web/src/art/cast.ts).
const Puppets = 12

const (
	offlineGrace  = 25 * time.Second // then the bot plays for a disconnected player
	lobbyGrace    = 60 * time.Second // then a disconnected player loses the seat in the lobby
	emptyGame     = 30 * time.Minute // a table without people is dropped
	emptyLobby    = 5 * time.Minute
	chatHistory   = 120
	maxChatLength = 280
)

var speeds = map[string]float64{"kilat": 0.5, "normal": 1, "santai": 2, "bebas": 0}

var phaseTime = map[game.Phase]time.Duration{
	game.Reveal: 45 * time.Second, game.Nominate: 120 * time.Second, game.Voting: 60 * time.Second,
	game.Discard: 45 * time.Second, game.Enact: 45 * time.Second, game.Veto: 30 * time.Second,
	game.Outcome: 40 * time.Second, game.Power: 75 * time.Second,
}

var (
	errHost    = errors.New("hanya tuan rumah yang bisa melakukannya")
	errFull    = errors.New("ruang ini sudah penuh")
	errRunning = errors.New("permainan di ruang ini sudah berjalan")
	errKicked  = errors.New("tuan rumah mengeluarkan Anda dari ruang ini")
	errAI      = errors.New("AI bersuara paling banyak 2 dalam satu meja; tambahkan bot untuk kursi lainnya")
	errLobby   = errors.New("permainan belum dimulai")
	errSlow    = errors.New("terlalu cepat, tunggu sebentar")
	errMessage = errors.New("pesan tidak dikenali")
)

type Seat struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Puppet int    `json:"puppet"`
	Bot    bool   `json:"bot"`
	Level  string `json:"level,omitempty"` // difficulty of an AI player
	Voice  string `json:"voice,omitempty"` // voice of an AI player
}

type ChatMsg struct {
	ID    int         `json:"id"`
	By    string      `json:"by"`
	Name  string      `json:"name"`
	Text  string      `json:"text,omitempty"`
	Claim *game.Claim `json:"claim,omitempty"`
	// Speech is set on lines an AI player says aloud: "audio" follows as a binary message,
	// "browser" means that the page should read the line itself.
	Speech string `json:"speech,omitempty"`
	Voice  string `json:"voice,omitempty"`
	Ghost  bool   `json:"ghost,omitempty"` // from an extinguished player; only they see it
	At     int64  `json:"at"`
}

// snapshot is what survives a restart.
type snapshot struct {
	Code    string          `json:"code"`
	Host    string          `json:"host"`
	Public  bool            `json:"public"`
	Speed   string          `json:"speed"`
	Seats   []*Seat         `json:"seats"`
	Banned  map[string]bool `json:"banned"`
	Game    *game.Game      `json:"game"`
	Chat    []ChatMsg       `json:"chat"`
	ChatID  int             `json:"chatId"`
	Match   string          `json:"match"`
	Started time.Time       `json:"started"`
	Saved   bool            `json:"saved"`
}

type voiceState struct {
	Muted bool `json:"muted"`
}

type Room struct {
	mu sync.Mutex
	snapshot

	m         *Manager
	conns     map[string]*Conn
	voice     map[string]*voiceState
	offline   map[string]time.Time // since when a seated person has no connection
	emptyFrom time.Time            // since when nobody is connected
	deadline  time.Time
	stage     string // identifies the current step of the game; a change restarts the clocks
	due       map[string]time.Time
	told      map[string]bool // bots that have reported in this step
	plans     map[string]plan // what the AI players decided for this step
	thoughts  int             // model requests in this game
	lastReply time.Time
	quietAt   time.Time // when the current AI line ends
	closed    bool
}

func newRoom(m *Manager, s snapshot, now time.Time) *Room {
	r := &Room{snapshot: s, m: m, conns: map[string]*Conn{}, voice: map[string]*voiceState{},
		offline: map[string]time.Time{}, emptyFrom: now}
	if r.Banned == nil {
		r.Banned = map[string]bool{}
	}
	if r.Game != nil {
		r.Game.Restore()
	}
	for _, s := range r.Seats {
		if !s.Bot {
			r.offline[s.ID] = now
		}
	}
	r.restage(now)
	return r
}

func (r *Room) seat(id string) *Seat {
	for _, s := range r.Seats {
		if s.ID == id {
			return s
		}
	}
	return nil
}

func (r *Room) running() bool { return r.Game != nil && r.Game.Phase != game.Over }

// freeName keeps names unique at a table; people and AI players address each other by name.
func (r *Room) freeName(want string) string {
	name := want
	for n := 2; slices.ContainsFunc(r.Seats, func(s *Seat) bool { return strings.EqualFold(s.Name, name) }); n++ {
		name = fmt.Sprintf("%s %d", want, n)
	}
	return name
}

func (r *Room) freePuppet(want int) int {
	taken := map[int]bool{}
	for _, s := range r.Seats {
		taken[s.Puppet] = true
	}
	for i := range Puppets {
		if p := (want + i) % Puppets; !taken[p] {
			return p
		}
	}
	return 0
}

// join seats the user (or reconnects them) and replaces an older connection of the same user.
func (r *Room) join(c *Conn) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed {
		return store.ErrNotFound
	}
	u := c.user
	if s := r.seat(u.ID); s == nil {
		switch {
		case r.Banned[u.ID]:
			return errKicked
		case r.Game != nil:
			return errRunning
		case len(r.Seats) >= game.MaxPlayers:
			return errFull
		}
		r.Seats = append(r.Seats, &Seat{ID: u.ID, Name: r.freeName(u.Name), Puppet: r.freePuppet(u.Puppet)})
		if r.Host == "" {
			r.Host = u.ID
		}
		r.save()
	}
	if old := r.conns[u.ID]; old != nil {
		old.drop(4001, "dibuka di tab lain")
		delete(r.voice, u.ID)
	}
	r.conns[u.ID] = c
	delete(r.offline, u.ID)
	c.json(map[string]any{"t": "chats", "list": r.chatFor(u.ID)})
	r.broadcast()
	return nil
}

func (r *Room) leave(c *Conn) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.conns[c.user.ID] != c {
		return
	}
	now := r.m.now()
	delete(r.conns, c.user.ID)
	delete(r.voice, c.user.ID)
	r.offline[c.user.ID] = now
	if len(r.conns) == 0 {
		r.emptyFrom = now
	}
	r.broadcast()
}

func (r *Room) unseat(id string) {
	r.Seats = slices.DeleteFunc(r.Seats, func(s *Seat) bool { return s.ID == id })
	delete(r.offline, id)
	delete(r.voice, id)
	if r.Host == id {
		r.passHost()
	}
}

// passHost gives the room to the first connected person, or to nobody.
func (r *Room) passHost() {
	r.Host = ""
	for _, s := range r.Seats {
		if !s.Bot && r.conns[s.ID] != nil {
			r.Host = s.ID
			return
		}
	}
	for _, s := range r.Seats {
		if !s.Bot {
			r.Host = s.ID
			return
		}
	}
}

// Message is every JSON message a browser may send.
type Message struct {
	T      string          `json:"t"`
	IDs    []string        `json:"ids"`
	ID     string          `json:"id"`
	Yes    bool            `json:"yes"`
	Dark   int             `json:"dark"`
	Side   game.Side       `json:"side"`
	Text   string          `json:"text"`
	Kind   string          `json:"kind"`
	Puppet int             `json:"puppet"`
	Public *bool           `json:"public"`
	Speed  string          `json:"speed"`
	On     bool            `json:"on"`
	Muted  bool            `json:"muted"`
	Data   json.RawMessage `json:"data"`
}

func (r *Room) handle(c *Conn, msg Message) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed || r.conns[c.user.ID] != c {
		return nil
	}
	me := c.user.ID
	seat := r.seat(me)
	if seat == nil {
		return errMessage
	}
	switch msg.T {
	case "ping":
		c.json(map[string]any{"t": "pong"})
		return nil
	case "chat":
		return r.chat(c, msg.Text)
	case "emote":
		if !slices.Contains([]string{"tunjuk", "hormat", "geleng", "tertawa"}, msg.Kind) || msg.ID != "" && r.seat(msg.ID) == nil {
			return errMessage
		}
		if !c.fun.allow(r.m.now()) {
			return errSlow
		}
		r.everyone(map[string]any{"t": "emote", "by": me, "kind": msg.Kind, "id": msg.ID})
		return nil
	case "voice":
		if msg.On {
			r.voice[me] = &voiceState{Muted: msg.Muted}
		} else {
			delete(r.voice, me)
			c.relay = nil
		}
		r.everyone(map[string]any{"t": "voice", "voice": r.voice})
		return nil
	case "rtc":
		to := r.conns[msg.ID]
		if r.voice[me] == nil || r.voice[msg.ID] == nil || to == nil || len(msg.Data) == 0 {
			return nil // the other side just left; signalling is best effort
		}
		to.json(map[string]any{"t": "rtc", "id": me, "data": msg.Data})
		return nil
	case "relay":
		c.relay = map[string]bool{}
		for _, id := range msg.IDs {
			if r.seat(id) != nil && id != me {
				c.relay[id] = true
			}
		}
		return nil
	}
	if r.Game == nil {
		return r.lobby(c, seat, msg)
	}
	return r.play(c, msg)
}

func (r *Room) lobby(c *Conn, seat *Seat, msg Message) error {
	host := r.Host == seat.ID
	switch msg.T {
	case "puppet":
		if msg.Puppet < 0 || msg.Puppet >= Puppets {
			return errMessage
		}
		for _, s := range r.Seats {
			if s.Puppet == msg.Puppet && s != seat {
				if !s.Bot {
					return errors.New("wayang itu sudah dipakai pemain lain")
				}
				s.Puppet = seat.Puppet // bots give way
			}
		}
		seat.Puppet = msg.Puppet
	case "leave":
		r.unseat(seat.ID)
		c.drop(4000, "keluar")
		delete(r.conns, seat.ID)
		if len(r.conns) == 0 {
			r.emptyFrom = r.m.now()
		}
	case "settings":
		if !host {
			return errHost
		}
		if msg.Public != nil {
			r.Public = *msg.Public
		}
		if msg.Speed != "" {
			if _, ok := speeds[msg.Speed]; !ok {
				return errMessage
			}
			r.Speed = msg.Speed
		}
	case "bot":
		if !host {
			return errHost
		}
		if len(r.Seats) >= game.MaxPlayers {
			return errFull
		}
		if _, ok := levels[msg.Kind]; !ok {
			return errMessage
		}
		if err := r.addBot(msg.Kind, msg.On); err != nil {
			return err
		}
	case "level":
		s := r.seat(msg.ID)
		if _, ok := levels[msg.Kind]; !ok || s == nil || !s.Bot {
			return errMessage
		}
		if !host {
			return errHost
		}
		s.Level = msg.Kind
	case "kick":
		s := r.seat(msg.ID)
		if !host || s == nil || s == seat {
			return errHost
		}
		if !s.Bot {
			r.Banned[s.ID] = true
			if k := r.conns[s.ID]; k != nil {
				k.drop(4003, errKicked.Error())
				delete(r.conns, s.ID)
			}
		}
		r.unseat(s.ID)
	case "start":
		if !host {
			return errHost
		}
		return r.start()
	default:
		return errLobby
	}
	r.save()
	r.broadcast()
	return nil
}

// addBot seats an automatic player: one of the two that speak aloud, or one that only writes.
func (r *Room) addBot(level string, aloud bool) error {
	seat := &Seat{ID: store.RandomID(8), Puppet: r.freePuppet(rand.IntN(Puppets)), Bot: true, Level: level}
	if aloud {
		for _, sp := range speakers {
			if !slices.ContainsFunc(r.Seats, func(s *Seat) bool { return s.Voice == sp.voice }) {
				seat.Name, seat.Voice = r.freeName(sp.name), sp.voice
				r.Seats = append(r.Seats, seat)
				return nil
			}
		}
		return errAI
	}
	free := slices.DeleteFunc(slices.Clone(writers), func(n string) bool { return r.freeName(n) != n })
	if len(free) == 0 {
		free = []string{r.freeName("Bot")}
	}
	seat.Name = free[rand.IntN(len(free))]
	r.Seats = append(r.Seats, seat)
	return nil
}

func (r *Room) start() error {
	var ps []*game.Player
	for _, s := range r.Seats {
		ps = append(ps, &game.Player{ID: s.ID, Name: s.Name, Puppet: s.Puppet, Bot: s.Bot, Skill: game.Medium})
		if s.Bot {
			ps[len(ps)-1].Skill = levels[s.Level]
		}
	}
	g, err := game.New(ps, nil)
	if err != nil {
		return err
	}
	r.Game, r.Match, r.Started, r.Saved = g, store.RandomID(8), r.m.now(), false
	r.thoughts = 0
	r.after()
	return nil
}

func (r *Room) play(c *Conn, msg Message) error {
	g, me := r.Game, c.user.ID
	var err error
	switch msg.T {
	case "ready":
		err = g.Continue(me)
	case "draft": // the Lurah's hand hovers over somebody: everybody sees it before the choice is final
		if g.Phase != game.Nominate || g.Lurah != me || len(msg.IDs) > 1 {
			return game.ErrPhase
		}
		for _, id := range msg.IDs {
			if g.Player(id) == nil {
				return game.ErrTarget
			}
		}
		r.everyone(map[string]any{"t": "draft", "ids": msg.IDs})
		return nil
	case "pick":
		err = g.Pick(me, msg.ID)
	case "vote":
		err = g.Vote(me, msg.Yes)
	case "remove":
		err = g.Remove(me, msg.Side)
	case "stage":
		err = g.Stage(me, msg.Side)
	case "veto":
		err = g.AskVeto(me)
	case "answer":
		err = g.AnswerVeto(me, msg.Yes)
	case "use":
		err = g.Use(me, msg.ID)
	case "claim":
		if !c.fun.allow(r.m.now()) {
			return errSlow
		}
		if err := r.claim(game.Claim{By: me, Kind: msg.Kind, Target: msg.ID, Side: msg.Side, Dark: msg.Dark}); err != nil {
			return err
		}
		r.save()
		r.broadcast()
		return nil
	case "again":
		if r.Host != me {
			return errHost
		}
		if g.Phase != game.Over {
			return game.ErrPhase
		}
		r.Game = nil
		r.Seats = slices.DeleteFunc(r.Seats, func(s *Seat) bool { return !s.Bot && r.conns[s.ID] == nil })
	case "leave":
		if g.Phase != game.Over {
			return errors.New("permainan masih berjalan; tutup halaman ini bila ingin pergi, bot akan menggantikan Anda")
		}
		c.drop(4000, "keluar")
		delete(r.conns, me)
		r.offline[me] = r.m.now()
		if r.Host == me {
			r.passHost()
		}
		if len(r.conns) == 0 {
			r.emptyFrom = r.m.now()
		}
	default:
		return errMessage
	}
	if err != nil {
		return err
	}
	r.after()
	return nil
}

// after runs once something in the game changed: restart clocks, save, tell everybody.
func (r *Room) after() {
	now := r.m.now()
	r.restage(now)
	if g := r.Game; g != nil && g.Phase == game.Over && !r.Saved {
		r.Saved = true
		r.record(now)
	}
	r.save()
	r.broadcast()
}

func (r *Room) record(now time.Time) {
	g := r.Game
	m := store.Match{ID: r.Match, Players: len(g.Players), Winner: string(g.Winner), Reason: g.Reason,
		Scenes: len(g.Rounds), Started: r.Started, Ended: now}
	for _, p := range g.Players {
		if !p.Bot {
			m.Humans++
			m.Results = append(m.Results, store.Result{User: p.ID, Role: string(p.Role), Won: p.Role.Side() == g.Winner})
		}
	}
	r.m.write(func(s *store.Store) error { return s.SaveMatch(r.m.ctx, m) })
}

func (r *Room) claim(c game.Claim) error {
	if err := r.Game.Say(c); err != nil {
		return err
	}
	said := r.Game.Claims[len(r.Game.Claims)-1]
	r.post(ChatMsg{By: c.By, Name: r.Game.Player(c.By).Name, Claim: &said})
	return nil
}

// chat posts a text message. While a game runs, the extinguished only reach each other.
func (r *Room) chat(c *Conn, text string) error {
	text = clean(text, maxChatLength)
	if text == "" {
		return nil
	}
	if !c.talk.allow(r.m.now()) {
		return errSlow
	}
	r.post(ChatMsg{By: c.user.ID, Name: r.seat(c.user.ID).Name, Text: text, Ghost: r.ghost(c.user.ID)})
	if !r.ghost(c.user.ID) {
		r.hear(c.user.ID, text)
	}
	return nil
}

func (r *Room) ghost(id string) bool {
	if !r.running() {
		return false
	}
	p := r.Game.Player(id)
	return p != nil && !p.Alive
}

func (r *Room) post(m ChatMsg) {
	r.ChatID++
	m.ID, m.At = r.ChatID, r.m.now().UnixMilli()
	r.Chat = append(r.Chat, m)
	if len(r.Chat) > chatHistory {
		r.Chat = slices.Clone(r.Chat[len(r.Chat)-chatHistory:])
	}
	for id, c := range r.conns {
		if !m.Ghost || r.ghost(id) {
			c.json(map[string]any{"t": "chat", "msg": m})
		}
	}
}

func (r *Room) chatFor(id string) []ChatMsg {
	out := []ChatMsg{}
	for _, m := range r.Chat {
		if !m.Ghost || r.ghost(id) || !r.running() {
			out = append(out, m)
		}
	}
	return out
}

// audio forwards one encoded voice frame to the peers that cannot be reached directly.
func (r *Room) audio(c *Conn, frame []byte) {
	r.mu.Lock()
	defer r.mu.Unlock()
	me := c.user.ID
	if r.conns[me] != c || r.voice[me] == nil || r.voice[me].Muted || len(c.relay) == 0 {
		return
	}
	raw, err := hex.DecodeString(me)
	if err != nil {
		return
	}
	packet := append(append([]byte{wireVoice}, raw...), frame...)
	ghost := r.ghost(me)
	for id := range c.relay {
		to := r.conns[id]
		if to != nil && r.voice[id] != nil && (!ghost || r.ghost(id)) {
			to.binary(packet)
		}
	}
}

// State is the full picture for one player. It is small (a few kB), so every change sends all of it.
type State struct {
	T      string                 `json:"t"`
	Code   string                 `json:"code"`
	You    string                 `json:"you"`
	Host   string                 `json:"host"`
	Public bool                   `json:"public"`
	Speed  string                 `json:"speed"`
	Seats  []SeatState            `json:"seats"`
	Game   *game.View             `json:"game"`
	Left   *int64                 `json:"left"` // milliseconds until the clock acts
	Voice  map[string]*voiceState `json:"voice"`
	Match  string                 `json:"match"`
}

type SeatState struct {
	Seat
	Online bool `json:"online"`
}

func (r *Room) stateFor(id string) State {
	st := State{T: "state", Code: r.Code, You: id, Host: r.Host, Public: r.Public, Speed: r.Speed, Voice: r.voice, Match: r.Match}
	for _, s := range r.Seats {
		st.Seats = append(st.Seats, SeatState{*s, s.Bot || r.conns[s.ID] != nil})
	}
	if r.Game != nil {
		v := r.Game.ViewFor(id)
		st.Game = &v
		if !r.deadline.IsZero() {
			left := max(0, r.deadline.Sub(r.m.now()).Milliseconds())
			st.Left = &left
		}
	}
	return st
}

func (r *Room) broadcast() {
	for id, c := range r.conns {
		c.json(r.stateFor(id))
	}
}

func (r *Room) everyone(v any) {
	for _, c := range r.conns {
		c.json(v)
	}
}

func (r *Room) save() {
	data, err := json.Marshal(r.snapshot)
	if err != nil {
		r.m.log.Error("snapshot", "room", r.Code, "err", err)
		return
	}
	code := r.Code
	r.m.write(func(s *store.Store) error { return s.SaveRoom(r.m.ctx, code, data) })
}

// clean makes user text safe to show on one line: no control characters, trimmed, limited.
func clean(s string, limit int) string {
	if !utf8.ValidString(s) {
		return ""
	}
	s = strings.Map(func(c rune) rune {
		switch {
		case c == '\n' || c == '\t':
			return ' '
		case unicode.IsControl(c), unicode.Is(unicode.Bidi_Control, c):
			return -1
		}
		return c
	}, s)
	s = strings.Join(strings.Fields(s), " ")
	if r := []rune(s); len(r) > limit {
		s = strings.TrimSpace(string(r[:limit]))
	}
	return s
}

// CleanName applies the same rules to a display name. Empty means unusable.
func CleanName(s string) string { return clean(s, 18) }
