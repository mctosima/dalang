package game

import (
	"runtime"
	"sync"
	"testing"
)

type tally struct {
	games, bright, rounds int
	reasons               map[string]int
}

func simulate(t *testing.T, players, games int, good, evil Skill) tally {
	out := tally{games: games, reasons: map[string]int{}}
	var mu sync.Mutex
	var wg sync.WaitGroup
	workers := runtime.NumCPU()
	for w := range workers {
		wg.Go(func() {
			for i := w; i < games; i += workers {
				g := table(t, players, uint64(i)*31+uint64(players))
				for _, p := range g.Players {
					p.Skill = good
					if p.Role.Evil() {
						p.Skill = evil
					}
				}
				for g.Phase != Over {
					if g.Phase == Outcome && len(g.Ready) == 0 {
						for _, p := range g.Living() {
							if c := g.AutoClaim(p.ID); c != nil {
								if err := g.Say(*c); err != nil {
									t.Errorf("claim %+v: %v", c, err)
								}
							}
						}
					}
					if err := g.Auto(g.Pending()[0]); err != nil {
						t.Errorf("%s: %v", g.Phase, err)
						return
					}
				}
				mu.Lock()
				out.rounds += len(g.Rounds)
				out.reasons[g.Reason]++
				if g.Winner == Terang {
					out.bright++
				}
				mu.Unlock()
			}
		})
	}
	wg.Wait()
	return out
}

func games(n int) int {
	if testing.Short() {
		return n / 5
	}
	return n
}

// The rules are fixed, so this checks the bots: both sides must have a real chance.
func TestBotsGiveBothSidesAChance(t *testing.T) {
	for n := MinPlayers; n <= MaxPlayers; n++ {
		r := simulate(t, n, games(300), Medium, Medium)
		rate := 100 * r.bright / r.games
		t.Logf("%2d players: light wins %d%%, %.1f rounds, %v", n, rate, float64(r.rounds)/float64(r.games), r.reasons)
		if rate < 25 || rate > 75 {
			t.Errorf("%d players: light wins %d%%", n, rate)
		}
	}
}

func TestSkillMatters(t *testing.T) {
	for _, n := range []int{5, 7} {
		strong := simulate(t, n, games(300), Hard, Medium)
		weak := simulate(t, n, games(300), Easy, Medium)
		t.Logf("%d players: light wins %d of %d with hard bots, %d with easy ones", n, strong.bright, strong.games, weak.bright)
		if strong.bright <= weak.bright {
			t.Errorf("%d players: hard %d, easy %d", n, strong.bright, weak.bright)
		}
	}
}
