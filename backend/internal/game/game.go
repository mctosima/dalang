// Package game holds the rules of DALANG. The rules are those of the board game Secret Hitler
// (Mike Boxleiter, Tommy Maranges, Mac Schubert; CC BY-NC-SA 4.0), retold as a night at the
// Indonesian shadow theatre: President → Lurah, Chancellor → Carik, policy → lakon (a story to
// perform, light or dark), Liberal → Abdi, Fascist → Bayang, Hitler → Sang Dalang.
//
// It is a pure state machine: no clocks, no network, no goroutines. The room package drives it.
package game

import (
	crand "crypto/rand"
	"errors"
	"math/rand/v2"
	"slices"
)

type Phase string

const (
	Reveal   Phase = "reveal"   // everybody looks at their role
	Nominate Phase = "nominate" // the Lurah picks a Carik
	Voting   Phase = "voting"   // everybody alive votes on the pair
	Discard  Phase = "discard"  // the Lurah sees three lakon and removes one
	Enact    Phase = "enact"    // the Carik sees the other two and stages one
	Veto     Phase = "veto"     // the Carik wants to stage neither; the Lurah answers
	Outcome  Phase = "outcome"  // the lakon is on stage; time to talk
	Power    Phase = "power"    // a dark lakon gave the Lurah a power
	Over     Phase = "over"
)

type Role string

const (
	Abdi   Role = "abdi"   // keeper of the lamp, the majority
	Bayang Role = "bayang" // shadow; knows the other shadows and Sang Dalang
	Dalang Role = "dalang" // the hidden leader of the shadows
)

// Evil reports whether the role plays for the shadows.
func (r Role) Evil() bool { return r == Bayang || r == Dalang }

// Side is both the colour of a lakon and the loyalty of a player.
type Side string

const (
	Terang Side = "terang"
	Gelap  Side = "gelap"
)

func (r Role) Side() Side {
	if r.Evil() {
		return Gelap
	}
	return Terang
}

// Skill is the difficulty of an automatic player.
type Skill int

const (
	Easy Skill = iota
	Medium
	Hard
)

const (
	MinPlayers  = 5
	MaxPlayers  = 10
	BrightWin   = 5
	DarkWin     = 6
	BrightTiles = 6
	DarkTiles   = 11
	MaxRejects  = 3 // then the top lakon is staged by itself (goro-goro)
	DangerFrom  = 3 // dark lakon after which electing Sang Dalang as Carik ends the game
	VetoFrom    = 5
)

type PowerKind string

const (
	NoPower    PowerKind = ""
	Peek       PowerKind = "intip"    // see the next three lakon
	Look       PowerKind = "terawang" // see one player's side
	Appoint    PowerKind = "tunjuk"   // choose the next Lurah
	Extinguish PowerKind = "padam"    // remove one player from the night
)

type Player struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Puppet int    `json:"puppet"`
	Bot    bool   `json:"bot"`
	Skill  Skill  `json:"skill"` // how well the automatic player reasons
	Role   Role   `json:"role"`
	Alive  bool   `json:"alive"`
	Looked bool   `json:"looked"` // nobody's side is seen twice
}

// Round is one nomination and everything that followed from it.
type Round struct {
	N       int             `json:"n"`
	Lurah   string          `json:"lurah"`
	Carik   string          `json:"carik"`
	Special bool            `json:"special"` // the Lurah was appointed, not next in line
	Votes   map[string]bool `json:"votes"`
	Voted   bool            `json:"voted"` // the votes are open
	Passed  bool            `json:"passed"`
	Vetoed  bool            `json:"vetoed"`
	Chaos   bool            `json:"chaos"` // Lakon came from the top of the pile after three failures
	Lakon   Side            `json:"lakon"`
	Power   PowerKind       `json:"power"`
	PowerOn string          `json:"powerOn"`
	Drawn   []Side          `json:"drawn"` // what the Lurah saw; hidden until the game is over
	Given   []Side          `json:"given"` // what the Carik saw; hidden until the game is over
}

// Note is something one player learned privately.
type Note struct {
	Round  int    `json:"round"`
	Kind   string `json:"kind"` // "lurah", "carik", "intip" (lakon seen), "terawang" (side seen)
	Target string `json:"target,omitempty"`
	Side   Side   `json:"side,omitempty"`
	Tiles  []Side `json:"tiles,omitempty"`
	Given  []Side `json:"given,omitempty"` // "lurah": the two that went on to the Carik
}

