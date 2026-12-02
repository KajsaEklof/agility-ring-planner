package main

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/projects/agility-ring-planner/schedule"
)

// postOptimise runs the handler with the plan claim requireAuth would have put
// on the context. Empty plan = free tier.
func postOptimise(t *testing.T, body any, plan string) (*httptest.ResponseRecorder, optimiseResponse) {
	t.Helper()

	buf, err := json.Marshal(body)
	if err != nil {
		t.Fatalf("marshal request: %v", err)
	}
	req := httptest.NewRequest(http.MethodPost, "/api/optimise", bytes.NewReader(buf))
	req = req.WithContext(context.WithValue(req.Context(), planKey, plan))

	rec := httptest.NewRecorder()
	handleOptimise(rec, req)

	var resp optimiseResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decoding response: %v\nbody: %s", err, rec.Body.String())
	}
	return rec, resp
}

// balanced sets ORDERING_PRESETS.balanced's weights, which the panel always sends.
func balanced(r optimiseRequest) optimiseRequest {
	r.ClashCountWeight, r.DaySpanWeight = 50, 0.3
	return r
}

// realDay loads one day from the Agility Plaza test file.
func realDay(t *testing.T) *schedule.DayPlan {
	t.Helper()
	data, err := os.ReadFile("testdata/ring-plan (13).xlsx")
	if err != nil {
		t.Skipf("no test plan: %v", err)
	}
	plan, err := schedule.ParseXLSX(data, schedule.DefaultTiming())
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	return plan.DayPlans[1]
}

func TestOptimiseRemovesClashes(t *testing.T) {
	_, resp := postOptimise(t, balanced(optimiseRequest{
		DayPlan: realDay(t),
		Timing:  schedule.DefaultTiming(),
	}), "pro")

	if !resp.Success {
		t.Fatalf("expected success, got %+v", resp)
	}
	if resp.Result.ClashesAfter >= resp.Result.ClashesBefore {
		t.Errorf("no improvement: %d → %d", resp.Result.ClashesBefore, resp.Result.ClashesAfter)
	}
	if resp.Result.FinishBefore != resp.Result.FinishAfter {
		t.Errorf("finish time changed: %s → %s", resp.Result.FinishBefore, resp.Result.FinishAfter)
	}
}

// The free tier must see a real, honest headline — how many clashes this would
// remove, which ones, and which are unavoidable — and one ring's new order as a
// sample, while every other ring's order stays behind the gate.
func TestOptimiseGatesOrderingsNotNumbers(t *testing.T) {
	day := realDay(t)

	_, free := postOptimise(t, balanced(optimiseRequest{DayPlan: day, Timing: schedule.DefaultTiming()}), "")
	_, pro := postOptimise(t, balanced(optimiseRequest{DayPlan: realDay(t), Timing: schedule.DefaultTiming()}), "pro")

	if !free.Locked {
		t.Error("free tier response is not marked locked")
	}
	if pro.Locked {
		t.Error("pro response should not be locked")
	}

	// The number quoted to a free user must be the real one.
	if free.Result.ClashesAfter != pro.Result.ClashesAfter {
		t.Errorf("free tier quoted a different result: %d vs %d",
			free.Result.ClashesAfter, pro.Result.ClashesAfter)
	}
	if len(free.Result.Rings) != len(pro.Result.Rings) {
		t.Fatalf("ring count differs: %d vs %d", len(free.Result.Rings), len(pro.Result.Rings))
	}

	// The cleared clashes are part of the honest headline, so free sees them all.
	if len(free.Result.Cleared) != len(pro.Result.Cleared) {
		t.Errorf("free tier saw %d cleared clashes, pro %d", len(free.Result.Cleared), len(pro.Result.Cleared))
	}

	// Exactly one changed ring, the sample, keeps its order for a free user.
	if free.SampleRing == 0 {
		t.Fatal("free tier response names no sample ring")
	}
	if pro.SampleRing != 0 {
		t.Errorf("pro response names sample ring %d; pro sees every ring", pro.SampleRing)
	}

	proHasOrder := false
	for i := range free.Result.Rings {
		r := free.Result.Rings[i]
		switch {
		case r.RingNumber == free.SampleRing && r.After == nil:
			t.Errorf("sample ring %d is missing its new order", r.RingNumber)
		case r.RingNumber != free.SampleRing && r.After != nil:
			t.Errorf("ring %d leaked its new order to a free user", r.RingNumber)
		}
		if free.Result.Rings[i].Before == nil && len(pro.Result.Rings[i].Before) > 0 {
			t.Errorf("ring %d lost its current order", free.Result.Rings[i].RingNumber)
		}
		if pro.Result.Rings[i].After != nil {
			proHasOrder = true
		}
	}
	if !proHasOrder {
		t.Error("pro response carried no orderings at all — the gate test proves nothing")
	}
}

