package schedule

import (
	"bytes"
	"fmt"
	"strconv"

	"github.com/xuri/excelize/v2"
)

// ExportXLSX converts an edited ShowPlan back into an Agility Plaza-format XLSX file.
// The Overview tab is reproduced from plan.OverviewCells unchanged.
// Runs counts are recalculated from the sum of entries in each ring.
// Lunch breaks and computed timing are not written — only class order and metadata.
func ExportXLSX(plan *ShowPlan) ([]byte, error) {
	f := excelize.NewFile()
	defer f.Close()

	// Write Overview tab first (sheet index 0)
	if err := writeOverviewSheet(f, plan.OverviewCells); err != nil {
		return nil, fmt.Errorf("writing Overview: %w", err)
	}

	// Write each day plan as its own sheet
	for _, day := range plan.DayPlans {
		if err := writeDaySheet(f, day); err != nil {
			return nil, fmt.Errorf("writing sheet %q: %w", day.Date, err)
		}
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

	// Row 1: title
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

	// Rows 9+: class data. Each ring fills its own column independently.
	// We track the current row cursor per column so Heights annotations and
	// classes in one ring don't affect row positions in adjacent rings.
	cursors := make([]int, len(day.Rings))
	for i := range cursors {
		cursors[i] = 9
	}

	// Determine how many total data rows we need (longest ring wins)
	maxRows := 0
	for _, ring := range day.Rings {
		count := 0
		for _, slot := range ring.Slots {
			if slot.Class.HeightsAnnotation != "" {
				count++ // annotation row
			}
			count++ // class row
		}
		if count > maxRows {
			maxRows = count
		}
	}

	// Write each ring's classes column-by-column
	for i, ring := range day.Rings {
		col := firstRingCol + i*2
		row := 9
		for _, slot := range ring.Slots {
			cls := slot.Class

			// Write Heights annotation row if present
			if cls.HeightsAnnotation != "" {
				addr, _ := excelize.CoordinatesToCellName(col, row)
				if err := f.SetCellValue(sheet, addr, cls.HeightsAnnotation); err != nil {
					return err
				}
				row++
			}

			// Write class row
			classAddr, _ := excelize.CoordinatesToCellName(col, row)
			entriesAddr, _ := excelize.CoordinatesToCellName(col+1, row)
			cellText := formatClassCell(cls)
			if err := f.SetCellValue(sheet, classAddr, cellText); err != nil {
				return err
			}
			if err := f.SetCellValue(sheet, entriesAddr, cls.Entries); err != nil {
				return err
			}
			row++
		}
		_ = cursors[i] // kept for future column-width pass
	}

	// Write unassigned classes (column B)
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

	return nil
}

// formatClassCell rebuilds the Agility Plaza class cell string.
// Format: "{AP_ID}: {class_no} {height_abbrev} {type} {grade_range}"
func formatClassCell(cls *Class) string {
	heightAbbrev := heightAbbreviation(cls.Height)
	gradeLabel := cls.GradeLabel()

	var parts string
	if gradeLabel != "" {
		parts = fmt.Sprintf("%d %s %s %s", cls.Number, heightAbbrev, cls.Type, gradeLabel)
	} else {
		parts = fmt.Sprintf("%d %s %s", cls.Number, heightAbbrev, cls.Type)
	}

	if cls.AgilityPlazaID != "" {
		return cls.AgilityPlazaID + ": " + parts
	}
	return parts
}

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
