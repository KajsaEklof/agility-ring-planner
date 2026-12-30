package schedule

import (
	"bytes"
	"fmt"
	"strconv"

	"github.com/xuri/excelize/v2"
)

// ExportXLSX converts an edited ShowPlan back into an Agility Plaza-format XLSX file.
// The Overview tab is reproduced from plan.OverviewCells unchanged and placed last.
// Runs counts are recalculated from the sum of entries in each ring.
// Lunch breaks and computed timing are not written — only class order and metadata.
// A class that shares a course walk gets a * after its name, because the class name
// is the part of the file that competitors see (docs/adr/0008-shared-walks.md).
func ExportXLSX(plan *ShowPlan) ([]byte, error) {
	f := excelize.NewFile()
	defer f.Close()

	// Day sheets first so Overview lands at the end
	for _, day := range plan.DayPlans {
		if err := writeDaySheet(f, day); err != nil {
			return nil, fmt.Errorf("writing sheet %q: %w", day.Date, err)
		}
	}

	// Overview tab last
	if err := writeOverviewSheet(f, plan.OverviewCells); err != nil {
		return nil, fmt.Errorf("writing Overview: %w", err)
	}

	// Remove the default empty sheet excelize creates
	f.DeleteSheet("Sheet1")

	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		return nil, fmt.Errorf("serialising XLSX: %w", err)
	}
	return buf.Bytes(), nil
}

func writeOverviewSheet(f *excelize.File, cells [][]string) error {
	f.NewSheet("Overview")
	for r, row := range cells {
		for c, val := range row {
			if val == "" {
				continue
			}
			addr, err := excelize.CoordinatesToCellName(c+1, r+1)
			if err != nil {
				return err
			}
			if err := f.SetCellValue("Overview", addr, val); err != nil {
				return err
			}
		}
	}
	return nil
}

func writeDaySheet(f *excelize.File, day *DayPlan) error {
	f.NewSheet(day.Date)
	sheet := day.Date

	// Column layout: Unassigned at col B (index 2), entries at col C (index 3).
	// Each ring takes two columns: class text + entries.
	// Ring 1 → cols D,E; Ring 2 → cols F,G; etc.
	const unassignedCol = 2 // 1-based col B
	firstRingCol := 4       // 1-based col D

	// Row 1: numeric identifier from original spreadsheet (A1) and title (B1)
	if day.CellA1 != "" {
		if err := f.SetCellValue(sheet, "A1", day.CellA1); err != nil {
			return err
		}
	}
	if err := f.SetCellValue(sheet, "B1", fmt.Sprintf("Ring Plan: %s", day.Date)); err != nil {
		return err
	}

	// Row 3: column headers
	if err := f.SetCellValue(sheet, "B3", "Unassigned"); err != nil {
		return err
	}
	for i, ring := range day.Rings {
		col := firstRingCol + i*2
		addr, _ := excelize.CoordinatesToCellName(col, 3)
		if err := f.SetCellValue(sheet, addr, ring.Name); err != nil {
			return err
		}
	}

	// Rows 4–7: ring metadata (Judge, Start, Note, Runs)
	type metaRow struct {
		rowNum int
		prefix string
		value  func(r *Ring) string
	}
	meta := []metaRow{
		{4, "Judge: ", func(r *Ring) string { return r.Judge }},
		{5, "Start: ", func(r *Ring) string { return r.StartTimeStr }},
		{6, "Note: ", func(r *Ring) string { return r.Note }},
		{7, "Runs: ", func(r *Ring) string { return strconv.Itoa(ringEntries(r)) }},
	}
	for _, m := range meta {
		for i, ring := range day.Rings {
			col := firstRingCol + i*2
			addr, _ := excelize.CoordinatesToCellName(col, m.rowNum)
			if err := f.SetCellValue(sheet, addr, m.prefix+m.value(ring)); err != nil {
				return err
			}
		}
	}

	// Rows 9+: class data, column-by-column (each ring is independent).
	// Heights annotations are flanked by blank rows to match the source format:
	//   [blank row]
	//   Heights: 400,300,200
	//   [blank row]
	//   [anysize class]

	for i, ring := range day.Rings {
		col := firstRingCol + i*2
		row := 9
		shared := sharesWalk(ring.Slots) // one bool per slot, e.g. [true true false]
		for si, slot := range ring.Slots {
			cls := slot.Class
			if cls.HeightsAnnotation != "" {
				// Blank row above annotation (skip if very first slot in ring)
				if si > 0 {
					row++
				}
				// Heights annotation row
				addr, _ := excelize.CoordinatesToCellName(col, row)
				if err := f.SetCellValue(sheet, addr, cls.HeightsAnnotation); err != nil {
					return err
				}
				row++
				// Blank row below annotation
				row++
			}

			// Class row
			classAddr, _ := excelize.CoordinatesToCellName(col, row)
			entriesAddr, _ := excelize.CoordinatesToCellName(col+1, row)
			classText := formatClassCell(cls)
			if shared[si] {
				classText += walkMark
			}
			if err := f.SetCellValue(sheet, classAddr, classText); err != nil {
				return err
			}
			if err := f.SetCellValue(sheet, entriesAddr, cls.Entries); err != nil {
				return err
			}
			row++
		}
	}

	// Unassigned classes (column B), no Heights annotations. They have no place in
	// a running order, so they never share a walk and are never marked.
	row := 9
	for _, cls := range day.Unassigned {
		classAddr, _ := excelize.CoordinatesToCellName(unassignedCol, row)
		entriesAddr, _ := excelize.CoordinatesToCellName(unassignedCol+1, row)
		if err := f.SetCellValue(sheet, classAddr, formatClassCell(cls)); err != nil {
			return err
		}
		if err := f.SetCellValue(sheet, entriesAddr, cls.Entries); err != nil {
			return err
		}
		row++
	}

	// Column widths
	if err := setSheetColumnWidths(f, sheet, len(day.Rings), firstRingCol); err != nil {
		return err
	}

	return nil
}

