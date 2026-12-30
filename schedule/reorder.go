package schedule

import (
	"math/rand"
	"slices"
	"sort"
	"strconv"
	"time"
)

// ============================================================================
// Reorder-only optimisation
//
// Ring membership is frozen. The only freedoms are the order of course blocks
// within a ring, and whether each block runs its heights forward or reversed
// (the "snaking" in GLOSSARY.md). Because blocks are atomic, a ring with b
// blocks has exactly b-1 course changes whatever the order, so ring duration —
// and therefore finish time and entry balance — is invariant. (The exception is
// a board with one course split across the ring: grouping it removes a rebuild.)
// Only clash overlap and competitor day-span are on the table.
//
// Everything is measured against the board exactly as the manager sent it. Each
// ring's candidate set includes that board order itself, which is also where
// the descent starts, so "before" is the plan on screen and leaving a ring alone
// is always an option.
//
// Rings are coupled: reordering ring i changes its clashes against every other
// ring. The solve is block coordinate descent — each ring is solved EXACTLY
// (exhaustively over its candidate set) while the others are held fixed, and
// sweeps repeat until no ring wants to move.
// ============================================================================

// ReorderOptions tunes the solve. Zero value gives sensible defaults.
type ReorderOptions struct {
	// MaxSweeps caps coordinate-descent passes over the rings. 0 → 20.
	MaxSweeps int

	// FrozenRings holds ring numbers that must not be touched. Note that a
	// re-solve with rings frozen descends from the manager's current order for
	// the rest, not from the previous proposal, so it can land on a different
	// (and worse) plan — warm-start from that proposal before exposing this in
	// the UI again.
	FrozenRings map[int]bool

	// DaySpanBucketMins quantises the day-span tie-break so that only material
	// improvements outrank "change as little as possible". 0 → 30.
	DaySpanBucketMins int

	// CandidateCap is the largest exhaustive candidate set to enumerate for one
	// ring. Above it the ring falls back to a local neighbourhood and the solve
	// is no longer exact for that ring. 0 → 300000.
	CandidateCap int

	// ClashCountWeight prices one clashing pair, in minutes, so that the cost
	// trades day-span against the number of clashes rather than against clash
	// minutes. Minutes are only a proxy — shaving a clash from 12 overlapping
	// minutes to 8 helps nobody, but under a minutes-only cost it will still be
	// bought with day-span. 0 (default) leaves the cost on minutes alone.
	ClashCountWeight float64

	// DaySpanWeight blends competitor day-span into the primary objective:
	//
	//	cost = ClashCountWeight × clashes + clashMinutes + DaySpanWeight × daySpanMinutes
	//
	// 0 (the default) leaves day-span as a pure tie-break, which in practice
	// almost never fires because exact ties in clash-minutes are rare. Raising it
	// lets the solve trade clash minutes for a shorter competitor day.
	DaySpanWeight float64

	// Restarts is how many randomised restarts to run in addition to the descent
	// from the manager's existing order, keeping the cheapest result. 0 → 8;
	// negative → none, which makes the solve a single descent.
	Restarts int

	// ClashCountFirst makes the number of clashing pairs the strict primary
	// objective, with cost (above) only breaking ties beneath it. Minimising
	// minutes rather than count over-constrains — going from 12 clash-minutes to
	// 8 is worth nothing when both are one clash, but it costs day-span to buy.
	// A step function needs no gradient here because the per-ring solve is
	// exhaustive rather than a local search.
	ClashCountFirst bool
}

func (o ReorderOptions) maxSweeps() int {
	if o.MaxSweeps <= 0 {
		return 20
	}
	return o.MaxSweeps
}

func (o ReorderOptions) daySpanBucket() float64 {
	if o.DaySpanBucketMins <= 0 {
		return 30
	}
	return float64(o.DaySpanBucketMins)
}

func (o ReorderOptions) restarts() int {
	if o.Restarts < 0 {
		return 0
	}
	if o.Restarts == 0 {
		return 8
	}
	return o.Restarts
}

func (o ReorderOptions) candidateCap() int {
	if o.CandidateCap <= 0 {
		return 300000
	}
	return o.CandidateCap
}

// RingReorder is one ring's part of the proposal — enough for the read-only
// diff the manager sees before applying the proposal whole.
type RingReorder struct {
	RingNumber int    `json:"ringNumber"`
	Changed    bool   `json:"changed"`
	Frozen     bool   `json:"frozen"`
	Exact      bool   `json:"exact"`  // false when the candidate cap forced a heuristic
	Before     []int  `json:"before"` // class numbers, original order
	After      []int  `json:"after"`  // class numbers, proposed order
	BlockCount int    `json:"blockCount"`
	Candidates int    `json:"candidates"`
	Note       string `json:"note,omitempty"`

	// When this ring's last class ends, on the board and under the proposal.
	// Reported per ring because the day's overall finish hides a change in any
	// ring that is not the last to finish.
	FinishBefore string `json:"finishBefore"`
	FinishAfter  string `json:"finishAfter"`

	// FinishReasons explains a moved finish; see the Finish* constants. Empty
	// when the finish holds, or when it moved for none of the known reasons.
	FinishReasons []string `json:"finishReasons,omitempty"`
}

