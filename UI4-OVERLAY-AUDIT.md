# UI 4.0 — overlay audit (r0334)

Static code review of r0332; scope: UI4 only.

## Findings and remediation
- Five successive fragment CSS sections overlapped. Replaced with one shared overlay section.
- Full-page and transient surfaces reused sheet geometry. Explicit page/modal categories.
- Negative scroll margins and pseudo-spacers put titles/controls behind navigation; removed overlap for profile, booking and hours.
- Global bottom scroll edge could cover form footers; disabled for active UI4 overlays.
- Overlay close paths could clear background inert/overflow while another overlay was open. Managed presentation stack reasserts locking and restores lower screen focus; native dialog snapshots remain authoritative.
- Static z-index and Escape priority could disagree with actual opening order. UI4 stack orders active surfaces and informs history snapshot; Escape targets top overlay.
- Settings used CSS order that differed from keyboard DOM order. Reordered original nodes reversibly, no duplicate controls.
- Form footers inherited sticky surfaces and keyboard offsets. Page actions scroll normally; booking retains its own footer. Modal viewport uses VisualViewport when keyboard is present.
- Page animation kept final transforms via fill-mode both. Shared enter uses backwards, exit forwards; legacy immediate-close routes remain immediate.

## Regression checklist (manual; not claimed executed)
1. iPhone standalone: dark/light, open/close every fragment, large title scrolls and back stays visible.
2. Open/close settings and switch to previous UI; verify original order and layout.
3. Edit request, service, notice and calendar event; keyboard, validation, discard confirmation and successful save.
4. Profile subpages, booking dirty state, native confirmation, hardware/back history and Escape.
5. Control Center -> PIN/Master/auth preview; verify topmost surface and focus return.
6. Export clean mode and tap to restore; copy, theme, print PDF.
7. Desktop resize and landscape; no clipped controls, save footers reachable.
8. Reduced motion; native dialog, update and splash unaffected.

Static validation: app.js, foundation.js and sw.js syntax; critical HTML IDs; prior fragment block removal. Real browser and iOS visual regression not executed.

Cascade verification: explicitly prioritized managed z-index and keyboard viewport geometry over legacy ID selectors; profile heading and modal surface rules now have sufficient specificity; entering animations excluded during exit. UI4 profile exposes dialog semantics only while UI4 is enabled.
