package game

import (
	"encoding/json"
	"errors"
	"fmt"
	"math/rand/v2"
	"slices"
	"strings"
	"testing"
)

func table(t testing.TB, n int, seed uint64) *Game {
	t.Helper()
	var ps []*Player
	for i := range n {
		ps = append(ps, &Player{ID: fmt.Sprint("p", i), Name: fmt.Sprint("N", i), Skill: Medium})
	}
	g, err := New(ps, rand.New(rand.NewPCG(seed, 7)))
	if err != nil {
		t.Fatal(err)
	}
	return g
}

// begin gives fixed roles: p0 is Sang Dalang, the next ones are Bayang; p0 is also the first Lurah.
func begin(t testing.TB, n int) *Game {
	g := table(t, n, 1)
	for i, p := range g.Players {
		p.Role = Abdi
		if i < EvilCount(n) {
			p.Role = Bayang
		}
	}
	g.Players[0].Role = Dalang
	g.Turn, g.Lurah = 0, "p0"
	must(t, g.Advance())
	return g
}

func must(t testing.TB, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func refuse(t testing.TB, got, want error) {
	t.Helper()
	if !errors.Is(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}

func voteAll(t testing.TB, g *Game, yes bool) {
	t.Helper()
	for _, p := range g.Living() {
		must(t, g.Vote(p.ID, yes))
	}
}

// govern elects lurah+carik and stages the wanted lakon.
func govern(t testing.TB, g *Game, carik string, l Side) {
	t.Helper()
	other := map[Side]Side{Terang: Gelap, Gelap: Terang}[l]
	must(t, g.Pick(g.Lurah, carik))
	g.Deck = append(g.Deck, other, l, other) // the top three, whatever the pile holds
	voteAll(t, g, true)
	if g.Phase == Over {
		return
	}
	r := g.Round()
	must(t, g.Remove(r.Lurah, other))
	must(t, g.Stage(r.Carik, l))
}

func talk(t testing.TB, g *Game) {
	t.Helper()
	for _, p := range g.Living() {
		must(t, g.Continue(p.ID))
	}
}

func TestSetup(t *testing.T) {
	evil := map[int]int{5: 1, 6: 1, 7: 2, 8: 2, 9: 3, 10: 3} // ordinary shadows, from the rulebook
	for n := 5; n <= 10; n++ {
		g := table(t, n, uint64(n))
		count := map[Role]int{}
		for _, p := range g.Players {
			count[p.Role]++
		}
		if count[Dalang] != 1 || count[Bayang] != evil[n] || count[Abdi] != n-1-evil[n] {
			t.Errorf("%d players: %v", n, count)
		}
		if len(g.Deck) != 17 || darkOf(g.Deck) != 11 {
			t.Errorf("pile: %d lakon, %d dark", len(g.Deck), darkOf(g.Deck))
		}
	}
	for _, n := range []int{4, 11} {
		if _, err := New(make([]*Player, n), nil); !errors.Is(err, ErrPlayers) {
			t.Errorf("%d players: %v", n, err)
		}
	}
	for n, want := range map[int][5]PowerKind{
		5: {"", "", Peek, Extinguish, Extinguish}, 6: {"", "", Peek, Extinguish, Extinguish},
		7: {"", Look, Appoint, Extinguish, Extinguish}, 8: {"", Look, Appoint, Extinguish, Extinguish},
		9: {Look, Look, Appoint, Extinguish, Extinguish}, 10: {Look, Look, Appoint, Extinguish, Extinguish},
	} {
		for i, w := range want {
			if got := PowerAt(n, i+1); got != w {
				t.Errorf("power %d with %d players: %q, want %q", i+1, n, got, w)
			}
		}
	}
}

func TestTermLimits(t *testing.T) {
	g := begin(t, 7)
	refuse(t, g.Pick("p1", "p2"), ErrTurn)
	refuse(t, g.Pick("p0", "p0"), ErrTarget)
	govern(t, g, "p3", Terang)
	talk(t, g)
	if g.Lurah != "p1" || slices.Contains(g.Eligible(), "p0") || slices.Contains(g.Eligible(), "p3") || len(g.Eligible()) != 4 {
		t.Fatalf("lurah %s, eligible %v", g.Lurah, g.Eligible())
	}
	refuse(t, g.Pick("p1", "p3"), ErrTarget)
	// limits follow the last elected pair, not the last nominated one
	must(t, g.Pick("p1", "p4"))
	voteAll(t, g, false)
	if g.Lurah != "p2" || slices.Contains(g.Eligible(), "p0") || !slices.Contains(g.Eligible(), "p4") || g.Rejects != 1 {
		t.Fatalf("lurah %s, eligible %v, rejects %d", g.Lurah, g.Eligible(), g.Rejects)
	}
	// with five living players only the last Carik is barred
	g.Players[5].Alive, g.Players[6].Alive = false, false
	if e := g.Eligible(); !slices.Contains(e, "p0") || slices.Contains(e, "p3") {
		t.Fatalf("five living: %v", e)
	}
}

func TestTieRejectsAndGoroGoro(t *testing.T) {
	g := begin(t, 6)
	govern(t, g, "p2", Terang)
	talk(t, g)
	for i := range 3 {
		must(t, g.Pick(g.Lurah, g.Eligible()[0]))
		if i == 2 {
			g.Deck = append(g.Deck, Gelap)
		}
		for k, p := range g.Living() {
			must(t, g.Vote(p.ID, k%2 == 0)) // three to three
		}
	}
	r := g.Round()
	if !r.Chaos || r.Lakon != Gelap || r.Power != NoPower || g.Dark != 1 || g.Rejects != 0 || g.Phase != Outcome {
		t.Fatalf("%+v dark=%d rejects=%d phase=%s", r, g.Dark, g.Rejects, g.Phase)
	}
	talk(t, g)
	if len(g.Eligible()) != 5 {
		t.Errorf("term limits must be forgotten: %v", g.Eligible())
	}
}

func TestChaosGivesNoPower(t *testing.T) {
	g := begin(t, 7)
	g.Dark = 1 // the second dark lakon would give a power
	for i := range 3 {
		must(t, g.Pick(g.Lurah, g.Eligible()[0]))
		if i == 2 {
			g.Deck = append(g.Deck, Gelap)
		}
		voteAll(t, g, false)
	}
	talk(t, g)
	if g.Phase != Nominate || g.Dark != 2 {
		t.Fatalf("phase %s dark %d", g.Phase, g.Dark)
	}
}

func TestSession(t *testing.T) {
	g := begin(t, 5)
	must(t, g.Pick("p0", "p3"))
	g.Deck = append(g.Deck, Gelap, Terang, Gelap)
	voteAll(t, g, true)
	refuse(t, g.Remove("p3", Gelap), ErrTurn)
	refuse(t, g.Stage("p3", Gelap), ErrPhase)
	if g.ViewFor("p0").You.Hand == nil || g.ViewFor("p3").You.Hand != nil || g.ViewFor("p1").You.Hand != nil {
		t.Fatal("only the Lurah may see the three lakon")
	}
	must(t, g.Remove("p0", Gelap))
	if h := g.ViewFor("p3").You.Hand; len(h) != 2 || g.ViewFor("p0").You.Hand != nil {
		t.Fatalf("carik's hand %v", h)
	}
	refuse(t, g.AskVeto("p3"), ErrVeto)
	refuse(t, g.Stage("p0", Gelap), ErrTurn)
	must(t, g.Stage("p3", Terang))
	refuse(t, g.Stage("p3", Gelap), ErrPhase)
	if g.Bright != 1 || g.Phase != Outcome {
		t.Fatalf("bright %d phase %s", g.Bright, g.Phase)
	}
}

func TestDalangAsCarik(t *testing.T) {
	g := begin(t, 5)
	g.Dark, g.Turn, g.Lurah = 2, 1, "p1"
	must(t, g.Pick("p1", "p0"))
	voteAll(t, g, true)
	if g.Phase != Discard {
		t.Fatal("below three dark lakon nothing happens")
	}
	g = begin(t, 5)
	g.Dark, g.Turn, g.Lurah = 3, 1, "p1"
	must(t, g.Pick("p1", "p0"))
	voteAll(t, g, true)
	if g.Winner != Gelap || g.Reason != "dalang-carik" {
		t.Fatalf("%s %s", g.Winner, g.Reason)
	}
	g = begin(t, 5)
	g.Dark = 3 // Sang Dalang as Lurah is allowed, and an ordinary Carik is publicly cleared
	g.Rounds = append(g.Rounds, &Round{Lakon: Gelap}, &Round{Lakon: Gelap}, &Round{Lakon: Gelap})
	must(t, g.Pick("p0", "p1"))
	voteAll(t, g, true)
	if g.Phase != Discard || !slices.Equal(g.Cleared(), []string{"p1"}) {
		t.Fatalf("%s %v", g.Phase, g.Cleared())
	}
}

func TestTracksWin(t *testing.T) {
	g := begin(t, 5)
	g.Bright = 4
	govern(t, g, "p2", Terang)
	if g.Winner != Terang || g.Reason != "lima-terang" {
		t.Fatal(g.Winner, g.Reason)
	}
	g = begin(t, 5)
	g.Dark = 5
	govern(t, g, "p2", Gelap)
	if g.Winner != Gelap || g.Reason != "enam-gelap" {
		t.Fatal(g.Winner, g.Reason)
	}
}

func TestPowers(t *testing.T) {
	// peek
	g := begin(t, 5)
	g.Dark = 2
	govern(t, g, "p2", Gelap)
	talk(t, g)
	want := g.top(3)
	if !slices.Equal(g.ViewFor("p0").You.Hand, want) || g.ViewFor("p1").You.Hand != nil {
		t.Fatal("peek shows the wrong lakon or shows them to the wrong player")
	}
	must(t, g.Use("p0", ""))
	if !slices.Equal(g.top(3), want) || g.Phase != Nominate || g.Lurah != "p1" {
		t.Fatal("peek must not change the pile")
	}
	// look: Sang Dalang shows the side, never the role, and nobody is seen twice
	g = begin(t, 7)
	g.Dark, g.Turn, g.Lurah = 1, 3, "p3"
	govern(t, g, "p4", Gelap)
	talk(t, g)
	refuse(t, g.Use("p4", "p0"), ErrTurn)
	refuse(t, g.Use("p3", "p3"), ErrTarget)
	must(t, g.Use("p3", "p0"))
	if n := g.Notes["p3"][1]; n.Side != Gelap || n.Target != "p0" {
		t.Fatalf("%+v", n)
	}
	if v := g.ViewFor("p3"); v.Players[0].Role != "" {
		t.Fatal("the role leaked")
	}
	// special election: p6 is appointed, then the turn goes back to the left of the one who appointed
	govern(t, g, "p5", Gelap) // third dark lakon by Lurah p4
	talk(t, g)
	must(t, g.Use("p4", "p6"))
	if g.Lurah != "p6" {
		t.Fatal(g.Lurah)
	}
	must(t, g.Pick("p6", "p1"))
	if !g.Round().Special {
		t.Error("special election not marked")
	}
	voteAll(t, g, false)
	if g.Lurah != "p5" {
		t.Fatalf("after the special election: %s", g.Lurah)
	}
	// extinguish
	g = begin(t, 5)
	g.Dark = 3
	govern(t, g, "p2", Gelap)
	talk(t, g)
	must(t, g.Use("p0", "p3"))
	if g.Player("p3").Alive || g.Phase != Nominate || g.ViewFor("p1").Players[3].Role != "" {
		t.Fatal("extinguishing must not end the game or show the role")
	}
	refuse(t, g.Vote("p3", true), ErrDead)
	g = begin(t, 5)
	g.Dark, g.Turn, g.Lurah = 3, 2, "p2"
	govern(t, g, "p3", Gelap)
	talk(t, g)
	must(t, g.Use("p2", "p0"))
	if g.Winner != Terang || g.Reason != "dalang-padam" {
		t.Fatal(g.Winner, g.Reason)
	}
}

func TestVeto(t *testing.T) {
	start := func() *Game {
		g := begin(t, 6)
		g.Dark = 5
		must(t, g.Pick("p0", "p2"))
		g.Deck = append(g.Deck, Gelap, Gelap, Gelap)
		voteAll(t, g, true)
		must(t, g.Remove("p0", Gelap))
		must(t, g.AskVeto("p2"))
		return g
	}
	g := start()
	refuse(t, g.AnswerVeto("p2", true), ErrTurn)
	must(t, g.AnswerVeto("p0", false))
	refuse(t, g.AskVeto("p2"), ErrVeto)
	must(t, g.Stage("p2", Gelap))
	if g.Winner != Gelap {
		t.Fatal("a refused veto forces a lakon")
	}
	g = start()
	must(t, g.AnswerVeto("p0", true))
	if g.Rejects != 1 || g.Phase != Nominate || g.Lurah != "p1" || g.Dark != 5 || !g.Round().Vetoed {
		t.Fatalf("rejects %d phase %s lurah %s", g.Rejects, g.Phase, g.Lurah)
	}
	g = start()
	g.Rejects = 2
	g.Deck[len(g.Deck)-1] = Terang
	must(t, g.AnswerVeto("p0", true))
	if !g.Round().Chaos || g.Bright != 1 {
		t.Fatal("a veto is the third failure: goro-goro")
	}
}

func TestPileRefills(t *testing.T) {
	g := begin(t, 5)
	g.Discard = append(g.Discard, g.Deck[:12]...)
	g.Deck = g.Deck[12:]
	must(t, g.Pick("p0", "p2"))
	voteAll(t, g, true)
	must(t, g.Remove("p0", g.Hand[0]))
	must(t, g.Stage("p2", g.Hand[0]))
	if len(g.Deck) != 16 || len(g.Discard) != 0 {
		t.Fatalf("pile %d, discard %d", len(g.Deck), len(g.Discard))
	}
}

func TestClaims(t *testing.T) {
	g := begin(t, 7)
	if g.Say(Claim{By: "p0", Kind: "lurah", Dark: 3}) == nil {
		t.Fatal("nobody can claim lakon they never held")
	}
	govern(t, g, "p2", Terang)
	must(t, g.Say(Claim{By: "p0", Kind: "lurah", Dark: 3}))
	must(t, g.Say(Claim{By: "p2", Kind: "carik", Dark: 0}))
	refuse(t, g.Say(Claim{By: "p2", Kind: "carik", Dark: 3}), ErrTarget)
	refuse(t, g.Say(Claim{By: "p1", Kind: "curiga", Target: "p1"}), ErrTarget)
	must(t, g.Say(Claim{By: "p1", Kind: "curiga", Target: "p2"}))
}

// Plays whole games and checks after every step that no view contains a secret of somebody else.
func TestViewsKeepSecrets(t *testing.T) {
	for seed := range uint64(60) {
		n := 5 + int(seed%6)
		g := table(t, n, seed)
		for step := 0; g.Phase != Over; step++ {
			if step > 2000 {
				t.Fatal("the game does not end")
			}
			for _, p := range g.Players {
				v := g.ViewFor(p.ID)
				raw, _ := json.Marshal(v)
				if strings.Contains(string(raw), `"drawn":[`) || strings.Contains(string(raw), `"looked"`) || strings.Contains(string(raw), `"skill"`) {
					t.Fatalf("secret in the view: %s", raw)
				}
				for i, q := range v.Players {
					seen := q.Role != ""
					real := g.Players[i].Role
					allowed := q.ID == p.ID || real.Evil() && (p.Role == Bayang || p.Role == Dalang && n <= 6)
					if seen != allowed {
						t.Fatalf("%s sees role of %s: %v, allowed %v", p.Role, real, seen, allowed)
					}
				}
				if r := g.Round(); r != nil && !r.Voted && v.Rounds[len(v.Rounds)-1].Votes != nil {
					t.Fatal("open vote leaked")
				}
				if len(v.You.Hand) > 0 && !slices.Contains(g.Pending(), p.ID) && g.Phase != Veto {
					t.Fatal("lakon shown to a player who is not choosing")
				}
			}
			must(t, g.Auto(g.Pending()[0]))
		}
	}
}

func TestSnapshot(t *testing.T) {
	g := table(t, 8, 3)
	for range 40 {
		if g.Phase == Over {
			break
		}
		must(t, g.Auto(g.Pending()[0]))
		raw, err := json.Marshal(g)
		must(t, err)
		h := &Game{}
		must(t, json.Unmarshal(raw, h))
		h.Restore()
		again, _ := json.Marshal(h)
		if string(raw) != string(again) {
			t.Fatal("snapshot changes when saved again")
		}
		h.rng = g.rng
		g = h
	}
}
