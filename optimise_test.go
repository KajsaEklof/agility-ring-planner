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
// remove and which are unavoidable — while the orderings that deliver it stay
// behind the gate.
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

	proHasOrder := false
	for i := range free.Result.Rings {
		if free.Result.Rings[i].After != nil {
			t.Errorf("ring %d leaked its new order to a free user", free.Result.Rings[i].RingNumber)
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