// Why a ring's finish time can move. Reordering keeps a ring's classes, and its
// number of course changes once each course runs together, so only these shift
// how long the ring takes.
const (
	// A course the board ran split across the ring now runs together, removing
	// a rebuild.
	FinishCourseGrouped = "courseGrouped"
	// The automatic lunch break no longer fits: no class ends in its window.
	FinishLunchDropped = "lunchDropped"
	// The automatic lunch break now fits where it did not before.
	FinishLunchAdded = "lunchAdded"
)

// UnavoidableClash is a clash that survived the solve together with the reason
// it cannot be reordered away. "Unavoidable" is proved per-ring: no position in
// the named ring's candidate set avoids the other class at its current time.
type UnavoidableClash struct {
	Clash
	Reason string `json:"reason"`
}

// ReorderResult reports what the solve achieved.
type ReorderResult struct {
	ClashesBefore      int                `json:"clashesBefore"`
	ClashesAfter       int                `json:"clashesAfter"`
	ClashMinutesBefore float64            `json:"clashMinutesBefore"`
	ClashMinutesAfter  float64            `json:"clashMinutesAfter"`
	DaySpanBefore      float64            `json:"daySpanBefore"`
	DaySpanAfter       float64            `json:"daySpanAfter"`
	Sweeps             int                `json:"sweeps"`
	Rings              []RingReorder      `json:"rings"`
	Unavoidable        []UnavoidableClash `json:"unavoidable"`

	// Cleared lists the clashes on the board that the new order removes, e.g.
	// {RingA: 1, ClassA: 12, NameA: "Agility", RingB: 4, ClassB: 14, NameB:
	// "Jumping"}. Added lists the clashes the new order creates that the board
	// does not have; an option that trades clashes for shorter days can add
	// some. Together they let the organiser check the headline numbers against
	// the clashes they can see on their own board, without needing the new
	// order itself. Both are empty (nil, sent as JSON null) when nothing
	// changes.
	Cleared []Clash `json:"cleared"`
	Added   []Clash `json:"added"`

	// FinishBefore/FinishAfter exist to check the invariance claim rather than
	// to be displayed. They should be equal; if they are not, the input ring had
	// a course block split across non-adjacent positions and grouping it changed
	// the course-change count.
	FinishBefore string `json:"finishBefore"`
	FinishAfter  string `json:"finishAfter"`
}

// ============================================================================
// Blocks within a ring
// ============================================================================

// ringBlocks groups a ring's classes into course blocks, in board order.
func ringBlocks(ring *Ring) []*CourseBlock {
	return courseBlocks(slotsToClasses(ring.Slots))
}

// snakeHeightOrder is descending physical jump height: Large 600, Intermediate
// 500, Medium 400, Small 300, Micro 200 (all in mm). Published ring plans from
// three different organisers run Large to Small in exactly this order (or
// exactly reversed), because the point of snaking is that the jumps are already
// near the right height when the next block starts. Micro is the smallest
// height, so it continues the same descent after Small.
//
// This deliberately differs from standardHeightOrder (Lge, Med, Sml, Int), which
// is catalogue order, puts Intermediate last and has no Micro. Changing that
// list would alter the v1 Schedule() output, so the reorder solver keeps its own.
var snakeHeightOrder = []Height{HeightLarge, HeightIntermediate, HeightMedium, HeightSmall, HeightMicro}

// heightPos gives a block-internal sort position for a height. Unknown heights
// (Anysize, and the numeric IFCS heights that appear in special classes) sort
// last, keeping them in their existing relative order.
func heightPos(h Height) int {
	for i, sh := range snakeHeightOrder {
		if sh == h {
			return i
		}
	}
	return len(snakeHeightOrder)
}

// orderedBlockClasses lays a block's classes out in canonical height order, or
// exactly reversed. A block with KeepOrder set runs in its listed order instead
// of the canonical one, or that order reversed, so classes that walk the course
// together stay next to each other either way.
func orderedBlockClasses(b *CourseBlock, reverse bool) []*Class {
	out := append([]*Class(nil), b.Classes...)
	if b.KeepOrder {
		if reverse {
			// Reverse swaps the items of the slice in place: [1 2 3] becomes
			// [3 2 1]. `out` is already a copy, so the block is not changed.
			slices.Reverse(out)
		}
		return out
	}
	sort.SliceStable(out, func(i, j int) bool {
		pi, pj := heightPos(out[i].Height), heightPos(out[j].Height)
		if reverse {
			return pj < pi
		}
		return pi < pj
	})
	return out
}

