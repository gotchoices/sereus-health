# Components Plan

List reusable UI components for this target.

## Components

| Component Name | Spec File | Used By | Status |
|----------------|----------|---------|--------|
| Assistant | assistant.md | AI assistant (screen); later overlay | draft |
| DocumentRow | — | EditEntry (documents section); any later document list | draft |


## DocumentRow

One attached document in a list: name, size, and the keep mark defined in `global/general.md` ·
Documents. Tapping opens it; a remove affordance sits at the trailing edge. It is the only place the
keep mark is rendered, so the two states stay worded the same everywhere a document appears.
