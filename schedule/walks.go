package schedule

import "strings"

// ============================================================================
// Shared walks
//
// Before a class runs, its handlers walk the course without their dogs. A
// "shared walk" is one such walk taken together by two or three small classes,
// which then run back to back with no gap. The rule, and why it is what it is,
// is in docs/adr/0008-shared-walks.md; the term is in GLOSSARY.md.
//
// How it is stored: each ClassSlot has a WalksWithPrevious flag meaning "this
// class walks the course together with the class just before it in the ring".
// A shared walk is therefore a run of neighbouring slots in which every slot
// after the first has the flag. Example, with * for the flag:
//
//	Sml G1-2, Med G1-2*, Int G1-2, Lge G1-2*   → two walks: Sml+Med, Int+Lge
//
// A flag on the slot is used rather than a slot number ("walk from 0 to 1")
// because numbers point at the wrong classes as soon as one is moved.
//
// This file mirrors frontend/src/lib/walks.ts. The browser works out times
// after every edit and Go works them out when solving, so both must agree;
// `npm run check:timing-parity` compares them.
// ============================================================================

// The two limits from Royal Kennel Club regulation H(1)(B)1.c. `const` values
// are fixed when the program is compiled. They are not show settings, because
// an organiser cannot choose a different regulation.
const (
	// maxSharedWalkClasses is the most classes that can walk together.
	maxSharedWalkClasses = 3
	// maxSharedWalkEntries is the most entries they can have in total. The
	// regulation says "less than 40", so 39 is allowed and 40 is not.
	maxSharedWalkEntries = 39
)

// canShareWalk reports whether these classes, in running order, may share one
// course walk.
//
// Input: neighbouring classes from one ring, e.g. [Sml G1-2 with 9 entries,
// Med G1-2 with 24]. Output: true when there are at most three, they have 39
// entries or fewer in total (here 33), and each runs the same course as the one
// before it. It says nothing about the lunch break, which is a property of the
// ring rather than of the classes; sharedWalkLinks checks that.
//
// `[]*Class` is a slice (Go's growable list) of pointers to classes. A pointer
// holds the address of a value rather than a copy of it, e.g. the address of
// class 12, so passing the list around never copies the classes themselves.
func canShareWalk(classes []*Class) bool {
	if len(classes) > maxSharedWalkClasses {
		return false
	}
	entries := 0
	for i, c := range classes {
		entries += c.Entries
		if i > 0 && !classes[i-1].IsSameCourse(c) {
			return false
		}
	}
	return entries <= maxSharedWalkEntries
}

// sharedWalkLinks decides which slots really do share the walk of the slot
// before them. Every timing pass goes through it, so a flag that breaks the
// rule (say, from a hand-edited saved plan) can never shorten a ring.
//
// Inputs: a ring's slots in running order, and lunchAfter, the index of the
// slot the lunch break follows, or -1 for no break.
//
// Output: one bool per slot. links[2] == true means slot 2 has no gap before
// it. The first slot is always false, as nothing runs before it.
//
// A flag is ignored when lunch falls just before that slot, or when adding the
// slot would take the walk over a limit or onto another course. The next walk
// then starts from that slot.
func sharedWalkLinks(slots []*ClassSlot, lunchAfter int) []bool {
	// make creates a slice of the given length with every value at its zero
	// value, which for a bool is false.
	links := make([]bool, len(slots))
	first := 0 // index of the first slot in the walk being built
	for i := 1; i < len(slots); i++ {
		// With no lunch break lunchAfter+1 is 0, which i never is.
		// slots[first:i+1] is the part of the slice from first up to and
		// including i: the walk so far plus this slot.
		if slots[i].WalksWithPrevious && i != lunchAfter+1 &&
			canShareWalk(slotsToClasses(slots[first:i+1])) {
			links[i] = true
			continue
		}
		first = i
	}
	return links
}

