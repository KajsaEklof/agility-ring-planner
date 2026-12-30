package schedule

import (
	"encoding/json"
	"fmt"
	"time"
)

// ---- Enumerations ----

type ClassFormat string

const (
	FormatGraded   ClassFormat = "G"
	FormatCombined ClassFormat = "C"
	FormatAnysize  ClassFormat = "Anysize"
	FormatABC      ClassFormat = "ABC"
)

// IsOpen returns true for Anysize classes only: a separate registration pool
// whose dogs cannot enter graded classes, each class its own one-off course.
// It governs course grouping and competitor day-span, not clashes — whether a
// class clashes is NeverClashes.
func (f ClassFormat) IsOpen() bool {
	return f == FormatAnysize
}

// NeverClashes is the single Go definition of which formats are exempt from
// clash detection. Mirrored by classesConflict in frontend/src/lib/timing.ts and
// checked against it by npm run check:timing-parity.
//
//   - Anysize: a separate entry pool, so no dog is entered in both.
//   - ABC (Anything But Collie): a dog could enter an ABC class and a graded
//     class at the same height and grade, but that overlap is too narrow to
//     constrain the plan with — a product decision, not an eligibility rule.
func (f ClassFormat) NeverClashes() bool {
	return f == FormatAnysize || f == FormatABC
}

type ClassType string

const (
	TypeAgility           ClassType = "Agility"
	TypeJumping           ClassType = "Jumping"
	TypeSteeplechase      ClassType = "Steeplechase"
	TypePairsSteeplechase ClassType = "Pairs Steeplechase"
)

// Height is the jump-height category a class is run at, e.g. "Large". It is a
// "defined type": text underneath (a string), but with its own name, so the
// compiler stops a ClassType such as "Agility" being passed where a Height
// belongs.
//
// A combined-height class keeps the text from the spreadsheet instead of one of
// the constants below, e.g. Height("Int/Lge") for Intermediate and Large dogs
// running as one class.
type Height string

// The heights the app knows by name. The value on the right is the full name
// sent to the browser as JSON, e.g. {"height": "Micro"}. The spreadsheet uses
// short forms ("Mic"): parseHeight reads them and heightAbbreviation writes them.
const (
	HeightLarge        Height = "Large"        // 600mm jumps
	HeightIntermediate Height = "Intermediate" // 500mm jumps
	HeightMedium       Height = "Medium"       // 400mm jumps
	HeightSmall        Height = "Small"        // 300mm jumps
	HeightMicro        Height = "Micro"        // 200mm jumps, the smallest height
	HeightAnysize      Height = "Anysize"      // open to every height
)

// ---- Class ----

type Class struct {
	Number      int         `json:"number"`
	NumberLabel string      `json:"numberLabel,omitempty"` // set when class number has a letter suffix e.g. "57a"
	Name        string      `json:"name"`
	Format      ClassFormat `json:"format"` // G, C, Anysize, ABC
	Type        ClassType   `json:"type"`
	Grades      []int       `json:"grades"` // empty for open classes
	// GradePrefix is the grade letter as written in the class name ("G" or "C").
	// Usually it matches Format, but an ABC class can carry grades too, and its
	// format letter cannot stand in for them on export. Empty means use Format.
	GradePrefix       string `json:"gradePrefix,omitempty"`
	Height            Height `json:"height"`
	Entries           int    `json:"entries"`
	AgilityPlazaID    string `json:"agilityPlazaId,omitempty"`
	HeightsAnnotation string `json:"heightsAnnotation,omitempty"` // e.g. "Heights: 400,300,200"
}

func (c *Class) IsOpen() bool { return c.Format.IsOpen() }

// GradeLabel returns a display label like "G1-3" or "C4-5".
func (c *Class) GradeLabel() string {
	if len(c.Grades) == 0 {
		return ""
	}
	lo, hi := c.Grades[0], c.Grades[0]
	for _, g := range c.Grades {
		if g < lo {
			lo = g
		}
		if g > hi {
			hi = g
		}
	}
	prefix := c.GradePrefix
	if prefix == "" {
		prefix = string(c.Format)
	}
	if lo == hi {
		return fmt.Sprintf("%s%d", prefix, lo)
	}
	return fmt.Sprintf("%s%d-%d", prefix, lo, hi)
}

