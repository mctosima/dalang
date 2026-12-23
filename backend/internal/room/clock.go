package room

import (
	"fmt"
	"math/rand/v2"
	"slices"
	"time"

	"dalang/internal/game"
	"dalang/internal/store"
)

func (r *Room) step() string {
	g := r.Game
	if g == nil {
		return ""
	}
	return fmt.Sprint(r.Match, g.Phase, len(g.Rounds), g.Lurah, g.NoVeto)
}

// restage restarts the clocks when the game entered a new step.
func (r *Room) restage(now time.Time) {
	stage := r.step()
	if stage == r.stage {
		return
	}
	r.stage = stage
	r.deadline = time.Time{}
	r.due, r.told = map[string]time.Time{}, map[string]bool{}
	if r.Game == nil {
		return
	}
	if d := time.Duration(float64(phaseTime[r.Game.Phase]) * speeds[r.Speed]); d > 0 {
		r.deadline = now.Add(d)
	}
	lo, hi := 1500, 5000
	switch r.Game.Phase {
	case game.Nominate, game.Power:
		lo, hi = 3500, 7500
	case game.Discard, game.Enact: // choosing between lakon takes a moment, whatever they are
		lo, hi = 3500, 6500
	case game.Outcome:
		lo, hi = 6000, 10000
	}
	for _, p := range r.Game.Players {
		if p.Bot {
			r.due[p.ID] = now.Add(time.Duration(lo+rand.IntN(hi-lo)) * time.Millisecond)
		}
	}
	r.ponder(now)
}

// tick is called a few times a second. It reports false when the room should be removed.
func (r *Room) tick(now time.Time) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(r.conns) == 0 {
		limit := emptyLobby
		if r.running() {
			limit = emptyGame
		}
		if now.Sub(r.emptyFrom) > limit {
			r.closed = true
			code := r.Code
			r.m.write(func(s *store.Store) error { return s.DeleteRoom(r.m.ctx, code) })
			return false
		}
		return true // nobody is watching: the night waits
	}
	if r.Game == nil {
		r.sweepLobby(now)
		return true
	}
	if r.running() {
		r.runGame(now)
	}
	return true
}

func (r *Room) sweepLobby(now time.Time) {
	changed := false
	for id, since := range r.offline {
		if now.Sub(since) > lobbyGrace {
			r.unseat(id)
			changed = true
		}
	}
	if changed {
		r.save()
		r.broadcast()
	}
}

func (r *Room) runGame(now time.Time) {
	g := r.Game
	late := !r.deadline.IsZero() && now.After(r.deadline)
	r.botTalk(now)
	for _, id := range g.Pending() {
		due, bot := r.due[id]
		since, away := r.offline[id]
		if !late && !(bot && now.After(due)) && !(away && now.Sub(since) > offlineGrace) {
			continue
		}
		if err := r.automatic(id); err != nil {
			r.m.log.Error("auto", "room", r.Code, "phase", g.Phase, "err", err)
			return
		}
		moved := r.step() != r.stage
		r.after()
		if moved {
			return // the list belongs to the old step
		}
	}
}

// botTalk lets bots report what they saw: lakon while the last one is still on stage, a player's
// side at the start of the next round.
func (r *Room) botTalk(now time.Time) {
	if r.Game.Phase != game.Outcome && r.Game.Phase != game.Nominate {
		return
	}
	for i, p := range r.Game.Players {
		if !p.Bot || r.told[p.ID] || now.Before(r.due[p.ID].Add(-time.Duration(3000+i*300)*time.Millisecond)) {
			continue
		}
		r.told[p.ID] = true
		if c := r.Game.AutoClaim(p.ID); c != nil {
			if err := r.claim(*c); err == nil {
				r.save()
				r.broadcast()
			}
		}
	}
}

// Lobby is one public table on the front page.
type Lobby struct {
	Code    string `json:"code"`
	Host    string `json:"host"`
	Seats   int    `json:"seats"`
	Puppets []int  `json:"puppets"`
	Speed   string `json:"speed"`
}

func (r *Room) lobbyInfo() (Lobby, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed || !r.Public || r.Game != nil || len(r.conns) == 0 || len(r.Seats) >= game.MaxPlayers {
		return Lobby{}, false
	}
	l := Lobby{Code: r.Code, Seats: len(r.Seats), Speed: r.Speed}
	if h := r.seat(r.Host); h != nil {
		l.Host = h.Name
	}
	for _, s := range r.Seats {
		l.Puppets = append(l.Puppets, s.Puppet)
	}
	slices.Sort(l.Puppets)
	return l, true
}