// blockAnchors marks blocks holding a pinned class. A pin is the strongest
// signal a manager can give — "this runs at 11:00, non-negotiable" — so its
// block is fixed at its position, and it never flips height direction either,
// since that would move the pinned class inside the block.
func blockAnchors(blocks []*CourseBlock, pinned map[*Class]bool) []bool {
	out := make([]bool, len(blocks))
	for i, b := range blocks {
		for _, c := range b.Classes {
			if pinned[c] {
				out[i] = true
				break
			}
		}
	}
	return out
}

// permutableSegments returns the maximal runs of consecutive non-anchored block
// positions. Each run permutes independently and nothing crosses an anchor, so k
// pins turn one ring into k+1 smaller sub-problems — the search gets easier, not
// harder, and the manager's instruction is structurally impossible to violate.
func permutableSegments(anchored []bool) [][]int {
	var segs [][]int
	var cur []int
	flush := func() {
		if len(cur) > 0 {
			segs = append(segs, cur)
		}
		cur = nil
	}
	for i, a := range anchored {
		if a {
			flush()
			continue
		}
		cur = append(cur, i)
	}
	flush()
	return segs
}

// candidate is one ordering of a ring: either the ring exactly as it stands on
// the board (asIs), or a permutation of block indices plus a bitmask of which
// blocks run their heights reversed (bit k = block index k).
//
// The board order is its own candidate because it is not always expressible as
// a permutation: a manager may run a course's heights in a non-canonical order,
// or split a course across the ring. An asIs candidate still carries the
// identity permutation, so a neighbourhood search can step away from it.
type candidate struct {
	asIs bool
	perm []int
	dirs uint
}

func boardCandidate(blocks int) candidate {
	c := candidate{asIs: true, perm: make([]int, blocks)}
	for k := range c.perm {
		c.perm[k] = k
	}
	return c
}

func (c candidate) clone() candidate {
	return candidate{asIs: c.asIs, perm: append([]int(nil), c.perm...), dirs: c.dirs}
}

func (c candidate) same(o candidate) bool {
	if c.asIs || o.asIs {
		return c.asIs == o.asIs
	}
	return c.dirs == o.dirs && sameOrder(c.perm, o.perm)
}

func (c candidate) classes(blocks []*CourseBlock) []*Class {
	out := make([]*Class, 0, 8)
	for _, idx := range c.perm {
		out = append(out, orderedBlockClasses(blocks[idx], c.dirs&(1<<uint(idx)) != 0)...)
	}
	return out
}

// enumerateCandidates returns every legal block permutation × direction mask, or
// nil when that would exceed cap. Permutations are confined to segments, so
// pinned blocks keep both their position and their direction. Direction masks
// only vary for blocks with more than one class — flipping a one-class block is
// a no-op.
func enumerateCandidates(blocks []*CourseBlock, segs [][]int, anchored []bool, cap int) []candidate {
	n := len(blocks)
	if n == 0 {
		return nil
	}

	var flippable []int
	for i, b := range blocks {
		if len(b.Classes) > 1 && !anchored[i] {
			flippable = append(flippable, i)
		}
	}

	masks := 1 << uint(len(flippable))
	total := masks
	for _, s := range segs {
		total *= factorial(len(s))
		if total <= 0 || total > cap {
			return nil
		}
	}
	if total <= 0 || total > cap {
		return nil
	}

	segPerms := make([][][]int, len(segs))
	for k, s := range segs {
		segPerms[k] = permutations(len(s))
	}

	identity := make([]int, n)
	for i := range identity {
		identity[i] = i
	}

	out := make([]candidate, 0, total)
	pick := make([]int, len(segs)) // which permutation each segment is using

	for {
		perm := append([]int(nil), identity...)
		for k, s := range segs {
			p := segPerms[k][pick[k]]
			for pos, slotIdx := range s {
				perm[slotIdx] = s[p[pos]]
			}
		}

		for mask := 0; mask < masks; mask++ {
			var dirs uint
			for k, blockIdx := range flippable {
				if mask&(1<<uint(k)) != 0 {
					dirs |= 1 << uint(blockIdx)
				}
			}
			out = append(out, candidate{perm: perm, dirs: dirs})
		}

		// Odometer over the segments' permutation choices.
		k := 0
		for ; k < len(segs); k++ {
			pick[k]++
			if pick[k] < len(segPerms[k]) {
				break
			}
			pick[k] = 0
		}
		if k == len(segs) {
			break
		}
	}
	return out
}

