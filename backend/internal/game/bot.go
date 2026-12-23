package game

import (
	"math"
	"math/bits"
)

// The bot fills empty seats and takes over for players who run out of time. It only uses what its
// player could know: public history, public claims, its own notes and, for shadows, their list.

// noise blurs the judgement of weaker players.
func (s Skill) noise() float64 { return [...]float64{Easy: 0.42, Medium: 0.13, Hard: 0.03}[s] }

// world is one possible truth: who is evil, and which of them is Sang Dalang.
type world struct {
	mask   uint
	dalang int
	weight float64
}

func (w world) evil(seat int) bool { return w.mask>>seat&1 == 1 }

// Odds is what a player should believe about another one.
type Odds struct {
	ID           string
	Evil, Dalang float64
}

func choose(n, k int) float64 {
	if k < 0 || k > n {
		return 0
	}
	out := 1.0
	for i := range k {
		out = out * float64(n-i) / float64(i+1)
	}
	return out
}

func darkOf(tiles []Side) int {
	n := 0
	for _, t := range tiles {
		if t == Gelap {
			n++
		}
	}
	return n
}

// session is the likelihood of one elected pair's session given the loyalties of both. Good
// players always keep what is light; evil ones often do not. known* are -1 when unknown.
func session(evilL, evilC bool, bright, dark int, lakon Side, knownDrawn, knownGiven int, sayL, sayC int) float64 {
	total := choose(bright+dark, 3)
	sum := 0.0
	for k := 0; k <= 3; k++ { // dark lakon among the three
		if knownDrawn >= 0 && k != knownDrawn {
			continue
		}
		pk := choose(dark, k) * choose(bright, 3-k) / total
		for given := max(0, k-1); given <= min(2, k); given++ { // dark lakon among the two
			p := pk
			if k > 0 && k < 3 { // there was a choice
				best := given == k-1
				switch {
				case !evilL && best:
					p *= 0.98
				case !evilL:
					p *= 0.02
				case best:
					p *= 0.4
				default:
					p *= 0.6
				}
			}
			if knownGiven >= 0 && given != knownGiven {
				continue
			}
			switch {
			case given == 0 && lakon == Gelap, given == 2 && lakon == Terang:
				continue
			case given == 1:
				if evilC == (lakon == Gelap) {
					p *= map[bool]float64{true: 0.72, false: 0.98}[evilC]
				} else {
					p *= map[bool]float64{true: 0.28, false: 0.02}[evilC]
				}
			}
			p *= honest(evilL, sayL, k, 3) * honest(evilC, sayC, given, 2)
			sum += p
		}
	}
	return sum
}

func honest(evil bool, said, truth, most int) float64 {
	switch {
	case said < 0:
		return 1
	case !evil && said == truth:
		return 0.96
	case !evil:
		return 0.04 / float64(most)
	case said == truth:
		return 0.5
	}
	return 0.5 / float64(most)
}

