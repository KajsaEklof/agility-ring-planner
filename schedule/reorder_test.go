package schedule

import (
	"encoding/json"
	"fmt"
	"os"
	"slices"
	"testing"
	"time"
)

const spikeFile = "../testdata/ring-plan (13).xlsx"

func loadSpikePlan(t *testing.T) *ShowPlan {
	t.Helper()
	data, err := os.ReadFile(spikeFile)
	if err != nil {
		t.Skipf("no spike file: %v", err)
	}
	plan, err := ParseXLSX(data, DefaultTiming())
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	return plan
}

// TestSpikeInspect dumps what the parser sees, so the measurement below can be
// read against the real shape of the file.
func TestSpikeInspect(t *testing.T) {
	plan := loadSpikePlan(t)

	fmt.Printf("identifier=%q days=%d\n", plan.Identifier, len(plan.DayPlans))
	for _, day := range plan.DayPlans {
		total, classes := 0, 0
		fmt.Printf("\n=== %s ===\n", day.Date)
		for _, r := range day.Rings {
			blocks := ringBlocks(r)
			entries := r.TotalEntries()
			total += entries
			classes += len(r.Slots)
			fmt.Printf("  Ring %-2d %-12s start=%-6s classes=%2d blocks=%2d entries=%4d cands=%d\n",
				r.Number, r.Judge, r.StartTimeStr, len(r.Slots), len(blocks),
				entries, factorial(len(blocks))*(1<<uint(flippableCount(blocks))))
		}
		fmt.Printf("  unassigned=%d  totals: classes=%d entries=%d clashes=%d\n",
			len(day.Unassigned), classes, total, len(detectClashes(day.Rings)))
	}
}

// TestSpikeReorder is the measurement the whole design rests on: does reordering
// course blocks within rings, with membership frozen, meaningfully reduce
// clashes on a real Agility Plaza plan?
//
// The v1 full-generation optimiser is run alongside as a reference upper bound.
// It is NOT the same feature — it reassigns membership and is free to ignore the
// manager's structure — but it brackets how much of the remaining clash load is
// reachable at all.
func TestSpikeReorder(t *testing.T) {
	plan := loadSpikePlan(t)
	tc := DefaultTiming()

	var sumBefore, sumAfter, sumRegen int

	for _, day := range plan.DayPlans {
		fmt.Printf("\n════ %s ════\n", day.Date)

		start := time.Now()
		res, _ := Reorder(day, tc, ReorderOptions{})
		elapsed := time.Since(start)

		fmt.Printf("  clashes        %3d → %-3d   (%+d)\n",
			res.ClashesBefore, res.ClashesAfter, res.ClashesAfter-res.ClashesBefore)
		fmt.Printf("  clash minutes  %6.0f → %-6.0f (%+.0f)\n",
			res.ClashMinutesBefore, res.ClashMinutesAfter,
			res.ClashMinutesAfter-res.ClashMinutesBefore)
		fmt.Printf("  day-span mins  %6.0f → %-6.0f\n", res.DaySpanBefore, res.DaySpanAfter)
		fmt.Printf("  finish         %s → %s%s\n", res.FinishBefore, res.FinishAfter,
			invariance(res.FinishBefore, res.FinishAfter))
		fmt.Printf("  sweeps=%d  solved in %s\n", res.Sweeps, elapsed.Round(time.Millisecond))

		changed := 0
		for _, r := range res.Rings {
			if r.Changed {
				changed++
			}
			flag := " "
			if r.Changed {
				flag = "*"
			}
			if !r.Exact {
				flag = "?"
			}
			fmt.Printf("   %s Ring %-2d blocks=%d cands=%-4d %s\n",
				flag, r.RingNumber, r.BlockCount, r.Candidates, r.Note)
		}
		fmt.Printf("  rings changed: %d/%d\n", changed, len(res.Rings))

		if n := len(res.Unavoidable); n > 0 {
			fmt.Printf("  provably unavoidable by reordering: %d of %d remaining\n", n, res.ClashesAfter)
			for i, u := range res.Unavoidable {
				if i >= 3 {
					fmt.Printf("    … and %d more\n", n-3)
					break
				}
				fmt.Printf("    R%d %s  ×  R%d %s\n", u.RingA, u.NameA, u.RingB, u.NameB)
			}
		}

		// Reference upper bound: what full regeneration reaches on the same
		// classes and the same ring count.
		var all []*Class
		rings := 0
		for _, r := range day.Rings {
			if len(r.Slots) == 0 {
				continue
			}
			rings++
			for _, s := range r.Slots {
				all = append(all, s.Class)
			}
		}
		regen := Schedule(all, ScheduleOptions{
			NumRings:  rings,
			StartTime: parseTimeStr("08:30"),
			Timing:    tc,
		})
		fmt.Printf("  [reference] full regeneration, %d rings: %d clashes\n",
			rings, regen.Stats.ClashCount)

		sumBefore += res.ClashesBefore
		sumAfter += res.ClashesAfter
		sumRegen += regen.Stats.ClashCount
	}

	fmt.Printf("\n════ SHOW TOTAL ════\n")
	fmt.Printf("  as imported        %3d clashes\n", sumBefore)
	fmt.Printf("  after reordering   %3d clashes  (%.0f%% removed)\n",
		sumAfter, 100*float64(sumBefore-sumAfter)/float64(max(sumBefore, 1)))
	fmt.Printf("  [ref] regenerated  %3d clashes  (membership unfrozen — different feature)\n", sumRegen)
}

