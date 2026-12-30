package schedule

import (
	"bytes"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/xuri/excelize/v2"
)

// ErrNotXLSX means the uploaded bytes are not an Excel .xlsx file at all, e.g.
// a Markdown note, a PDF, or an old-style .xls workbook. An .xlsx file is a zip
// archive of XML files, so excelize fails to open anything else with an error
// such as "zip: not a valid zip file".
//
// It is a "sentinel error": one fixed error value that callers compare against
// with errors.Is, instead of matching on message text. ParseXLSX wraps it
// (fmt.Errorf with %w) so the original detail survives for the server log
// while the HTTP handler can still recognise the kind of failure and show the
// organiser a plain-English message.
var ErrNotXLSX = errors.New("not an xlsx spreadsheet")

// ErrNotRingPlan means the file is a real spreadsheet but not an Agility Plaza
// ring plan: no sheet has the header row with an "Unassigned" column, or the
// workbook has no day sheets at all (only an Overview, or nothing). For
// example, a show's entries list or a judge's schedule exported as .xlsx.
var ErrNotRingPlan = errors.New("not an Agility Plaza ring plan")

// ParseXLSX parses an Agility Plaza XLSX file into a ShowPlan.
//
// Errors wrap ErrNotXLSX when the bytes are not a spreadsheet, and
// ErrNotRingPlan when the spreadsheet does not have a ring plan's layout, so
// callers can tell the two apart with errors.Is.
//
// Shared course walks are restored from the * after a class name. Any that no
// longer fit the rule are listed in the plan's DroppedWalks.
func ParseXLSX(data []byte, timing TimingConfig) (*ShowPlan, error) {
	f, err := excelize.OpenReader(bytes.NewReader(data))
	if err != nil {
		// Two %w verbs wrap both errors: errors.Is finds ErrNotXLSX, and the
		// message keeps excelize's own detail for the log.
		return nil, fmt.Errorf("opening XLSX: %w: %w", ErrNotXLSX, err)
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
		day, dropped, err := parseDaySheet(f, sheetName, timing)
		if err != nil {
			return nil, fmt.Errorf("sheet %q: %w", sheetName, err)
		}
		plan.DayPlans = append(plan.DayPlans, day)
		// `dropped...` passes each item of the slice as its own argument, so
		// append adds them one by one.
		plan.DroppedWalks = append(plan.DroppedWalks, dropped...)
	}

	// A workbook with no day sheets would open as an empty board with nothing
	// to plan, so it is refused here rather than shown.
	if len(plan.DayPlans) == 0 {
		return nil, fmt.Errorf("%w: no day sheets found", ErrNotRingPlan)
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

// parseDaySheet reads one day's sheet into a DayPlan, with times and clashes
// worked out.
//
// Inputs: the open workbook, the sheet's name (which is the date, e.g.
// "Saturday, 23 August 2025") and the show's timings. Outputs: the day, the
// shared walks marked in the sheet that could not be kept (nil when there are
// none), and an error wrapping ErrNotRingPlan when the sheet has another layout.
func parseDaySheet(f *excelize.File, sheetName string, timing TimingConfig) (*DayPlan, []DroppedWalk, error) {
	rows, err := f.GetRows(sheetName)
	if err != nil {
		return nil, nil, fmt.Errorf("reading rows: %w", err)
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
		return nil, nil, fmt.Errorf("%w: could not find header row containing 'Unassigned'", ErrNotRingPlan)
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
		return nil, nil, fmt.Errorf("%w: Unassigned column not found in header row", ErrNotRingPlan)
	}

	day := &DayPlan{
		Date:       sheetName,
		CellA1:     cellAt(rows[0], 0), // numeric identifier Agility Plaza places in A1
		Rings:      make([]*Ring, 0),
		Unassigned: make([]*Class, 0),
		Clashes:    make([]Clash, 0),
	}

	var dropped []DroppedWalk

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
		var marked []bool // for each slot, whether its class name ended in *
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
				text, isMarked := cutWalkMark(cell)
				cls := parseClassText(text)
				if cls == nil {
					continue
				}
				cls.Entries = parseEntries(cellAt(rows[i], entriesCol))
				cls.HeightsAnnotation = pendingAnnotation
				pendingAnnotation = ""
				ring.Slots = append(ring.Slots, &ClassSlot{Class: cls})
				marked = append(marked, isMarked)
			}
		}

		// Restore shared walks before working out times, as they remove gaps.
		for _, classes := range restoreWalks(ring.Slots, marked) {
			dropped = append(dropped, DroppedWalk{Date: day.Date, Ring: ring.Name, Classes: classes})
		}

		// Compute clock times for this ring's classes. The two nils mean the
		// file says nothing about lunch, so the show's lunch break applies and
		// is placed automatically.
		ring.Slots = LayoutRingSlots(ring.Slots, parseTimeStr(ring.StartTimeStr), timing, nil, nil)

		day.Rings = append(day.Rings, ring)
	}

	// Parse unassigned column (no timing)
	for i := headerRowIdx + 1; i < len(rows); i++ {
		cell := cellAt(rows[i], unassignedCol)
		if cell == "" || isMetadataPrefix(cell) {
			continue
		}
		// A class moved out of its ring by hand may still carry the mark. It has
		// no neighbours to walk with here, so only the name matters: `_` throws
		// away the second result.
		text, _ := cutWalkMark(cell)
		cls := parseClassText(text)
		if cls == nil {
			continue
		}
		cls.Entries = parseEntries(cellAt(rows[i], unassignedCol+1))
		day.Unassigned = append(day.Unassigned, cls)
	}

	day.Clashes = detectClashes(day.Rings)
	return day, dropped, nil
}

