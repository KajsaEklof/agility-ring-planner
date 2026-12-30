package main

import (
	"bytes"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/xuri/excelize/v2"
)

// TestImportReportsDroppedWalks checks what the browser receives when a file asks
// for a shared walk that is over the entries limit: the plan, without the walk,
// and beside it the walk that was dropped. The app shows that to the organiser.
func TestImportReportsDroppedWalks(t *testing.T) {
	// A small ring plan: two classes marked * with 46 entries between them.
	f := excelize.NewFile()
	defer f.Close() // runs when the test returns
	const day = "Saturday, 23 August 2025"
	if err := f.SetSheetName("Sheet1", day); err != nil {
		t.Fatal(err)
	}
	for cell, value := range map[string]any{
		"B3": "Unassigned", "D3": "Ring: 1", "D5": "Start: 08:30",
		"D9": "2000000004: 4 Sml Agility C1-2*", "E9": 20,
		"D10": "2000000030: 30 Int Agility C1-2*", "E10": 26,
	} {
		if err := f.SetCellValue(day, cell, value); err != nil {
			t.Fatal(err)
		}
	}
	file, err := f.WriteToBuffer()
	if err != nil {
		t.Fatal(err)
	}

	// A "multipart form" is how a browser sends a file: the body holds one part
	// per form field. httptest.NewRecorder stands in for the browser and keeps
	// whatever the handler answers.
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	part, err := form.CreateFormFile("file", "plan.xlsx")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := part.Write(file.Bytes()); err != nil {
		t.Fatal(err)
	}
	if err := form.Close(); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodPost, "/api/import", &body)
	req.Header.Set("Content-Type", form.FormDataContentType())
	rec := httptest.NewRecorder()
	handleImport(rec, req)

	// Only the fields this test looks at; encoding/json ignores the others.
	var got struct {
		Success      bool
		DroppedWalks []struct {
			Date    string
			Ring    string
			Classes []struct {
				Number int
				Grades []int
			}
		}
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("%v in %s", err, rec.Body)
	}
	if !got.Success || len(got.DroppedWalks) != 1 {
		t.Fatalf("want success and one dropped walk, got %s", rec.Body)
	}
	walk := got.DroppedWalks[0]
	if walk.Date != day || walk.Ring != "Ring: 1" || len(walk.Classes) != 2 || walk.Classes[1].Number != 30 {
		t.Errorf("unexpected dropped walk: %+v", walk)
	}
	if len(walk.Classes) == 2 && len(walk.Classes[0].Grades) != 2 {
		t.Errorf("the marked class lost its grades: %+v", walk.Classes[0])
	}
	if bytes.Contains(rec.Body.Bytes(), []byte(`"walksWithPrevious"`)) {
		t.Error("the walk is over the limit, so the plan should not share it")
	}
}