func invariance(before, after string) string {
	if before == after {
		return "  (invariant ✓)"
	}
	return "  ⚠ CHANGED — a course block was split in the input"
}

func flippableCount(blocks []*CourseBlock) int {
	n := 0
	for _, b := range blocks {
		if len(b.Classes) > 1 {
			n++
		}
	}
	return n
}

// TestSpikeRegenSanity checks the reference regeneration is a real plan and not
// a degenerate one — classes must all be placed, rings must stay balanced, and
// the finish time must be comparable to the imported plan's.
func TestSpikeRegenSanity(t *testing.T) {
	plan := loadSpikePlan(t)
	tc := DefaultTiming()

	for _, day := range plan.DayPlans {
		var all []*Class
		rings, impEntries := 0, 0
		for _, r := range day.Rings {
			if len(r.Slots) == 0 {
				continue
			}
			rings++
			impEntries += r.TotalEntries()
			for _, s := range r.Slots {
				all = append(all, s.Class)
			}
		}

		regen := Schedule(all, ScheduleOptions{
			NumRings: rings, StartTime: parseTimeStr("08:30"), Timing: tc,
		})

		placed, regenEntries := 0, 0
		lo, hi := 1<<30, 0
		for _, r := range regen.Rings {
			placed += len(r.Slots)
			e := r.TotalEntries()
			regenEntries += e
			if e < lo {
				lo = e
			}
			if e > hi {
				hi = e
			}
		}

		fmt.Printf("%s: in=%d classes/%d entries → out=%d classes/%d entries across %d rings\n",
			day.Date, len(all), impEntries, placed, regenEntries, len(regen.Rings))
		fmt.Printf("   ring entries %d…%d (spread %d)   finish %s   clashes %d\n",
			lo, hi, hi-lo, regen.Stats.EstimatedFinish, regen.Stats.ClashCount)

		if placed != len(all) {
			t.Errorf("%s: regeneration dropped classes: %d in, %d out", day.Date, len(all), placed)
		}
		if regenEntries != impEntries {
			t.Errorf("%s: entry total changed: %d → %d", day.Date, impEntries, regenEntries)
		}
	}
}

