# R-Files Beta Handoff — 0.1.0-beta.1

**Version:** 0.1.0-beta.1
**Build date:** 2026-12-19
**Git tag:** `v0.1.0-beta.1` (commit: run `git rev-parse HEAD`)
**Lockfile:** `package-lock.json` committed (dependencies pinned)

---

## What R-Files Can Do Now

- Browse files and folders in grid or list view
- Create folders, rename, copy, move, trash, restore, permanently delete
- Batch rename with regex, numbering, prefix/suffix, case transforms
- Search by name, type, size, date — including fuzzy search (`~term`) and structured queries (`type:pdf size:>10mb`)
- Inspect, extract, and create ZIP archives; inspect TAR/GZIP
- Detect duplicates (hash-based confirmed, name+size probable)
- Analyze storage by category, folder, largest files, empty folders
- Cleanup analysis: temp files, old files, trash size
- Compare two folders to see differences
- Compute SHA-256 fingerprints (worker-routed for files ≥1MB)
- Activity log with undo for most operations
- Background task queue with progress and cancel
- Saved views (save filter/sort/view combinations)
- Light/dark themes (violet-lavender palette)
- PWA installable, works offline after first secure-context visit
- Responsive: desktop and mobile layouts

## Archive Support Levels

| Format | Level |
|--------|-------|
| ZIP | Full: inspect, extract, create |
| TAR | Inspect, extract |
| TAR.GZ / TGZ | Inspect, extract |
| GZIP | Extract single file |
| 7Z, RAR, BZIP2 | Identify only (format detection, no extraction) |

## Data Model — Important

- All data lives in your browser's IndexedDB
- **Each browser profile has separate storage** — Chrome and Firefox have different data
- **Each origin has separate storage** — `localhost:5173` and `localhost:4173` are different file managers
- **Clearing browser data deletes your files** — there is no server backup
- No sync between phone and computer

## Safety Warning

**Test with copies first, not sole originals.** R-Files is beta software. Import copies of important files, not the only copy you have.

## Backup Guidance

- Export important files before clearing browser data
- Keep copies of irreplaceable files outside R-Files
- Clearing site data in browser settings permanently deletes all R-Files data

## Deployment

See [DEPLOY.md](./DEPLOY.md) for home server deployment instructions (Caddy, nginx, simple static hosting).

## Known Limitations

- **Dialog focus trapping not fully implemented** — keyboard users may need to click outside dialogs to close them
- **Visual audit incomplete** — compare view and batch rename dialog on mobile were not visually audited (screenshots captured but not analyzed)
- Archive formats 7Z/RAR/BZIP2 are identify-only in browser
- Large file operations on main thread may briefly freeze the UI (worker path used for hashing ≥1MB)
- Offline support works only after first successful online visit from a secure context (HTTPS or localhost)
- Service worker and fingerprinting require secure context — LAN HTTP addresses may not support them
- Data is per-browser — no sync between devices
- Changing domain, subdomain, or port creates a new empty file manager (separate origin = separate storage)
- Darker pink accent token (`--accent-pink`) changed for contrast compliance — needs visual identity check

## Safe Real-File Test Script

Work through this checklist with **copies** of real files. Each step lists the expected result.

### Setup
- [ ] Open R-Files in your browser (localhost or HTTPS domain)
- [ ] Confirm demo data appears (Projects folder, sample files)

### Import
- [ ] Import a copy of a photo (JPG/PNG) → Expected: file appears in file list
- [ ] Import a copy of a PDF → Expected: file appears, opens in inspector
- [ ] Import a text file → Expected: file appears, preview shows content
- [ ] Import a ZIP file → Expected: file appears, archive badge visible
- [ ] Import one larger file (>1MB) → Expected: file appears, import completes

### File Operations
- [ ] Rename a file → Expected: name changes, old name gone
- [ ] Move a file to another folder → Expected: file no longer in current folder, appears in target
- [ ] Favorite a file → Expected: star icon appears
- [ ] Trash a file → Expected: file disappears from view, Undo toast appears
- [ ] Restore from Trash → Expected: file reappears in original location

### Archives
- [ ] Extract a ZIP → Expected: contents appear in new folder or current folder
- [ ] Compress files to ZIP → Expected: ZIP file created, can be opened outside R-Files

### Fingerprinting
- [ ] Compute fingerprint for a large file (>1MB) → Expected: 64-character hex hash appears
- [ ] Paste hash into verify field → Expected: "Match" confirmation

### Search
- [ ] Search by name (e.g., "report") → Expected: matching files shown
- [ ] Search `type:pdf` → Expected: only PDF files shown
- [ ] Search `size:>10mb` → Expected: only files over 10MB shown

### Compare
- [ ] Right-click a folder → Compare with… → pick another folder → Expected: comparison shows different/only-in-A/only-in-B/identical sections

### Persistence
- [ ] Reload the browser page → Expected: all imported files and changes still present

### Offline / PWA
- [ ] Install as PWA (if browser supports it) or reload after first visit → Expected: app loads
- [ ] Disconnect network, reload → Expected: app shell loads from cache (if service worker active)

### Responsive
- [ ] Resize browser to phone width (~390px) → Expected: sidebar collapses, grid adjusts, no horizontal scroll
- [ ] Test on actual phone or desktop → Expected: layout adapts correctly

## Feedback Format

For every issue, use this structure:

```
Severity: P0, P1, P2, or P3
Device and browser: Phone or desktop, browser name
Access method: Localhost, HTTPS domain, LAN address, installed PWA
File involved: Type and approximate size, no private contents needed
Steps: What was tapped or clicked, in order
Expected: What should have happened
Actual: What happened
Screenshot: Especially for layout, contrast, compare mobile, and batch rename mobile
Console error: If available
```

**Severity guide:**
- **P0:** Data loss, security issue, crash on core flow, corrupted import/export
- **P1:** Core file operation broken, misleading success state, inaccessible primary action
- **P2:** Friction, confusing wording, layout problems, slow paths
- **P3:** Polish and nice-to-have improvements

## Version History

- **0.1.0-beta.1** (2026-12-19) — First beta release. Full file management, archive support, search, compare, fingerprinting, PWA, offline support. 190 unit tests + 8 production E2E tests passing (including Dexie v3→v4 migration).
