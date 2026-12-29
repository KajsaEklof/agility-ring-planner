package schedule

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
