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
// Free tier gets the honest headline (how many clashes this would remove, which
// ones, and which are structurally unavoidable) plus one ring's new order as a
// sample; seeing every ring's order and applying it needs Pro. The solve runs
// either way, so the number quoted is real rather than a tease — which means
// requireProPlan cannot wrap this as middleware, and the handler strips the
// orderings itself.

type optimiseRequest struct {
	DayPlan *schedule.DayPlan     `json:"dayPlan"`
	Timing  schedule.TimingConfig `json:"timing"`

	// FrozenRings are ring numbers that keep their order; the solve works around
	// them. The panel no longer sends this — it applies the proposal whole — but
	// it is the hook for a future "keep this ring as it is" control.
	FrozenRings []int `json:"frozenRings,omitempty"`

	// ClashCountWeight prices one clash in minutes of competitor day-span, and
	// DaySpanWeight scales day-span into the cost. Together they are one point on
	// the "fewer clashes ↔ shorter days" trade-off. Required: the weightings live
	// only in ORDERING_PRESETS (frontend/src/lib/api.ts), so the server holds no
	// copy that could drift from them.
	ClashCountWeight float64 `json:"clashCountWeight,omitempty"`
	DaySpanWeight    float64 `json:"daySpanWeight,omitempty"`
}

type optimiseResponse struct {
	Success bool `json:"success"`

	// Locked is true when the caller may see the headline but not the orderings.
	Locked bool   `json:"locked,omitempty"`
	Reason string `json:"reason,omitempty"`

	// SampleRing is, when Locked, the number of the one ring whose new order is
	// still included, e.g. 3; every other ring's order is removed. 0 (and so
	// left out of the JSON, by `omitempty`) when nothing is locked or no ring
	// changes. See sampleRing for how it is chosen.
	SampleRing int `json:"sampleRing,omitempty"`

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

	if req.ClashCountWeight <= 0 && req.DaySpanWeight <= 0 {
		writeJSON(w, errorResponse("clashCountWeight and daySpanWeight are required"))
		return
	}

	opts := schedule.ReorderOptions{
		ClashCountWeight: req.ClashCountWeight,
		DaySpanWeight:    req.DaySpanWeight,
	}
	if len(req.FrozenRings) > 0 {
		opts.FrozenRings = make(map[int]bool, len(req.FrozenRings))
		for _, n := range req.FrozenRings {
			opts.FrozenRings[n] = true
		}
	}

	result, _ := schedule.Reorder(req.DayPlan, timing, opts)

	resp := optimiseResponse{Success: true, Result: result}

	// Free tier sees what it would gain and enough to check it is real, but not
	// the whole answer. Counts, per-ring deltas, the cleared and added clashes
	// and the unavoidable-clash diagnosis all stay, since those are true and
	// useful on their own and don't say how to reach the new plan. One ring's
	// order stays too, as a sample; every other ring's is stripped.
	if !hasProPlan(r) {
		resp.Locked = true
		resp.Reason = "Auto-ordering is a Pro feature"
		resp.SampleRing = sampleRing(resp.Result)
		for i := range resp.Result.Rings {
			if resp.Result.Rings[i].RingNumber != resp.SampleRing {
				resp.Result.Rings[i].After = nil
			}
		}
	}

	log.Printf("optimise: date=%q rings=%d clashes %d→%d locked=%v",
		req.DayPlan.Date, len(req.DayPlan.Rings),
		result.ClashesBefore, result.ClashesAfter, resp.Locked)

	writeJSON(w, resp)
}

// sampleRing picks the ring whose new order a free-tier caller still sees: the
// changed ring that takes part in the most cleared clashes, so the sample shows
// the reorder at its most useful. A tie goes to the ring listed first.
//
// Input: a solve result. Output: a ring number, e.g. 3, or 0 when no ring's
// order changes (there is nothing to show).
//
// A clash involves two rings, so one cleared clash counts once for each of
// them: clearing class 12 in ring 1 against class 14 in ring 4 adds one to
// both ring 1 and ring 4.
func sampleRing(res *schedule.ReorderResult) int {
	// clearedIn maps a ring number to how many cleared clashes it is part of,
	// e.g. {1: 3, 4: 2}. A missing ring reads as 0.
	clearedIn := make(map[int]int)
	for _, c := range res.Cleared {
		clearedIn[c.RingA]++
		clearedIn[c.RingB]++
	}

	best, bestCount := 0, -1
	for _, ring := range res.Rings {
		if !ring.Changed {
			continue
		}
		if n := clearedIn[ring.RingNumber]; n > bestCount {
			best, bestCount = ring.RingNumber, n
		}
	}
	return best
}
