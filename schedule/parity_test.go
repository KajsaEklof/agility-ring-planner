package schedule

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

// The Go timing engine is a port of frontend/src/lib/timing.ts, and the two can
// silently drift apart the next time either is touched — which is exactly what
// happened before (pins dropped on decode, run times not rounded to whole
// minutes). Nothing in either language catches that on its own.
//
// TestWriteParityFixture emits rings covering the awkward cases together with
// Go's computed times, plus pairs of classes and whether they clash.
// frontend/scripts/check-timing-parity.ts feeds the same rings through
// recalculateRing and the same pairs through classesConflict, and asserts the
// results are identical.
//
//	go test ./schedule/ -run TestWriteParityFixture
//	cd frontend && npm run check:timing-parity

const parityFixturePath = "../testdata/timing_parity.json"

// clashCase is one pair of classes and whether they clash. The rule exists in
// both languages — the board detects clashes in the browser, the solver in Go —
// so the fixture is what keeps the two from drifting apart.
type clashCase struct {
	Name     string `json:"name"`
	A        *Class `json:"a"`
	B        *Class `json:"b"`
	Expected bool   `json:"expected"`
}

func classOf(number int, format ClassFormat, height Height, grades ...int) *Class {
	return &Class{Number: number, Format: format, Type: TypeJumping, Height: height, Grades: grades}
}

// clashCases is the clash rule written down as a table. Go must agree with it
// before the fixture is written, so the fixture never just records a bug.
func clashCases(t *testing.T) []clashCase {
	t.Helper()
	cases := []struct {
		name string
		a, b *Class
		want bool
	}{
		{"graded, same height, overlapping grades", classOf(1, FormatGraded, HeightLarge, 1, 2, 3), classOf(2, FormatGraded, HeightLarge, 3, 4), true},
		{"graded, same height, separate grades", classOf(1, FormatGraded, HeightLarge, 1, 2), classOf(2, FormatGraded, HeightLarge, 3, 4), false},
		{"graded, different heights", classOf(1, FormatGraded, HeightLarge, 1, 2), classOf(2, FormatGraded, HeightMedium, 1, 2), false},
		{"graded and combined, overlapping grades", classOf(1, FormatGraded, HeightLarge, 1, 2), classOf(2, FormatCombined, HeightLarge, 2, 3), true},
		{"combined and combined, overlapping grades", classOf(1, FormatCombined, HeightSmall, 6, 7), classOf(2, FormatCombined, HeightSmall, 5, 6, 7), true},
		{"anysize never clashes", classOf(1, FormatAnysize, HeightAnysize), classOf(2, FormatGraded, HeightLarge, 1, 2), false},
		{"anysize with anysize", classOf(1, FormatAnysize, HeightAnysize), classOf(2, FormatAnysize, HeightAnysize), false},
		{"ABC without grades never clashes", classOf(1, FormatABC, HeightLarge), classOf(2, FormatGraded, HeightLarge, 1, 2), false},
		{"ABC with overlapping grades never clashes", classOf(1, FormatABC, HeightLarge, 1, 2, 3), classOf(2, FormatCombined, HeightLarge, 1, 2), false},
		{"ABC with ABC", classOf(1, FormatABC, HeightMedium, 1, 2), classOf(2, FormatABC, HeightMedium, 1, 2), false},
		{"micro is a different height from small", classOf(1, FormatGraded, HeightMicro, 1, 2), classOf(2, FormatGraded, HeightSmall, 1, 2), false},
		{"micro is a different height from medium", classOf(1, FormatGraded, HeightMicro, 1, 2), classOf(2, FormatGraded, HeightMedium, 1, 2), false},
		{"micro with micro, overlapping grades", classOf(1, FormatGraded, HeightMicro, 1, 2), classOf(2, FormatCombined, HeightMicro, 2, 3), true},
		{"combined height is its own height", classOf(1, FormatGraded, Height("Int/Lge"), 1, 2), classOf(2, FormatGraded, HeightLarge, 1, 2), false},
	}
	out := make([]clashCase, 0, len(cases))
	for _, c := range cases {
		for _, pair := range [][2]*Class{{c.a, c.b}, {c.b, c.a}} {
			if got := pair[0].ConflictsWith(pair[1]); got != c.want {
				t.Errorf("%s: Go says clash=%v, want %v", c.name, got, c.want)
			}
		}
		out = append(out, clashCase{Name: c.name, A: c.a, B: c.b, Expected: c.want})
	}
	return out
}