// Claim is a public statement made with the claim buttons. It may be a lie.
type Claim struct {
	Round  int    `json:"round"`
	By     string `json:"by"`
	Kind   string `json:"kind"` // "lurah", "carik", "intip" with Dark; "terawang" with Side; "curiga", "percaya"
	Target string `json:"target,omitempty"`
	Side   Side   `json:"side,omitempty"`
	Dark   int    `json:"dark"` // how many dark lakon the player says they saw
}

type Game struct {
	Players []*Player         `json:"players"`
	Phase   Phase             `json:"phase"`
	Turn    int               `json:"turn"`    // seat of the last regular Lurah
	Lurah   string            `json:"lurah"`   // current Lurah or candidate
	Appoint string            `json:"appoint"` // next Lurah by special election
	LastL   string            `json:"lastL"`   // last elected pair: may not be Carik again
	LastC   string            `json:"lastC"`
	Rejects int               `json:"rejects"`
	Bright  int               `json:"bright"`
	Dark    int               `json:"dark"`
	Rounds  []*Round          `json:"rounds"`
	Deck    []Side            `json:"deck"` // the end is the top
	Discard []Side            `json:"discard"`
	Hand    []Side            `json:"hand"`   // lakon in the hands of the Lurah or the Carik
	NoVeto  bool              `json:"noVeto"` // the Lurah refused; the Carik must choose
	Ready   map[string]bool   `json:"ready"`
	Notes   map[string][]Note `json:"notes"`
	Claims  []Claim           `json:"claims"`
	// Mood is what an automatic player reads into the conversation: viewer → target → -2 (trusts) to 2.
	Mood   map[string]map[string]float64 `json:"mood"`
	Winner Side                          `json:"winner"`
	Reason string                        `json:"reason"` // "lima-terang", "dalang-padam", "enam-gelap", "dalang-carik"

	rng *rand.Rand
}

var (
	ErrPhase   = errors.New("langkah itu tidak berlaku sekarang")
	ErrTurn    = errors.New("bukan giliran Anda")
	ErrTarget  = errors.New("pilihan itu tidak sah")
	ErrVeto    = errors.New("pembatalan baru berlaku setelah lima lakon gelap")
	ErrDead    = errors.New("wayang Anda sudah padam")
	ErrPlayers = errors.New("perlu 5 sampai 10 pemain")
)

// EvilCount is the number of shadows including Sang Dalang.
func EvilCount(n int) int { return [...]int{5: 2, 6: 2, 7: 3, 8: 3, 9: 4, 10: 4}[n] }

// PowerAt is the power that the n-th dark lakon (from 1) gives with p players at the start.
func PowerAt(p, n int) PowerKind {
	switch {
	case n == 4 || n == 5:
		return Extinguish
	case p <= 6 && n == 3:
		return Peek
	case p >= 7 && n == 3:
		return Appoint
	case p >= 7 && n == 2, p >= 9 && n == 1:
		return Look
	}
	return NoPower
}

// DalangKnows reports whether Sang Dalang knows the shadows: only at small tables.
func DalangKnows(p int) bool { return p <= 6 }

func newRand() *rand.Rand {
	var seed [32]byte
	if _, err := crand.Read(seed[:]); err != nil {
		panic(err)
	}
	return rand.New(rand.NewChaCha8(seed))
}

// New deals the roles. Players keep their given (seat) order. rng may be nil.
func New(players []*Player, rng *rand.Rand) (*Game, error) {
	n := len(players)
	if n < MinPlayers || n > MaxPlayers {
		return nil, ErrPlayers
	}
	g := &Game{Players: players, Phase: Reveal, Ready: map[string]bool{}, Notes: map[string][]Note{}, rng: rng}
	g.Restore()
	roles := []Role{Dalang}
	for len(roles) < EvilCount(n) {
		roles = append(roles, Bayang)
	}
	for len(roles) < n {
		roles = append(roles, Abdi)
	}
	g.rng.Shuffle(n, func(i, j int) { roles[i], roles[j] = roles[j], roles[i] })
	for i, p := range players {
		p.Role, p.Alive, p.Looked = roles[i], true, false
	}
	g.Deck = append(slices.Repeat([]Side{Terang}, BrightTiles), slices.Repeat([]Side{Gelap}, DarkTiles)...)
	g.shuffle()
	g.Turn = g.rng.IntN(n)
	g.Lurah = players[g.Turn].ID
	return g, nil
}

