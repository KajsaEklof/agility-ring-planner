# ADR 0002 — Scheduling optimizer not exposed in v2

## Status
Accepted

## Context

The v1 app's core feature was a scheduling optimizer: given a flat list of classes, it used local search with randomised restarts to assign classes to rings, minimising clashes, course changes, and entry imbalance. User research revealed that show managers receive a pre-assigned ring plan from Agility Plaza and do not need the app to generate one from scratch — they need to validate, adjust, and export what they already have.

## Decision

The optimizer (`schedule/scheduler.go`) is retained in the codebase but not wired to any HTTP endpoint in v2. The `/api/schedule` handler is removed. The app's job is to parse, display, validate (clash detection), and export — not to generate a plan.

## Consequences

**Gains:**
- Dramatically simpler v2 scope: no need to maintain cost weights, local search tuning, or ring-count heuristics
- The UI can focus on editing and clash feedback rather than configuration of the optimizer
- Faster iteration: the parser + round-trip export delivers value without the optimizer being involved

**Trade-offs:**
- Show managers who do not use Agility Plaza (or who have an unassigned class list) lose the auto-placement capability
- The optimizer code will rot if left untouched for a long time — it should either be revived as a feature or deleted within ~6 months
- Re-exposing the optimizer later will require new UI surface area (configuration panel, ring count controls)