// worlds weighs every possible truth from the viewer's seat. A nil viewer sees only what is public.
func (g *Game) worlds(viewer *Player) []world {
	n, k := len(g.Players), EvilCount(len(g.Players))
	seat := map[string]int{}
	self := -1
	for i, p := range g.Players {
		seat[p.ID] = i
		if p == viewer {
			self = i
		}
	}
	cleared := map[int]bool{}
	for _, id := range g.Cleared() {
		cleared[seat[id]] = true
	}
	drawn, given := map[int]int{}, map[int]int{}
	party := map[int]bool{}
	if viewer != nil {
		for _, note := range g.Notes[viewer.ID] {
			switch note.Kind {
			case "lurah":
				drawn[note.Round] = darkOf(note.Tiles)
				if r := g.Rounds[note.Round-1]; r.Given != nil {
					given[note.Round] = darkOf(r.Given) // the Lurah knows what was handed over
				}
			case "carik":
				given[note.Round] = darkOf(note.Tiles)
			case "terawang":
				party[seat[note.Target]] = note.Side == Gelap
			}
		}
	}
	type key struct {
		round int
		kind  string
	}
	said := map[key]int{}
	for _, c := range g.Claims {
		if c.Kind == "lurah" || c.Kind == "carik" {
			said[key{c.Round, c.Kind}] = c.Dark
		}
	}
	get := func(m map[int]int, r int) int {
		if v, ok := m[r]; ok {
			return v
		}
		return -1
	}
	told := func(r int, kind string) int {
		if v, ok := said[key{r, kind}]; ok {
			return v
		}
		return -1
	}

	var out []world
	for mask := uint(0); mask < 1<<n; mask++ {
		if bits.OnesCount(mask) != k {
			continue
		}
		if self >= 0 {
			if (mask>>self&1 == 1) != viewer.Role.Evil() {
				continue
			}
			if g.sees(viewer) && mask != g.truth() {
				continue
			}
		}
		ok := true
		for s, evil := range party {
			ok = ok && (mask>>s&1 == 1) == evil
		}
		if !ok {
			continue
		}
		w := world{mask: mask, weight: 1}
		bright, dark, before := BrightTiles, DarkTiles, 0
		for _, r := range g.Rounds {
			l, c := seat[r.Lurah], seat[r.Carik]
			if r.Voted {
				touched := w.evil(l) || w.evil(c)
				for id, yes := range r.Votes {
					if s := seat[id]; s != self && s != l && s != c && w.evil(s) {
						w.weight *= map[bool]float64{true: 1.08, false: 0.94}[touched == yes]
					}
				}
			}
			if r.Passed && r.Lakon != "" && !r.Chaos {
				w.weight *= session(w.evil(l), w.evil(c), bright, dark, r.Lakon, get(drawn, r.N), get(given, r.N), told(r.N, "lurah"), told(r.N, "carik"))
			}
			if r.Lakon == Terang {
				bright--
			} else if r.Lakon == Gelap {
				dark--
				before++
			}
		}
		for _, c := range g.Claims {
			if c.Kind != "terawang" || seat[c.By] == self {
				continue
			}
			target, says := w.evil(seat[c.Target]), c.Side == Gelap
			switch {
			case !w.evil(seat[c.By]):
				w.weight *= map[bool]float64{true: 0.97, false: 0.03}[target == says]
			case target:
				w.weight *= map[bool]float64{true: 0.3, false: 0.7}[says]
			default:
				w.weight *= map[bool]float64{true: 0.6, false: 0.4}[says]
			}
		}
		if viewer != nil {
			for id, m := range g.Mood[viewer.ID] {
				if w.evil(seat[id]) {
					w.weight *= math.Exp(0.28 * m)
				}
			}
		}
		for s := range n {
			if !w.evil(s) || cleared[s] || self >= 0 && (s == self) != (viewer.Role == Dalang) && (s == self || viewer.Role == Dalang) {
				continue
			}
			if self >= 0 && viewer.Role == Bayang && g.Players[s].Role != Dalang {
				continue
			}
			x := w
			x.dalang = s
			out = append(out, x)
		}
	}
	return out
}

// sees reports whether the viewer knows all shadows from the start.
func (g *Game) sees(p *Player) bool {
	return p.Role == Bayang || p.Role == Dalang && DalangKnows(len(g.Players))
}

func (g *Game) truth() uint {
	mask := uint(0)
	for i, p := range g.Players {
		if p.Role.Evil() {
			mask |= 1 << i
		}
	}
	return mask
}

type belief struct{ evil, dalang map[string]float64 }

func (g *Game) read(viewer *Player) belief {
	b := belief{map[string]float64{}, map[string]float64{}}
	total := 0.0
	for _, w := range g.worlds(viewer) {
		total += w.weight
		for i, p := range g.Players {
			if w.evil(i) {
				b.evil[p.ID] += w.weight
			}
			if w.dalang == i {
				b.dalang[p.ID] += w.weight
			}
		}
	}
	for _, p := range g.Players {
		if total > 0 {
			b.evil[p.ID] /= total
			b.dalang[p.ID] /= total
		}
		if viewer != nil && !g.sees(viewer) && p != viewer {
			b.evil[p.ID] = min(1, max(0, b.evil[p.ID]+g.rng.NormFloat64()*viewer.Skill.noise()))
			b.dalang[p.ID] = min(1, max(0, b.dalang[p.ID]+g.rng.NormFloat64()*viewer.Skill.noise()*0.6))
		}
	}
	return b
}

