package schedule

import (
	"errors"
	"testing"

	"github.com/xuri/excelize/v2"
)

// TestParseXLSXErrorKinds checks that ParseXLSX labels each kind of bad upload
// with the right sentinel error (ErrNotXLSX or ErrNotRingPlan), because the
// import handler in main.go picks the message it shows organisers by those
// labels. Each case is one file an organiser might plausibly pick by mistake.
func TestParseXLSXErrorKinds(t *testing.T) {
	// A spreadsheet with a day sheet that has no "Unassigned" header, like an
	// entries list someone exported from elsewhere.
	noHeader := excelize.NewFile()
	if err := noHeader.SetCellValue("Sheet1", "A1", "Handler"); err != nil {
		t.Fatal(err)
	}
	noHeaderBytes, err := noHeader.WriteToBuffer()
	if err != nil {
		t.Fatal(err)
	}

	// A workbook whose only sheet is the Overview, so there is no day to plan.
	// excelize.NewFile always starts with "Sheet1"; renaming it gives a
	// workbook with just an Overview sheet.
	overviewOnly := excelize.NewFile()
	if err := overviewOnly.SetSheetName("Sheet1", "Overview"); err != nil {
		t.Fatal(err)
	}
	overviewOnlyBytes, err := overviewOnly.WriteToBuffer()
	if err != nil {
		t.Fatal(err)
	}

	// A table-driven test: each row is one input and the sentinel error it
	// must produce. The loop below runs each row as its own named subtest.
	cases := []struct {
		name string
		data []byte
		want error
	}{
		{"markdown note", []byte("# Show notes\n"), ErrNotXLSX},
		{"empty file", nil, ErrNotXLSX},
		{"spreadsheet without Unassigned header", noHeaderBytes.Bytes(), ErrNotRingPlan},
		{"overview sheet only", overviewOnlyBytes.Bytes(), ErrNotRingPlan},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := ParseXLSX(tc.data, DefaultTiming())
			if !errors.Is(err, tc.want) {
				t.Fatalf("ParseXLSX error = %v, want it to wrap %v", err, tc.want)
			}
		})
	}
}
