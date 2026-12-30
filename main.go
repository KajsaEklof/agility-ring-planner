package main

import (
	"embed"
	"encoding/json"
	"errors"
	"fmt"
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
//
// Beside the plan, "droppedWalks" lists the shared course walks marked in the file
// that could not be kept (schedule.DroppedWalk), for the app to tell the organiser
// about. It is null when there are none.
func handleImport(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	// The messages below are read by organisers, not developers, so they say
	// what went wrong and what to do in plain words. The technical detail goes
	// to the server log (log.Printf) for debugging instead.
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		log.Printf("import: parsing form: %v", err)
		writeJSON(w, errorResponse(importRetryMessage))
		return
	}

	file, _, err := r.FormFile("file")
	if err != nil {
		log.Printf("import: missing 'file' field: %v", err)
		writeJSON(w, errorResponse(importRetryMessage))
		return
	}
	defer file.Close()

	data, err := io.ReadAll(file)
	if err != nil {
		log.Printf("import: reading file: %v", err)
		writeJSON(w, errorResponse(importRetryMessage))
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
		log.Printf("import: parsing XLSX: %v", err)
		writeJSON(w, errorResponse(importErrorMessage(err)))
		return
	}

	if name := r.FormValue("showName"); name != "" {
		plan.ShowName = name
	}

	log.Printf("import: identifier=%q showName=%q lunchBreakMins=%d days=%d",
		plan.Identifier, plan.ShowName, timing.LunchBreakMins, len(plan.DayPlans))
	logUsage("schedule imported", "days=%d", len(plan.DayPlans))
	writeJSON(w, map[string]any{"success": true, "plan": plan, "droppedWalks": plan.DroppedWalks})
}

// usageMarker is the fixed text that starts every usage log line. It is
// written in capitals with a star so it stands out when scrolling through
// `fly logs`, and it never changes, so `fly logs | grep "★ USAGE"` finds
// every usage event and nothing else.
const usageMarker = "★★★ USAGE ★★★"

// logUsage writes one line to the server log recording that someone used the
// app, so the Fly.io logs show whether real people are using it.
//
// Inputs:
//   - event: a short plain description of what happened, e.g. "schedule imported".
//   - format and args: optional extra detail in the same style as fmt.Printf,
//     e.g. format "days=%d" with args 3. "args ...any" is Go's variadic syntax:
//     the caller can pass zero or more values of any type, and inside the
//     function they arrive as a slice ([]any).
//
// Output: none returned; it prints a line such as
// "2026/12/01 10:00:00 ★★★ USAGE ★★★ schedule imported | days=3".
//
// Keep the detail to counts and IDs, never names or file contents, because
// Fly.io stores these logs.
func logUsage(event, format string, args ...any) {
	// args... spreads the slice back out into separate arguments, which is
	// what fmt.Sprintf expects.
	log.Printf("%s %s | %s", usageMarker, event, fmt.Sprintf(format, args...))
}

// importRetryMessage is shown when the upload itself failed on the way in
// (the form or file could not be read), which is usually a dropped connection
// rather than anything wrong with the file.
const importRetryMessage = "The file didn't arrive in one piece. Please choose it again and press Generate plan."

// importErrorMessage turns a ParseXLSX error into a sentence an organiser can
// act on. err is the error ParseXLSX returned; errors.Is looks through the
// wrapping for the sentinel values that say what kind of failure it was. For
// example, uploading notes.md gives ErrNotXLSX and the first message.
func importErrorMessage(err error) string {
	switch {
	case errors.Is(err, schedule.ErrNotXLSX):
		return "That file isn't an Excel spreadsheet (.xlsx). " +
			"Download the ring plan from Agility Plaza and choose the .xlsx file it gives you."
	case errors.Is(err, schedule.ErrNotRingPlan):
		return "That spreadsheet isn't an Agility Plaza ring plan: it has no Unassigned column. " +
			"Download the ring plan with entries from Agility Plaza and choose that file."
	default:
		return "Something in this ring plan couldn't be read. " +
			"Download a fresh copy from Agility Plaza and try again, or email me the file and I'll take a look."
	}
}

// writeJSON encodes v as the JSON response body, e.g. {"success": true}.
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

	// Auto-ordering. Stateless (see optimise.go) and gated inside the handler
	// rather than by middleware, because free users get the headline number
	// while only Pro sees the orderings.
	mux.Handle("POST /api/optimise", requireAuth(http.HandlerFunc(handleOptimise)))

	// Plan persistence (auth-protected, proxies to Supabase PostgREST)
	mux.Handle("GET /api/plans", requireAuth(http.HandlerFunc(handleListPlans)))
	mux.Handle("POST /api/plans", requireAuth(blockAnonymous("create an account to create a plan")(http.HandlerFunc(handleCreatePlan))))
	mux.Handle("GET /api/plans/{id}", requireAuth(http.HandlerFunc(handleGetPlan)))
	mux.Handle("PATCH /api/plans/{id}", requireAuth(http.HandlerFunc(handleUpdatePlan)))
	mux.Handle("DELETE /api/plans/{id}", requireAuth(http.HandlerFunc(handleDeletePlan)))
	// Export goes through the saved plan (no stateless variant) so the
	// free-tier quota binds; requires a real (non-anonymous) account.
	mux.Handle("POST /api/plans/{id}/export", requireAuth(blockAnonymous("create an account to export your show plan")(http.HandlerFunc(handleExportPlan))))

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
