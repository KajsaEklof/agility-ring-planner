package schedule

import (
	"encoding/json"
	"testing"
)

// These tests cover shared walks (walks.go): two or three small classes that
// walk the course together and then run with no gap between them.

// share marks the slot at each given index as walking with the slot before it.
// Example: share(ring, 1, 2) makes the ring's first three classes one walk.
// `at ...int` is a variadic parameter: the caller passes any number of ints and
// the function receives them as a slice.
func share(r *Ring, at ...int) *Ring {
	for _, i := range at {
		r.Slots[i].WalksWithPrevious = true
	}
	return r
}

// links reads back which slots share the walk of the slot before them, e.g.
// [false true false].
func links(slots []*ClassSlot) []bool {
	out := make([]bool, len(slots))
	for i, s := range slots {
		out[i] = s.WalksWithPrevious
	}
	return out
}

// sameBools reports whether two lists of bools are identical.
func sameBools(a, b []bool) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

// TestCanShareWalk writes the rule down as a table, with the cases just inside
// and just outside each limit.
func TestCanShareWalk(t *testing.T) {
	small := func(entries int) *Class { return boardClass(1, HeightSmall, TypeAgility, entries) }
	large := func(entries int) *Class { return boardClass(2, HeightLarge, TypeAgility, entries) }
	jumping := boardClass(3, HeightLarge, TypeJumping, 5)
	combined := boardClass(4, HeightLarge, TypeAgility, 5)
	combined.Format = FormatCombined
	otherGrades := boardClass(5, HeightLarge, TypeAgility, 5)
	otherGrades.Grades = []int{3, 4}
	anysize := &Class{Number: 6, Format: FormatAnysize, Type: TypeAgility, Height: HeightAnysize, Entries: 5}

	cases := []struct {
		name    string
		classes []*Class
		want    bool
	}{
		{"39 entries is allowed", []*Class{small(12), large(27)}, true},
		{"40 entries is not", []*Class{small(13), large(27)}, false},
		{"three classes are allowed", []*Class{small(5), large(5), small(5)}, true},
		{"four classes are not", []*Class{small(5), large(5), small(5), large(5)}, false},
		{"heights need not be next to each other in size", []*Class{small(5), large(5)}, true},
		{"Graded and Combined share a course", []*Class{large(5), combined}, true},
		{"a different type is a different course", []*Class{large(5), jumping}, false},
		{"different grades are a different course", []*Class{large(5), otherGrades}, false},
		{"Anysize never shares", []*Class{anysize, anysize}, false},
	}
	for _, c := range cases {
		if got := canShareWalk(c.classes); got != c.want {
			t.Errorf("%s: got %v, want %v", c.name, got, c.want)
		}
	}
}

// TestSharedWalkHasNoGap checks the times: the second class starts the minute
// the first ends, and the class after the walk gets its normal gap.
func TestSharedWalkHasNoGap(t *testing.T) {
	r := share(boardRing(1,
		boardClass(1, HeightSmall, TypeAgility, 10),  // 08:30 to 08:45
		boardClass(2, HeightMedium, TypeAgility, 20), // straight on: 08:45 to 09:15
		boardClass(3, HeightLarge, TypeAgility, 30),  // 5-minute walk: from 09:20
	), 1)
	got := RecalculateRing(r, DefaultTiming())
	for i, want := range []string{"08:30", "08:45", "09:20"} {
		if got[i].StartStr() != want {
			t.Errorf("class %d starts %s, want %s", i+1, got[i].StartStr(), want)
		}
	}
	if got[1].GapMins != 0 || got[2].GapMins != 5 {
		t.Errorf("gaps = %d and %d, want 0 and 5", got[1].GapMins, got[2].GapMins)
	}
}

// TestSharedWalkIgnoresFlagsThatBreakTheRule checks that a bad flag, e.g. from
// an altered saved plan, never removes a gap.
func TestSharedWalkIgnoresFlagsThatBreakTheRule(t *testing.T) {
	r := share(boardRing(1,
		boardClass(1, HeightSmall, TypeAgility, 10),
		boardClass(2, HeightMedium, TypeAgility, 10),
		boardClass(3, HeightLarge, TypeAgility, 30),  // 50 with the two before it
		boardClass(4, HeightMedium, TypeJumping, 10), // another course
	), 0, 1, 2, 3) // the first class has nothing before it to walk with
	want := []bool{false, true, false, false}
	if got := links(RecalculateRing(r, DefaultTiming())); !sameBools(got, want) {
		t.Errorf("links = %v, want %v", got, want)
	}
}