// TestReorderPreservesMembership pins the core structural promise: reordering
// permutes classes within a ring and nothing else. The class multiset, entry
// total and finish time of every ring must be identical before and after.
func TestReorderPreservesMembership(t *testing.T) {
	plan := loadSpikePlan(t)
	tc := DefaultTiming()

	for _, day := range plan.DayPlans {
		before := make([]map[int]int, len(day.Rings))
		entriesBefore := make([]int, len(day.Rings))
		finishBefore := make([]string, len(day.Rings))
		for i, r := range day.Rings {
			before[i] = map[int]int{}
			for _, s := range r.Slots {
				before[i][s.Class.Number]++
			}
			entriesBefore[i] = r.TotalEntries()
			if n := len(r.Slots); n > 0 {
				finishBefore[i] = r.Slots[n-1].EndStr()
			}
		}

		_, after := Reorder(day, tc, ReorderOptions{})

		for i, r := range after {
			got := map[int]int{}
			for _, s := range r.Slots {
				got[s.Class.Number]++
			}
			if len(got) != len(before[i]) {
				t.Errorf("%s ring %d: class count %d → %d", day.Date, r.Number, len(before[i]), len(got))
			}
			for num, n := range before[i] {
				if got[num] != n {
					t.Errorf("%s ring %d: class %d appeared %d times, want %d",
						day.Date, r.Number, num, got[num], n)
				}
			}
			if e := r.TotalEntries(); e != entriesBefore[i] {
				t.Errorf("%s ring %d: entries %d → %d", day.Date, r.Number, entriesBefore[i], e)
			}
			if n := len(r.Slots); n > 0 && r.Slots[n-1].EndStr() != finishBefore[i] {
				t.Errorf("%s ring %d: finish %s → %s",
					day.Date, r.Number, finishBefore[i], r.Slots[n-1].EndStr())
			}
		}
	}
}

// TestSpikeDaySpanSweep draws the clash/day-span trade-off curve. Clashes and
// competitor day-span pull against each other — compressing a grade band into a
// clash-free window spreads that cohort's first and last class further apart.
// This finds out how much day-span a clash actually costs on real data, and
// whether there is a setting that improves both over the imported plan.
func TestSpikeDaySpanSweep(t *testing.T) {
	plan := loadSpikePlan(t)
	tc := DefaultTiming()

	type cfg struct {
		name string
		opts ReorderOptions
	}
	cfgs := []cfg{
		{"minutes-first, span tie-break (current)", ReorderOptions{}},
		{"count-first, span tie-break", ReorderOptions{ClashCountFirst: true}},
	}
	for _, w := range []float64{0.005, 0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1.0} {
		cfgs = append(cfgs, cfg{
			fmt.Sprintf("count-first + span weight %.3f", w),
			ReorderOptions{ClashCountFirst: true, DaySpanWeight: w},
		})
	}
	for _, w := range []float64{0.01, 0.05, 0.2} {
		cfgs = append(cfgs, cfg{
			fmt.Sprintf("minutes-first + span weight %.3f", w),
			ReorderOptions{DaySpanWeight: w},
		})
	}

	var impClash int
	var impSpan float64
	for _, day := range plan.DayPlans {
		impClash += len(detectClashes(day.Rings))
		slots := make([][]*ClassSlot, len(day.Rings))
		for i, r := range day.Rings {
			slots[i] = r.Slots
		}
		impSpan += daySpanMinutes(slots)
	}

	fmt.Printf("\n%-40s %8s %10s %9s\n", "objective", "clashes", "day-span", "vs import")
	fmt.Printf("%-40s %8d %10.0f %9s\n", "as imported (no optimisation)", impClash, impSpan, "—")
	fmt.Println(strings70())

	for _, c := range cfgs {
		clashes := 0
		var span float64
		for _, day := range plan.DayPlans {
			res, _ := Reorder(day, tc, c.opts)
			clashes += res.ClashesAfter
			span += res.DaySpanAfter
		}
		mark := ""
		if clashes <= impClash && span <= impSpan {
			mark = "  ← better on BOTH"
		}
		fmt.Printf("%-40s %8d %10.0f %8.1f%%%s\n",
			c.name, clashes, span, 100*(span-impSpan)/impSpan, mark)
	}
}

func strings70() string {
	b := make([]byte, 70)
	for i := range b {
		b[i] = '-'
	}
	return string(b)
}