// walkGroups gives every class in a shared walk the number of its walk, so the
// walk can be recognised after the classes have been put in another order.
//
// Input: a ring's slots in running order, with flags already checked by a
// timing pass. Output: a map (Go's lookup table) from class to walk number,
// counted from 1, e.g. {Sml: 1, Med: 1, Int: 2, Lge: 2}. A class that walks on
// its own is not in the map, and looking up a missing key gives 0, so
// `groups[c] == 0` means "does not share a walk".
func walkGroups(slots []*ClassSlot) map[*Class]int {
	groups := make(map[*Class]int)
	count := 0
	for i := 1; i < len(slots); i++ {
		if !slots[i].WalksWithPrevious {
			continue
		}
		prev := slots[i-1].Class
		if groups[prev] == 0 {
			// prev is the first class of a walk not numbered yet.
			count++
			groups[prev] = count
		}
		groups[slots[i].Class] = groups[prev]
	}
	return groups
}

// relinkWalks sets the WalksWithPrevious flags to suit a new running order:
// a slot is flagged when it and the slot before it belong to the same walk.
//
// It is needed because the flag means "with the class before me". Reverse
// Sml, Med* and the flag has to move from Med to Sml: Med, Sml*.
//
// Inputs: slots in the new order, and the walk numbers from walkGroups in the
// old order. Output: the slots with correct flags. A slot whose flag changes is
// copied first, because the same slot is used by many orders at once while the
// solver compares them; the input slots are never altered.
func relinkWalks(slots []*ClassSlot, groups map[*Class]int) []*ClassSlot {
	out := make([]*ClassSlot, len(slots))
	for i, s := range slots {
		linked := i > 0 && groups[s.Class] != 0 && groups[s.Class] == groups[slots[i-1].Class]
		if s.WalksWithPrevious != linked {
			// `*s` is the value the pointer s points at, so this makes a copy;
			// `&changed` is a pointer to that copy.
			changed := *s
			changed.WalksWithPrevious = linked
			s = &changed
		}
		out[i] = s
	}
	return out
}

// endOfWalk returns the index of the last class in the walk that the class at
// index i belongs to, or i itself when that class walks on its own.
//
// Used to keep a lunch break out of a shared walk. Example: with the order
// Med, Sml where both are in walk 1, endOfWalk(classes, groups, 0) is 1, so a
// break that follows Med goes after Sml instead.
func endOfWalk(classes []*Class, groups map[*Class]int, i int) int {
	for i+1 < len(classes) && groups[classes[i]] != 0 && groups[classes[i]] == groups[classes[i+1]] {
		i++
	}
	return i
}

// ============================================================================
// The * mark in the Agility Plaza file
//
// The spreadsheet has no field for a shared walk, so export writes a * straight
// after the name of every class in one, e.g. "4 Sml Agility C1-2*", and import
// reads the walks back from those marks. A * says only "this class shares a
// walk", not with whom, so import has to work out the groups.
// ============================================================================

// walkMark is what export adds to the name of a class in a shared walk.
const walkMark = "*"

// DroppedWalk is a shared walk that a file asked for but that import could not
// keep, so that the organiser can be told. There are two ways it happens: late
// entries have taken the walk over the limit, or a class is marked but has no
// marked neighbour on the same course to walk with.
//
// The `json:"..."` tags are the field names the browser receives.
type DroppedWalk struct {
	Date    string   `json:"date"`    // the day's sheet name, e.g. "Saturday, 23 August 2025"
	Ring    string   `json:"ring"`    // the ring's name in the file, e.g. "Ring: 1"
	Classes []*Class `json:"classes"` // the classes that were marked; one when it had no partner
}

// sharesWalk reports, for each slot of a ring, whether the class is part of a
// shared walk, and so whether export marks it.
//
// This differs from the WalksWithPrevious flag, which is false on the first
// class of a walk: for Sml, Med*, Int (flag on Med) the result is [true true
// false]. The flags are checked against the rule once more, because a saved
// plan is only data and the mark is something competitors act on.
func sharesWalk(slots []*ClassSlot) []bool {
	lunchAfter := -1
	for i, s := range slots {
		if s.LunchBreakAfter {
			lunchAfter = i
		}
	}
	shared := make([]bool, len(slots))
	for i, linked := range sharedWalkLinks(slots, lunchAfter) {
		if linked {
			// links[0] is never true, so i-1 is always a valid index.
			shared[i-1], shared[i] = true, true
		}
	}
	return shared
}