// ConflictsWith returns true if two classes could be entered by the same dog,
// meaning they cannot run simultaneously without causing a clash: neither
// format is exempt (NeverClashes), same height, and overlapping grades. This is
// the whole clash rule on the Go side; slotsClash adds the time overlap.
func (a *Class) ConflictsWith(b *Class) bool {
	if a.Format.NeverClashes() || b.Format.NeverClashes() {
		return false
	}
	if a.Height != b.Height {
		return false
	}
	// Grade set intersection
	for _, ag := range a.Grades {
		for _, bg := range b.Grades {
			if ag == bg {
				return true
			}
		}
	}
	return false
}

// IsSameCourse returns true when consecutive classes in a ring share the same
// course layout — only jump heights change, no rebuild needed.
// This is true when type AND grade range are identical.
func (a *Class) IsSameCourse(b *Class) bool {
	if a.IsOpen() || b.IsOpen() {
		return false
	}
	if a.Type != b.Type {
		return false
	}
	return gradesEqual(a.Grades, b.Grades)
}

func gradesEqual(a, b []int) bool {
	if len(a) != len(b) {
		return false
	}
	counts := make(map[int]int, len(a))
	for _, g := range a {
		counts[g]++
	}
	for _, g := range b {
		counts[g]--
		if counts[g] < 0 {
			return false
		}
	}
	return true
}

// ---- Timing ----

// TimingConfig holds configurable timing constants.
type TimingConfig struct {
	SecsPerDogAgility int `json:"secsPerDogAgility"` // seconds per dog for Agility classes (default 90)
	SecsPerDogOther   int `json:"secsPerDogOther"`   // seconds per dog for Jumping/Steeplechase (default 60)
	WalkMins          int `json:"walkMins"`          // course walk before every class (default 10)
	ChangeMins        int `json:"changeMins"`        // additional time for a course change on top of walk (default 15)
	LunchBreakMins    int `json:"lunchBreakMins"`    // 0 = no lunch break; inserted at boundary closest to 13:00 per ring
}

func DefaultTiming() TimingConfig {
	return TimingConfig{SecsPerDogAgility: 90, SecsPerDogOther: 60, WalkMins: 5, ChangeMins: 10, LunchBreakMins: 0}
}

func (tc TimingConfig) secsPerDogForType(t ClassType) int {
	if t == TypeAgility {
		if tc.SecsPerDogAgility <= 0 {
			return 90
		}
		return tc.SecsPerDogAgility
	}
	if tc.SecsPerDogOther <= 0 {
		return 60
	}
	return tc.SecsPerDogOther
}

func (tc TimingConfig) walkMins() int {
	if tc.WalkMins <= 0 {
		return 10
	}
	return tc.WalkMins
}
func (tc TimingConfig) changeMins() int {
	if tc.ChangeMins <= 0 {
		return 15
	}
	return tc.ChangeMins
}

// GapMins returns the gap in minutes before next starts, given what ran before it.
// prev == nil means next is the first class of the day.
func (tc TimingConfig) GapMins(prev, next *Class) int {
	walk := tc.walkMins()
	if prev == nil {
		return 0
	}
	if prev.IsSameCourse(next) {
		return walk // height change only
	}
	return walk + tc.changeMins() // course change
}

// RunDuration returns how long a class takes to run, using type-specific
// seconds-per-dog, rounded UP to whole minutes.
//
// The rounding matters for parity: the client computes Math.ceil(entries × secs
// / 60), so any class whose run time lands on a half minute — every odd-entry
// Agility class at 90 s/dog — drifted 30 seconds against the UI without it, and
// the drift accumulated down the ring.
func (tc TimingConfig) RunDuration(entries int, classType ClassType) time.Duration {
	secs := entries * tc.secsPerDogForType(classType)
	mins := (secs + 59) / 60
	return time.Duration(mins) * time.Minute
}

// timeOverlap returns true if [as,ae) and [bs,be) overlap.
func timeOverlap(as, ae, bs, be time.Time) bool {
	return as.Before(be) && bs.Before(ae)
}

// slotsClash is the one definition of a clash: the same dog could be entered in
// both classes, and they run at overlapping times.
func slotsClash(a, b *ClassSlot) bool {
	return a.Class.ConflictsWith(b.Class) && timeOverlap(a.StartTime, a.EndTime, b.StartTime, b.EndTime)
}