// TestSpikeDaySpanFloor tests whether the day-span regression is a tuning
// problem or a mathematical floor.
//
// A (height, grade) cohort's eligible classes cannot overlap in a clash-free
// plan. They must therefore run strictly one after another, so the cohort's span
// is at least the sum of their run times. That is a hard lower bound no
// optimiser can beat while staying clash-free. A plan whose span sits BELOW the
// bound is only there because it has clashes.
func TestSpikeDaySpanFloor(t *testing.T) {
	plan := loadSpikePlan(t)
	tc := DefaultTiming()

	var floor, imported, optimised float64
	var impClash, optClash int

	for _, day := range plan.DayPlans {
		// Hard floor: per cohort, the total run time of its eligible classes.
		cohort := map[[2]int]float64{}
		for _, r := range day.Rings {
			for _, s := range r.Slots {
				if s.Class.IsOpen() {
					continue
				}
				d := tc.RunDuration(s.Class.Entries, s.Class.Type).Minutes()
				for _, g := range s.Class.Grades {
					cohort[[2]int{heightPos(s.Class.Height), g}] += d
				}
			}
		}
		for _, d := range cohort {
			floor += d
		}

		slots := make([][]*ClassSlot, len(day.Rings))
		for i, r := range day.Rings {
			slots[i] = r.Slots
		}
		imported += daySpanMinutes(slots)
		impClash += len(detectClashes(day.Rings))

		res, _ := Reorder(day, tc, ReorderOptions{ClashCountFirst: true})
		optimised += res.DaySpanAfter
		optClash += res.ClashesAfter
	}

	fmt.Printf("\n  clash-free floor (sum of cohort run times)  %8.0f\n", floor)
	fmt.Printf("  as imported                                %8.0f  (%+.0f%% vs floor, %d clashes)\n",
		imported, 100*(imported-floor)/floor, impClash)
	fmt.Printf("  after reordering (count-first)             %8.0f  (%+.0f%% vs floor, %d clashes)\n",
		optimised, 100*(optimised-floor)/floor, optClash)
	fmt.Printf("\n  headroom left above the floor: %.0f mins (%.0f%% of the optimised span)\n",
		optimised-floor, 100*(optimised-floor)/optimised)
}

// TestSpikeFrontier traces the clash/day-span Pareto frontier at fine
// resolution, looking for a knee — a weight that keeps most of the clash
// reduction while giving back most of the day-span regression.
func TestSpikeFrontier(t *testing.T) {
	plan := loadSpikePlan(t)
	tc := DefaultTiming()

	var impClash int
	var impSpan float64
	for _, day := range plan.DayPlans {
		impClash += len(detectClashes(day.Rings))
		slots := make([][]*ClassSlot, len(day.Rings))
		for i, r := range day.Rings {
			slots[i] = r.Slots
		}
		impSpan += daySpanMinutes(slots)
	}

	// Best clash result available, as the reference for "clash gain kept".
	bestClash := 0
	for _, day := range plan.DayPlans {
		res, _ := Reorder(day, tc, ReorderOptions{ClashCountFirst: true})
		bestClash += res.ClashesAfter
	}

	fmt.Printf("\nimported: %d clashes, %.0f day-span\n", impClash, impSpan)
	fmt.Printf("best achievable clashes: %d\n\n", bestClash)
	fmt.Printf("%8s %8s %10s %14s %14s\n", "weight", "clashes", "day-span", "clash gain", "span vs import")
	fmt.Println(strings70())

	weights := []float64{0, 0.005, 0.01, 0.015, 0.02, 0.03, 0.04, 0.05,
		0.06, 0.08, 0.10, 0.125, 0.15, 0.20, 0.30}
	for _, w := range weights {
		clashes := 0
		var span float64
		for _, day := range plan.DayPlans {
			res, _ := Reorder(day, tc, ReorderOptions{DaySpanWeight: w})
			clashes += res.ClashesAfter
			span += res.DaySpanAfter
		}
		gain := 100 * float64(impClash-clashes) / float64(impClash-bestClash)
		fmt.Printf("%8.3f %8d %10.0f %13.0f%% %13.1f%%\n",
			w, clashes, span, gain, 100*(span-impSpan)/impSpan)
	}
}