// cutWalkMark takes the mark off the end of a class cell.
//
// Input: the text of a cell, e.g. "2031371778: 4 Sml Agility C1-2*". Output: the
// text without the mark, and whether there was one. It must run before
// parseClassText, which would not recognise "C1-2*" as a grade range: the class
// would have no grades, never clash, and be exported without them.
//
// Any spaces around the mark go too, in case the name was edited by hand.
func cutWalkMark(cell string) (text string, marked bool) {
	cell = strings.TrimSpace(cell)
	// TrimRight removes every trailing character that is in the given set, here
	// stars and spaces, so "C1-2 *" and "C1-2*" both give "C1-2".
	text = strings.TrimRight(cell, walkMark+" ")
	return text, text != cell
}

// restoreWalks sets the WalksWithPrevious flags on a freshly imported ring from
// the marks in the file.
//
// Inputs: the ring's slots in running order, and for each slot whether its class
// was marked. The slots are changed in place. Output: the walks that could not
// be kept, each as its list of classes; nil when every one was.
//
// Marked neighbours on the same course form a run, and each run is divided into
// walks by divideRun. Example: Sml*, Med*, Int, Lge* gives the run Sml+Med,
// which becomes one walk, and the run Lge, which has no partner and is dropped.
func restoreWalks(slots []*ClassSlot, marked []bool) (dropped [][]*Class) {
	for start := 0; start < len(slots); {
		if !marked[start] {
			start++
			continue
		}
		end := start + 1 // one past the last slot of the run
		for end < len(slots) && marked[end] && slots[end-1].Class.IsSameCourse(slots[end].Class) {
			end++
		}

		at := start // the first slot of the walk being restored
		for _, size := range divideRun(slotsToClasses(slots[start:end])) {
			walk := slotsToClasses(slots[at : at+size])
			if size > 1 && canShareWalk(walk) {
				for i := at + 1; i < at+size; i++ {
					slots[i].WalksWithPrevious = true
				}
			} else {
				dropped = append(dropped, walk)
			}
			at += size
		}
		start = end
	}
	return dropped
}

// divideRun works out which walks a run of marked classes was made of.
//
// Input: neighbouring marked classes on one course, in running order. Output:
// the size of each walk from the first class to the last, adding up to the
// length of the run, e.g. [3 2] for five classes.
//
// Every mark was put there by a walk of two or three classes, so the run is cut
// into twos and threes with nobody left over. Four classes can only be two
// pairs. Where there is a choice, the best division is the one that
//
//  1. leaves the fewest classes in a walk that breaks the entries limit, then
//  2. saves the most walks, then
//  3. puts the larger walk first, as the board's own suggestions do.
//
// A run of one class gives [1]: there is nobody for it to walk with.
//
// How it works: it fills in the best division of the last two classes, then the
// last three, and so on back to the whole run. Each step tries a walk of three
// and a walk of two at the front and adds the best division already found for
// the rest. Solving small pieces first and reusing them is called dynamic
// programming.
func divideRun(classes []*Class) []int {
	n := len(classes)
	if n < 2 {
		return []int{n}
	}

	// division is the best way found to divide the classes from some index to
	// the end of the run. A struct type can be declared inside a function when
	// nothing else needs it.
	type division struct {
		possible bool // false when no division exists, as for a single class
		over     int  // classes in walks that break the limit, e.g. 2
		saved    int  // walks saved by the rest: a walk of three saves two
		first    int  // size of the first walk, 2 or 3
	}
	best := make([]division, n+1)
	best[n] = division{possible: true} // no classes left: nothing to divide

	for i := n - 2; i >= 0; i-- {
		for size := maxSharedWalkClasses; size >= 2; size-- {
			if i+size > n || !best[i+size].possible {
				continue
			}
			d := best[i+size]
			d.first = size
			if canShareWalk(classes[i : i+size]) {
				d.saved += size - 1
			} else {
				d.over += size
			}
			// Three is tried before two, so on a tie the larger walk stays.
			b := best[i]
			if !b.possible || d.over < b.over || (d.over == b.over && d.saved > b.saved) {
				best[i] = d
			}
		}
	}

	var sizes []int
	for i := 0; i < n; i += best[i].first {
		sizes = append(sizes, best[i].first)
	}
	return sizes
}
