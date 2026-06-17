# ADR 0001 — XLSX round-trip as the sole import/export format

## Status
Accepted

## Context

Show managers receive a ring plan XLSX file from Agility Plaza (the industry-standard show management system). They need to view it, adjust it, and hand it back — either to Agility Plaza or to their printing workflow. The v1 app accepted a flat CSV of classes and produced a PDF; neither format matched what show managers actually work with.

## Decision

The app accepts an Agility Plaza XLSX file as its only input and produces an XLSX file in the same format as its only output. PDF export is removed. CSV import is removed.

## Consequences

**Gains:**
- Zero friction for the show manager — the file they already have goes straight in and comes straight back out
- No translation layer between the app's output and Agility Plaza's expected format
- The Overview tab (Agility Plaza's show identifier) is preserved, keeping the file compatible with Agility Plaza workflows

**Trade-offs:**
- The app is coupled to Agility Plaza's specific XLSX layout; if Agility Plaza changes its column structure the parser will need updating
- Requires `excelize` (Go XLSX library) as a dependency; pure-CSV parsing is gone
- Show managers who don't use Agility Plaza cannot use the app without manually constructing a conforming XLSX