// TestSpikeFrontier2D compares pricing day-span against clash COUNT versus
// against clash minutes. Minutes are a proxy: buying a clash down from 12
// overlapping minutes to 8 helps no competitor, but a minutes-only cost will
// still pay day-span for it.
func TestSpikeFrontier2D(t *testing.T) {
	plan := loadSpikePlan(t)
	tc := DefaultTiming()

	var impClash int
	var impSpan float64
	for _, day := range plan.DayPlans {
		impClash += len(detectClashes(day.Rings))
		slots := make([][]*ClassSlot, len(day.Rings))
		for i, r := range day.Rings {
			slots[i] = r.Slots
		}
		impSpan += daySpanMinutes(slots)
	}
	fmt.Printf("\nimported: %d clashes, %.0f day-span\n", impClash, impSpan)

	run := func(o ReorderOptions) (int, float64) {
		clashes := 0
		var span float64
		for _, day := range plan.DayPlans {
			res, _ := Reorder(day, tc, o)
			clashes += res.ClashesAfter
			span += res.DaySpanAfter
		}
		return clashes, span
	}

	for _, k := range []float64{0, 20, 50, 100, 200} {
		label := "minutes only"
		if k > 0 {
			label = fmt.Sprintf("clash priced at %.0f min", k)
		}
		fmt.Printf("\n── %s ──\n%8s %8s %10s %9s\n", label, "spanW", "clashes", "day-span", "vs import")
		for _, w := range []float64{0.02, 0.05, 0.08, 0.10, 0.15, 0.25, 0.40} {
			c, s := run(ReorderOptions{ClashCountWeight: k, DaySpanWeight: w})
			mark := ""
			if c <= impClash && s <= impSpan {
				mark = "  ← beats import on BOTH"
			}
			fmt.Printf("%8.2f %8d %10.0f %8.1f%%%s\n", w, c, s, 100*(s-impSpan)/impSpan, mark)
		}
	}
}

// TestSlotJSONRoundTripPreservesPins guards the bug this port fixed: ClassSlot
// marshals through an explicit wire struct, so any field missing from it is
// silently dropped. Pins used to vanish whenever a plan passed through Go.
func TestSlotJSONRoundTripPreservesPins(t *testing.T) {
	pos := 3
	in := &Ring{
		Number:             2,
		StartTimeStr:       "08:30",
		LunchBreakEnabled:  boolPtr(true),
		LunchBreakPosition: &pos,
		Slots: []*ClassSlot{{
			Class:          &Class{Number: 17, Name: "Lge Agility G1-3", Entries: 40},
			StartTime:      parseTimeStr("11:00"),
			EndTime:        parseTimeStr("12:00"),
			GapMins:        15,
			PinnedStart:    "11:00",
			PinOverrunMins: 7,
		}},
	}

	data, err := json.Marshal(in)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	var out Ring
	if err := json.Unmarshal(data, &out); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}

	if got := out.Slots[0].PinnedStart; got != "11:00" {
		t.Errorf("pinnedStart lost: got %q, want %q", got, "11:00")
	}
	if got := out.Slots[0].PinOverrunMins; got != 7 {
		t.Errorf("pinOverrunMins lost: got %d, want 7", got)
	}
	if out.LunchBreakEnabled == nil || !*out.LunchBreakEnabled {
		t.Errorf("lunchBreakEnabled lost: got %v", out.LunchBreakEnabled)
	}
	if out.LunchBreakPosition == nil || *out.LunchBreakPosition != 3 {
		t.Errorf("lunchBreakPosition lost: got %v", out.LunchBreakPosition)
	}
}

func boolPtr(b bool) *bool { return &b }

