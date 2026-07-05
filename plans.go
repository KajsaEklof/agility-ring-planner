package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"strings"
	"log"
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

	resp, err := supabaseREST(http.MethodPatch, "show_plans?id=eq."+id, token, bytes.NewReader(patchBytes), nil)
	if err != nil {
		writeJSON(w, errorResponse(err.Error()))
		return
	}
	resp.Body.Close()
	writeJSON(w, map[string]any{"success": true})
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
