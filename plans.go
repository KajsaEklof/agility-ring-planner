package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strings"

	"github.com/projects/agility-ring-planner/schedule"
)

// supabaseREST calls the Supabase PostgREST API using the caller's JWT, so
// the show_plans RLS policies apply exactly as they would for a direct client.
func supabaseREST(method, path, token string, body io.Reader, extraHeaders map[string]string) (*http.Response, error) {
	url := strings.TrimRight(os.Getenv("SUPABASE_URL"), "/") + "/rest/v1/" + path
	
	log.Printf("supabaseREST: %s %s", method, url)
	req, err := http.NewRequest(method, url, body)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("apikey", os.Getenv("SUPABASE_ANON_KEY"))
	req.Header.Set("Content-Type", "application/json")
	for k, v := range extraHeaders {
		req.Header.Set(k, v)
	}
	return http.DefaultClient.Do(req)
}

type planMeta struct {
	ID             string `json:"id"`
	ShowName       string `json:"show_name"`
	AgilityPlazaID string `json:"agility_plaza_id,omitempty"`
	CreatedAt      string `json:"created_at"`
	UpdatedAt      string `json:"updated_at"`
}

type planRow struct {
	UserID         string          `json:"user_id"`
	ShowName       string          `json:"show_name"`
	AgilityPlazaID string          `json:"agility_plaza_id,omitempty"`
	PlanData       json.RawMessage `json:"plan_data"`
}

// countOwnedPlans returns how many plans the user owns, up to max. It filters
// by user_id explicitly — an RLS-scoped count alone would also include plans
// *shared with* the user, which must not consume their quota.
func countOwnedPlans(userID, token string, max int) (int, error) {
	resp, err := supabaseREST(http.MethodGet,
		fmt.Sprintf("show_plans?select=id&user_id=eq.%s&limit=%d", userID, max),
		token, nil, nil)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	var rows []struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&rows); err != nil {
		return 0, err
	}
	return len(rows), nil
}

const (
	quotaSaveMsg      = "Free accounts can save one plan at a time. Delete your saved plan first — or join the beta for unlimited plans."
	quotaOverLimitMsg = "Your account has more saved plans than the free tier allows. Delete down to one plan — or join the beta for unlimited plans."
)

// checkFreeQuota enforces the free-tier saved-plan limit (ADR 0004) and writes
// the structured upgrade_required error when it is exceeded. limit is 1 for
// creating a new plan, 2 for acting on existing plans (a free user with one
// plan may edit/export it; only over-quota accounts are blocked).
// Returns false when the request has been rejected.
func checkFreeQuota(w http.ResponseWriter, r *http.Request, limit int, msg string) bool {
	if hasProPlan(r) {
		return true
	}
	userID := r.Context().Value(userIDKey).(string)
	token := r.Context().Value(tokenKey).(string)
	n, err := countOwnedPlans(userID, token, limit)
	if err != nil {
		writeJSON(w, errorResponse("checking plan quota: "+err.Error()))
		return false
	}
	if n >= limit {
		writeJSONStatus(w, http.StatusForbidden, upgradeRequired(msg))
		return false
	}
	return true
}

func handleListPlans(w http.ResponseWriter, r *http.Request) {
	token := r.Context().Value(tokenKey).(string)
	resp, err := supabaseREST(http.MethodGet,
		"show_plans?select=id,show_name,agility_plaza_id,created_at,updated_at&order=created_at.desc",
		token, nil, nil)
	if err != nil {
		writeJSON(w, errorResponse(err.Error()))
		return
	}
	defer resp.Body.Close()

	var plans []planMeta
	if err := json.NewDecoder(resp.Body).Decode(&plans); err != nil {
		writeJSON(w, errorResponse(err.Error()))
		return
	}
	writeJSON(w, map[string]any{"success": true, "plans": plans})
}

