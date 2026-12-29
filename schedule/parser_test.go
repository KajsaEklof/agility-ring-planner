package schedule

import (
	"bytes"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/xuri/excelize/v2"
)

// mixedFile is the first real plan with Graded, Combined, ABC and Anysize classes
// together: the Kelluki September 2026 PDF ring plan converted to Agility Plaza's
// XLSX layout. Agility Plaza IDs are synthetic and judges anonymised; class
// numbers, names, entries and running order are as published. Like all of
// testdata/, the file is gitignored; tests that need it skip without it.
const mixedFile = "../testdata/kelluki-sept-2026.xlsx"

func loadMixed(t *testing.T) ([]byte, *ShowPlan) {
	t.Helper()
	data, err := os.ReadFile(mixedFile)
	if err != nil {
		// testdata/ is gitignored, so a fresh clone has no fixture.
		t.Skipf("no mixed-format plan: %v", err)
	}
	plan, err := ParseXLSX(data, DefaultTiming())
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	return data, plan
}

func findClass(plan *ShowPlan, number int) *Class {
	for _, day := range plan.DayPlans {
		for _, r := range day.Rings {
			for _, s := range r.Slots {
				if s.Class.Number == number {
					return s.Class
				}
			}
		}
	}
	return nil
}

func TestParseMixedFormats(t *testing.T) {
	_, plan := loadMixed(t)

	got := map[ClassFormat]int{}
	for _, day := range plan.DayPlans {
		for _, r := range day.Rings {
			for _, s := range r.Slots {
				got[s.Class.Format]++
			}
		}
	}
	want := map[ClassFormat]int{FormatGraded: 96, FormatCombined: 112, FormatABC: 4, FormatAnysize: 12}
	for f, n := range want {
		if got[f] != n {
			t.Errorf("%s classes: got %d, want %d (all: %v)", f, got[f], n, got)
		}
	}

	cases := []struct {
		number int
		format ClassFormat
		typ    ClassType
		grades []int
		name   string
	}{
		{26, FormatCombined, "Steeplechase", []int{1, 2, 3}, "Medium Steeplechase C1-3"},
		{36, FormatGraded, TypeAgility, []int{1, 2}, "Intermediate Agility G1-2"},
		{95, FormatABC, "ABC Jumping", nil, "Intermediate ABC Jumping"},
		{55, FormatAnysize, "Jumping", nil, "Anysize Jumping"},
	}
	for _, tc := range cases {
		c := findClass(plan, tc.number)
		if c == nil {
			t.Errorf("class %d not found", tc.number)
			continue
		}
		if c.Format != tc.format || c.Type != tc.typ || !slices.Equal(c.Grades, tc.grades) || c.Name != tc.name {
			t.Errorf("class %d: got format=%s type=%q grades=%v name=%q; want %s %q %v %q",
				tc.number, c.Format, c.Type, c.Grades, c.Name, tc.format, tc.typ, tc.grades, tc.name)
		}
	}
}

// Import → export must hand Agility Plaza back exactly the class cells it sent.
// A Combined class re-exported as Graded corrupts the plan the organiser uploads.
func TestRoundTripPreservesClassCells(t *testing.T) {
	data, plan := loadMixed(t)

	out, err := ExportXLSX(plan)
	if err != nil {
		t.Fatalf("export: %v", err)
	}

	in, exported := classCells(t, data), classCells(t, out)
	for sheet, cells := range in {
		if !slices.Equal(cells, exported[sheet]) {
			for _, c := range cells {
				if !slices.Contains(exported[sheet], c) {
					t.Errorf("%s: %q missing after round trip", sheet, c)
				}
			}
		}
	}
}

// classCells returns every class cell ("{ID}: {number} {name}") per day sheet, sorted.
func classCells(t *testing.T, data []byte) map[string][]string {
	t.Helper()
	f, err := excelize.OpenReader(bytes.NewReader(data))
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	defer f.Close()
	out := map[string][]string{}
	for _, sheet := range f.GetSheetList() {
		if sheet == "Overview" {
			continue
		}
		rows, _ := f.GetRows(sheet)
		for _, row := range rows {
			for _, cell := range row {
				if parseClassText(cell) != nil && strings.Contains(cell, ": ") {
					out[sheet] = append(out[sheet], cell)
				}
			}
		}
		slices.Sort(out[sheet])
	}
	return out
}

// An ABC class can carry grades in its name; the grade letter must survive export
// even though the class's format is ABC rather than G or C.
func TestParseABCWithGrades(t *testing.T) {
	for _, text := range []string{"1234567890: 7 Lge ABC Jumping C1-3", "1234567890: 7 Lge ABC Jumping G4-5"} {
		c := parseClassText(text)
		if c == nil {
			t.Fatalf("%q did not parse", text)
		}
		if c.Format != FormatABC {
			t.Errorf("%q: format %s, want ABC", text, c.Format)
		}
		if got := formatClassCell(c); got != text {
			t.Errorf("round trip: got %q, want %q", got, text)
		}
	}
}

// TestParseMicro checks that Micro is read as its own height in both spellings,
// that Medium (which starts with the same letter) still reads as Medium, and
// that each class is exported in the spreadsheet's short form.
//
// It is a "table test": each row of cases is one input with the results
// expected from it, and the loop runs the same checks on every row.
func TestParseMicro(t *testing.T) {
	cases := []struct {
		text   string // the class cell as it appears in the spreadsheet
		height Height // the height it should be read as
		name   string // the name built for the board
		export string // the class cell written back on export
	}{
		{"1234567890: 7 Mic Agility G1-3", HeightMicro, "Micro Agility G1-3", "1234567890: 7 Mic Agility G1-3"},
		{"1234567890: 7 Micro Jumping C4-7", HeightMicro, "Micro Jumping C4-7", "1234567890: 7 Mic Jumping C4-7"},
		{"1234567890: 7 Med Agility G1-3", HeightMedium, "Medium Agility G1-3", "1234567890: 7 Med Agility G1-3"},
		// A combined height is kept exactly as written.
		{"1234567890: 7 Sml/Mic Agility G1-3", Height("Sml/Mic"), "Sml/Mic Agility G1-3", "1234567890: 7 Sml/Mic Agility G1-3"},
	}
	for _, tc := range cases {
		c := parseClassText(tc.text)
		if c == nil {
			t.Errorf("%q did not parse", tc.text)
			continue
		}
		if c.Height != tc.height {
			t.Errorf("%q: height %q, want %q", tc.text, c.Height, tc.height)
		}
		if c.Name != tc.name {
			t.Errorf("%q: name %q, want %q", tc.text, c.Name, tc.name)
		}
		if got := formatClassCell(c); got != tc.export {
			t.Errorf("%q: exported as %q, want %q", tc.text, got, tc.export)
		}
	}
}