// TestLunchAndSharedWalks checks that the automatic break goes round a shared
// walk, and that a break placed inside one by hand ends the walk there.
func TestLunchAndSharedWalks(t *testing.T) {
	tc := DefaultTiming()
	tc.LunchBreakMins = 30

	// Class 1 runs 08:30 to 12:15, class 2 until 12:35 and class 3 until 13:18.
	// Lunch goes to the boundary closest to 13:00 without passing it, so with no
	// shared walk it follows class 2.
	classes := func() *Ring {
		return boardRing(1,
			boardClass(1, HeightLarge, TypeAgility, 150),
			boardClass(2, HeightSmall, TypeAgility, 10),
			boardClass(3, HeightMedium, TypeAgility, 25),
			boardClass(4, HeightIntermediate, TypeAgility, 40),
		)
	}
	// lunchAfter returns the class number the break follows, or 0 for none.
	lunchAfter := func(slots []*ClassSlot) int {
		for _, s := range slots {
			if s.LunchBreakAfter {
				return s.Class.Number
			}
		}
		return 0
	}

	if got := lunchAfter(RecalculateRing(classes(), tc)); got != 2 {
		t.Fatalf("without a shared walk lunch follows class %d, want 2", got)
	}
	auto := RecalculateRing(share(classes(), 2), tc)
	if got := lunchAfter(auto); got != 1 {
		t.Errorf("with classes 2 and 3 walking together lunch follows class %d, want 1", got)
	}
	if !auto[2].WalksWithPrevious {
		t.Error("automatic lunch ended the shared walk")
	}

	manual := share(classes(), 2)
	pos := 1
	manual.LunchBreakPosition = &pos
	placed := RecalculateRing(manual, tc)
	if got := lunchAfter(placed); got != 2 {
		t.Errorf("lunch placed after class 2 follows class %d", got)
	}
	if placed[2].WalksWithPrevious {
		t.Error("classes either side of lunch still share a walk")
	}
}

// TestLunchIsKeptWhenOnlyASharedWalkIsInTheWindow checks the fallback in
// lunchPosition: a ring never loses its break because of a shared walk.
func TestLunchIsKeptWhenOnlyASharedWalkIsInTheWindow(t *testing.T) {
	tc := DefaultTiming()
	tc.LunchBreakMins = 30
	r := share(boardRing(1,
		boardClass(1, HeightLarge, TypeAgility, 60),  // ends 10:00
		boardClass(2, HeightSmall, TypeAgility, 14),  // pinned: 12:30 to 12:51
		boardClass(3, HeightMedium, TypeAgility, 20), // ends 13:21
		boardClass(4, HeightLarge, TypeAgility, 40),
	), 2)
	r.Slots[1].PinnedStart = "12:30"
	got := RecalculateRing(r, tc)
	if !got[2].LunchBreakAfter {
		t.Errorf("lunch should follow class 3, the nearest boundary outside the walk; flags: %v %v %v",
			got[0].LunchBreakAfter, got[1].LunchBreakAfter, got[2].LunchBreakAfter)
	}
}

// TestSlotJSONKeepsSharedWalk checks the flag survives the trip to the browser
// and back. A field missing from slotWire would be dropped without any error.
func TestSlotJSONKeepsSharedWalk(t *testing.T) {
	in := &ClassSlot{Class: boardClass(1, HeightSmall, TypeAgility, 10), WalksWithPrevious: true}
	data, err := json.Marshal(in)
	if err != nil {
		t.Fatal(err)
	}
	var out ClassSlot
	if err := json.Unmarshal(data, &out); err != nil {
		t.Fatal(err)
	}
	if !out.WalksWithPrevious {
		t.Errorf("WalksWithPrevious was lost; JSON was %s", data)
	}
}

// walkPairs lists the class numbers either side of every link in a ring, with
// the smaller number first, e.g. {{1 2}: true}. Two orders of a ring hold the
// same shared walks when their pairs are the same, whichever way round they run.
// `[2]int` is an array of exactly two ints, which Go can use as a map key.
func walkPairs(slots []*ClassSlot) map[[2]int]bool {
	pairs := make(map[[2]int]bool)
	for i, s := range slots {
		if s.WalksWithPrevious {
			a, b := slots[i-1].Class.Number, s.Class.Number
			pairs[[2]int{min(a, b), max(a, b)}] = true
		}
	}
	return pairs
}