// ---- ClassSlot ----

// ClassSlot is a class placed in a ring with computed clock times.
type ClassSlot struct {
	Class           *Class    `json:"class"`
	StartTime       time.Time `json:"startTime"`
	EndTime         time.Time `json:"endTime"`
	GapMins         int       `json:"gapMins"`
	LunchBreakAfter bool      `json:"lunchBreakAfter,omitempty"` // lunch break follows this slot

	// PinnedStart holds this class at a wall-clock time ("HH:MM") instead of
	// letting it drift with the sequence; everything after it flows on from the
	// pin. Authored by the show manager.
	PinnedStart string `json:"pinnedStart,omitempty"`

	// PinOverrunMins is derived: minutes by which a pin cuts into the preceding
	// class and its gap. Set only when the pin asks for something unrunnable —
	// the pin is still honoured, so the plan shows the conflict rather than
	// hiding it.
	PinOverrunMins int `json:"pinOverrunMins,omitempty"`

	// WalksWithPrevious is true when this class shares a course walk with the
	// class just before it in the ring, e.g. true on "Med G1-2" when Sml G1-2
	// and Med G1-2 walk together. There is then no gap between the two. Chosen
	// by the show manager; see walks.go for the rule and how a walk of three is
	// stored. `omitempty` leaves the field out of the JSON when it is false.
	WalksWithPrevious bool `json:"walksWithPrevious,omitempty"`
}

func (s *ClassSlot) StartStr() string { return s.StartTime.Format("15:04") }
func (s *ClassSlot) EndStr() string   { return s.EndTime.Format("15:04") }

// slotWire is the JSON shape of a ClassSlot, with times as "HH:MM" strings so
// the JS client can read them directly. Both directions go through this one
// struct — a field missing here is silently dropped on decode, which is how pins
// used to vanish whenever a plan round-tripped through Go.
type slotWire struct {
	Class           *Class `json:"class"`
	StartTime       string `json:"startTime"`
	EndTime         string `json:"endTime"`
	GapMins         int    `json:"gapMins"`
	LunchBreakAfter bool   `json:"lunchBreakAfter,omitempty"`
	PinnedStart     string `json:"pinnedStart,omitempty"`
	PinOverrunMins  int    `json:"pinOverrunMins,omitempty"`

	WalksWithPrevious bool `json:"walksWithPrevious,omitempty"`
}

// MarshalJSON serialises times as "HH:MM" strings so the JS client can read them directly.
func (s *ClassSlot) MarshalJSON() ([]byte, error) {
	return json.Marshal(slotWire{
		Class:           s.Class,
		StartTime:       s.StartTime.Format("15:04"),
		EndTime:         s.EndTime.Format("15:04"),
		GapMins:         s.GapMins,
		LunchBreakAfter: s.LunchBreakAfter,
		PinnedStart:     s.PinnedStart,
		PinOverrunMins:  s.PinOverrunMins,

		WalksWithPrevious: s.WalksWithPrevious,
	})
}

// UnmarshalJSON accepts "HH:MM" strings back from the client (e.g. on export).
func (s *ClassSlot) UnmarshalJSON(data []byte) error {
	var w slotWire
	if err := json.Unmarshal(data, &w); err != nil {
		return err
	}
	s.Class = w.Class
	s.GapMins = w.GapMins
	s.LunchBreakAfter = w.LunchBreakAfter
	s.PinnedStart = w.PinnedStart
	s.PinOverrunMins = w.PinOverrunMins
	s.WalksWithPrevious = w.WalksWithPrevious
	base := time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC)
	if t, err := time.Parse("15:04", w.StartTime); err == nil {
		s.StartTime = base.Add(time.Duration(t.Hour())*time.Hour + time.Duration(t.Minute())*time.Minute)
	}
	if t, err := time.Parse("15:04", w.EndTime); err == nil {
		s.EndTime = base.Add(time.Duration(t.Hour())*time.Hour + time.Duration(t.Minute())*time.Minute)
	}
	return nil
}

// ---- Ring ----

