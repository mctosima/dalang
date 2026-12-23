package game

import (
	"maps"
	"slices"
)

// View is everything one player may know. The server never sends anything else, so a curious
// player who opens the browser's developer tools learns nothing new.
type View struct {
	Phase      Phase        `json:"phase"`
	Lurah      string       `json:"lurah"`
	Rejects    int          `json:"rejects"`
	MaxRejects int          `json:"maxRejects"`
	Bright     int          `json:"bright"`
	Dark       int          `json:"dark"`
	BrightWin  int          `json:"brightWin"`
	DarkWin    int          `json:"darkWin"`
	Danger     bool         `json:"danger"` // electing Sang Dalang as Carik now ends the game
	Evil       int          `json:"evil"`
	Powers     []PowerKind  `json:"powers"` // by dark lakon, from the first
	Deck       int          `json:"deck"`   // lakon left on the pile
	Players    []PlayerView `json:"players"`
	You        *You         `json:"you"`
	Rounds     []Round      `json:"rounds"`
	Pending    []string     `json:"pending"`
	Choices    []string     `json:"choices"` // whom the acting player may choose now
	Barred     []string     `json:"barred"`  // living players who may not be Carik this time
	Cleared    []string     `json:"cleared"` // publicly known not to be Sang Dalang
	Claims     []Claim      `json:"claims"`
	Winner     Side         `json:"winner,omitempty"`
	Reason     string       `json:"reason,omitempty"`
}

type PlayerView struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Puppet int    `json:"puppet"`
	Bot    bool   `json:"bot"`
	Alive  bool   `json:"alive"`
	Role   Role   `json:"role,omitempty"`
}

type You struct {
	ID      string `json:"id"`
	Role    Role   `json:"role"`
	Alive   bool   `json:"alive"`
	Hand    []Side `json:"hand,omitempty"` // lakon you must choose from now
	Vote    *bool  `json:"vote,omitempty"`
	CanVeto bool   `json:"canVeto"`
	Notes   []Note `json:"notes"`
}

// knows reports whether viewer may see target's role.
func (g *Game) knows(viewer, target *Player) bool {
	switch {
	case g.Phase == Over || viewer == target:
		return true
	case viewer == nil || !target.Role.Evil():
		return false
	}
	return viewer.Role == Bayang || viewer.Role == Dalang && DalangKnows(len(g.Players))
}

// Cleared lists players everybody knows not to be Sang Dalang: elected Carik in the danger zone,
// or extinguished without ending the game.
func (g *Game) Cleared() []string {
	var out []string
	dark := 0
	for _, r := range g.Rounds {
		if r.Passed && dark >= DangerFrom && !slices.Contains(out, r.Carik) && g.Reason != "dalang-carik" {
			out = append(out, r.Carik)
		}
		if r.Lakon == Gelap {
			dark++
		}
	}
	for _, p := range g.Players {
		if !p.Alive && g.Reason != "dalang-padam" && !slices.Contains(out, p.ID) {
			out = append(out, p.ID)
		}
	}
	return out
}

// ViewFor builds the view of one player.
func (g *Game) ViewFor(id string) View {
	me := g.Player(id)
	n := len(g.Players)
	over := g.Phase == Over
	v := View{Phase: g.Phase, Lurah: g.Lurah, Rejects: g.Rejects, MaxRejects: MaxRejects, Bright: g.Bright, Dark: g.Dark,
		BrightWin: BrightWin, DarkWin: DarkWin, Danger: g.Dark >= DangerFrom, Evil: EvilCount(n), Deck: len(g.Deck),
		Pending: g.Pending(), Claims: slices.Clone(g.Claims), Winner: g.Winner, Reason: g.Reason, Cleared: g.Cleared()}
	for i := 1; i < DarkWin; i++ {
		v.Powers = append(v.Powers, PowerAt(n, i))
	}
	for _, p := range g.Players {
		pv := PlayerView{ID: p.ID, Name: p.Name, Puppet: p.Puppet, Bot: p.Bot, Alive: p.Alive}
		if g.knows(me, p) {
			pv.Role = p.Role
		}
		v.Players = append(v.Players, pv)
	}
	for _, r := range g.Rounds {
		q := *r
		q.Votes = maps.Clone(r.Votes)
		if !r.Voted {
			q.Votes = nil // still secret; Pending tells who has voted
		}
		if !over {
			q.Drawn, q.Given = nil, nil
		}
		v.Rounds = append(v.Rounds, q)
	}
	if g.Phase == Nominate {
		ok := g.Eligible()
		for _, p := range g.Living() {
			if p.ID != g.Lurah && !slices.Contains(ok, p.ID) {
				v.Barred = append(v.Barred, p.ID)
			}
		}
		if id == g.Lurah {
			v.Choices = ok
		}
	}
	if me == nil {
		return v
	}
	v.You = &You{ID: me.ID, Role: me.Role, Alive: me.Alive, Notes: g.Notes[me.ID]}
	if r := g.Round(); r != nil {
		switch {
		case g.Phase == Voting:
			if yes, ok := r.Votes[id]; ok {
				v.You.Vote = &yes
			}
		case g.Phase == Discard && id == r.Lurah, g.Phase == Enact && id == r.Carik, g.Phase == Veto && (id == r.Lurah || id == r.Carik):
			v.You.Hand = slices.Clone(g.Hand)
			v.You.CanVeto = g.CanVeto() && id == r.Carik
		case g.Phase == Power && id == r.Lurah:
			v.Choices = g.targets()
			if r.Power == Peek {
				v.You.Hand = g.top(3)
			}
		}
	}
	return v
}
