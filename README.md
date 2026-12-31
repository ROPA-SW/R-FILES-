# R-Files

Local-first file manager for Android (Capacitor 6) and desktop/web by **ROPA-SW** (`com.ropa.rfiles`, `v0.1.0-beta.1`). No accounts, no cloud sync, no telemetry.

## What's Inside

- **Browser & selection** — grid/list layouts, sorting, breadcrumbs, Shift/Ctrl/Cmd multi-select, single-tap open and explicit touch select mode
- **Gestures & menus** — two-finger tap Quick Peek, context menus, Workspace Menu on blank areas
- **File operations** — create, rename, copy, move, trash, restore, delete with rollback and `RecoveryError` reporting
- **Batch rename** — two-phase rename with find/replace, regex, numbering, prefix/suffix, and case transforms
- **Search** — filters (`type:pdf`, `size:>10mb`, `modified:30d`), fuzzy `~query`, exact phrases, saved searches
- **Archives** — streaming ZIP inspect/create/extract (ratio limits on by default), TAR/TAR.GZ/TGZ/GZIP extraction, Web Worker offload where available; 7Z, RAR, and BZIP2 are detection-only
- **Storage tools** — duplicate detection (hash and name+size), category/folder breakdowns, largest files, empty folders, folder diffing
- **Tasks & history** — background task queue (progress, cancel) and operation log with Undo
- **Safe Folder (`Lab`)** — AES-256-GCM vault in `rfiles-vault` IndexedDB (PBKDF2-SHA-256 at 310k iterations, recovery key, throttling, auto-lock, encrypted backup/restore)
- **Appearance & input** — light/dark CSS tokens (`src/styles/theme.css`), `prefers-reduced-motion`, and `Auto` / `Touch` / `Desktop` overrides
- **Android shell** — Capacitor 6 WebView (`androidScheme: 'https'`), `navigator.storage.persist()`, hardware Back handling, and SW registration skipped inside native builds

## Storage & Permissions

Workspace files live in `rfiles` (IndexedDB) and Safe Folder items in `rfiles-vault` (IndexedDB) under the WebView's HTTPS origin—not direct `/sdcard` directory access. See [SAFE_FOLDER_SECURITY.md](./SAFE_FOLDER_SECURITY.md) for crypto scope and limits, and [ANDROID_BUILD.md](./ANDROID_BUILD.md) for manifest permissions (`INTERNET`, scoped media on Android 13+, capped legacy storage flags, `allowBackup="false"`).

## Build & Test

```bash
npm ci               # Clean install from lockfile
npm run typecheck    # tsc --noEmit
npm run build        # Typecheck + Vite bundle to dist/
npx cap sync android # Copy web assets & sync Capacitor plugins
npm run dev          # Local dev server (http://localhost:5173)
npm run preview      # Preview production build

npm run test:unit    # tsx suites (logic, compare, integrity, stage2-5, reliability, pass2-3)
npm run test:e2e     # Playwright against preview (playwright.preview.config.ts)
npm run bench        # Benchmark harness (tests/bench.ts)

Debug APKs are built via .github/workflows/android-build.yml (workflow_dispatch and pushes to main outside *.md), uploading rfiles-android-debug-apk from android/app/build/outputs/apk/debug/app-debug.apk.
Docs
 * ANDROID_BUILD.md — Capacitor 6 setup, CI workflow, permissions
 * ARCHITECTURE_IA.md — navigation, interaction modes, core layers
 * DESIGN_SYSTEM.md — design tokens and motion
 * SAFE_FOLDER_SECURITY.md — vault cryptography and threat model
 * ENGINEERING_AUDIT_REPORT.md & REPAIR_REPORT.md — Pass 3 audit findings and fixes
 * TEST_RESULTS.md & PERFORMANCE_REPORT.md — checks and benchmarks
 * DEPLOY.md — self-hosted web deployment

