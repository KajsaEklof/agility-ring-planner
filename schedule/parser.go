package schedule

import (
	"bytes"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/xuri/excelize/v2"
)

// ParseXLSX parses an Agility Plaza XLSX file into a ShowPlan.
func ParseXLSX(data []byte, timing TimingConfig) (*ShowPlan, error) {
	f, err := excelize.OpenReader(bytes.NewReader(data))
	if err != nil {
		return nil, fmt.Errorf("opening XLSX: %w", err)
	}
	defer f.Close()

	if timing.SecsPerDogAgility == 0 {
		timing = DefaultTiming()
	}

	plan := &ShowPlan{Timing: timing}

	for _, sheetName := range f.GetSheetList() {
		if sheetName == "Overview" {
			rows, _ := f.GetRows(sheetName)
			plan.OverviewCells = rows
			plan.Identifier = extractIdentifier(rows)
			continue
		}
		day, err := parseDaySheet(f, sheetName, timing)
		if err != nil {
			return nil, fmt.Errorf("sheet %q: %w", sheetName, err)
		}
		plan.DayPlans = append(plan.DayPlans, day)
	}

	return plan, nil
}

func extractIdentifier(rows [][]string) string {
	for _, row := range rows {
		for i, cell := range row {
			if strings.TrimSpace(cell) == "Identifier" && i+1 < len(row) {
				return strings.TrimSpace(row[i+1])
			}
		}
	}
	return ""
}

func parseDaySheet(f *excelize.File, sheetName string, timing TimingConfig) (*DayPlan, error) {
	rows, err := f.GetRows(sheetName)
	if err != nil {
		return nil, fmt.Errorf("reading rows: %w", err)
	}

	// Find header row: the row containing "Unassigned"
	headerRowIdx := -1
	for i, row := range rows {
		for _, cell := range row {
			if strings.TrimSpace(cell) == "Unassigned" {
				headerRowIdx = i
				break
			}
		}
		if headerRowIdx >= 0 {
			break
		}
	}
	if headerRowIdx < 0 {
		return nil, fmt.Errorf("could not find header row containing 'Unassigned'")
	}

	headerRow := rows[headerRowIdx]

	// Locate column positions for Unassigned and each Ring
	unassignedCol := -1
	type colEntry struct {
		name string
		col  int
	}
	var ringCols []colEntry

	for i, cell := range headerRow {
		t := strings.TrimSpace(cell)
		if t == "Unassigned" {
			unassignedCol = i
		} else if strings.HasPrefix(t, "Ring") && strings.Contains(t, ":") {
			ringCols = append(ringCols, colEntry{name: t, col: i})
		}
	}
	if unassignedCol < 0 {
		return nil, fmt.Errorf("Unassigned column not found in header row")
	}

	day := &DayPlan{
		Date:       sheetName,
		Rings:      make([]*Ring, 0),
		Unassigned: make([]*Class, 0),
		Clashes:    make([]Clash, 0),
	}

	// Parse each ring column
	for ri, rc := range ringCols {
		ring := &Ring{
			Number: ri + 1,
			Name:   rc.name,
			Slots:  make([]*ClassSlot, 0),
		}
		classCol := rc.col
		entriesCol := rc.col + 1

		var pendingAnnotation string
		for i := headerRowIdx + 1; i < len(rows); i++ {
			cell := cellAt(rows[i], classCol)
			if cell == "" {
				continue
			}
			switch {
			case strings.HasPrefix(cell, "Judge:"):
				ring.Judge = strings.TrimSpace(strings.TrimPrefix(cell, "Judge:"))
			case strings.HasPrefix(cell, "Start:"):
				ring.StartTimeStr = strings.TrimSpace(strings.TrimPrefix(cell, "Start:"))
			case strings.HasPrefix(cell, "Note:"):
				ring.Note = strings.TrimSpace(strings.TrimPrefix(cell, "Note:"))
			case strings.HasPrefix(cell, "Runs:"):
				// skip — recalculated on export
			case strings.HasPrefix(cell, "Heights:"):
				pendingAnnotation = cell
			default:
				cls := parseClassText(cell)
				if cls == nil {
					continue
				}
				cls.Entries = parseEntries(cellAt(rows[i], entriesCol))
				cls.HeightsAnnotation = pendingAnnotation
				pendingAnnotation = ""
				ring.Slots = append(ring.Slots, &ClassSlot{Class: cls})
			}
		}

		// Compute clock times for this ring's classes
		start := parseTimeStr(ring.StartTimeStr)
		ordered := slotsToClasses(ring.Slots)
		ring.Slots = timeRing(ordered, start, timing)

		day.Rings = append(day.Rings, ring)
	}

	// Parse unassigned column (no timing)
	for i := headerRowIdx + 1; i < len(rows); i++ {
		cell := cellAt(rows[i], unassignedCol)
		if cell == "" || isMetadataPrefix(cell) {
			continue
		}
		cls := parseClassText(cell)
		if cls == nil {
			continue
		}
		cls.Entries = parseEntries(cellAt(rows[i], unassignedCol+1))
		day.Unassigned = append(day.Unassigned, cls)
	}

	day.Clashes = detectClashes(day.Rings)
	return day, nil
}