// parseClassText parses an Agility Plaza class cell string into a Class.
// Expected format: "{AP_ID}: {class_no} {height} {type} [{grade_range}]"
// e.g. "2031371778: 3 Lge Agility G1-2" or "1254731535: 59 Anysize Agility".
// Take off the shared-walk mark first, with cutWalkMark.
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

	// Parse class number — accept alphanumeric like "57a", "57b".
	// The letter suffix is stored in NumberLabel for display/export; a synthetic
	// unique integer is derived so dnd-kit IDs remain globally unique.
	numStr := parts[0]
	firstNonDigit := strings.IndexFunc(numStr, func(r rune) bool { return r < '0' || r > '9' })
	var suffix string
	var rawNum string
	if firstNonDigit == 0 {
		return nil // starts with a non-digit, not a valid class
	} else if firstNonDigit > 0 {
		rawNum = numStr[:firstNonDigit]
		suffix = numStr[firstNonDigit:]
	} else {
		rawNum = numStr
	}
	n, err := strconv.Atoi(rawNum)
	if err != nil {
		return nil
	}
	if suffix != "" {
		// Encode suffix letter into the number so IDs are unique across the plan
		// (e.g. "57a" → 57001, "57b" → 57002). Real class numbers stay below 1000.
		suffixOrd := int(strings.ToLower(suffix)[0]-'a') + 1
		cls.Number = n*1000 + suffixOrd
		cls.NumberLabel = numStr
	} else {
		cls.Number = n
	}

	// Height — may contain a slash for combined-height classes (e.g. "Int/Lge", "Sml/Med").
	// Store verbatim in that case; parseHeight handles the standard single values.
	if strings.Contains(parts[1], "/") {
		cls.Height = Height(parts[1])
		cls.Format = FormatGraded // may be overridden below by Anysize detection
	} else {
		cls.Height = parseHeight(parts[1])
		cls.Format = inferFormat("", parts[1])
	}

	// Everything after the height (parts[2:]) is the type name, optionally followed
	// by a single grade token. A grade token starts with G or C immediately followed
	// by a digit (e.g. "G1-3", "C4-7"). If the last token looks like a grade, it is
	// split off; otherwise the whole remainder is the type name, which handles
	// special classes like "Senior Jumping 60+", "Pairs Steeplechase", or
	// combined-height Anysize classes generically.
	typeParts := parts[2:]
	if len(typeParts) > 1 && isGradeToken(typeParts[len(typeParts)-1]) {
		gradeStr := strings.ToUpper(typeParts[len(typeParts)-1])
		// The token is "C1-3", not a bare "C", so it goes in as the name — the
		// explicit-format switch only matches bare letters, and passing it there
		// silently read every Combined class as Graded.
		cls.Format = inferFormat("", gradeStr)
		cls.GradePrefix = gradeStr[:1]
		cls.Grades = parseGrades(gradeStr)
		typeParts = typeParts[:len(typeParts)-1]
	}

	if len(typeParts) == 1 {
		cls.Type = parseClassType(typeParts[0]) // normalise known single-word types
	} else {
		cls.Type = ClassType(strings.Join(typeParts, " ")) // preserve verbatim for special classes
	}

	// ABC sits after the height ("Int ABC Jumping"), so it lands in the type. The
	// type is kept verbatim so export writes the name back unchanged.
	for _, p := range typeParts {
		if strings.EqualFold(p, "ABC") {
			cls.Format = FormatABC
		}
	}

	// A type name containing "anysize" marks an Anysize class, whatever the
	// height column said.
	if strings.Contains(strings.ToLower(string(cls.Type)), "anysize") {
		cls.Format = FormatAnysize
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

// parseHeight turns the height word from a class cell into a Height constant,
// ignoring upper and lower case. It matches on the start of the word, so short
// and full spellings both work: "Lge" and "Large" both give HeightLarge, "Mic"
// and "Micro" both give HeightMicro. Empty or unrecognised text gives
// HeightAnysize.
//
// Combined heights such as "Sml/Mic" never reach this function: parseClassText
// keeps those as written.
//
// A Go switch runs only the first case that matches, from top to bottom. The
// "mic" case must therefore stay above the "m" case, or "Mic" would match "m"
// and be read as Medium.
func parseHeight(s string) Height {
	s = strings.ToLower(strings.TrimSpace(s))
	switch {
	case s == "" || s == "anysize" || s == "any" || s == "any size":
		return HeightAnysize
	case strings.HasPrefix(s, "l"):
		return HeightLarge
	case strings.HasPrefix(s, "mic"):
		return HeightMicro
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

// isGradeToken reports whether s is a grade token: starts with G/C immediately
// followed by a digit (e.g. "G1-3", "C4-7", "G1").
func isGradeToken(s string) bool {
	if len(s) < 2 {
		return false
	}
	first := s[0]
	return (first == 'G' || first == 'g' || first == 'C' || first == 'c') && isDigit(s[1])
}

func buildName(c *Class) string {
	if c.GradeLabel() != "" {
		return fmt.Sprintf("%s %s %s", c.Height, c.Type, c.GradeLabel())
	}
	return fmt.Sprintf("%s %s", c.Height, c.Type)
}
