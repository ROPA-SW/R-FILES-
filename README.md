# R-Files

A private, browser-based file manager by **ROPA-SW**. Beta v0.1.0-beta.1 (Pass 3).

Files stay in your browser. No account, no server upload, no tracking.

## Features

- **File browser** — grid/list views, sorting, breadcrumbs, Shift-range & Ctrl/Cmd multi-select (desktop), single-tap open & explicit select mode (touch)
- **Quick Peek & Workspace Menu** — two-finger tap preview on touch (or context menu), blank-area double-tap/right-click Workspace Menu
- **File operations** — create, rename, copy, move, trash, restore, delete with strict rollback & `RecoveryError` reporting
- **Batch rename** — atomic two-phase rename with find/replace, regex, numbering, prefix/suffix, and case transforms
- **Advanced search** — `type:pdf size:>10mb modified:30d`, fuzzy `~notes`, exact phrases, saved searches
- **Archive management** — streaming bounded ZIP decompression (`enforceRatio: true` by default), TAR/TAR.GZ/TGZ/GZIP support, Web Worker offload when available
- **Duplicate detection** — hash-based (confirmed) and name+size (probable)
- **Storage & cleanup analysis** — by category, by folder, largest files, empty folders, reclaimable space
- **Folder comparison** — diff two folders by relative path
- **Activity & Tasks** — unified background task queue (progress + cancel) and operation history with Undo
- **Collections** — Recent, Favorites, Categories, Saved Views, and Saved Searches
- **Experimental Safe Folder (`Lab`)** — client-side AES-256-GCM encrypted vault in an isolated `rfiles-vault` IndexedDB store (PBKDF2-SHA-256 310,000 iterations, recovery key, failed-attempt throttling, auto-lock, encrypted backup/restore)
- **Light/dark themes** — centralized CSS design tokens (`src/styles/theme.css`) with `prefers-reduced-motion` support
- **Mobile & desktop interaction modes** — `Auto`, `Touch`, or `Desktop` override in Settings

## Archive Support

| Format | Level |
|--------|-------|
| ZIP | Full: streaming inspect, extract, create |
| TAR | Inspect, extract |
| TAR.GZ / TGZ | Inspect, extract |
| GZIP | Extract single file (streaming, ratio-limited) |
| 7Z, RAR, BZIP2 | Identify only |

## Privacy & Safe Folder

- All regular file data is stored locally in your browser's `rfiles` IndexedDB database.
- Experimental **Safe Folder** items are encrypted and isolated in a separate `rfiles-vault` IndexedDB database.
- See [SAFE_FOLDER_SECURITY.md](./SAFE_FOLDER_SECURITY.md) for cryptography details and the honest threat model.

## Development

```bash
npm install        # Install dependencies
npm run dev        # Start dev server (http://localhost:5173)
npm run typecheck  # TypeScript check (tsc --noEmit)
npm run build      # Typecheck + production build to dist/
npm run preview    # Preview production build
```

## Tests

```bash
npm run test:unit  # Runs logic, compare, integrity, stage2–stage5, reliability, pass2, and pass3 tests via tsx
npm run test:e2e   # Runs Playwright end-to-end tests (playwright.preview.config.ts)
npm run bench      # Runs performance benchmark harness (tests/bench.ts)
```

## Documentation

- [ARCHITECTURE_IA.md](./ARCHITECTURE_IA.md) — Information architecture, navigation, interaction modes, and core layers
- [DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md) — Centralized CSS design tokens and motion guidelines
- [SAFE_FOLDER_SECURITY.md](./SAFE_FOLDER_SECURITY.md) — Safe Folder crypto design and honest threat model
- [ENGINEERING_AUDIT_REPORT.md](./ENGINEERING_AUDIT_REPORT.md) — Pass 3 findings, severities, root causes, and status
- [REPAIR_REPORT.md](./REPAIR_REPORT.md) — Pass 3 audit fixes, verification honesty, and UI iteration notes
- [TEST_RESULTS.md](./TEST_RESULTS.md) — Static audit results and unrun local test commands
- [PERFORMANCE_REPORT.md](./PERFORMANCE_REPORT.md) — Structural optimizations and benchmark status
- [DEPLOY.md](./DEPLOY.md) — Home server deployment instructions