// Read gives the odds as the player sees them, for the prompt of a strong AI player.
func (g *Game) Read(id string) []Odds {
	me := g.Player(id)
	b := g.read(me)
	var out []Odds
	for _, p := range g.Living() {
		if p != me {
			out = append(out, Odds{p.ID, b.evil[p.ID], b.dalang[p.ID]})
		}
	}
	return out
}

// Feel stores an impression from the conversation, between -2 (trust) and 2 (suspicion).
func (g *Game) Feel(viewer, target string, mood float64) {
	if g.Player(target) == nil || viewer == target || math.IsNaN(mood) {
		return
	}
	if g.Mood == nil {
		g.Mood = map[string]map[string]float64{}
	}
	if g.Mood[viewer] == nil {
		g.Mood[viewer] = map[string]float64{}
	}
	old := g.Mood[viewer][target]
	g.Mood[viewer][target] = min(2, max(-2, old*0.6+min(2, max(-2, mood))*0.7))
}

// Move is a decision of an automatic player. Which field counts depends on the phase.
type Move struct {
	ID   string // Nominate, Power
	Yes  bool   // Voting, Veto
	Tile Side   // Discard, Enact
	Veto bool   // Enact: ask to stage neither
}

func (g *Game) chance(p float64) bool { return g.rng.Float64() < p }

func (g *Game) lowest(ids []string, score func(string) float64) string {
	best, low := "", math.Inf(1)
	for _, id := range ids {
		if s := score(id) + g.rng.Float64()*0.02; s < low {
			best, low = id, s
		}
	}
	return best
}

// Suggest returns the engine's own decision for a player the game waits for.
func (g *Game) Suggest(id string) Move {
	me := g.Player(id)
	evil := me.Role.Evil()
	r := g.Round()
	mate := func(o string) bool { return g.sees(me) && g.Player(o).Role.Evil() }
	switch g.Phase {
	case Nominate:
		b := g.read(me)
		if !evil {
			return Move{ID: g.lowest(g.Eligible(), func(o string) float64 {
				if g.Dark >= DangerFrom {
					return b.evil[o] + 2.5*b.dalang[o]
				}
				return b.evil[o]
			})}
		}
		public := g.read(nil)
		return Move{ID: g.lowest(g.Eligible(), func(o string) float64 {
			s := public.evil[o]
			if mate(o) {
				s -= 0.25
				if g.Dark >= DangerFrom && g.Player(o).Role == Dalang && g.chance(0.85) {
					s -= 2 // the winning move
				}
			}
			return s + g.rng.Float64()*me.Skill.noise()
		})}
	case Voting:
		if id == r.Lurah {
			return Move{Yes: true}
		}
		if g.sees(me) {
			switch {
			case g.Dark >= DangerFrom && g.Player(r.Carik).Role == Dalang:
				return Move{Yes: true}
			case mate(r.Lurah) || mate(r.Carik):
				return Move{Yes: g.chance(0.85)}
			}
			return Move{Yes: g.chance(0.45)}
		}
		if evil && id == r.Carik {
			return Move{Yes: true}
		}
		b := g.read(me)
		others := float64(len(g.Living()) - 1)
		usual := 0.0
		for _, p := range g.Living() {
			usual += b.evil[p.ID] / others
		}
		pair := (b.evil[r.Lurah] + b.evil[r.Carik]) / 2
		if id == r.Carik {
			pair = b.evil[r.Lurah] * 0.8
		}
		patience := 1.08 + 0.12*float64(g.Rejects)
		if g.Dark >= DangerFrom && id != r.Carik && b.dalang[r.Carik] > (1.1+0.2*float64(g.Rejects))/others {
			return Move{Yes: false}
		}
		return Move{Yes: pair <= usual*patience+0.02}
	case Discard, Enact:
		dark := darkOf(g.Hand)
		if g.CanVeto() && !evil && dark == 2 {
			return Move{Tile: Gelap, Veto: true}
		}
		if g.CanVeto() && evil && dark == 0 {
			return Move{Tile: Terang, Veto: true}
		}
		if dark == 0 || dark == len(g.Hand) {
			return Move{Tile: g.Hand[0]}
		}
		wantDark := false
		if evil {
			p := 0.72
			switch {
			case g.Bright == BrightWin-1 || g.Dark == DarkWin-1:
				p = 1
			case me.Role == Dalang:
				p = 0.3 // Sang Dalang needs trust more than points
			case g.Bright == 0 && g.Dark == 0:
				p = 0.5
			}
			wantDark = g.chance(p)
		}
		if g.Phase == Discard { // remove the other colour
			return Move{Tile: map[bool]Side{true: Terang, false: Gelap}[wantDark]}
		}
		return Move{Tile: map[bool]Side{true: Gelap, false: Terang}[wantDark]}
	case Veto:
		dark := darkOf(g.Hand)
		return Move{Yes: evil && dark == 0 || !evil && dark == 2}
	case Power:
		if r.Power == Peek {
			return Move{}
		}
		b, public := g.read(me), belief{}
		if evil {
			public = g.read(nil)
		}
		return Move{ID: g.lowest(g.targets(), func(o string) float64 {
			switch {
			case r.Power == Look && !evil:
				return math.Abs(b.evil[o] - 0.55)
			case r.Power == Look:
				return map[bool]float64{true: 1}[mate(o)] + g.rng.Float64()
			case r.Power == Appoint && !evil:
				return b.evil[o]
			case r.Power == Appoint:
				return public.evil[o] - map[bool]float64{true: 0.5}[mate(o)]
			case !evil: // extinguish whoever is most likely Sang Dalang
				return -2*b.dalang[o] - 0.4*b.evil[o]
			case g.sees(me) && g.Player(o).Role == Dalang:
				return 10
			}
			return public.evil[o] + map[bool]float64{true: 0.6}[mate(o)]
		})}
	}
	return Move{Yes: true}
}