// setSheetColumnWidths sets sensible widths for all data columns.
func setSheetColumnWidths(f *excelize.File, sheet string, numRings, firstRingCol int) error {
	// Col A: numeric identifier only
	if err := f.SetColWidth(sheet, "A", "A", 4); err != nil {
		return err
	}
	// Col B: Unassigned class text; Col C: entries
	if err := f.SetColWidth(sheet, "B", "B", 35); err != nil {
		return err
	}
	if err := f.SetColWidth(sheet, "C", "C", 6); err != nil {
		return err
	}
	// Ring pairs: wide class text column + narrow entries column
	for i := 0; i < numRings; i++ {
		classCol := firstRingCol + i*2
		classColName, err := excelize.ColumnNumberToName(classCol)
		if err != nil {
			return err
		}
		entriesColName, err := excelize.ColumnNumberToName(classCol + 1)
		if err != nil {
			return err
		}
		if err := f.SetColWidth(sheet, classColName, classColName, 35); err != nil {
			return err
		}
		if err := f.SetColWidth(sheet, entriesColName, entriesColName, 6); err != nil {
			return err
		}
	}
	return nil
}

// formatClassCell rebuilds the Agility Plaza class cell string.
// Format: "{AP_ID}: {class_no} {height_abbrev} {type} {grade_range}"
func formatClassCell(cls *Class) string {
	// Use the original label (e.g. "57a") when present, otherwise the numeric ID.
	numLabel := cls.NumberLabel
	if numLabel == "" {
		numLabel = strconv.Itoa(cls.Number)
	}
	// Height is stored verbatim for combined-height classes (e.g. "Int/Lge"),
	// otherwise abbreviate the standard values.
	heightStr := string(cls.Height)
	if _, ok := map[Height]bool{
		HeightLarge: true, HeightMedium: true, HeightSmall: true,
		HeightIntermediate: true, HeightMicro: true, HeightAnysize: true,
	}[cls.Height]; ok {
		heightStr = heightAbbreviation(cls.Height)
	}
	gradeLabel := cls.GradeLabel()

	var body string
	if gradeLabel != "" {
		body = fmt.Sprintf("%s %s %s %s", numLabel, heightStr, cls.Type, gradeLabel)
	} else {
		body = fmt.Sprintf("%s %s %s", numLabel, heightStr, cls.Type)
	}

	if cls.AgilityPlazaID != "" {
		return cls.AgilityPlazaID + ": " + body
	}
	return body
}

// heightAbbreviation returns the short form of a height as it is written in an
// Agility Plaza class cell, e.g. HeightMicro gives "Mic". It is the reverse of
// parseHeight. A height with no short form comes back unchanged, e.g.
// HeightAnysize gives "Anysize".
//
// HEIGHT_ABBREV in frontend/src/lib/classLabel.ts holds the same short forms
// for the board.
func heightAbbreviation(h Height) string {
	switch h {
	case HeightLarge:
		return "Lge"
	case HeightMedium:
		return "Med"
	case HeightSmall:
		return "Sml"
	case HeightIntermediate:
		return "Int"
	case HeightMicro:
		return "Mic"
	default:
		return string(h)
	}
}

func ringEntries(r *Ring) int {
	n := 0
	for _, s := range r.Slots {
		n += s.Class.Entries
	}
	return n
}