// TestReorderHonoursPins checks the Q4 contract: a pinned class keeps its
// wall-clock time and its position, and no class crosses it.
func TestReorderHonoursPins(t *testing.T) {
	plan := loadSpikePlan(t)
	tc := DefaultTiming()
	day := plan.DayPlans[1]

	ring := day.Rings[4]
	if len(ring.Slots) < 6 {
		t.Fatalf("need a ring with enough classes, got %d", len(ring.Slots))
	}
	mid := len(ring.Slots) / 2
	pinnedClass := ring.Slots[mid].Class
	pinTime := ring.Slots[mid].StartStr()
	ring.Slots[mid].PinnedStart = pinTime

	// Which classes sat before / after the pin originally.
	sideBefore := map[int]int{}
	for k, s := range ring.Slots {
		switch {
		case k < mid:
			sideBefore[s.Class.Number] = -1
		case k > mid:
			sideBefore[s.Class.Number] = 1
		default:
			sideBefore[s.Class.Number] = 0
		}
	}

	_, after := Reorder(day, tc, ReorderOptions{})

	var got *Ring
	for _, r := range after {
		if r.Number == ring.Number {
			got = r
		}
	}
	if got == nil {
		t.Fatal("ring missing from result")
	}

	newIdx := -1
	for k, s := range got.Slots {
		if s.Class == pinnedClass {
			newIdx = k
			if s.StartStr() != pinTime {
				t.Errorf("pinned class moved in time: %s → %s", pinTime, s.StartStr())
			}
		}
	}
	if newIdx != mid {
		t.Errorf("pinned class changed position: index %d → %d", mid, newIdx)
	}

	for k, s := range got.Slots {
		want := sideBefore[s.Class.Number]
		var side int
		switch {
		case k < newIdx:
			side = -1
		case k > newIdx:
			side = 1
		}
		if side != want {
			t.Errorf("class %d crossed the pin: side %d → %d", s.Class.Number, want, side)
		}
	}
}

// TestReorderReanchorsLunchBreak checks that a manually placed lunch break
// follows the class it was attached to rather than staying on a stale index.
func TestReorderReanchorsLunchBreak(t *testing.T) {
	plan := loadSpikePlan(t)
	tc := DefaultTiming()
	tc.LunchBreakMins = 45
	day := plan.DayPlans[2]

	ring := day.Rings[6]
	if len(ring.Slots) < 5 {
		t.Fatalf("need a ring with enough classes, got %d", len(ring.Slots))
	}
	pos := 2
	ring.LunchBreakPosition = &pos
	anchorClass := ring.Slots[pos].Class

	_, after := Reorder(day, tc, ReorderOptions{})

	var got *Ring
	for _, r := range after {
		if r.Number == ring.Number {
			got = r
		}
	}
	if got.LunchBreakPosition == nil {
		t.Fatal("lunch break position dropped")
	}
	landedOn := got.Slots[*got.LunchBreakPosition].Class
	if landedOn != anchorClass {
		t.Errorf("lunch break moved to a different class: was after %d, now after %d",
			anchorClass.Number, landedOn.Number)
	}
	if !got.Slots[*got.LunchBreakPosition].LunchBreakAfter {
		t.Errorf("slot at the lunch position is not flagged LunchBreakAfter")
	}
}

// boardClass builds a Graded class for in-memory boards, so the tests below run
// without the gitignored fixtures.
func boardClass(n int, h Height, typ ClassType, entries int) *Class {
	return &Class{Number: n, Format: FormatGraded, Type: typ, Height: h, Grades: []int{1, 2}, Entries: entries}
}

func boardRing(number int, classes ...*Class) *Ring {
	r := &Ring{Number: number, StartTimeStr: "08:30"}
	for _, c := range classes {
		r.Slots = append(r.Slots, &ClassSlot{Class: c})
	}
	return r
}

// The proposal is measured against the board as it stands. A ring whose heights
// run in a non-canonical order, and that has nothing to gain from moving, must
// be reported unchanged — not silently re-sorted into Lge/Int/Med/Sml.
func TestReorderKeepsBoardOrderWhenNothingToGain(t *testing.T) {
	ring := boardRing(1,
		boardClass(1, HeightIntermediate, TypeAgility, 10),
		boardClass(2, HeightLarge, TypeAgility, 10),
		boardClass(3, HeightMedium, TypeAgility, 10),
		boardClass(4, HeightSmall, TypeAgility, 10),
	)
	day := &DayPlan{Rings: []*Ring{ring}}

	res, _ := Reorder(day, DefaultTiming(), ReorderOptions{ClashCountWeight: 50, DaySpanWeight: 0.3})

	want := []int{1, 2, 3, 4}
	rr := res.Rings[0]
	if !sameOrder(rr.Before, want) {
		t.Errorf("before = %v, want the board order %v", rr.Before, want)
	}
	if rr.Changed || !sameOrder(rr.After, want) {
		t.Errorf("after = %v (changed=%v), want the board order %v unchanged", rr.After, rr.Changed, want)
	}
}