// parseClassText parses an Agility Plaza class cell string into a Class.
// Expected format: "{AP_ID}: {class_no} {height} {type} [{grade_range}]"
// e.g. "2031371778: 3 Lge Agility G1-2" or "1254731535: 59 Anysize Agility"
func parseClassText(text string) *Class {
	text = strings.TrimSpace(text)
	if text == "" || isMetadataPrefix(text) {
		return nil
	}

	cls := &Class{}

	// Strip Agility Plaza ID prefix "{long_number}: "
	if idx := strings.Index(text, ": "); idx > 0 {
		if _, err := strconv.ParseInt(text[:idx], 10, 64); err == nil {
			cls.AgilityPlazaID = text[:idx]
			text = text[idx+2:]
		}
	}

	parts := strings.Fields(text)
	if len(parts) < 3 {
		return nil
	}

	n, err := strconv.Atoi(parts[0])
	if err != nil {
		return nil
	}
	cls.Number = n
	cls.Height = parseHeight(parts[1])
	cls.Format = inferFormat("", parts[1])
	cls.Type = parseClassType(parts[2])

	if len(parts) > 3 {
		gradeStr := parts[3]
		cls.Format = inferFormat(gradeStr, "")
		cls.Grades = parseGrades(gradeStr)
	}

	cls.Name = buildName(cls)
	return cls
}

// ---- Small helpers ----

func cellAt(row []string, col int) string {
	if col < 0 || col >= len(row) {
		return ""
	}
	return strings.TrimSpace(row[col])
}

func parseEntries(s string) int {
	n, _ := strconv.Atoi(strings.TrimSpace(s))
	return n
}

func parseTimeStr(s string) time.Time {
	t, err := time.Parse("15:04", strings.TrimSpace(s))
	if err != nil {
		return time.Date(2000, 1, 1, 9, 0, 0, 0, time.UTC)
	}
	return time.Date(2000, 1, 1, t.Hour(), t.Minute(), 0, 0, time.UTC)
}

func slotsToClasses(slots []*ClassSlot) []*Class {
	out := make([]*Class, len(slots))
	for i, s := range slots {
		out[i] = s.Class
	}
	return out
}

func isMetadataPrefix(s string) bool {
	for _, p := range []string{"Judge:", "Start:", "Note:", "Runs:", "Heights:", "Ring Plan:", "Ring:"} {
		if strings.HasPrefix(s, p) {
			return true
		}
	}
	return false
}

// ---- Class field parsers (shared with legacy CSV path) ----

func inferFormat(explicit, name string) ClassFormat {
	s := strings.TrimSpace(explicit)
	switch strings.ToUpper(s) {
	case "G", "GRADED", "GRADE":
		return FormatGraded
	case "C", "COMBINED", "COMB":
		return FormatCombined
	case "ANYSIZE", "ANY SIZE", "ANY":
		return FormatAnysize
	case "ABC":
		return FormatABC
	}
	lower := strings.ToLower(name)
	if strings.Contains(lower, "anysize") || strings.Contains(lower, "any size") {
		return FormatAnysize
	}
	if strings.Contains(lower, "abc") {
		return FormatABC
	}
	for word := range strings.FieldsSeq(name) {
		if len(word) < 2 {
			continue
		}
		prefix := string(word[0])
		if (prefix == "G" || prefix == "C") && isDigit(word[1]) {
			if prefix == "C" {
				return FormatCombined
			}
			return FormatGraded
		}
	}
	return FormatGraded
}

func parseClassType(s string) ClassType {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "a", "ag", "agility", "agil":
		return TypeAgility
	case "j", "jp", "jmp", "jumping", "jump":
		return TypeJumping
	case "s", "sc", "steeplechase", "steeple":
		return TypeSteeplechase
	}
	return TypeJumping
}

func parseHeight(s string) Height {
	s = strings.ToLower(strings.TrimSpace(s))
	switch {
	case s == "" || s == "anysize" || s == "any" || s == "any size":
		return HeightAnysize
	case strings.HasPrefix(s, "l"):
		return HeightLarge
	case strings.HasPrefix(s, "m"):
		return HeightMedium
	case strings.HasPrefix(s, "s"):
		return HeightSmall
	case strings.HasPrefix(s, "i"):
		return HeightIntermediate
	}
	return HeightAnysize
}

func parseGrades(s string) []int {
	s = strings.TrimSpace(s)
	if len(s) > 0 && (s[0] == 'G' || s[0] == 'g' || s[0] == 'C' || s[0] == 'c') {
		s = s[1:]
	}
	s = strings.TrimSpace(s)
	if s == "" {
		return nil
	}
	if idx := strings.Index(s, "-"); idx >= 0 {
		lo, err1 := strconv.Atoi(strings.TrimSpace(s[:idx]))
		hi, err2 := strconv.Atoi(strings.TrimSpace(s[idx+1:]))
		if err1 == nil && err2 == nil && lo <= hi {
			grades := make([]int, 0, hi-lo+1)
			for g := lo; g <= hi; g++ {
				grades = append(grades, g)
			}
			return grades
		}
	}
	var grades []int
	for part := range strings.SplitSeq(s, ",") {
		if n, err := strconv.Atoi(strings.TrimSpace(part)); err == nil {
			grades = append(grades, n)
		}
	}
	return grades
}

func isDigit(b byte) bool { return b >= '0' && b <= '9' }

func buildName(c *Class) string {
	if c.GradeLabel() != "" {
		return fmt.Sprintf("%s %s %s", c.Height, c.Type, c.GradeLabel())
	}
	return fmt.Sprintf("%s %s", c.Height, c.Type)
}