type parityCase struct {
	Name     string       `json:"name"`
	Timing   TimingConfig `json:"timing"`
	Ring     *Ring        `json:"ring"`
	Expected []*ClassSlot `json:"expected"`
}

func cls(number int, name string, typ ClassType, grades []int, height Height, entries int) *Class {
	return &Class{
		Number: number, Name: name, Format: FormatGraded,
		Type: typ, Grades: grades, Height: height, Entries: entries,
	}
}

func ring(start string, classes ...*Class) *Ring {
	r := &Ring{Number: 1, Name: "Ring 1", StartTimeStr: start}
	for _, c := range classes {
		r.Slots = append(r.Slots, &ClassSlot{Class: c})
	}
	return r
}

func TestWriteParityFixture(t *testing.T) {
	noLunch := DefaultTiming()
	withLunch := DefaultTiming()
	withLunch.LunchBreakMins = 45

	// Odd entry counts matter: at 90 s/dog an odd-entry Agility class lands on a
	// half minute, which is where Go and the client used to diverge.
	sameCourse := []*Class{
		cls(1, "Lge Agility G1-3", TypeAgility, []int{1, 2, 3}, HeightLarge, 41),
		cls(2, "Int Agility G1-3", TypeAgility, []int{1, 2, 3}, HeightIntermediate, 7),
		cls(3, "Med Agility G1-3", TypeAgility, []int{1, 2, 3}, HeightMedium, 23),
	}
	mixed := []*Class{
		cls(10, "Lge Agility G1-3", TypeAgility, []int{1, 2, 3}, HeightLarge, 41),
		cls(11, "Sml Agility G1-3", TypeAgility, []int{1, 2, 3}, HeightSmall, 5),
		cls(12, "Lge Jumping G4-5", TypeJumping, []int{4, 5}, HeightLarge, 33),
		cls(13, "Med Jumping G4-5", TypeJumping, []int{4, 5}, HeightMedium, 19),
		cls(14, "Lge Agility G6-7", TypeAgility, []int{6, 7}, HeightLarge, 27),
	}

	long := func() []*Class {
		var out []*Class
		for i := range 8 {
			out = append(out, cls(20+i, "Lge Agility G1-3", TypeAgility, []int{1, 2, 3}, HeightLarge, 35+i))
		}
		return out
	}()

	cases := []parityCase{
		{Name: "same course, odd entries, no lunch", Timing: noLunch, Ring: ring("08:30", sameCourse...)},
		{Name: "course changes and height changes", Timing: noLunch, Ring: ring("08:30", mixed...)},
		{Name: "auto lunch placement", Timing: withLunch, Ring: ring("08:30", long...)},
	}

	// Manually placed lunch.
	manual := ring("08:30", long...)
	pos := 2
	manual.LunchBreakPosition = &pos
	cases = append(cases, parityCase{Name: "manual lunch position", Timing: withLunch, Ring: manual})

	// Lunch globally on but disabled for this ring.
	off := ring("08:30", long...)
	no := false
	off.LunchBreakEnabled = &no
	cases = append(cases, parityCase{Name: "lunch disabled on this ring", Timing: withLunch, Ring: off})

	// Lunch globally off but forced on for this ring — exercises the nil-vs-false
	// distinction that a plain bool would lose.
	forced := ring("08:30", long...)
	yes := true
	forced.LunchBreakEnabled = &yes
	cases = append(cases, parityCase{Name: "lunch forced on, global zero", Timing: noLunch, Ring: forced})

	// Pin later than the sequence would naturally reach: idle ring time.
	late := ring("08:30", mixed...)
	late.Slots[2].PinnedStart = "13:00"
	cases = append(cases, parityCase{Name: "pin creating idle time", Timing: noLunch, Ring: late})

	// Pin earlier than the previous class can finish: overrun, still honoured.
	early := ring("08:30", mixed...)
	early.Slots[3].PinnedStart = "09:00"
	cases = append(cases, parityCase{Name: "pin causing overrun", Timing: noLunch, Ring: early})

	// Pin on the very first class.
	first := ring("08:30", mixed...)
	first.Slots[0].PinnedStart = "09:15"
	cases = append(cases, parityCase{Name: "pin on first class", Timing: noLunch, Ring: first})

	// Late start running past midnight, with a pin that must read forward rather
	// than back into the small hours.
	night := ring("22:00", mixed...)
	night.Slots[3].PinnedStart = "01:30"
	cases = append(cases, parityCase{Name: "past midnight with wrapped pin", Timing: noLunch, Ring: night})

	// Pin combined with a lunch break.
	pinLunch := ring("08:30", long...)
	pinLunch.Slots[5].PinnedStart = "14:00"
	cases = append(cases, parityCase{Name: "pin plus auto lunch", Timing: withLunch, Ring: pinLunch})

	// Shared walks. Each case starts from fresh classes, because share() marks
	// the slots of the ring it is given.
	walkers := func() *Ring {
		return ring("08:30",
			cls(30, "Lge Agility G1-3", TypeAgility, []int{1, 2, 3}, HeightLarge, 151),
			cls(31, "Sml Agility G1-3", TypeAgility, []int{1, 2, 3}, HeightSmall, 9),
			cls(32, "Med Agility G1-3", TypeAgility, []int{1, 2, 3}, HeightMedium, 13),
			cls(33, "Int Agility G1-3", TypeAgility, []int{1, 2, 3}, HeightIntermediate, 17),
			cls(34, "Lge Jumping G4-5", TypeJumping, []int{4, 5}, HeightLarge, 11),
			cls(35, "Med Jumping G4-5", TypeJumping, []int{4, 5}, HeightMedium, 7),
		)
	}
	cases = append(cases,
		parityCase{Name: "shared walks of three and two", Timing: noLunch, Ring: share(walkers(), 2, 3, 5)},
		parityCase{Name: "shared walk flags that break the rule", Timing: noLunch, Ring: share(walkers(), 0, 1, 2, 3, 4, 5)},
		parityCase{Name: "auto lunch goes round a shared walk", Timing: withLunch, Ring: share(walkers(), 2, 3)},
	)

	inside := share(walkers(), 2, 3)
	insidePos := 2
	inside.LunchBreakPosition = &insidePos
	cases = append(cases, parityCase{Name: "manual lunch inside a shared walk", Timing: withLunch, Ring: inside})

	pinnedWalk := share(walkers(), 2, 3)
	pinnedWalk.Slots[2].PinnedStart = "13:30"
	cases = append(cases, parityCase{Name: "pin inside a shared walk", Timing: noLunch, Ring: pinnedWalk})

	// The only boundary between 11:00 and 13:00 is inside the walk.
	onlyInside := share(walkers(), 2)
	onlyInside.Slots[0].Class.Entries = 60
	onlyInside.Slots[1].PinnedStart = "12:40"
	cases = append(cases, parityCase{Name: "lunch window only inside a shared walk", Timing: withLunch, Ring: onlyInside})

	for i := range cases {
		cases[i].Expected = RecalculateRing(cases[i].Ring, cases[i].Timing)
	}

	clashes := clashCases(t)
	if t.Failed() {
		t.FailNow()
	}

	data, err := json.MarshalIndent(map[string]any{"cases": cases, "clashes": clashes}, "", "  ")
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	// testdata/ is gitignored, so a fresh clone does not have it. MkdirAll
	// creates the folder (and any missing parents) and does nothing if it
	// already exists. 0o755 is the Unix permission: owner can read, write and
	// enter it; everyone else can read and enter it.
	if err := os.MkdirAll(filepath.Dir(parityFixturePath), 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.WriteFile(parityFixturePath, append(data, '\n'), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	t.Logf("wrote %d timing cases and %d clash cases to %s", len(cases), len(clashes), parityFixturePath)
}
