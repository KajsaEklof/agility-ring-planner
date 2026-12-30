package schedule

import (
	"fmt"
	"math"
	"math/rand"
	"sort"
	"strconv"
	"strings"
	"time"
)

// ============================================================================
// Course blocks
//
// A CourseBlock groups all height variants of one (type, grade-range). All
// classes in a block share a single course layout; only jump heights change
// between them, so they run back-to-back with just a course walk in between.
//
// Format is deliberately NOT part of a block's identity: a Combined and a Graded
// class over the same grade range run the same course, so C6-7 Agility and G6-7
// Agility belong in one block. Published ring plans run them exactly that way.
// This matches IsSameCourse, which has always been format-blind.
// ============================================================================

type CourseBlock struct {
	Key    string
	Type   ClassType
	Grades []int
	// Format of the block's first class. Indicative only — a block may mix
	// Graded and Combined classes, since they share a course.
	Format  ClassFormat
	Classes []*Class

	// KeepOrder means the block's classes run only in the order they are listed
	// in Classes, or in exactly the reverse, and are never sorted by height.
	// Auto-order sets it on a course that contains a shared walk, because
	// sorting could put another class between the ones that walk together. For
	// example, Sml and Lge sharing a walk would end up at opposite ends.
	KeepOrder bool
}

func (b *CourseBlock) TotalEntries() int {
	n := 0
	for _, c := range b.Classes {
		n += c.Entries
	}
	return n
}

// ConflictsWith reports whether any class in a conflicts with any class in b
// (shared height with overlapping grades). Type is irrelevant to conflicts.
func (a *CourseBlock) ConflictsWith(b *CourseBlock) bool {
	for _, ca := range a.Classes {
		for _, cb := range b.Classes {
			if ca.ConflictsWith(cb) {
				return true
			}
		}
	}
	return false
}

// courseBlockKey identifies a course by type and grade range only. Format is
// excluded on purpose — see the CourseBlock comment above.
func courseBlockKey(typ ClassType, grades []int) string {
	g := append([]int(nil), grades...)
	sort.Ints(g)
	parts := make([]string, len(g))
	for i, v := range g {
		parts[i] = strconv.Itoa(v)
	}
	return strings.Join([]string{string(typ), strings.Join(parts, ",")}, ":")
}

// courseBlocks groups classes into course blocks in first-appearance order. Each
// Anysize class becomes its own singleton block at the position it appears,
// since each is a one-off course. This is the only place course identity is
// applied to a class list — see courseBlockKey.
//
// Note this GROUPS: two classes of one course sitting apart in the input end up
// in the same block, which removes a course change.
func courseBlocks(classes []*Class) []*CourseBlock {
	byKey := make(map[string]*CourseBlock)
	out := make([]*CourseBlock, 0, len(classes))

	for _, c := range classes {
		if c.IsOpen() {
			out = append(out, singletonBlock(c))
			continue
		}
		key := courseBlockKey(c.Type, c.Grades)
		b, ok := byKey[key]
		if !ok {
			b = &CourseBlock{Key: key, Format: c.Format, Type: c.Type, Grades: c.Grades}
			byKey[key] = b
			out = append(out, b)
		}
		b.Classes = append(b.Classes, c)
	}
	return out
}

// groupIntoCourseBlocks is courseBlocks for the v1 generator, which wants the
// G/C/ABC course blocks and the Anysize classes apart.
func groupIntoCourseBlocks(classes []*Class) (blocks []*CourseBlock, open []*Class) {
	for _, b := range courseBlocks(classes) {
		if b.Classes[0].IsOpen() {
			open = append(open, b.Classes[0])
		} else {
			blocks = append(blocks, b)
		}
	}
	return blocks, open
}

func singletonBlock(c *Class) *CourseBlock {
	return &CourseBlock{
		Key:     fmt.Sprintf("open:%d", c.Number),
		Format:  c.Format,
		Type:    c.Type,
		Grades:  c.Grades,
		Classes: []*Class{c},
	}
}

// ============================================================================
// Discipline + height helpers
// ============================================================================

const (
	discAgility = iota
	discJumping // jumping + steeplechase share jumping-family equipment
)

// discipline maps a class type to the equipment discipline of its ring.
// Steeplechase lives with jumping (it is never run in an agility ring in
// practice), so it counts as jumping for ring-purity purposes.
func discipline(t ClassType) int {
	if t == TypeAgility {
		return discAgility
	}
	return discJumping
}