type Ring struct {
	Number       int          `json:"number"`
	Name         string       `json:"name"`
	Judge        string       `json:"judge"`
	StartTimeStr string       `json:"startTime,omitempty"` // raw "08:30" from import
	Note         string       `json:"note,omitempty"`
	Slots        []*ClassSlot `json:"slots"` // always a non-nil slice so JSON serialises as [] not null

	// LunchBreakEnabled overrides the global lunch setting for this ring.
	// nil means inherit (a break is active when TimingConfig.LunchBreakMins > 0).
	LunchBreakEnabled *bool `json:"lunchBreakEnabled,omitempty"`

	// LunchBreakPosition is the slot index the break follows when the manager has
	// dragged it somewhere specific. nil means auto — the class boundary whose
	// end time sits closest to 13:00.
	//
	// Being an INDEX rather than a class reference means any reordering silently
	// relocates the manager's break; Reorder re-anchors it by class number.
	LunchBreakPosition *int `json:"lunchBreakPosition,omitempty"`
}

func (r *Ring) LastClass() *Class {
	if len(r.Slots) == 0 {
		return nil
	}
	return r.Slots[len(r.Slots)-1].Class
}

func (r *Ring) EndTime() time.Time {
	if len(r.Slots) == 0 {
		return time.Time{}
	}
	return r.Slots[len(r.Slots)-1].EndTime
}

func (r *Ring) TotalEntries() int {
	n := 0
	for _, s := range r.Slots {
		n += s.Class.Entries
	}
	return n
}

// ---- Output types ----

// Clash describes two classes in different rings whose running intervals overlap
// and whose dogs could be entered in both.
type Clash struct {
	RingA  int    `json:"ringA"`
	ClassA int    `json:"classA"`
	NameA  string `json:"nameA"`
	RingB  int    `json:"ringB"`
	ClassB int    `json:"classB"`
	NameB  string `json:"nameB"`
}

type Stats struct {
	TotalClasses    int    `json:"totalClasses"`
	TotalEntries    int    `json:"totalEntries"`
	NumRings        int    `json:"numRings"`
	EstimatedFinish string `json:"estimatedFinish"`
	ClashCount      int    `json:"clashCount"`
}

type RingPlan struct {
	ShowName string       `json:"showName"`
	Date     string       `json:"date"`
	Rings    []*Ring      `json:"rings"`
	Clashes  []Clash      `json:"clashes"`
	Stats    Stats        `json:"stats"`
	Timing   TimingConfig `json:"timing"`
}

// ---- DayPlan + ShowPlan (v2 import/export model) ----

// DayPlan is one day's ring plan, parsed from a single XLSX sheet tab.
type DayPlan struct {
	Date       string   `json:"date"`             // sheet tab name, e.g. "Friday, 22 August 2025"
	CellA1     string   `json:"cellA1,omitempty"` // raw value from cell A1, round-tripped unchanged
	Rings      []*Ring  `json:"rings"`
	Unassigned []*Class `json:"unassigned"` // classes not yet placed in any ring
	Clashes    []Clash  `json:"clashes"`
}

// ShowPlan is the top-level structure for a full show, parsed from an Agility Plaza XLSX file.
// OverviewCells preserves the raw Overview tab content for round-trip export.
type ShowPlan struct {
	Identifier    string       `json:"identifier"` // Agility Plaza show ID
	ShowName      string       `json:"showName"`   // user-supplied display name
	DayPlans      []*DayPlan   `json:"dayPlans"`
	Timing        TimingConfig `json:"timing"`
	OverviewCells [][]string   `json:"overviewCells"` // raw Overview tab, preserved unchanged on export

	// DroppedWalks lists the shared walks marked in the imported file that could
	// not be kept. It is news about the import rather than part of the plan, so
	// `json:"-"` leaves it out of the plan's JSON (and so out of saved plans);
	// the import handler sends it beside the plan. nil when none were dropped.
	DroppedWalks []DroppedWalk `json:"-"`
}

// ---- ScheduleOptions ----

type ScheduleOptions struct {
	ShowName          string
	Date              string
	StartTime         time.Time // zero → 09:00
	NumRings          int       // 0 → auto
	MinRings          int       // floor for auto-detection; 0 = no floor
	MaxRings          int       // cap for auto-detection; 0 = default cap (8)
	MaxChangesPerRing int       // max course changes per ring per day; 0 → default 3
	Timing            TimingConfig
	Judges            []string // judge name per ring index
}
