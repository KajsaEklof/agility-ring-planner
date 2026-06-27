package main

import (
	"embed"
	"encoding/json"
	"io"
	"io/fs"
	"log"
	"net/http"
	"os"

	"github.com/projects/agility-ring-planner/schedule"
)

//go:embed frontend/dist
var frontendDist embed.FS

// handleImport accepts a multipart form upload of an Agility Plaza XLSX file
// and returns a ShowPlan as JSON with computed timing and clash detection.
func handleImport(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	if err := r.ParseMultipartForm(32 << 20); err != nil {
		writeJSON(w, errorResponse("parsing form: "+err.Error()))
		return
	}

	file, _, err := r.FormFile("file")
	if err != nil {
		writeJSON(w, errorResponse("missing 'file' field: "+err.Error()))
		return
	}
	defer file.Close()

	data, err := io.ReadAll(file)
	if err != nil {
		writeJSON(w, errorResponse("reading file: "+err.Error()))
		return
	}

	timing := schedule.TimingConfig{
		SecsPerDogAgility: formInt(r, "secsPerDogAgility"),
		SecsPerDogOther:   formInt(r, "secsPerDogOther"),
		WalkMins:          formInt(r, "walkMins"),
		ChangeMins:        formInt(r, "changeMins"),
		LunchBreakMins:    formInt(r, "lunchBreakMins"),
	}

	plan, err := schedule.ParseXLSX(data, timing)
	if err != nil {
		writeJSON(w, errorResponse("parsing XLSX: "+err.Error()))
		return
	}

	if name := r.FormValue("showName"); name != "" {
		plan.ShowName = name
	}

	log.Printf("import: identifier=%q showName=%q lunchBreakMins=%d days=%d",
		plan.Identifier, plan.ShowName, timing.LunchBreakMins, len(plan.DayPlans))
	writeJSON(w, map[string]any{"success": true, "plan": plan})
}

// handleExport accepts a ShowPlan JSON body and returns an Agility Plaza-format XLSX file.
func handleExport(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var plan schedule.ShowPlan
	if err := json.NewDecoder(r.Body).Decode(&plan); err != nil {
		writeJSON(w, errorResponse("invalid JSON: "+err.Error()))
		return
	}

	xlsxData, err := schedule.ExportXLSX(&plan)
	if err != nil {
		writeJSON(w, errorResponse("exporting XLSX: "+err.Error()))
		return
	}

	log.Printf("export: identifier=%q days=%d", plan.Identifier, len(plan.DayPlans))

	w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	w.Header().Set("Content-Disposition", `attachment; filename="ring-plan.xlsx"`)
	w.Write(xlsxData)
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Printf("writeJSON: %v", err)
	}
}

func errorResponse(msg string) map[string]any {
	return map[string]any{"success": false, "error": msg}
}

func formInt(r *http.Request, key string) int {
	v := r.FormValue(key)
	if v == "" {
		return 0
	}
	n := 0
	for _, c := range v {
		if c < '0' || c > '9' {
			return 0
		}
		n = n*10 + int(c-'0')
	}
	return n
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/import", handleImport)
	mux.HandleFunc("/api/export", handleExport)

	// In development the Vite dev server proxies /api to this process.
	// In production the built React app is embedded and served here.
	dist, err := fs.Sub(frontendDist, "frontend/dist")
	if err != nil {
		log.Fatalf("embedding frontend: %v", err)
	}
	mux.Handle("/", http.FileServer(http.FS(dist)))

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	log.Printf("Ring Planner running → http://localhost:%s", port)
	log.Fatal(http.ListenAndServe(":"+port, mux))
}