// Do carries out a decision for a player.
func (g *Game) Do(id string, m Move) error {
	switch g.Phase {
	case Reveal, Outcome:
		return g.Continue(id)
	case Nominate:
		return g.Pick(id, m.ID)
	case Voting:
		return g.Vote(id, m.Yes)
	case Discard:
		return g.Remove(id, m.Tile)
	case Enact:
		if m.Veto {
			return g.AskVeto(id)
		}
		return g.Stage(id, m.Tile)
	case Veto:
		return g.AnswerVeto(id, m.Yes)
	case Power:
		return g.Use(id, m.ID)
	}
	return ErrPhase
}

// Auto plays for one player the game waits for.
func (g *Game) Auto(id string) error { return g.Do(id, g.Suggest(id)) }

// AutoClaim returns what a bot wants to tell the table about the last thing it saw, or nil.
func (g *Game) AutoClaim(id string) *Claim {
	me := g.Player(id)
	if !me.Alive || len(g.Notes[id]) == 0 {
		return nil
	}
	n := g.Notes[id][len(g.Notes[id])-1]
	for _, c := range g.Claims {
		if c.By == id && c.Round == n.Round && c.Kind == n.Kind {
			return nil
		}
	}
	r := g.Rounds[n.Round-1]
	c := &Claim{By: id, Kind: n.Kind, Target: n.Target, Side: n.Side, Dark: darkOf(n.Tiles)}
	if !me.Role.Evil() {
		return c
	}
	switch n.Kind {
	case "lurah":
		if r.Lakon == Gelap && darkOf(r.Given) == 2 {
			c.Dark = 3 // "there was nothing else"
		}
	case "carik":
		if r.Lakon == Gelap {
			c.Dark = 2
		}
	case "intip":
		if g.chance(0.5) {
			c.Dark = g.rng.IntN(4)
		}
	case "terawang":
		if n.Side == Gelap {
			c.Side = Terang
		} else if g.chance(0.55) {
			c.Side = Gelap
		}
	}
	return c
}