// "Before" figures describe the board, including a course split across the ring
// — so grouping it shows up as an earlier finish rather than being hidden in a
// baseline that was already grouped.
func TestReorderBeforeFiguresDescribeTheBoard(t *testing.T) {
	tc := DefaultTiming()
	ring := boardRing(1,
		boardClass(1, HeightLarge, TypeAgility, 20),
		boardClass(2, HeightLarge, TypeJumping, 20),
		boardClass(3, HeightMedium, TypeAgility, 20), // same course as class 1, split away from it
	)
	day := &DayPlan{Rings: []*Ring{ring}}

	board := RecalculateRing(ring, tc)
	wantFinish := board[len(board)-1].EndTime.Format("15:04")

	res, _ := Reorder(day, tc, ReorderOptions{ClashCountWeight: 50, DaySpanWeight: 0.3})

	if res.FinishBefore != wantFinish {
		t.Errorf("finish before = %s, want the board's %s", res.FinishBefore, wantFinish)
	}
	if !sameOrder(res.Rings[0].Before, []int{1, 2, 3}) {
		t.Errorf("before = %v, want the board order [1 2 3]", res.Rings[0].Before)
	}
}

// Every ring reports its own finish, so a change in a ring that is not the
// day's last to finish is still visible.
func TestReorderReportsFinishPerRing(t *testing.T) {
	tc := DefaultTiming()
	short := boardRing(1, boardClass(1, HeightLarge, TypeAgility, 10), boardClass(2, HeightLarge, TypeJumping, 10))
	long := boardRing(2, boardClass(3, HeightSmall, TypeAgility, 60), boardClass(4, HeightSmall, TypeJumping, 60))
	day := &DayPlan{Rings: []*Ring{short, long}}

	res, _ := Reorder(day, tc, ReorderOptions{ClashCountWeight: 50, DaySpanWeight: 0.3})

	for i, ring := range day.Rings {
		board := RecalculateRing(ring, tc)
		want := board[len(board)-1].EndStr()
		if got := res.Rings[i].FinishBefore; got != want {
			t.Errorf("ring %d finish before = %q, want %q", ring.Number, got, want)
		}
		if res.Rings[i].FinishAfter == "" {
			t.Errorf("ring %d has no finish after", ring.Number)
		}
	}
}

func TestFinishReasons(t *testing.T) {
	a1 := boardClass(1, HeightLarge, TypeAgility, 10)
	b := boardClass(2, HeightLarge, TypeJumping, 10)
	a2 := boardClass(3, HeightMedium, TypeAgility, 10) // same course as a1
	slots := func(lunchAfter int, classes ...*Class) []*ClassSlot {
		out := make([]*ClassSlot, len(classes))
		for k, c := range classes {
			out[k] = &ClassSlot{Class: c, LunchBreakAfter: k == lunchAfter}
		}
		return out
	}

	cases := []struct {
		name          string
		before, after []*ClassSlot
		want          []string
	}{
		{"split course grouped", slots(-1, a1, b, a2), slots(-1, a1, a2, b), []string{FinishCourseGrouped}},
		{"lunch no longer fits", slots(0, a1, a2, b), slots(-1, b, a1, a2), []string{FinishLunchDropped}},
		{"lunch now fits", slots(-1, a1, a2, b), slots(1, b, a1, a2), []string{FinishLunchAdded}},
		{"both", slots(0, a1, b, a2), slots(-1, a1, a2, b), []string{FinishCourseGrouped, FinishLunchDropped}},
		{"nothing structural", slots(-1, a1, a2, b), slots(-1, b, a1, a2), nil},
	}
	for _, tc := range cases {
		if got := finishReasons(tc.before, tc.after); !slices.Equal(got, tc.want) {
			t.Errorf("%s: got %v, want %v", tc.name, got, tc.want)
		}
	}
}

