// Builds a realistic day plan from the CSV fixtures via the real scheduler,
// then prints it in the frontend's DayPlan JSON shape for the scale check.
package main

import (
	"encoding/csv"
	"encoding/json"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/projects/agility-ring-planner/schedule"
)

func main() {
	path := os.Args[1]
	f, err := os.Open(path)
	if err != nil {
		panic(err)
	}
	defer f.Close()

	rows, err := csv.NewReader(f).ReadAll()
	if err != nil {
		panic(err)
	}

	var classes []*schedule.Class
	for _, row := range rows[1:] {
		num, _ := strconv.Atoi(strings.TrimSpace(row[0]))
		entries, _ := strconv.Atoi(strings.TrimSpace(row[6]))
		var grades []int
		for _, part := range strings.Split(strings.TrimSpace(row[4]), "-") {
			if g, err := strconv.Atoi(part); err == nil {
				grades = append(grades, g)
			}
		}
		if len(grades) == 2 {
			full := []int{}
			for g := grades[0]; g <= grades[1]; g++ {
				full = append(full, g)
			}
			grades = full
		}
		classes = append(classes, &schedule.Class{
			Number:  num,
			Name:    row[1],
			Format:  schedule.ClassFormat(strings.TrimSpace(row[2])),
			Type:    schedule.ClassType(strings.TrimSpace(row[3])),
			Grades:  grades,
			Height:  schedule.Height(strings.TrimSpace(row[5])),
			Entries: entries,
		})
	}

	start, _ := time.Parse("15:04", "08:30")
	numRings, _ := strconv.Atoi(os.Args[2])

	plan := schedule.Schedule(classes, schedule.ScheduleOptions{
		ShowName:  "fixture",
		Date:      "Saturday",
		StartTime: start,
		NumRings:  numRings,
		Timing:    schedule.DefaultTiming(),
	})

	out, _ := json.Marshal(map[string]any{
		"date":       plan.Date,
		"rings":      plan.Rings,
		"unassigned": []any{},
		"clashes":    plan.Clashes,
	})
	fmt.Println(string(out))
	fmt.Fprintf(os.Stderr, "%d rings, %d classes, %d clashes, finish %s\n",
		plan.Stats.NumRings, plan.Stats.TotalClasses, plan.Stats.ClashCount, plan.Stats.EstimatedFinish)
}
