# R-FILES — Pass 5 Engineering Audit Report & Seven Feature Proposals

**Project:** R-FILES (`r-files` `0.1.0-beta.1`)  
**Environment:** Offline Linux sandbox (Node `v18.20.4`, npm `9.2.0`, Python 3; no `node_modules`, no outbound internet, no `tsc`/`vite`/`tsx`/Playwright/Chromium).

## Verification Disclaimer

All changes were verified statically across 83 files. Runtime compilation (`npx tsc --noEmit`), Vite bundling (`npm run build`), unit/E2E test execution, benchmarks, and live browser screenshots **could not be executed** offline without `node_modules` and Chromium.

---

## Pass 5 Critical Root-Cause Findings & Fixes

### 1. Disappearing Navigation Drawer + Stuck Backdrop (Critical — **Fixed**)
- **Symptom:** Tapping the hamburger button slid the drawer open briefly, then the drawer vanished while the dark backdrop stayed stuck until tapping elsewhere.
- **Verified Root Cause:** In `src/styles/components.css`, the mobile media query `@media (max-width: 767px)` sets:
  ```css
  .sidebar { transform: translateX(-100%); }
  .sidebar.open { transform: translateX(0); }
  ```
  In `Sidebar.tsx`, the drawer rendered with `className="sidebar drawer-spatial"` **without the `.open` class**. The `drawerExpand` keyframe temporarily animated `transform` from `translateX(-18px)` to `translateX(0)` for 220ms, making it appear to open, then reverted immediately to `transform: translateX(-100%)` when the animation ended — hiding the drawer off-screen while `.sidebar-backdrop` stayed mounted!
- **Fix:**
  - Added `.open` class to `<aside className="sidebar open drawer-spatial">`.
  - Added explicit resting rules for `.sidebar.open, .sidebar.open.drawer-spatial` (`transform: translateX(0) !important; visibility: visible !important; opacity: 1 !important; pointer-events: auto !important;`).
  - Backdrop & drawer remain strictly coupled to `sidebarOpen` with `Escape` key dismissal and outside-click close.