// Accepting a ring freezes it: the next solve must leave it exactly as it is.
func TestOptimiseRespectsFrozenRings(t *testing.T) {
	day := realDay(t)
	frozen := day.Rings[0].Number
	want := make([]int, len(day.Rings[0].Slots))
	for i, s := range day.Rings[0].Slots {
		want[i] = s.Class.Number
	}

	_, resp := postOptimise(t, balanced(optimiseRequest{
		DayPlan:     day,
		Timing:      schedule.DefaultTiming(),
		FrozenRings: []int{frozen},
	}), "pro")

	for _, r := range resp.Result.Rings {
		if r.RingNumber != frozen {
			continue
		}
		if !r.Frozen {
			t.Errorf("ring %d not reported as frozen", frozen)
		}
		if r.Changed {
			t.Errorf("frozen ring %d was reordered: %v → %v", frozen, r.Before, r.After)
		}
		for i := range want {
			if r.After[i] != want[i] {
				t.Fatalf("frozen ring %d order changed at %d: %v", frozen, i, r.After)
			}
		}
	}
}

func TestOptimiseRejectsEmptyRequest(t *testing.T) {
	rec, resp := postOptimise(t, optimiseRequest{}, "pro")
	if resp.Success {
		t.Error("expected failure for a request with no day plan")
	}
	if rec.Code != http.StatusOK {
		t.Errorf("errors are reported in the body, got status %d", rec.Code)
	}
}

// The weightings live only in the frontend presets; a request without them is a
// bug in the caller, not something to paper over with server-side defaults.
func TestOptimiseRequiresWeights(t *testing.T) {
	_, resp := postOptimise(t, optimiseRequest{DayPlan: realDay(t), Timing: schedule.DefaultTiming()}, "pro")
	if resp.Success {
		t.Error("expected a request without weights to be rejected")
	}
}

// sampleRing shows the changed ring that takes part in the most cleared
// clashes, the first listed on a tie, and nothing when no ring changes.
func TestSampleRing(t *testing.T) {
	// clash builds a cleared clash between two rings; the class numbers don't
	// matter to sampleRing.
	clash := func(a, b int) schedule.Clash { return schedule.Clash{RingA: a, RingB: b} }
	ring := func(n int, changed bool) schedule.RingReorder {
		return schedule.RingReorder{RingNumber: n, Changed: changed}
	}

	cases := []struct {
		name string
		res  schedule.ReorderResult
		want int
	}{
		{
			name: "most cleared clashes wins",
			res: schedule.ReorderResult{
				Rings:   []schedule.RingReorder{ring(1, true), ring(2, true), ring(3, true)},
				Cleared: []schedule.Clash{clash(1, 3), clash(2, 3), clash(1, 2)},
			},
			want: 1, // rings 1, 2 and 3 are in 2 each; ring 1 is listed first
		},
		{
			name: "a ring in more clashes beats the first ring",
			res: schedule.ReorderResult{
				Rings:   []schedule.RingReorder{ring(1, true), ring(2, true), ring(3, true)},
				Cleared: []schedule.Clash{clash(1, 3), clash(2, 3)},
			},
			want: 3,
		},
		{
			name: "an unchanged ring is never the sample",
			res: schedule.ReorderResult{
				Rings:   []schedule.RingReorder{ring(1, false), ring(2, true)},
				Cleared: []schedule.Clash{clash(1, 2), clash(1, 2)},
			},
			want: 2,
		},
		{
			name: "nothing changed",
			res:  schedule.ReorderResult{Rings: []schedule.RingReorder{ring(1, false)}},
			want: 0,
		},
	}
	for _, tc := range cases {
		if got := sampleRing(&tc.res); got != tc.want {
			t.Errorf("%s: sampleRing = %d, want %d", tc.name, got, tc.want)
		}
	}
}