func handleCreatePlan(w http.ResponseWriter, r *http.Request) {
	userID := r.Context().Value(userIDKey).(string)
	token := r.Context().Value(tokenKey).(string)

	if !checkFreeQuota(w, r, 1, quotaSaveMsg) {
		return
	}

	var body struct {
		ShowName       string          `json:"showName"`
		AgilityPlazaID string          `json:"agilityPlazaId"`
		Plan           json.RawMessage `json:"plan"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeJSON(w, errorResponse("invalid JSON: "+err.Error()))
		return
	}

	row := planRow{
		UserID:         userID,
		ShowName:       body.ShowName,
		AgilityPlazaID: body.AgilityPlazaID,
		PlanData:       body.Plan,
	}
	rowBytes, err := json.Marshal(row)
	if err != nil {
		writeJSON(w, errorResponse(err.Error()))
		return
	}

	resp, err := supabaseREST(http.MethodPost, "show_plans?select=id", token,
		bytes.NewReader(rowBytes), map[string]string{"Prefer": "return=representation"})
	if err != nil {
		writeJSON(w, errorResponse(err.Error()))
		return
	}
	defer resp.Body.Close()
	log.Printf("handleCreatePlan: supabase response status=%d", resp.StatusCode)
	if resp.StatusCode != http.StatusCreated {
		errBody, _ := io.ReadAll(resp.Body)
		log.Printf("handleCreatePlan: supabase error body=%s", string(errBody))
		writeJSON(w, errorResponse("supabase error: "+string(errBody)))
		return
	}
	var created []map[string]any
	if err := json.NewDecoder(resp.Body).Decode(&created); err != nil || len(created) == 0 {
		writeJSON(w, errorResponse("failed to create plan"))
		return
	}
	writeJSON(w, map[string]any{"success": true, "id": created[0]["id"]})
}

func handleGetPlan(w http.ResponseWriter, r *http.Request) {
	token := r.Context().Value(tokenKey).(string)
	id := r.PathValue("id")

	resp, err := supabaseREST(http.MethodGet,
		"show_plans?id=eq."+id+"&select=id,show_name,agility_plaza_id,plan_data", token, nil, nil)
	if err != nil {
		writeJSON(w, errorResponse(err.Error()))
		return
	}
	defer resp.Body.Close()

	var rows []struct {
		ID             string          `json:"id"`
		ShowName       string          `json:"show_name"`
		AgilityPlazaID string          `json:"agility_plaza_id"`
		PlanData       json.RawMessage `json:"plan_data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&rows); err != nil || len(rows) == 0 {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	writeJSON(w, map[string]any{"success": true, "plan": rows[0].PlanData})
}

func handleUpdatePlan(w http.ResponseWriter, r *http.Request) {
	token := r.Context().Value(tokenKey).(string)
	id := r.PathValue("id")

	log.Printf("handleUpdatePlan: userID=%q planID=%q", r.Context().Value(userIDKey).(string), id)

	if !checkFreeQuota(w, r, 2, quotaOverLimitMsg) {
		return
	}

	var body struct {
		ShowName       string          `json:"showName"`
		AgilityPlazaID string          `json:"agilityPlazaId"`
		Plan           json.RawMessage `json:"plan"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeJSON(w, errorResponse("invalid JSON: "+err.Error()))
		return
	}

	patch := map[string]any{
		"show_name":        body.ShowName,
		"agility_plaza_id": body.AgilityPlazaID,
		"plan_data":        body.Plan,
	}
	patchBytes, err := json.Marshal(patch)
	if err != nil {
		writeJSON(w, errorResponse(err.Error()))
		return
	}

	// "Prefer: return=representation" asks Supabase's REST layer (PostgREST) to
	// answer with the rows it changed, and "select=id" keeps that answer to their
	// ids, e.g. [{"id":"3f2c9a1e-…"}]. Without it a PATCH that matches no row
	// still succeeds with an empty answer, so a save to a plan that was deleted
	// (in Saved Plans, or in another tab) would report "saved" while saving
	// nothing.
	resp, err := supabaseREST(http.MethodPatch, "show_plans?id=eq."+id+"&select=id", token,
		bytes.NewReader(patchBytes), map[string]string{"Prefer": "return=representation"})
	if err != nil {
		writeJSON(w, errorResponse(err.Error()))
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		errBody, _ := io.ReadAll(resp.Body)
		log.Printf("handleUpdatePlan: supabase error status=%d body=%s", resp.StatusCode, string(errBody))
		writeJSON(w, errorResponse("supabase error: "+string(errBody)))
		return
	}
	var updated []struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&updated); err != nil || len(updated) == 0 {
		// No row matched: the plan no longer exists, or row-level security hides
		// it from this user. The code lets the app save the plan as a new one
		// instead (persistPlan in PlanPage.tsx).
		writeJSONStatus(w, http.StatusNotFound, planNotFound())
		return
	}
	writeJSON(w, map[string]any{"success": true})
}

// planNotFound is the answer to a save aimed at a plan id that matches no row
// the user can see, e.g. one they deleted under Saved Plans while it was still
// open on the board. The `code` field, "plan_not_found", is what the app checks;
// the `error` text is only a fallback for display.
func planNotFound() map[string]any {
	return map[string]any{
		"success": false,
		"code":    "plan_not_found",
		"error":   "This plan is no longer in your account.",
	}
}

// handleExportPlan loads a saved plan by ID (RLS-scoped, so owners and share
// recipients can export) and returns it as an Agility Plaza-format XLSX file.
// Export deliberately has no stateless variant — going through the saved plan
// is what makes the free-tier quota bind (ADR 0004).
func handleExportPlan(w http.ResponseWriter, r *http.Request) {
	token := r.Context().Value(tokenKey).(string)
	id := r.PathValue("id")

	if !checkFreeQuota(w, r, 2, quotaOverLimitMsg) {
		return
	}

	resp, err := supabaseREST(http.MethodGet,
		"show_plans?id=eq."+id+"&select=plan_data", token, nil, nil)
	if err != nil {
		writeJSON(w, errorResponse(err.Error()))
		return
	}
	defer resp.Body.Close()

	var rows []struct {
		PlanData json.RawMessage `json:"plan_data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&rows); err != nil || len(rows) == 0 {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}

	var plan schedule.ShowPlan
	if err := json.Unmarshal(rows[0].PlanData, &plan); err != nil {
		writeJSON(w, errorResponse("decoding saved plan: "+err.Error()))
		return
	}

	xlsxData, err := schedule.ExportXLSX(&plan)
	if err != nil {
		writeJSON(w, errorResponse("exporting XLSX: "+err.Error()))
		return
	}

	log.Printf("export: planID=%q identifier=%q days=%d", id, plan.Identifier, len(plan.DayPlans))

	w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	w.Header().Set("Content-Disposition", `attachment; filename="ring-plan.xlsx"`)
	w.Write(xlsxData)
}

func handleDeletePlan(w http.ResponseWriter, r *http.Request) {
	token := r.Context().Value(tokenKey).(string)
	id := r.PathValue("id")

	resp, err := supabaseREST(http.MethodDelete, "show_plans?id=eq."+id, token, nil, nil)
	if err != nil {
		writeJSON(w, errorResponse(err.Error()))
		return
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusNoContent && resp.StatusCode != http.StatusOK {
		writeJSON(w, errorResponse("delete failed"))
		return
	}
	writeJSON(w, map[string]any{"success": true})
}