// samePairs reports whether two results of walkPairs are identical.
func samePairs(a, b map[[2]int]bool) bool {
	if len(a) != len(b) {
		return false
	}
	for p := range a {
		if !b[p] {
			return false
		}
	}
	return true
}

// TestReorderKeepsSharedWalkTogether gives Auto-order a clash it can clear only
// by reversing a course whose first two classes, Small and Large, walk
// together. Sorting that course by height would separate them.
func TestReorderKeepsSharedWalkTogether(t *testing.T) {
	ring1 := share(boardRing(1,
		boardClass(1, HeightSmall, TypeAgility, 10),
		boardClass(2, HeightLarge, TypeAgility, 25),
		boardClass(3, HeightMedium, TypeAgility, 40),
		boardClass(4, HeightLarge, TypeJumping, 10), // a second course, so there is something to reorder
	), 1)
	ring1.Slots[3].Class.Grades = []int{6, 7}
	ring2 := boardRing(2,
		boardClass(11, HeightLarge, TypeJumping, 60), // clashes with class 2
		boardClass(12, HeightIntermediate, TypeAgility, 5),
	)
	day := &DayPlan{Rings: []*Ring{ring1, ring2}}

	res, after := Reorder(day, DefaultTiming(), ReorderOptions{ClashCountWeight: 50, DaySpanWeight: 0.3})
	if res.ClashesBefore == 0 || res.ClashesAfter >= res.ClashesBefore {
		t.Fatalf("clashes %d to %d: the board should have one that reordering clears", res.ClashesBefore, res.ClashesAfter)
	}
	if got, want := walkPairs(after[0].Slots), map[[2]int]bool{{1, 2}: true}; !samePairs(got, want) {
		t.Errorf("shared walks after reordering = %v, want %v (order %v)", got, want, classNumbers(after[0].Slots))
	}
}

// TestReorderKeepsLunchOutOfAReversedWalk checks a lunch break placed by hand
// after the second class of a walk. When the walk is reversed that class comes
// first, and the break must wait for the other one.
func TestReorderKeepsLunchOutOfAReversedWalk(t *testing.T) {
	small, medium := boardClass(1, HeightSmall, TypeAgility, 10), boardClass(2, HeightMedium, TypeAgility, 10)
	walks := map[*Class]int{small: 1, medium: 1}
	env := solveEnv{lunchAnchor: []*Class{medium}, walks: []map[*Class]int{walks}}

	other := boardClass(3, HeightLarge, TypeJumping, 10)
	if got := env.manualLunch(0, []*Class{small, medium, other}); got == nil || *got != 1 {
		t.Errorf("in board order lunch follows index %v, want 1", got)
	}
	if got := env.manualLunch(0, []*Class{medium, small, other}); got == nil || *got != 1 {
		t.Errorf("reversed, lunch follows index %v, want 1 (after Small, not between the two)", got)
	}
}

// TestReorderKeepsEverySharedWalkOnARealDay shares every walk it can on one day
// of a real show and checks that Auto-order leaves all of them whole.
func TestReorderKeepsEverySharedWalkOnARealDay(t *testing.T) {
	plan := loadSpikePlan(t)
	tc := DefaultTiming()
	tc.LunchBreakMins = 30
	day := plan.DayPlans[len(plan.DayPlans)-1]

	want := make([]map[[2]int]bool, len(day.Rings))
	total := 0
	for i, r := range day.Rings {
		// Flagging every slot is enough: timing the ring drops the flags that
		// break the rule and keeps the rest.
		for _, s := range r.Slots {
			s.WalksWithPrevious = true
		}
		r.Slots = RecalculateRing(r, tc)
		want[i] = walkPairs(r.Slots)
		total += len(want[i])
	}
	if total == 0 {
		t.Fatal("expected this day to have classes that can share a walk")
	}

	res, after := Reorder(day, tc, ReorderOptions{ClashCountWeight: 50, DaySpanWeight: 0.3})
	changed := 0
	for i, r := range after {
		if got := walkPairs(r.Slots); !samePairs(got, want[i]) {
			t.Errorf("ring %d: shared walks changed from %v to %v", r.Number, want[i], got)
		}
		if res.Rings[i].Changed {
			changed++
		}
	}
	if changed == 0 {
		t.Error("no ring was reordered, so this test proved nothing")
	}
	t.Logf("%d links kept across %d reordered rings; clashes %d to %d", total, changed, res.ClashesBefore, res.ClashesAfter)
}
