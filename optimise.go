package main

import (
	"encoding/json"
	"log"
	"net/http"

	"github.com/projects/agility-ring-planner/schedule"
)

// Auto-ordering: reorder course blocks within each ring to remove clashes,
// leaving ring membership, judges, entry balance and finish times untouched.
//
// Deliberately stateless rather than POST /api/plans/{id}/optimise: the client
// sends the board as it stands (including unsaved drags), applies the proposal
// whole, and saves through the normal plan path. Gating here is entitlement,
// not quota, so nothing needs a stored row to bind against.
//
// Free tier gets the honest headline (how many clashes this would remove, and
// which are structurally unavoidable); seeing and applying the new order needs
// Pro. The solve runs either way, so the number quoted is real rather than a
// tease — which means requireProPlan cannot wrap this as middleware, and the
// handler strips the orderings itself.

type optimiseRequest struct {
	DayPlan *schedule.DayPlan     `json:"dayPlan"`
	Timing  schedule.TimingConfig `json:"timing"`

	// FrozenRings are ring numbers that keep their order; the solve works around
	// them. The panel no longer sends this — it applies the proposal whole — but
	// it is the hook for a future "keep this ring as it is" control.
	FrozenRings []int `json:"frozenRings,omitempty"`

	// ClashCountWeight prices one clash in minutes of competitor day-span, and
	// DaySpanWeight scales day-span into the cost. Together they are the single
	// "fewer clashes ↔ shorter days" control. Zero values fall back to the
	// defaults below, which sit at the point where the result beats the imported
	// plan on both axes.
	ClashCountWeight float64 `json:"clashCountWeight,omitempty"`
	DaySpanWeight    float64 `json:"daySpanWeight,omitempty"`
}

// Matches ORDERING_PRESETS.balanced in frontend/src/lib/api.ts — keep the two in
// step. Measured on a real four-day show that imported with 94 clashes: this
// pricing leaves 29 (69% removed) with competitor day-span 3.7% SHORTER than the
// plan the manager arrived with, the only stop that improves both.
const (
	defaultClashCountWeight = 50.0
	defaultDaySpanWeight    = 0.30
)

type optimiseResponse struct {
	Success bool `json:"success"`

	// Locked is true when the caller may see the headline but not the orderings.
	Locked bool   `json:"locked,omitempty"`
	Reason string `json:"reason,omitempty"`

	Result *schedule.ReorderResult `json:"result"`
}

func handleOptimise(w http.ResponseWriter, r *http.Request) {
	var req optimiseRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, errorResponse("decoding request: "+err.Error()))
		return
	}
	if req.DayPlan == nil || len(req.DayPlan.Rings) == 0 {
		writeJSON(w, errorResponse("dayPlan with at least one ring is required"))
		return
	}

	timing := req.Timing
	if timing.SecsPerDogAgility == 0 {
		timing = schedule.DefaultTiming()
	}

	opts := schedule.ReorderOptions{
		ClashCountWeight: req.ClashCountWeight,
		DaySpanWeight:    req.DaySpanWeight,
	}
	if opts.ClashCountWeight == 0 && opts.DaySpanWeight == 0 {
		opts.ClashCountWeight = defaultClashCountWeight
		opts.DaySpanWeight = defaultDaySpanWeight
	}
	if len(req.FrozenRings) > 0 {
		opts.FrozenRings = make(map[int]bool, len(req.FrozenRings))
		for _, n := range req.FrozenRings {
			opts.FrozenRings[n] = true
		}
	}

	result, _ := schedule.Reorder(req.DayPlan, timing, opts)

	resp := optimiseResponse{Success: true, Result: result}

	// Free tier sees what it would gain, not how to get it. Strip the orderings
	// only — counts, per-ring deltas and the unavoidable-clash diagnosis stay,
	// since those are true and useful on their own.
	if !hasProPlan(r) {
		resp.Locked = true
		resp.Reason = "Auto-ordering is a Pro feature"
		for i := range resp.Result.Rings {
			resp.Result.Rings[i].After = nil
		}
	}

	log.Printf("optimise: date=%q rings=%d clashes %d→%d locked=%v",
		req.DayPlan.Date, len(req.DayPlan.Rings),
		result.ClashesBefore, result.ClashesAfter, resp.Locked)

	writeJSON(w, resp)
}