// neighbourhoodCandidates is the fallback when the exhaustive set is too large:
// the incumbent plus every pairwise swap within a segment and every legal
// direction flip. Coordinate descent over this is hill-climbing, not exact.
func neighbourhoodCandidates(base candidate, blocks []*CourseBlock, segs [][]int, anchored []bool) []candidate {
	out := []candidate{base.clone()}
	for _, s := range segs {
		for i := 0; i < len(s); i++ {
			for j := i + 1; j < len(s); j++ {
				c := base.clone()
				c.asIs = false
				c.perm[s[i]], c.perm[s[j]] = c.perm[s[j]], c.perm[s[i]]
				out = append(out, c)
			}
		}
	}
	for i, b := range blocks {
		if len(b.Classes) < 2 || anchored[i] {
			continue
		}
		c := base.clone()
		c.asIs = false
		c.dirs ^= 1 << uint(i)
		out = append(out, c)
	}
	return out
}

func factorial(n int) int {
	r := 1
	for i := 2; i <= n; i++ {
		r *= i
		if r > 1<<30 {
			return 1 << 30
		}
	}
	return r
}

func permutations(n int) [][]int {
	idx := make([]int, n)
	for i := range idx {
		idx[i] = i
	}
	var out [][]int
	var rec func(k int)
	rec = func(k int) {
		if k == n {
			out = append(out, append([]int(nil), idx...))
			return
		}
		for i := k; i < n; i++ {
			idx[k], idx[i] = idx[i], idx[k]
			rec(k + 1)
			idx[k], idx[i] = idx[i], idx[k]
		}
	}
	rec(0)
	return out
}

// ============================================================================
// Objective
// ============================================================================

// clashesBetween totals overlapping minutes and counts clashing pairs between
// two rings' slots. Count is what a competitor experiences — one clash ruins
// their day whether it overlaps by one minute or ninety — while minutes give a
// finer discriminator beneath it.
func clashesBetween(a, b []*ClassSlot) (mins float64, count int) {
	for _, sa := range a {
		for _, sb := range b {
			if slotsClash(sa, sb) {
				mins += overlapMinutes(sa.StartTime, sa.EndTime, sb.StartTime, sb.EndTime)
				count++
			}
		}
	}
	return mins, count
}

// clashMinutesBetween totals overlapping minutes between two rings' slots.
func clashMinutesBetween(a, b []*ClassSlot) float64 {
	mins, _ := clashesBetween(a, b)
	return mins
}

