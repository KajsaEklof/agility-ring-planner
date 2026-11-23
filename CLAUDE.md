# CLAUDE.md

## Rules for agents

1. Never commit to `main`. If you are on `main`, create and switch to a new branch before committing, and commit there. Never push to `main` either; changes reach it through a pull request that I merge.
2. In comments and markdown docs, do not refer to historic changes (only the current state and reasons) and do not refer to github isues, only refer to design decisions in our ADRs or readme files.
3. Add comments so that we can learn from any code you write. Do not leave any structs, functions, interfaces or methods without comments. Explain how inputs, outputs and workings function. Assume I am new to Go and this architecture. Explain every unfamiliar type, language construct, acronym and infrastructure concept in comments, including why it exists and one concrete value it might contain. If you are unsure about something, ask me to clarify.

## Agent skills

### Issue tracker

Issues live in GitHub Issues on `KajsaEklof/agility-ring-planner`, managed through the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Uses the five default triage labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