// The cleared and added lists must agree with the headline counts, or the
// panel would list clashes that don't add up to the number above them. On each
// day of the Kelluki sample show (5 rings, 55 classes, 4 days), at the
// "fewest clashes" weighting:
//   - every cleared clash is on the board and gone under the new order;
//   - every added clash is under the new order and not on the board;
//   - cleared minus added is exactly ClashesBefore minus ClashesAfter.
func TestReorderListsClearedAndAddedClashes(t *testing.T) {
	data, err := os.ReadFile(mixedFile)
	if err != nil {
		t.Skipf("no sample file: %v", err)
	}
	plan, err := ParseXLSX(data, DefaultTiming())
	if err != nil {
		t.Fatalf("parse: %v", err)
	}

	// key turns a clash into something == can compare, as clashesNotIn does.
	key := func(c Clash) clashKey { return clashKey{c.RingA, c.ClassA, c.RingB, c.ClassB} }
	// has reports whether a list of clashes contains c.
	has := func(list []Clash, c Clash) bool {
		return slices.ContainsFunc(list, func(o Clash) bool { return key(o) == key(c) })
	}

	clearedAny := false
	for _, day := range plan.DayPlans {
		// The board's own timings, the "before" the result describes.
		for _, ring := range day.Rings {
			ring.Slots = RecalculateRing(ring, plan.Timing)
		}
		board := detectClashes(day.Rings)

		res, out := Reorder(day, plan.Timing, ReorderOptions{ClashCountWeight: 200, DaySpanWeight: 0.05})
		after := detectClashes(out)

		for _, c := range res.Cleared {
			if !has(board, c) || has(after, c) {
				t.Errorf("%s: cleared %+v is not a board clash that the new order removes", day.Date, c)
			}
		}
		for _, c := range res.Added {
			if has(board, c) || !has(after, c) {
				t.Errorf("%s: added %+v is not a new clash", day.Date, c)
			}
		}
		if got, want := len(res.Cleared)-len(res.Added), res.ClashesBefore-res.ClashesAfter; got != want {
			t.Errorf("%s: cleared %d − added %d = %d, want clashes before − after = %d",
				day.Date, len(res.Cleared), len(res.Added), got, want)
		}
		clearedAny = clearedAny || len(res.Cleared) > 0
	}
	if !clearedAny {
		t.Error("no day cleared any clash; the sample should have something to fix")
	}
}

// TestBlockOrderPutsMicroAtTheSmallEnd checks the two directions auto-order can
// run a course's heights in: largest to smallest, which ends on Micro, and the
// exact reverse, which starts on Micro. Either way Micro sits next to Small, so
// the jumps move by one step at a time.
func TestBlockOrderPutsMicroAtTheSmallEnd(t *testing.T) {
	// One course, with its heights deliberately out of order. The class numbers
	// follow jump height: 1 is Large and 5 is Micro.
	block := &CourseBlock{Classes: []*Class{
		boardClass(5, HeightMicro, TypeAgility, 10),
		boardClass(3, HeightMedium, TypeAgility, 10),
		boardClass(1, HeightLarge, TypeAgility, 10),
		boardClass(4, HeightSmall, TypeAgility, 10),
		boardClass(2, HeightIntermediate, TypeAgility, 10),
	}}

	// numbers lists the class numbers in running order, e.g. [1 2 3 4 5].
	numbers := func(reverse bool) []int {
		var out []int
		for _, c := range orderedBlockClasses(block, reverse) {
			out = append(out, c.Number)
		}
		return out
	}
	if got, want := numbers(false), []int{1, 2, 3, 4, 5}; !sameOrder(got, want) {
		t.Errorf("largest first: got %v, want %v", got, want)
	}
	if got, want := numbers(true), []int{5, 4, 3, 2, 1}; !sameOrder(got, want) {
		t.Errorf("smallest first: got %v, want %v", got, want)
	}
}