// Restore makes a game usable after it was decoded from JSON.
func (g *Game) Restore() {
	if g.rng == nil {
		g.rng = newRand()
	}
}

func (g *Game) shuffle() {
	g.rng.Shuffle(len(g.Deck), func(i, j int) { g.Deck[i], g.Deck[j] = g.Deck[j], g.Deck[i] })
}

// refill keeps at least three lakon on the pile, as the rules demand after every session.
func (g *Game) refill() {
	if len(g.Deck) < 3 {
		g.Deck, g.Discard = append(g.Deck, g.Discard...), nil
		g.shuffle()
	}
}

// top returns the next n lakon, the very top first.
func (g *Game) top(n int) []Side {
	out := slices.Clone(g.Deck[len(g.Deck)-n:])
	slices.Reverse(out)
	return out
}

func (g *Game) draw(n int) []Side {
	out := g.top(n)
	g.Deck = g.Deck[:len(g.Deck)-n]
	return out
}

func (g *Game) Player(id string) *Player {
	for _, p := range g.Players {
		if p.ID == id {
			return p
		}
	}
	return nil
}

// Round is the current nomination, or nil while the Lurah is still choosing the first one.
func (g *Game) Round() *Round {
	if len(g.Rounds) == 0 {
		return nil
	}
	return g.Rounds[len(g.Rounds)-1]
}

func (g *Game) Living() []*Player {
	var out []*Player
	for _, p := range g.Players {
		if p.Alive {
			out = append(out, p)
		}
	}
	return out
}

func (g *Game) actor(id string, phase Phase) (*Player, error) {
	p := g.Player(id)
	switch {
	case p == nil:
		return nil, ErrTurn
	case !p.Alive:
		return nil, ErrDead
	case g.Phase != phase:
		return nil, ErrPhase
	}
	return p, nil
}

func (g *Game) enter(p Phase) {
	g.Phase = p
	g.Ready = map[string]bool{}
}

// next hands the staff to the following Lurah and opens a new nomination.
func (g *Game) next() {
	if g.Appoint != "" {
		g.Lurah, g.Appoint = g.Appoint, ""
	} else {
		for {
			g.Turn = (g.Turn + 1) % len(g.Players)
			if g.Players[g.Turn].Alive {
				break
			}
		}
		g.Lurah = g.Players[g.Turn].ID
	}
	g.enter(Nominate)
}

// Continue marks a player as done with a phase that only shows something (Reveal, Outcome).
// The phase moves on when every living player is done.
func (g *Game) Continue(id string) error {
	if g.Phase != Reveal && g.Phase != Outcome {
		return ErrPhase
	}
	if _, err := g.actor(id, g.Phase); err != nil {
		return err
	}
	g.Ready[id] = true
	for _, q := range g.Living() {
		if !g.Ready[q.ID] {
			return nil
		}
	}
	return g.Advance()
}

// Advance leaves Reveal or Outcome. The room calls it when time is up.
func (g *Game) Advance() error {
	switch g.Phase {
	case Reveal:
		g.enter(Nominate)
	case Outcome:
		if g.Round().Power != NoPower {
			g.enter(Power)
		} else {
			g.next()
		}
	default:
		return ErrPhase
	}
	return nil
}

// Eligible lists who may be nominated as Carik: not the Lurah, not the last elected Carik, and
// with more than five living players not the last elected Lurah either.
func (g *Game) Eligible() []string {
	living := g.Living()
	var out []string
	for _, p := range living {
		if p.ID == g.Lurah || p.ID == g.LastC || p.ID == g.LastL && len(living) > 5 {
			continue
		}
		out = append(out, p.ID)
	}
	return out
}

