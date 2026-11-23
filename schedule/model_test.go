package schedule

import "testing"

// ABC never clashes, by product decision — including against a graded class at
// the same height whose grades overlap the ABC class's own.
func TestABCNeverConflicts(t *testing.T) {
	abc := &Class{Number: 1, Format: FormatABC, Type: "Agility", Height: "Large", Grades: []int{1, 2, 3}}
	graded := &Class{Number: 2, Format: FormatGraded, Type: "Agility", Height: "Large", Grades: []int{1, 2, 3}}
	gradeless := &Class{Number: 3, Format: FormatABC, Type: "Jumping", Height: "Large"}

	for _, pair := range [][2]*Class{{abc, graded}, {graded, abc}, {gradeless, graded}, {abc, gradeless}} {
		if pair[0].ConflictsWith(pair[1]) {
			t.Errorf("class %d (%s) conflicts with class %d (%s); ABC should never clash",
				pair[0].Number, pair[0].Format, pair[1].Number, pair[1].Format)
		}
	}

	// Guard against the test passing vacuously: the same graded pair without ABC
	// must still clash.
	other := &Class{Number: 4, Format: FormatGraded, Type: "Jumping", Height: "Large", Grades: []int{3, 4}}
	if !graded.ConflictsWith(other) {
		t.Fatal("overlapping graded classes at the same height should clash")
	}
}
