package main

import (
	"embed"
	"encoding/json"
	"io"
	"io/fs"
	"log"
	"net/http"
	"os"
	"strings"

	"github.com/projects/agility-ring-planner/schedule"
)

//go:embed frontend/dist
var appDist embed.FS

//go:embed landing
var landingDist embed.FS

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

func writeJSONStatus(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Printf("writeJSONStatus: %v", err)
	}
}

func errorResponse(msg string) map[string]any {
	return map[string]any{"success": false, "error": msg}
}

func upgradeRequired(msg string) map[string]any {
	return map[string]any{"success": false, "code": "upgrade_required", "error": msg}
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

// spaHandler serves a React SPA from an embedded FS.
// Requests for files that exist (JS/CSS assets) are served directly.
// Everything else falls back to index.html so the client-side router handles the path.
func spaHandler(fsys fs.FS) http.Handler {
	fileServer := http.FileServer(http.FS(fsys))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(r.URL.Path, "/")
		if name == "" {
			name = "index.html"
		}
		if _, err := fs.Stat(fsys, name); err != nil {
			r.URL.Path = "/"
		}
		fileServer.ServeHTTP(w, r)
	})
}

func main() {
	if err := initAuth(); err != nil {
		log.Fatalf("auth init: %v", err)
	}

	mux := http.NewServeMux()

	// API endpoints — import is fully public (no user data stored)
	mux.HandleFunc("/api/import", handleImport)
	// export requires a real (non-anonymous) account
	mux.Handle("POST /api/export", requireAuth(blockAnonymous("create an account to export your show plan")(http.HandlerFunc(handleExport))))

	// Plan persistence (auth-protected, proxies to Supabase PostgREST)
	mux.Handle("GET /api/plans", requireAuth(http.HandlerFunc(handleListPlans)))
	mux.Handle("POST /api/plans", requireAuth(blockAnonymous("create an account to create a plan")(http.HandlerFunc(handleCreatePlan))))
	mux.Handle("GET /api/plans/{id}", requireAuth(http.HandlerFunc(handleGetPlan)))
	mux.Handle("PATCH /api/plans/{id}", requireAuth(http.HandlerFunc(handleUpdatePlan)))
	mux.Handle("DELETE /api/plans/{id}", requireAuth(http.HandlerFunc(handleDeletePlan)))

	// React SPA at /app and /app/...
	// Vite builds with base="/app/" so all asset references are /app/assets/...
	// Client-side routes (/app, /app/plan) fall back to index.html.
	app, err := fs.Sub(appDist, "frontend/dist")
	if err != nil {
		log.Fatalf("embedding app: %v", err)
	}
	appH := spaHandler(app)
	mux.HandleFunc("/app", func(w http.ResponseWriter, r *http.Request) {
		r.URL.Path = "/"
		appH.ServeHTTP(w, r)
	})
	mux.HandleFunc("/app/", func(w http.ResponseWriter, r *http.Request) {
		r.URL.Path = strings.TrimPrefix(r.URL.Path, "/app")
		if r.URL.Path == "" {
			r.URL.Path = "/"
		}
		appH.ServeHTTP(w, r)
	})

	// Landing / marketing site at /
	landing, err := fs.Sub(landingDist, "landing")
	if err != nil {
		log.Fatalf("embedding landing: %v", err)
	}
	mux.Handle("/", http.FileServer(http.FS(landing)))

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	log.Printf("Ring Planner running → http://localhost:%s", port)
	log.Fatal(http.ListenAndServe(":"+port, mux))
}