func blockDiscipline(b *CourseBlock) int { return discipline(b.Type) }

// standardHeightOrder is the canonical KC height ordering used for snaking.
var standardHeightOrder = []Height{HeightLarge, HeightMedium, HeightSmall, HeightIntermediate}

// sortedBlockClasses returns a block's classes ordered so ring r leads with a
// rotated height, snaking the order across rings/bands.
func sortedBlockClasses(block *CourseBlock, ringIndex int) []*Class {
	n := len(standardHeightOrder)
	posOf := func(h Height) int {
		for k, sh := range standardHeightOrder {
			if sh == h {
				return (k - ringIndex%n + n) % n
			}
		}
		return n // unknown heights (e.g. Anysize) sort last
	}
	out := append([]*Class(nil), block.Classes...)
	sort.SliceStable(out, func(i, j int) bool { return posOf(out[i].Height) < posOf(out[j].Height) })
	return out
}

func gradeStart(grades []int) int {
	if len(grades) == 0 {
		return 99 // open / no-grade classes sort last
	}
	m := grades[0]
	for _, g := range grades {
		if g < m {
			m = g
		}
	}
	return m
}

func equalGrades(a, b []int) bool {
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

// ============================================================================
// Cost weights — the knobs a show manager can tune.
//
// Priority order learned from real ring plans: type-pure rings and tight course
// grouping dominate; balance and clashes are handled largely by good structure,
// with clash-minutes as the fine-grained tie-breaker.
// ============================================================================

type Weights struct {
	MixedRingDiscipline  float64 // per ring that contains both agility and jumping
	DisciplineTransition float64 // per adjacent agility<->jumping switch within a ring
	CourseChange         float64 // per grade/type change between consecutive classes
	BalanceDevPerEntry   float64 // per entry a ring is away from the target
	ClashMinute          float64 // per minute of overlapping clashing classes
	DaySpanMinute        float64 // per minute of spread within a (height, grade) cohort
}

func DefaultWeights() Weights {
	return Weights{
		MixedRingDiscipline:  600,
		DisciplineTransition: 300,
		CourseChange:         30,
		BalanceDevPerEntry:   2.0,
		ClashMinute:          60.0,
		DaySpanMinute:        0.15,
	}
}

const defaultTargetEntriesPerRing = 210

// localSearchRestarts is how many randomised restarts to run in addition to the
// constructive seed. Steepest descent can settle in a local optimum; restarting
// from shuffled layouts and keeping the cheapest result explores wider. The RNG
// is seeded deterministically so the same input always yields the same plan.
const localSearchRestarts = 8

// ============================================================================
// Internal plan representation
// ============================================================================

type ringLayout struct {
	discipline int
	ringIndex  int // global ring index (0-based) — drives height snaking + judges
	blocks     []*CourseBlock
}

func cloneLayouts(in []ringLayout) []ringLayout {
	out := make([]ringLayout, len(in))
	for i := range in {
		out[i] = ringLayout{
			discipline: in[i].discipline,
			ringIndex:  in[i].ringIndex,
			blocks:     append([]*CourseBlock(nil), in[i].blocks...),
		}
	}
	return out
}

func (rl ringLayout) classes() []*Class {
	var out []*Class
	for _, b := range rl.blocks {
		out = append(out, sortedBlockClasses(b, rl.ringIndex)...)
	}
	return out
}

func (rl ringLayout) entries() int {
	n := 0
	for _, b := range rl.blocks {
		n += b.TotalEntries()
	}
	return n
}

// ============================================================================
// Scheduler
// ============================================================================

func Schedule(classes []*Class, opts ScheduleOptions) *RingPlan {
	tc := opts.Timing
	if tc.SecsPerDogAgility == 0 {
		tc = DefaultTiming()
	}
	startTime := opts.StartTime
	if startTime.IsZero() {
		startTime = time.Date(2000, 1, 1, 9, 0, 0, 0, time.UTC)
	}
	weights := DefaultWeights()

	totalEntries := 0
	for _, c := range classes {
		totalEntries += c.Entries
	}

	// --- Build the full block list (course blocks + singleton open blocks) ---
	blocks, openClasses := groupIntoCourseBlocks(classes)
	for _, c := range openClasses {
		blocks = append(blocks, singletonBlock(c))
	}

	// --- Decide ring count and split it between disciplines by entry volume ---
	numRings := opts.NumRings
	if numRings <= 0 {
		numRings = int(math.Round(float64(totalEntries) / defaultTargetEntriesPerRing))
	}
	if opts.MinRings > 0 && numRings < opts.MinRings {
		numRings = opts.MinRings
	}
	if numRings < 1 {
		numRings = 1
	}
	maxAllowed := 12
	if opts.MaxRings > 0 {
		maxAllowed = opts.MaxRings
	}
	if numRings > maxAllowed {
		numRings = maxAllowed
	}

	var agEntries, juEntries int
	for _, b := range blocks {
		if blockDiscipline(b) == discAgility {
			agEntries += b.TotalEntries()
		} else {
			juEntries += b.TotalEntries()
		}
	}

	ringsAg := 0
	if agEntries+juEntries > 0 {
		ringsAg = int(math.Round(float64(numRings) * float64(agEntries) / float64(agEntries+juEntries)))
	}
	if agEntries > 0 && ringsAg < 1 {
		ringsAg = 1
	}
	if juEntries > 0 && ringsAg > numRings-1 {
		ringsAg = numRings - 1
	}
	if juEntries == 0 {
		ringsAg = numRings
	}
	if agEntries == 0 {
		ringsAg = 0
	}
	ringsJu := numRings - ringsAg

	// --- Lay out rings: agility rings first (global indices 0..ringsAg-1),
	//     then jumping rings. ---
	layouts := make([]ringLayout, 0, numRings)
	for i := 0; i < ringsAg; i++ {
		layouts = append(layouts, ringLayout{discipline: discAgility, ringIndex: len(layouts)})
	}
	for i := 0; i < ringsJu; i++ {
		layouts = append(layouts, ringLayout{discipline: discJumping, ringIndex: len(layouts)})
	}
	if len(layouts) == 0 {
		layouts = append(layouts, ringLayout{discipline: discAgility, ringIndex: 0})
	}

	// --- Constructive seed: balance blocks across rings of their discipline,
	//     ordered by grade, then rotate each ring's bands to stagger grades
	//     across concurrent rings. ---
	assignDiscipline := func(disc int) {
		var idxs []int
		for i := range layouts {
			if layouts[i].discipline == disc {
				idxs = append(idxs, i)
			}
		}
		if len(idxs) == 0 {
			// no ring of this discipline (e.g. all-jumping show): fold into ring 0
			idxs = []int{0}
		}
		var pool []*CourseBlock
		for _, b := range blocks {
			if blockDiscipline(b) == disc {
				pool = append(pool, b)
			}
		}
		// Largest blocks first into the least-loaded ring → even entries.
		sort.SliceStable(pool, func(i, j int) bool { return pool[i].TotalEntries() > pool[j].TotalEntries() })
		for _, b := range pool {
			best := idxs[0]
			for _, r := range idxs {
				if layouts[r].entries() < layouts[best].entries() {
					best = r
				}
			}
			layouts[best].blocks = append(layouts[best].blocks, b)
		}
		// Within each ring, order bands by grade then format; then rotate by the
		// ring's position so concurrent rings open on different grade bands.
		for pos, r := range idxs {
			bs := layouts[r].blocks
			sort.SliceStable(bs, func(i, j int) bool {
				if gradeStart(bs[i].Grades) != gradeStart(bs[j].Grades) {
					return gradeStart(bs[i].Grades) < gradeStart(bs[j].Grades)
				}
				return string(bs[i].Format) < string(bs[j].Format)
			})
			if len(bs) > 1 {
				off := pos % len(bs)
				layouts[r].blocks = append(append([]*CourseBlock(nil), bs[off:]...), bs[:off]...)
			}
		}
	}
	assignDiscipline(discAgility)
	assignDiscipline(discJumping)

	// --- Polish with steepest-descent local search plus randomised restarts. ---
	layouts = localSearchWithRestarts(layouts, localSearchRestarts, tc, startTime, weights, totalEntries)

	// --- Materialise rings with clock times. ---
	rings := make([]*Ring, len(layouts))
	for i, rl := range layouts {
		ring := &Ring{Number: i + 1, Name: fmt.Sprintf("Ring %d", i+1)}
		if i < len(opts.Judges) {
			ring.Judge = opts.Judges[i]
		}
		for _, slot := range timeRing(rl.classes(), startTime, tc) {
			ring.Slots = append(ring.Slots, slot)
		}
		rings[i] = ring
	}

	clashes := detectClashes(rings)

	finish := startTime
	for _, r := range rings {
		if n := len(r.Slots); n > 0 && r.Slots[n-1].EndTime.After(finish) {
			finish = r.Slots[n-1].EndTime
		}
	}
	finishStr := ""
	if finish.After(startTime) {
		finishStr = finish.Format("15:04")
	}

	return &RingPlan{
		ShowName: opts.ShowName,
		Date:     opts.Date,
		Rings:    rings,
		Clashes:  clashes,
		Timing:   tc,
		Stats: Stats{
			TotalClasses:    len(classes),
			TotalEntries:    totalEntries,
			NumRings:        len(rings),
			EstimatedFinish: finishStr,
			ClashCount:      len(clashes),
		},
	}
}

// ============================================================================
// Ring timing
//
// This is a port of frontend/src/lib/timing.ts, which is the authoritative
// model: the client recomputes times after every drag, so anything Go believes
// that the client does not is simply wrong. Keep the two in step — layoutRing
// mirrors layoutRing, lunchPosition mirrors lunchPosition, LayoutRingSlots
// mirrors recalculateRing.
// ============================================================================

const dayMins = 24 * 60

// layoutRing makes one forward pass over a ring, deriving each class's times
// from the one before it plus the required walk/change gap. It returns new
// slots; the input is not mutated.
//
// A slot carrying PinnedStart re-anchors the pass at that wall-clock time and
// everything after flows on from there. Pinning later than the sequence would
// naturally reach simply stretches the gap — that is idle ring time, and valid.
// Pinning earlier than the previous class can finish is recorded in
// PinOverrunMins and still honoured: the plan is meant to show a conflict the
// user has created, not quietly refuse to represent it.
//
// A class that shares a course walk with the one before it starts the moment
// that one ends (see walks.go). WalksWithPrevious on the returned slots is the
// checked answer, so it is false wherever the flag broke the rule.
//
// lunchAfter is the slot index the break follows, or -1 for none.
func layoutRing(in []*ClassSlot, start time.Time, tc TimingConfig, lunchAfter, lunchMins int) []*ClassSlot {
	if len(in) == 0 {
		return nil
	}

	out := make([]*ClassSlot, len(in))
	cur := start
	links := sharedWalkLinks(in, lunchAfter)

	for i, slot := range in {
		gap := 0
		if i > 0 && !links[i] {
			gap = tc.GapMins(in[i-1].Class, slot.Class)
		}
		breakMins := 0

		if lunchAfter >= 0 && i == lunchAfter+1 {
			// Handlers walk the next course during the break, so the walk is
			// waived. A course change still has to happen once the break ends.
			gap -= tc.walkMins()
			if gap < 0 {
				gap = 0
			}
			breakMins = lunchMins
		}

		earliest := cur
		if i > 0 {
			earliest = cur.Add(time.Duration(gap+breakMins) * time.Minute)
		}

		st := earliest
		overrun := 0
		if pin, ok := parsePinTime(slot.PinnedStart, start); ok {
			st = pin
			if st.Before(earliest) {
				overrun = int(earliest.Sub(st).Minutes())
			}
		}

		cur = st.Add(tc.RunDuration(slot.Class.Entries, slot.Class.Type))

		out[i] = &ClassSlot{
			Class:           slot.Class,
			StartTime:       st,
			EndTime:         cur,
			GapMins:         gap,
			LunchBreakAfter: lunchAfter >= 0 && i == lunchAfter,
			PinnedStart:     slot.PinnedStart,
			PinOverrunMins:  overrun,

			WalksWithPrevious: links[i],
		}
	}
	return out
}

// parsePinTime reads a "HH:MM" pin onto the ring's own day. On a ring that runs
// past midnight, a pin earlier than the ring start is read forward rather than
// back into the small hours.
func parsePinTime(s string, start time.Time) (time.Time, bool) {
	if s == "" {
		return time.Time{}, false
	}
	t, err := time.Parse("15:04", strings.TrimSpace(s))
	if err != nil {
		return time.Time{}, false
	}
	pin := time.Date(start.Year(), start.Month(), start.Day(), t.Hour(), t.Minute(), 0, 0, start.Location())
	if pin.Before(start) {
		pin = pin.Add(dayMins * time.Minute)
	}
	return pin, true
}

// lunchPosition returns the slot index the lunch break follows: the manually
// dragged position when set, otherwise the class boundary whose end time sits
// closest to 13:00. Returns -1 when no boundary falls in the 11:00–13:00 window.
//
// The automatic break never goes inside a shared walk, because people would walk
// the course long before they run it. If the only boundaries in the window are
// inside one, the break goes to the nearest boundary outside it, even though
// that is outside the window: a break at 13:10 is better than none.
//
// Inputs: manual is the chosen slot index, or nil (no value) for automatic; laid
// is the ring timed without a break, e.g. ten slots from 08:30; start is when
// the ring opens.
func lunchPosition(manual *int, laid []*ClassSlot, start time.Time) int {
	if manual != nil && *manual >= 0 && *manual < len(laid)-1 {
		return *manual
	}

	at := func(h int) time.Time {
		return time.Date(start.Year(), start.Month(), start.Day(), h, 0, 0, 0, start.Location())
	}
	lunch, windowMin, windowMax := at(13), at(11), at(13)

	inWindow := func(t time.Time) bool { return !t.Before(windowMin) && !t.After(windowMax) }

	// nearest returns the boundary outside any shared walk whose end time is
	// closest to 13:00, or -1. It is a closure: a function defined inside
	// another, which can use that function's variables (laid, lunch) directly.
	nearest := func(windowOnly bool) int {
		found := -1
		best := time.Duration(1<<63 - 1) // the largest possible duration
		for i := 0; i < len(laid)-1; i++ {
			end := laid[i].EndTime
			if laid[i+1].WalksWithPrevious || (windowOnly && !inWindow(end)) {
				continue
			}
			if d := absDuration(end.Sub(lunch)); d < best {
				best, found = d, i
			}
		}
		return found
	}

	if i := nearest(true); i != -1 {
		return i
	}
	for i := 0; i < len(laid)-1; i++ {
		if laid[i+1].WalksWithPrevious && inWindow(laid[i].EndTime) {
			return nearest(false)
		}
	}
	return -1
}

// LayoutRingSlots assigns clock times to an ordered slot list, resolving the
// lunch break. lunchEnabled nil inherits from tc.LunchBreakMins; manualLunch nil
// means auto-place the break.
//
// Auto-detecting the lunch boundary needs times, and the times depend on the
// break. A provisional pass without the break resolves the circularity; the real
// layout is then a second pass with the break folded in as extra gap. Laying out
// twice rather than shifting a computed result is what keeps pins correct — a
// shift would drag pinned classes off their wall-clock times.
func LayoutRingSlots(slots []*ClassSlot, start time.Time, tc TimingConfig, lunchEnabled *bool, manualLunch *int) []*ClassSlot {
	if len(slots) == 0 {
		return nil
	}

	lb := tc.LunchBreakMins
	active := lb > 0
	if lunchEnabled != nil {
		active = *lunchEnabled
	}

	provisional := layoutRing(slots, start, tc, -1, 0)
	if !active || lb <= 0 || len(provisional) < 2 {
		return provisional
	}

	breakAfter := lunchPosition(manualLunch, provisional, start)
	if breakAfter == -1 {
		return provisional
	}
	return layoutRing(slots, start, tc, breakAfter, lb)
}

// RecalculateRing re-times a ring in place from its own start time and lunch
// settings. Mirrors recalculateRing in timing.ts.
func RecalculateRing(ring *Ring, tc TimingConfig) []*ClassSlot {
	start := parseTimeStr(ring.StartTimeStr)
	return LayoutRingSlots(ring.Slots, start, tc, ring.LunchBreakEnabled, ring.LunchBreakPosition)
}

// timeRing is the convenience path for callers that hold an ordered class list
// with no pins and no shared walks — the v1 generator.
func timeRing(classes []*Class, start time.Time, tc TimingConfig) []*ClassSlot {
	slots := make([]*ClassSlot, len(classes))
	for i, c := range classes {
		slots[i] = &ClassSlot{Class: c}
	}
	return LayoutRingSlots(slots, start, tc, nil, nil)
}

func absDuration(d time.Duration) time.Duration {
	if d < 0 {
		return -d
	}
	return d
}

// ============================================================================
// Cost function
// ============================================================================

func evaluate(layouts []ringLayout, tc TimingConfig, start time.Time, w Weights, totalEntries int) (float64, [][]*ClassSlot) {
	slotsByRing := make([][]*ClassSlot, len(layouts))
	for i, rl := range layouts {
		slotsByRing[i] = timeRing(rl.classes(), start, tc)
	}

	var cost float64

	// Structure costs, per ring.
	target := 0.0
	if len(layouts) > 0 {
		target = float64(totalEntries) / float64(len(layouts))
	}
	for i, rl := range layouts {
		cls := rl.classes()
		seenAg, seenJu := false, false
		for k, c := range cls {
			if discipline(c.Type) == discAgility {
				seenAg = true
			} else {
				seenJu = true
			}
			if k > 0 {
				prev := cls[k-1]
				if c.Type != prev.Type || !equalGrades(c.Grades, prev.Grades) {
					cost += w.CourseChange
				}
				if discipline(c.Type) != discipline(prev.Type) {
					cost += w.DisciplineTransition
				}
			}
		}
		if seenAg && seenJu {
			cost += w.MixedRingDiscipline
		}
		cost += w.BalanceDevPerEntry * math.Abs(float64(rl.entries())-target)
		_ = i
	}

	// Clash cost: overlapping minutes between conflicting classes in different rings.
	for a := 0; a < len(slotsByRing); a++ {
		for b := a + 1; b < len(slotsByRing); b++ {
			for _, sa := range slotsByRing[a] {
				for _, sb := range slotsByRing[b] {
					if slotsClash(sa, sb) {
						cost += w.ClashMinute * overlapMinutes(sa.StartTime, sa.EndTime, sb.StartTime, sb.EndTime)
					}
				}
			}
		}
	}
	// Day-span cost: for each (height, grade) cohort — the set of classes a
	// single dog of that height and grade could enter — penalise the spread
	// between the cohort's earliest start and latest end. Keeps a competitor's
	// eligible classes from being scattered across the whole day (the "ran first
	// then waited until late afternoon" problem). Open classes are excluded:
	// they never share a dog with G/C classes.
	if w.DaySpanMinute > 0 {
		type span struct{ min, max time.Time }
		cohorts := make(map[[2]int]*span) // key: {heightCode, grade}
		hcode := func(h Height) int {
			for i, sh := range standardHeightOrder {
				if sh == h {
					return i
				}
			}
			return len(standardHeightOrder)
		}
		for _, slots := range slotsByRing {
			for _, s := range slots {
				if s.Class.IsOpen() {
					continue
				}
				for _, g := range s.Class.Grades {
					key := [2]int{hcode(s.Class.Height), g}
					cur, ok := cohorts[key]
					if !ok {
						cohorts[key] = &span{s.StartTime, s.EndTime}
						continue
					}
					if s.StartTime.Before(cur.min) {
						cur.min = s.StartTime
					}
					if s.EndTime.After(cur.max) {
						cur.max = s.EndTime
					}
				}
			}
		}
		for _, sp := range cohorts {
			cost += w.DaySpanMinute * sp.max.Sub(sp.min).Minutes()
		}
	}
	return cost, slotsByRing
}

func overlapMinutes(aStart, aEnd, bStart, bEnd time.Time) float64 {
	start := aStart
	if bStart.After(start) {
		start = bStart
	}
	end := aEnd
	if bEnd.Before(end) {
		end = bEnd
	}
	d := end.Sub(start).Minutes()
	if d < 0 {
		return 0
	}
	return d
}

// ============================================================================
// Local search (steepest descent: relocate / reorder / swap blocks)
// ============================================================================

// localSearchWithRestarts runs steepest descent from the constructive seed and
// from several shuffled starts, keeping the cheapest result.
func localSearchWithRestarts(seed []ringLayout, restarts int, tc TimingConfig, start time.Time, w Weights, totalEntries int) []ringLayout {
	best := localSearch(seed, tc, start, w, totalEntries)
	bestCost, _ := evaluate(best, tc, start, w, totalEntries)

	rng := rand.New(rand.NewSource(1)) // fixed seed → reproducible plans
	for k := 0; k < restarts; k++ {
		cand := localSearch(perturbLayouts(seed, rng), tc, start, w, totalEntries)
		if c, _ := evaluate(cand, tc, start, w, totalEntries); c < bestCost-1e-9 {
			best, bestCost = cand, c
		}
	}
	return best
}

// perturbLayouts produces a randomised starting layout: each block is reassigned
// to a random ring of its own discipline, in random order. Disciplines are
// walked in fixed order so the result depends only on the RNG state.
func perturbLayouts(seed []ringLayout, rng *rand.Rand) []ringLayout {
	out := cloneLayouts(seed)
	for i := range out {
		out[i].blocks = nil
	}
	var ringsByDisc [2][]int
	for i := range out {
		ringsByDisc[out[i].discipline] = append(ringsByDisc[out[i].discipline], i)
	}
	var blocksByDisc [2][]*CourseBlock
	for _, rl := range seed {
		for _, b := range rl.blocks {
			blocksByDisc[rl.discipline] = append(blocksByDisc[rl.discipline], b)
		}
	}
	for disc := 0; disc < 2; disc++ {
		bs := append([]*CourseBlock(nil), blocksByDisc[disc]...)
		rings := ringsByDisc[disc]
		if len(rings) == 0 {
			if len(out) == 0 {
				continue
			}
			rings = []int{0}
		}
		rng.Shuffle(len(bs), func(i, j int) { bs[i], bs[j] = bs[j], bs[i] })
		for k, b := range bs {
			out[rings[k%len(rings)]].blocks = append(out[rings[k%len(rings)]].blocks, b)
		}
	}
	return out
}

func localSearch(layouts []ringLayout, tc TimingConfig, start time.Time, w Weights, totalEntries int) []ringLayout {
	const maxPasses = 60
	current := cloneLayouts(layouts)
	bestCost, _ := evaluate(current, tc, start, w, totalEntries)

	for pass := 0; pass < maxPasses; pass++ {
		improvedThisPass := false
		var bestCand []ringLayout

		consider := func(cand []ringLayout) {
			c, _ := evaluate(cand, tc, start, w, totalEntries)
			if c < bestCost-1e-9 {
				bestCost = c
				bestCand = cand
				improvedThisPass = true
			}
		}

		// Cross-ring relocation: move block (i,p) to (j,q).
		for i := range current {
			for p := range current[i].blocks {
				blk := current[i].blocks[p]
				for j := range current {
					if i == j {
						continue
					}
					for q := 0; q <= len(current[j].blocks); q++ {
						cand := cloneLayouts(current)
						cand[i].blocks = append(cand[i].blocks[:p], cand[i].blocks[p+1:]...)
						cand[j].blocks = insertAt(cand[j].blocks, q, blk)
						consider(cand)
					}
				}
			}
		}

		// Within-ring reorder: move block (i,p) to position q in the same ring.
		for i := range current {
			for p := range current[i].blocks {
				blk := current[i].blocks[p]
				for q := 0; q < len(current[i].blocks); q++ {
					if q == p {
						continue
					}
					cand := cloneLayouts(current)
					b := append(cand[i].blocks[:p], cand[i].blocks[p+1:]...)
					cand[i].blocks = insertAt(b, q, blk)
					consider(cand)
				}
			}
		}

		// Cross-ring swap.
		for i := range current {
			for p := range current[i].blocks {
				for j := i + 1; j < len(current); j++ {
					for q := range current[j].blocks {
						cand := cloneLayouts(current)
						cand[i].blocks[p], cand[j].blocks[q] = cand[j].blocks[q], cand[i].blocks[p]
						consider(cand)
					}
				}
			}
		}

		if !improvedThisPass {
			break
		}
		current = bestCand
	}
	return current
}

func insertAt(s []*CourseBlock, idx int, x *CourseBlock) []*CourseBlock {
	if idx > len(s) {
		idx = len(s)
	}
	out := make([]*CourseBlock, 0, len(s)+1)
	out = append(out, s[:idx]...)
	out = append(out, x)
	out = append(out, s[idx:]...)
	return out
}

// ============================================================================
// Final clash report (unchanged behaviour)
// ============================================================================

func detectClashes(rings []*Ring) []Clash {
	var clashes []Clash
	for i := 0; i < len(rings); i++ {
		for j := i + 1; j < len(rings); j++ {
			for _, sa := range rings[i].Slots {
				for _, sb := range rings[j].Slots {
					if slotsClash(sa, sb) {
						clashes = append(clashes, Clash{
							RingA: rings[i].Number, ClassA: sa.Class.Number, NameA: sa.Class.Name,
							RingB: rings[j].Number, ClassB: sb.Class.Number, NameB: sb.Class.Name,
						})
					}
				}
			}
		}
	}
	return clashes
}