### 2. Spatial Animations Upgrade (High — **Fixed**)
- Added `src/ui/components/SpatialTransitionLayer.tsx` using the **Web Animations API** (GPU-composited FLIP surface expansion/contraction from the exact tapped element's `DOMRect` to the target panel/viewport rect).
- Respects `prefers-reduced-motion: reduce`, handles interrupted/cancelled animations via `anim.cancel()` + `onfinish`/`oncancel` cleanup, and never blocks clicks (`pointer-events: none`).

### 3. Redesigned Home Screen (`1000121988.png`) & Horizontal Recent Strip (High — **Fixed**)
- Added 4 top compact category boxes (`Downloads`, `Videos`, `Images`, `Documents`) with **real live counts** computed from IndexedDB.
- Central `Internal Storage` card with real usage/quota bar and chevron opening the actual folder browser root (`'files'`).
- Clickable `Recent Items` heading + `See all →` pill opening the dedicated `'recent'` session.
- **Horizontally scrolling preview card strip** (`.home-recent-scroll`) with peeking next card and scroll-snap; global horizontal swipe handler in `App.tsx` now explicitly ignores gestures inside `.home-recent-scroll` so scrolling cards never triggers session switches!

### 4. Reusable File Preview System (High — **Fixed**)
- Added `src/core/fs/previews.ts` (LRU cache capped at 80 entries, automatic `URL.revokeObjectURL()` on eviction, bounded 480-byte slice reads for text previews, single-frame offscreen `<canvas>` video thumbnails without autoplay, size caps for images/videos).
- Added `src/ui/components/FilePreview.tsx` shared across Home cards (and ready for `FileCard` and `Inspector`).
- **Honest PDF Limitation:** Full PDF first-page rasterization is not implemented without adding a heavy external library (e.g., `pdfjs-dist`). PDF files display a clean, restrained typed PDF card fallback.

---

## Part 8 — Ten New Feature Proposals (For Review — NOT Implemented)

These ten proposals are grounded directly in R-FILES' actual architecture (Dexie `rfiles` + `rfiles-vault`, `fflate`, Web Crypto, `TaskManager`, `diagnostics.ts`, `batchRename.ts`, `archive/engine.ts`, and local-first browser storage). **None have been implemented yet.**

### 1. Storage Snapshot & Integrity Auto-Check
- **Concept:** Periodically (or on demand from Settings/Tools) run the existing read-only `runDatabaseDiagnostics()` engine and show a concise health badge with safe, one-click previewed repairs for orphaned blobs or duplicate normalized sibling names.
- **User value:** Prevents silent IndexedDB drift after interrupted tabs, crashes, or browser quota errors without risking user data.
- **How it would work:** Store lightweight snapshot metadata (last check timestamp, issue counts) in `localStorage`. On explicit user confirmation, invoke safe repair routines (e.g., move orphaned blobs to Trash or prune dangling refs with Undo log entries).
- **Architecture impact:** `src/core/fs/diagnostics.ts`, `src/ui/views/SettingsView.tsx`, `src/ui/views/ToolsView.tsx`.
- **Difficulty:** Low–Medium.
- **Performance impact:** Negligible (single `Promise.all` table scan on demand; no background polling loop).
- **Risks:** Repair actions must never delete blobs referenced by active/trashed nodes or vault items.
- **Why it deserves implementation:** R-FILES already has `diagnostics.ts`; exposing it cleanly turns an invisible engineering tool into trustworthy user-facing reliability.

### 2. Saved Workspace Rules (Local Smart Folders)
- **Concept:** Let users save dynamic filter rules (e.g., `type:pdf modified:30d size:>1mb`) as pinned Smart Folders in `Home` / `Sidebar` / `Collections`.
- **User value:** Eliminates repetitive searching and manual sorting across large libraries without duplicating files.
- **How it would work:** Reuse the existing `parseQuery()` engine and `savedSearches` table in Dexie, adding optional pin-to-Home and icon metadata.
- **Architecture impact:** `src/core/store/db.ts` (additive optional field), `src/core/search/query.ts`, `src/ui/views/CollectionsView.tsx`, `src/ui/views/HomeView.tsx`.
- **Difficulty:** Low.
- **Performance impact:** Minimal; queries run against the active in-memory snapshot when opened.
- **Risks:** Keep Home pinned count capped (e.g., max 2–3) so Home stays calm and uncluttered.
- **Why it deserves implementation:** Directly builds on R-FILES' existing query parser (`type:`, `size:`, `modified:`, fuzzy `~`).

### 3. Content-Addressed Deduplication & Copy-on-Write Blobs
- **Concept:** Store imported file blobs by SHA-256 content hash so importing or copying identical files shares a single IndexedDB blob with reference counting.
- **User value:** Dramatically reduces browser IndexedDB quota usage on mobile devices where storage limits are tight.
- **How it would work:** On import/copy, compute SHA-256 hash (`src/core/fs/integrity.ts`), check if a matching blob already exists, and store a ref-count. Delete blobs only when ref-count reaches zero.
- **Architecture impact:** `src/core/store/db.ts` (migration v5), `src/core/fs/adapter.ts`, `src/core/fs/operations.ts`, `src/core/fs/diagnostics.ts`.
- **Difficulty:** High.
- **Performance impact:** Slightly slower initial import due to hashing; major storage savings and near-instant copies thereafter.
- **Risks:** Ref-count bugs could cause premature blob deletion — requires strict transaction locking and migration rollback tests.
- **Why it deserves implementation:** Solves the #1 structural constraint of browser-based file managers: limited per-origin storage quota.

### 4. Read-Only Folder Sync Manifest Export/Import
- **Concept:** Export/import a portable JSON manifest describing a folder tree, file sizes, timestamps, and SHA-256 checksums for verification against external backups or another device.
- **User value:** Lets users verify backup completeness after downloading a ZIP or migrating browsers without needing cloud sync.
- **How it would work:** Generate a deterministic `.rfiles-manifest.json` from any folder subtree; comparing against an imported manifest reports added, missing, resized, or hash-mismatched files.
- **Architecture impact:** New `src/core/fs/manifest.ts`, entry point in `src/ui/views/CompareView.tsx` or `ToolsView.tsx`.
- **Difficulty:** Medium.
- **Performance impact:** Low (metadata + existing cached hashes; opt-in full hash computation via `TaskManager`).
- **Risks:** Must clarify that manifests store metadata/hashes only, not file contents.
- **Why it deserves implementation:** Fits the local-first, privacy-respecting philosophy and complements `CompareView`.

### 5. Local Text / Markdown Quick Editor with Safe Save
- **Concept:** Allow lightweight inline viewing and editing of plain-text/code/Markdown files (`.txt`, `.md`, `.json`, `.csv`, `.log`) directly inside R-FILES without leaving the browser.
- **User value:** Eliminates download → edit → re-import friction for notes, configs, and drafts.
- **How it would work:** Reuse the existing `Inspector` / modal surface, read UTF-8 content up to a safe size limit (e.g., 2 MB), track dirty state with the same unsaved-changes guard pattern used in `SettingsView`, and save back as a new blob with Undo support.
- **Architecture impact:** New `src/ui/components/TextEditorModal.tsx`, wired from `Inspector.tsx` and `SelectionToolbar.tsx`.
- **Difficulty:** Medium.
- **Performance impact:** Low (strictly capped to small text files; no heavy editor library required).
- **Risks:** Binary files misnamed as `.txt` must be detected via null-byte check and opened read-only to avoid corruption.
- **Why it deserves implementation:** Makes R-FILES genuinely productive for everyday notes and developer files offline.

### 6. Vault Timed Share Capsule (Encrypted One-File Export)
- **Concept:** Export selected files (or Safe Folder items) as a single password-protected, self-contained encrypted `.rfilebox` bundle using the existing Web Crypto AES-256-GCM + PBKDF2-SHA-256 helpers.
- **User value:** Safe offline transfer of sensitive files over email, USB, or messaging without trusting third-party cloud encryption.
- **How it would work:** Reuse `src/core/vault/crypto.ts` (`deriveWrappingKey`, `buildVaultAad`, `encryptBytes`) and `fflate` ZIP packing. Import validates size/record/iteration bounds before decrypting into a target folder.
- **Architecture impact:** `src/core/vault/crypto.ts`, new `src/core/vault/capsule.ts`, UI action in `ToolsView.tsx` / `LabView.tsx`.
- **Difficulty:** Medium.
- **Performance impact:** Runs asynchronously with `TaskManager` progress reporting; bounded size limits prevent mobile OOM.
- **Risks:** Forgotten passphrase means permanent unrecoverability (must state clearly in UI).
- **Why it deserves implementation:** Leverages R-FILES' already-hardened Web Crypto stack with zero new dependencies.

### 7. Adaptive Performance Mode for Low-Memory Android Devices
- **Concept:** Add an opt-in (or auto-suggested) "Lite Mode" in Settings that caps preview cache size, skips automatic video-frame canvas decoding, disables spatial FLIP animations, and reduces batch hash concurrency.
- **User value:** Keeps R-FILES smooth and crash-free on older/budget Android phones and Termux/WebView environments.
- **How it would work:** Persist a `performanceMode: 'standard' | 'lite'` preference in `state.ts`, checked by `previews.ts`, `SpatialTransitionLayer.tsx`, and `duplicates.ts`.
- **Architecture impact:** `src/types/index.ts`, `src/core/store/state.ts`, `src/core/fs/previews.ts`, `src/ui/components/SpatialTransitionLayer.tsx`, `src/ui/views/SettingsView.tsx`.
- **Difficulty:** Low.
- **Performance impact:** Substantial reduction in peak RAM and main-thread jank on low-end devices.
- **Risks:** Minimal; purely additive configuration.
- **Why it deserves implementation:** Aligns directly with the product's mobile-first, Android-friendly reliability goal.

### 8. Archive Workspace Mode (Virtual Browse & Single-File Extract)
- **Concept:** Let users open a `.zip` file like a read-only folder inside `BrowserView`, navigate its internal directories, preview small entries, and extract only the specific file(s) they need without unpacking the whole archive.
- **User value:** Saves substantial IndexedDB quota and CPU time on mobile when a user only needs one document or photo from a large ZIP.
- **How it would work:** Reuse `inspectZip()` and selective `extractZipEntries()` in `src/core/archive/engine.ts` behind a virtual `archiveId` route state in `BrowserView`. Extracted single files write straight to a chosen destination folder using existing `ConflictDialog` rules.
- **Architecture impact:** `src/core/archive/engine.ts`, `src/ui/views/BrowserView.tsx`, `src/ui/components/ArchiveInspectModal.tsx`.
- **Difficulty:** Medium.
- **Performance impact:** Major savings for large archives (avoids decompressing unneeded entries and reduces IndexedDB write churn).
- **Risks:** Must keep `ARCHIVE_LIMITS` decompression-ratio and path-traversal checks enforced on every single-entry read.
- **Why it deserves implementation:** R-FILES already has a safe streaming ZIP engine; exposing it as a browsable workspace removes the extract-everything bottleneck.

### 9. Persistent Operation Journal & Crash-Recovery Banner
- **Concept:** Record pending multi-step filesystem operations (bulk move/copy, folder replacement, archive extract, batch rename) in IndexedDB before execution. If the browser tab crashes, refreshes, or is killed by Android mid-task, startup detects the incomplete entry and offers a calm one-tap recovery option.
- **User value:** Eliminates silent half-completed moves, orphaned temp nodes, or stuck task rows after interrupted mobile sessions.
- **How it would work:** Extend `TaskManager` (`src/core/tasks/manager.ts`) and `src/core/store/db.ts` with an operation-journal status (`pending` → `committed` / `needs-recovery`). On startup in `App.tsx`, show a compact recovery banner if any `needs-recovery` entries exist, reusing `RecoveryError` metadata.
- **Architecture impact:** `src/core/tasks/manager.ts`, `src/core/tasks/types.ts`, `src/core/store/db.ts`, `src/core/fs/operations.ts`, `src/App.tsx`.
- **Difficulty:** Medium–High.
- **Performance impact:** Low (1 tiny metadata write before/after a multi-step batch operation, not per file).
- **Risks:** Recovery logic must be strictly idempotent so retrying a recovery never duplicates or deletes committed items.
- **Why it deserves implementation:** Mobile browsers aggressively evict background tabs; pairing R-FILES' `RecoveryError` model with startup detection makes data integrity tangible.

### 10. Reusable Batch Rename Presets & Collision-Safe Diff Preview
- **Concept:** Upgrade `BatchRenameDialog` so users can save favorite rename templates (e.g., `YYYY-MM-DD_###_name`, prefix/suffix cleanup, regex rules), inspect a side-by-side before/after diff highlighting normalized sibling collisions, and re-run saved recipes with one tap.
- **User value:** Cuts repetitive manual renaming for downloads, screenshots, invoices, and code assets while guaranteeing zero accidental name clashes.
- **How it would work:** Build on `src/core/fs/batchRename.ts` and `normalizeNameKey()` (`src/core/fs/operations-base.ts`). Persist preset templates in `localStorage` or a lightweight Dexie store, keeping existing atomic two-phase rename + Undo support.
- **Architecture impact:** `src/core/fs/batchRename.ts`, `src/ui/components/BatchRenameDialog.tsx`.
- **Difficulty:** Low–Medium.
- **Performance impact:** Negligible (pure string transforms and O(n) collision checks).
- **Risks:** Regex presets must be bounded/caught cleanly against invalid syntax or catastrophic backtracking.
- **Why it deserves implementation:** R-FILES already ships atomic two-phase batch rename; adding saved presets and explicit collision previews makes an existing power feature effortless to use.