// daySpanMinutes totals, across every (height, grade) cohort, the spread from
// the cohort's earliest start to its latest end. A dog has one height and one
// grade, so a large spread means that competitor waits around all day. Open
// classes are excluded — an Anysize dog is not also in a G/C class.
func daySpanMinutes(slotsByRing [][]*ClassSlot) float64 {
	type span struct{ min, max time.Time }
	cohorts := make(map[[2]int]*span)

	for _, slots := range slotsByRing {
		for _, s := range slots {
			if s.Class.IsOpen() {
				continue
			}
			for _, g := range s.Class.Grades {
				key := [2]int{heightPos(s.Class.Height), g}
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

	var total float64
	for _, sp := range cohorts {
		total += sp.max.Sub(sp.min).Minutes()
	}
	return total
}

// score is the lexicographic objective for one candidate, in priority order:
// clash count (only when ClashCountFirst), then the blended cost, then day-span
// quantised into buckets so only a material improvement counts, then how many
// classes moved from where they sit on the board.
//
// When DaySpanWeight is 0 the cost is just clash minutes and daySpanBkt is the
// only place day-span can influence anything.
type score struct {
	clashCount int
	cost       float64
	daySpanBkt int
	moved      int
}

// newScore is the one place the objective is priced, so the per-ring descent and
// the comparison between restarts can never rank plans differently:
//
//	cost = ClashCountWeight × clashes + clashMinutes + DaySpanWeight × daySpan
func newScore(opts ReorderOptions, clashCount int, clashMins, daySpan float64, moved int) score {
	return score{
		clashCount: clashCount,
		cost:       opts.ClashCountWeight*float64(clashCount) + clashMins + opts.DaySpanWeight*daySpan,
		daySpanBkt: int(daySpan / opts.daySpanBucket()),
		moved:      moved,
	}
}

func (s score) better(t score, countFirst bool) bool {
	if countFirst && s.clashCount != t.clashCount {
		return s.clashCount < t.clashCount
	}
	if s.cost != t.cost {
		return s.cost < t.cost
	}
	if s.daySpanBkt != t.daySpanBkt {
		return s.daySpanBkt < t.daySpanBkt
	}
	return s.moved < t.moved
}

// ============================================================================
// Solve
// ============================================================================

// solveEnv is everything a descent needs that does not change between restarts.
type solveEnv struct {
	day    *DayPlan
	tc     TimingConfig
	opts   ReorderOptions
	starts []time.Time
	blocks [][]*CourseBlock
	board  [][]*Class // per ring: classes in the order the manager sent them

	segments [][][]int // per ring: block positions that may permute together
	anchored [][]bool  // per ring: block positions fixed by a pin

	// slotOf recovers a class's original slot, which carries its PinnedStart.
	// Reordering must never drop a pin.
	slotOf []map[*Class]*ClassSlot

	// lunchAnchor is the class the manager's manually-placed lunch break follows,
	// or nil when the break is auto-placed. LunchBreakPosition is a slot INDEX,
	// so reordering would otherwise leave it pointing at whatever class happens
	// to land there — anchoring to the class itself is what keeps the break on
	// the boundary the manager chose.
	lunchAnchor []*Class

	// walks numbers each ring's shared walks by class (see walkGroups), e.g.
	// walks[0] = {Sml: 1, Med: 1}. Reordering must never separate them.
	walks []map[*Class]int
}

// manualLunch works out where ring i's manually placed lunch break goes when its
// classes run in the given order.
//
// Output: a pointer to the index of the class the break follows, e.g. 3, or nil
// when the break is automatic. (A plain int could not say "no value"; a pointer
// can, by being nil.) The break follows its anchor class, or the last class of
// the anchor's shared walk: reversing a walk of Sml, Med puts Sml after Med, and
// a break anchored to Med would otherwise land between the two.
func (e solveEnv) manualLunch(i int, classes []*Class) *int {
	anchor := e.lunchAnchor[i]
	if anchor == nil {
		return nil
	}
	for k, cl := range classes {
		if cl == anchor {
			idx := endOfWalk(classes, e.walks[i], k)
			return &idx
		}
	}
	return nil
}

// layout materialises a candidate into timed slots, preserving pins and shared
// walks and keeping the lunch break on its anchor class.
func (e solveEnv) layout(i int, c candidate) []*ClassSlot {
	classes := e.board[i]
	if !c.asIs {
		classes = c.classes(e.blocks[i])
	}

	slots := make([]*ClassSlot, len(classes))
	for k, cl := range classes {
		if s, ok := e.slotOf[i][cl]; ok {
			slots[k] = s
		} else {
			slots[k] = &ClassSlot{Class: cl}
		}
	}

	slots = relinkWalks(slots, e.walks[i])
	return LayoutRingSlots(slots, e.starts[i], e.tc, e.day.Rings[i].LunchBreakEnabled, e.manualLunch(i, classes))
}

// moved counts the classes in ring i that no longer sit where they do on the
// board — the "change as little as possible" tie-break.
func (e solveEnv) moved(i int, slots []*ClassSlot) int {
	n := 0
	for k, s := range slots {
		if s.Class != e.board[i][k] {
			n++
		}
	}
	return n
}

// solution is one settled result of coordinate descent.
type solution struct {
	cur       []candidate
	slots     [][]*ClassSlot
	exact     []bool
	candCount []int
	sweeps    int
}

// descend runs block coordinate descent from init: each ring is solved exactly
// over its candidate set while every other ring is held fixed, sweeping until no
// ring wants to move.
func (e solveEnv) descend(init []candidate) solution {
	n := len(e.day.Rings)
	s := solution{
		cur:       make([]candidate, n),
		slots:     make([][]*ClassSlot, n),
		exact:     make([]bool, n),
		candCount: make([]int, n),
	}
	for i := range init {
		s.cur[i] = init[i].clone()
		s.slots[i] = e.layout(i, s.cur[i])
	}

	for sweep := 0; sweep < e.opts.maxSweeps(); sweep++ {
		s.sweeps = sweep + 1
		improved := false

		for i := range e.day.Rings {
			if e.opts.FrozenRings[e.day.Rings[i].Number] || len(e.blocks[i]) < 2 {
				s.exact[i] = true
				continue
			}

			cands := enumerateCandidates(e.blocks[i], e.segments[i], e.anchored[i], e.opts.candidateCap())
			if cands == nil {
				cands = neighbourhoodCandidates(s.cur[i], e.blocks[i], e.segments[i], e.anchored[i])
				s.exact[i] = false
			} else {
				s.exact[i] = true
			}
			// Leaving the ring as it is on the board is always on the table.
			cands = append(cands, boardCandidate(len(e.blocks[i])))
			s.candCount[i] = len(cands)

			bestCand, bestSlots := s.cur[i], s.slots[i]
			bestScore := scoreRing(i, bestSlots, s.slots, e.moved(i, bestSlots), e.opts)

			for _, c := range cands {
				cs := e.layout(i, c)
				sc := scoreRing(i, cs, s.slots, e.moved(i, cs), e.opts)
				if sc.better(bestScore, e.opts.ClashCountFirst) {
					bestScore, bestCand, bestSlots = sc, c, cs
				}
			}

			if !bestCand.same(s.cur[i]) {
				improved = true
			}
			s.cur[i], s.slots[i] = bestCand, bestSlots
		}

		if !improved {
			break
		}
	}
	return s
}

// shuffle produces a randomised starting layout — each ring gets a random block
// permutation and random snake directions, confined to its segments so pinned
// blocks stay put. Frozen rings keep their order.
func (e solveEnv) shuffle(rng *rand.Rand) []candidate {
	out := make([]candidate, len(e.blocks))
	for i := range e.blocks {
		c := boardCandidate(len(e.blocks[i]))
		if e.opts.FrozenRings[e.day.Rings[i].Number] {
			out[i] = c
			continue
		}
		c.asIs = false
		for _, seg := range e.segments[i] {
			vals := make([]int, len(seg))
			for k, pos := range seg {
				vals[k] = c.perm[pos]
			}
			rng.Shuffle(len(vals), func(a, b int) { vals[a], vals[b] = vals[b], vals[a] })
			for k, pos := range seg {
				c.perm[pos] = vals[k]
			}
		}
		for k, blk := range e.blocks[i] {
			if len(blk.Classes) > 1 && !e.anchored[i][k] && rng.Intn(2) == 1 {
				c.dirs |= 1 << uint(k)
			}
		}
		out[i] = c
	}
	return out
}

// evaluate scores a whole settled solution, so restarts can be compared against
// each other. scoreRing is relative to one ring; this is the global equivalent.
func (e solveEnv) evaluate(s solution) score {
	var mins float64
	count, moved := 0, 0
	for i := 0; i < len(s.slots); i++ {
		moved += e.moved(i, s.slots[i])
		for j := i + 1; j < len(s.slots); j++ {
			m, c := clashesBetween(s.slots[i], s.slots[j])
			mins += m
			count += c
		}
	}
	return newScore(e.opts, count, mins, daySpanMinutes(s.slots), moved)
}

// Reorder solves a day plan in place-free fashion: it returns a result and a
// reordered copy of the day's rings, leaving the input untouched.
func Reorder(day *DayPlan, tc TimingConfig, opts ReorderOptions) (*ReorderResult, []*Ring) {
	n := len(day.Rings)
	if n == 0 {
		return &ReorderResult{}, nil
	}

	starts := make([]time.Time, n)
	blocks := make([][]*CourseBlock, n)
	board := make([][]*Class, n)
	seed := make([]candidate, n)
	slots := make([][]*ClassSlot, n)
	segments := make([][][]int, n)
	anchored := make([][]bool, n)
	slotOf := make([]map[*Class]*ClassSlot, n)
	lunchAnchor := make([]*Class, n)
	walks := make([]map[*Class]int, n)

	for i, ring := range day.Rings {
		starts[i] = parseTimeStr(ring.StartTimeStr)
		blocks[i] = ringBlocks(ring)

		// Re-timing the ring first drops any flag that breaks the rule, so only
		// real shared walks are numbered. A course holding one keeps the
		// manager's height order, or runs it exactly in reverse.
		walks[i] = walkGroups(RecalculateRing(ring, tc))
		for _, b := range blocks[i] {
			for _, c := range b.Classes {
				if walks[i][c] != 0 {
					b.KeepOrder = true
					break
				}
			}
		}

		pinned := make(map[*Class]bool)
		slotOf[i] = make(map[*Class]*ClassSlot, len(ring.Slots))
		for _, s := range ring.Slots {
			board[i] = append(board[i], s.Class)
			slotOf[i][s.Class] = s
			if s.PinnedStart != "" {
				pinned[s.Class] = true
			}
		}

		// Anchor the manual lunch break to the class it currently follows, so the
		// break travels with that boundary instead of with a stale index.
		if p := ring.LunchBreakPosition; p != nil && *p >= 0 && *p < len(ring.Slots) {
			lunchAnchor[i] = ring.Slots[*p].Class
		}

		anchored[i] = blockAnchors(blocks[i], pinned)
		segments[i] = permutableSegments(anchored[i])

		seed[i] = boardCandidate(len(blocks[i]))
	}

	env := solveEnv{
		day: day, tc: tc, opts: opts,
		starts: starts, blocks: blocks, board: board,
		segments: segments, anchored: anchored,
		slotOf: slotOf, lunchAnchor: lunchAnchor, walks: walks,
	}

	for i := range day.Rings {
		slots[i] = env.layout(i, seed[i])
	}

	// "Before" is the board as sent, laid out on freshly computed times rather
	// than whatever times arrived on the slots, so the before/after comparison is
	// like-for-like even if the client's cached times are stale.
	before := slots
	clashMinsBefore := totalClashMinutes(slots)
	daySpanBefore := daySpanMinutes(slots)

	// --- Descend from the manager's existing order, then from randomised
	//     restarts, keeping the cheapest. Coordinate descent settles wherever it
	//     first stops improving, and with a blended objective those local optima
	//     differ enough that the clash count is not even monotonic in the weights
	//     — restarts are what make the result stable enough to expose as a
	//     tunable control. The RNG is seeded fixed so a plan always solves the
	//     same way. ---
	best := env.descend(seed)
	bestScore := env.evaluate(best)

	rng := rand.New(rand.NewSource(1))
	for k := 0; k < opts.restarts(); k++ {
		cand := env.descend(env.shuffle(rng))
		if sc := env.evaluate(cand); sc.better(bestScore, opts.ClashCountFirst) {
			best, bestScore = cand, sc
		}
	}

	slots, exact, candCount, sweeps := best.slots, best.exact, best.candCount, best.sweeps

	// --- Materialise the reordered rings, moving each manual lunch break to
	//     wherever its anchor class ended up. ---
	out := make([]*Ring, n)
	for i, ring := range day.Rings {
		r := *ring
		r.Slots = slots[i]
		if lunchAnchor[i] != nil {
			r.LunchBreakPosition = env.manualLunch(i, slotsToClasses(slots[i]))
		}
		out[i] = &r
	}

	// Every clash on the board, and every clash under the new order. Ring
	// membership never changes, so a pair of classes that clashes in both
	// lists is the same clash, and the difference between them is exactly
	// what the reorder clears and adds.
	boardClashes := detectClashesFromSlots(day.Rings, before)
	newClashes := detectClashes(out)

	res := &ReorderResult{
		ClashesBefore:      len(boardClashes),
		ClashesAfter:       len(newClashes),
		Cleared:            clashesNotIn(boardClashes, newClashes),
		Added:              clashesNotIn(newClashes, boardClashes),
		ClashMinutesBefore: clashMinsBefore,
		ClashMinutesAfter:  totalClashMinutes(slots),
		DaySpanBefore:      daySpanBefore,
		DaySpanAfter:       daySpanMinutes(slots),
		Sweeps:             sweeps,
		FinishBefore:       finishTime(before),
		FinishAfter:        finishTime(slots),
	}

	for i, ring := range day.Rings {
		rr := RingReorder{
			RingNumber: ring.Number,
			Frozen:     opts.FrozenRings[ring.Number],
			Exact:      exact[i],
			Before:     classNumbers(before[i]),
			After:      classNumbers(slots[i]),
			BlockCount: len(blocks[i]),
			Candidates: candCount[i],
		}
		rr.Changed = !sameOrder(rr.Before, rr.After)
		rr.FinishBefore, rr.FinishAfter = ringFinish(before[i]), ringFinish(slots[i])
		if rr.FinishBefore != rr.FinishAfter {
			rr.FinishReasons = finishReasons(before[i], slots[i])
		}
		if !exact[i] {
			rr.Note = "candidate cap exceeded — solved heuristically, not proved optimal"
		}
		res.Rings = append(res.Rings, rr)
	}

	res.Unavoidable = proveUnavoidable(out, env)
	return res, out
}

// scoreRing evaluates candidate c for ring i against every other ring's current
// layout. Only clashes involving ring i can change, so the rest is constant and
// can be ignored for comparison purposes.
func scoreRing(i int, cSlots []*ClassSlot, slots [][]*ClassSlot, moved int, opts ReorderOptions) score {
	var clashMins float64
	clashCount := 0
	for j := range slots {
		if j == i {
			continue
		}
		mins, count := clashesBetween(cSlots, slots[j])
		clashMins += mins
		clashCount += count
	}

	// Day-span is global, so swap the candidate in before measuring it.
	probe := make([][]*ClassSlot, len(slots))
	copy(probe, slots)
	probe[i] = cSlots
	return newScore(opts, clashCount, clashMins, daySpanMinutes(probe), moved)
}

// proveUnavoidable reports, for each surviving clash, whether reordering either
// of its two rings could have avoided it. The claim is per-ring and exact: no
// candidate ordering of ring A avoids class B at B's current time, and vice
// versa. It is weaker than global unavoidability (moving both rings at once is
// not searched) but everything it reports is true.
func proveUnavoidable(rings []*Ring, e solveEnv) []UnavoidableClash {
	remaining := detectClashes(rings)
	if len(remaining) == 0 {
		return nil
	}

	byNumber := make(map[int]int, len(rings))
	for i, r := range rings {
		byNumber[r.Number] = i
	}

	// avoidable[ringIdx][classNumber] = true if some ordering of that ring puts
	// the class clear of everything it currently clashes with in other rings.
	avoidable := make([]map[int]bool, len(rings))
	for i := range rings {
		avoidable[i] = make(map[int]bool)
		cands := enumerateCandidates(e.blocks[i], e.segments[i], e.anchored[i], e.opts.candidateCap())
		if cands == nil {
			// Cannot prove anything exhaustively for this ring.
			for _, s := range rings[i].Slots {
				avoidable[i][s.Class.Number] = true
			}
			continue
		}
		for _, c := range append(cands, boardCandidate(len(e.blocks[i]))) {
			cs := e.layout(i, c)
			for _, sa := range cs {
				clear := true
				for j := range rings {
					if j == i {
						continue
					}
					for _, sb := range rings[j].Slots {
						if slotsClash(sa, sb) {
							clear = false
							break
						}
					}
					if !clear {
						break
					}
				}
				if clear {
					avoidable[i][sa.Class.Number] = true
				}
			}
		}
	}

	var out []UnavoidableClash
	for _, cl := range remaining {
		ia, okA := byNumber[cl.RingA]
		ib, okB := byNumber[cl.RingB]
		if !okA || !okB {
			continue
		}
		if avoidable[ia][cl.ClassA] || avoidable[ib][cl.ClassB] {
			continue
		}
		out = append(out, UnavoidableClash{
			Clash:  cl,
			Reason: "no ordering of ring " + strconv.Itoa(cl.RingA) + " or ring " + strconv.Itoa(cl.RingB) + " clears this pair; the conflicting classes occupy their rings for the whole overlap window",
		})
	}
	return out
}

// ============================================================================
// Small helpers
// ============================================================================

func detectClashesFromSlots(rings []*Ring, slots [][]*ClassSlot) []Clash {
	tmp := make([]*Ring, len(rings))
	for i, r := range rings {
		c := *r
		c.Slots = slots[i]
		tmp[i] = &c
	}
	return detectClashes(tmp)
}

// clashKey identifies one clash: the two rings and the class in each, e.g.
// {1, 12, 4, 14} for class 12 in ring 1 against class 14 in ring 4. It is a
// struct of plain numbers, so Go can compare two keys with == and use them as
// map keys; the class names are left out because the numbers already say
// which classes they are.
type clashKey struct{ ringA, classA, ringB, classB int }

// clashesNotIn returns the clashes in `from` that are not in `other`, in
// `from`'s order.
//
// Inputs: two lists of clashes on the same rings, e.g. the board's clashes and
// the clashes under a new order. Output: e.g. called as (board, new), the
// clashes the new order clears; called as (new, board), the ones it adds.
// detectClashes always lists the lower ring first (RingA before RingB), so the
// same pair of classes always gives the same key.
func clashesNotIn(from, other []Clash) []Clash {
	// A map used as a set: `struct{}` is Go's empty type, which takes no
	// memory, so only the keys matter.
	seen := make(map[clashKey]struct{}, len(other))
	for _, c := range other {
		seen[clashKey{c.RingA, c.ClassA, c.RingB, c.ClassB}] = struct{}{}
	}
	var out []Clash
	for _, c := range from {
		// `_, ok := seen[k]` looks k up; ok is false when it isn't there.
		if _, ok := seen[clashKey{c.RingA, c.ClassA, c.RingB, c.ClassB}]; !ok {
			out = append(out, c)
		}
	}
	return out
}

func totalClashMinutes(slots [][]*ClassSlot) float64 {
	var total float64
	for i := 0; i < len(slots); i++ {
		for j := i + 1; j < len(slots); j++ {
			total += clashMinutesBetween(slots[i], slots[j])
		}
	}
	return total
}

// ringFinish is when a ring's last class ends, or "" for an empty ring.
func ringFinish(slots []*ClassSlot) string {
	if len(slots) == 0 {
		return ""
	}
	return slots[len(slots)-1].EndStr()
}

// finishReasons names what changed between two layouts of one ring that can move
// its finish time.
func finishReasons(before, after []*ClassSlot) []string {
	var out []string
	if courseChanges(after) < courseChanges(before) {
		out = append(out, FinishCourseGrouped)
	}
	switch lb, la := hasLunch(before), hasLunch(after); {
	case lb && !la:
		out = append(out, FinishLunchDropped)
	case !lb && la:
		out = append(out, FinishLunchAdded)
	}
	return out
}

func courseChanges(slots []*ClassSlot) int {
	n := 0
	for k := 1; k < len(slots); k++ {
		if !slots[k-1].Class.IsSameCourse(slots[k].Class) {
			n++
		}
	}
	return n
}

func hasLunch(slots []*ClassSlot) bool {
	for _, s := range slots {
		if s.LunchBreakAfter {
			return true
		}
	}
	return false
}

func finishTime(slots [][]*ClassSlot) string {
	var latest time.Time
	for _, ring := range slots {
		if n := len(ring); n > 0 && ring[n-1].EndTime.After(latest) {
			latest = ring[n-1].EndTime
		}
	}
	if latest.IsZero() {
		return ""
	}
	return latest.Format("15:04")
}

func classNumbers(slots []*ClassSlot) []int {
	out := make([]int, len(slots))
	for i, s := range slots {
		out[i] = s.Class.Number
	}
	return out
}

func sameOrder(a, b []int) bool {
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