func (g *Game) Pick(id, carik string) error {
	if _, err := g.actor(id, Nominate); err != nil {
		return err
	}
	if id != g.Lurah {
		return ErrTurn
	}
	if !slices.Contains(g.Eligible(), carik) {
		return ErrTarget
	}
	g.Rounds = append(g.Rounds, &Round{N: len(g.Rounds) + 1, Lurah: id, Carik: carik,
		Special: g.Players[g.Turn].ID != id, Votes: map[string]bool{}})
	g.enter(Voting)
	return nil
}

// Vote records a vote; the last vote opens them all. A tie rejects the pair.
func (g *Game) Vote(id string, yes bool) error {
	if _, err := g.actor(id, Voting); err != nil {
		return err
	}
	r := g.Round()
	r.Votes[id] = yes
	living := g.Living()
	if len(r.Votes) < len(living) {
		return nil
	}
	ayes := 0
	for _, v := range r.Votes {
		if v {
			ayes++
		}
	}
	r.Voted = true
	if ayes*2 <= len(living) {
		g.fail()
		return nil
	}
	r.Passed = true
	g.LastL, g.LastC = r.Lurah, r.Carik
	if g.Dark >= DangerFrom && g.Player(r.Carik).Role == Dalang {
		g.finish(Gelap, "dalang-carik")
		return nil
	}
	g.Hand = g.draw(3)
	r.Drawn = slices.Clone(g.Hand)
	g.note(r.Lurah, Note{Round: r.N, Kind: "lurah", Tiles: slices.Clone(g.Hand)})
	g.enter(Discard)
	return nil
}

func (g *Game) note(id string, n Note) { g.Notes[id] = append(g.Notes[id], n) }

// fail moves the tracker after a rejected pair or a veto. The third failure in a row is
// goro-goro: the top lakon is staged without any power and everybody may be Carik again.
func (g *Game) fail() {
	g.Rejects++
	if g.Rejects < MaxRejects {
		g.next()
		return
	}
	g.LastL, g.LastC = "", ""
	r := g.Round()
	r.Chaos = true
	g.stage(g.draw(1)[0])
}

// stage puts a lakon on the board and checks who has won.
func (g *Game) stage(l Side) {
	r := g.Round()
	r.Lakon = l
	g.Rejects, g.NoVeto, g.Hand = 0, false, nil
	if l == Terang {
		g.Bright++
	} else {
		g.Dark++
		if !r.Chaos {
			r.Power = PowerAt(len(g.Players), g.Dark)
		}
	}
	g.refill()
	switch {
	case g.Bright >= BrightWin:
		g.finish(Terang, "lima-terang")
	case g.Dark >= DarkWin:
		g.finish(Gelap, "enam-gelap")
	default:
		g.enter(Outcome)
	}
}

func (g *Game) take(l Side) bool {
	i := slices.Index(g.Hand, l)
	if i < 0 {
		return false
	}
	g.Hand = slices.Delete(slices.Clone(g.Hand), i, i+1)
	return true
}

// Remove is the Lurah's choice: one of three lakon goes away unseen, two go to the Carik.
func (g *Game) Remove(id string, l Side) error {
	if _, err := g.actor(id, Discard); err != nil {
		return err
	}
	r := g.Round()
	if id != r.Lurah {
		return ErrTurn
	}
	if !g.take(l) {
		return ErrTarget
	}
	g.Discard = append(g.Discard, l)
	r.Given = slices.Clone(g.Hand)
	mine := g.Notes[id]
	mine[len(mine)-1].Given = r.Given
	g.note(r.Carik, Note{Round: r.N, Kind: "carik", Tiles: slices.Clone(g.Hand)})
	g.enter(Enact)
	return nil
}

// Stage is the Carik's choice: one lakon is performed, the other goes away unseen.
func (g *Game) Stage(id string, l Side) error {
	if _, err := g.actor(id, Enact); err != nil {
		return err
	}
	if id != g.Round().Carik {
		return ErrTurn
	}
	if !g.take(l) {
		return ErrTarget
	}
	g.Discard = append(g.Discard, g.Hand...)
	g.stage(l)
	return nil
}

// CanVeto reports whether the Carik may ask to stage neither lakon.
func (g *Game) CanVeto() bool { return g.Phase == Enact && g.Dark >= VetoFrom && !g.NoVeto }

func (g *Game) AskVeto(id string) error {
	if _, err := g.actor(id, Enact); err != nil {
		return err
	}
	if id != g.Round().Carik {
		return ErrTurn
	}
	if !g.CanVeto() {
		return ErrVeto
	}
	g.enter(Veto)
	return nil
}

func (g *Game) AnswerVeto(id string, agree bool) error {
	if _, err := g.actor(id, Veto); err != nil {
		return err
	}
	r := g.Round()
	if id != r.Lurah {
		return ErrTurn
	}
	if !agree {
		g.NoVeto = true
		g.enter(Enact)
		return nil
	}
	r.Vetoed = true
	g.Discard = append(g.Discard, g.Hand...)
	g.Hand = nil
	g.refill()
	g.fail()
	return nil
}

// Use applies the power of a dark lakon. Peek needs no target.
func (g *Game) Use(id, target string) error {
	if _, err := g.actor(id, Power); err != nil {
		return err
	}
	r := g.Round()
	if id != r.Lurah {
		return ErrTurn
	}
	if r.Power == Peek {
		g.note(id, Note{Round: r.N, Kind: "intip", Tiles: g.top(3)})
		g.next()
		return nil
	}
	if !slices.Contains(g.targets(), target) {
		return ErrTarget
	}
	t := g.Player(target)
	r.PowerOn = target
	switch r.Power {
	case Look:
		t.Looked = true
		g.note(id, Note{Round: r.N, Kind: "terawang", Target: target, Side: t.Role.Side()})
	case Appoint:
		g.Appoint = target
	case Extinguish:
		t.Alive = false
		if t.Role == Dalang {
			g.finish(Terang, "dalang-padam")
			return nil
		}
	}
	g.next()
	return nil
}

// targets lists on whom the current power may be used.
func (g *Game) targets() []string {
	r := g.Round()
	var out []string
	for _, p := range g.Living() {
		if p.ID != r.Lurah && r.Power != Peek && !(r.Power == Look && p.Looked) {
			out = append(out, p.ID)
		}
	}
	return out
}

func (g *Game) finish(w Side, reason string) {
	g.Winner, g.Reason = w, reason
	g.enter(Over)
}

// Say records a public claim. Claims are for people and for the bots' reasoning, never proof.
// Somebody can only talk about lakon they really had in their hands.
func (g *Game) Say(c Claim) error {
	p := g.Player(c.By)
	if p == nil || g.Phase == Over {
		return ErrPhase
	}
	if !p.Alive {
		return ErrDead
	}
	c.Round = len(g.Rounds)
	most := map[string]int{"lurah": 3, "carik": 2, "intip": 3}
	switch c.Kind {
	case "lurah", "carik", "intip", "terawang":
		i := -1
		for k, n := range g.Notes[c.By] {
			if n.Kind == c.Kind && (c.Kind != "terawang" || n.Target == c.Target) {
				i = k
			}
		}
		if i < 0 {
			return errors.New("Anda belum pernah melihatnya")
		}
		c.Round = g.Notes[c.By][i].Round
		if c.Kind == "terawang" {
			if c.Side != Terang && c.Side != Gelap {
				return ErrTarget
			}
			c.Dark = 0
		} else {
			c.Target, c.Side = "", ""
			if c.Dark < 0 || c.Dark > most[c.Kind] {
				return ErrTarget
			}
		}
	case "curiga", "percaya":
		if g.Player(c.Target) == nil || c.Target == c.By {
			return ErrTarget
		}
		c.Side, c.Dark = "", 0
	default:
		return ErrTarget
	}
	g.Claims = append(g.Claims, c)
	if len(g.Claims) > 200 {
		g.Claims = g.Claims[len(g.Claims)-200:]
	}
	return nil
}

// Pending lists the players the game waits for.
func (g *Game) Pending() []string {
	var out []string
	switch g.Phase {
	case Reveal, Outcome:
		for _, p := range g.Living() {
			if !g.Ready[p.ID] {
				out = append(out, p.ID)
			}
		}
	case Voting:
		for _, p := range g.Living() {
			if _, ok := g.Round().Votes[p.ID]; !ok {
				out = append(out, p.ID)
			}
		}
	case Nominate:
		out = []string{g.Lurah}
	case Discard, Veto, Power:
		out = []string{g.Round().Lurah}
	case Enact:
		out = []string{g.Round().Carik}
	}
	return out
}
