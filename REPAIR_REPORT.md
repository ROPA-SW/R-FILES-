# R-FILES — Pass 5 Repair Report

## Changed & Added Files

### New Files
- **`src/core/fs/previews.ts`** — Reusable preview/thumbnail engine with bounded LRU cache (80 entries), automatic `URL.revokeObjectURL()` cleanup, bounded 480-byte slice reads for text, single-frame offscreen `<canvas>` video thumbnails (no autoplay), and honest typed PDF fallback.
- **`src/ui/components/FilePreview.tsx`** — Shared preview component rendering image thumbnails, video frames with play badge, bounded text snippets, PDF badges, and typed fallbacks.
- **`src/ui/components/SpatialTransitionLayer.tsx`** — Web Animations API FLIP surface transition expanding/contracting from exact tapped element `DOMRect`s, respecting `prefers-reduced-motion: reduce`.

### Modified Files
- **`src/ui/components/Sidebar.tsx`** — Fixed disappearing mobile navigation drawer by adding the missing `.open` class (`className="sidebar open drawer-spatial"`), keeping drawer and backdrop lifecycle strictly coupled.
- **`src/styles/components.css`** — Added explicit resting rules for `.sidebar.open, .sidebar.open.drawer-spatial` (`transform: translateX(0) !important; visibility: visible !important; opacity: 1 !important; pointer-events: auto !important;`), `.spatial-flip-layer`, Home top 4 category shortcuts, horizontal `.home-recent-scroll` strip with peeking next card, `.file-preview` styles, and updated Midnight aqua-sky backdrop.
- **`src/styles/theme.css`** — Updated `[data-theme='midnight']` tokens to match the clean aqua-sky blue reference (`1000121988.png`) with strong dark ink and all 14 legacy semantic aliases preserved.
- **`src/ui/views/HomeView.tsx`** — Redesigned to match `1000121988.png`: top 4 category boxes (`Downloads`, `Videos`, `Images`, `Documents`) with live IndexedDB counts, central `Internal Storage` card opening the real folder browser root, clickable `Recent Items` heading + `See all →` pill, horizontal scrolling preview cards via `FilePreview`, and `Quick Access` (`Recent`, `Favorites`).
- **`src/App.tsx`** — Wired `<SpatialTransitionLayer>` and added `.home-recent-scroll` to `isInteractiveSwipeTarget()` so scrolling Recent Items horizontally never triggers global session switching.

---

## Changes I Should Know About Before My Next UI Design Iteration

1. **Mobile Drawer Class Contract:** `.sidebar` defaults to `transform: translateX(-100%)` under `@media (max-width: 767px)`. Always include the `.open` class whenever rendering the mounted drawer so keyframe animations never snap it back off-screen.
2. **Horizontal Scroll vs. Global Swipe:** Any future horizontally scrolling strip inside the app should either use `.home-recent-scroll` or be added to `isInteractiveSwipeTarget()` in `src/App.tsx` so horizontal scrolling never collides with global session switching.
3. **Reusable Preview System:** Use `<FilePreview node={node} size="card" | "grid" | "inspector" />` instead of ad-hoc `<img>` or `URL.createObjectURL()` calls so memory cleanup and size caps stay centralized in `src/core/fs/previews.ts`.
4. **PDF Preview Limitation:** Full PDF first-page rasterization requires a heavy dependency (`pdfjs-dist`). Currently PDFs render a crisp typed fallback card; if real raster previews are required later, lazy-load `pdfjs-dist` in a separate chunk.
5. **Midnight Theme Direction:** Updated to match your latest reference (`1000121988.png` — light aqua-sky ambient surface with dark readable text). All dialogs, drawers, `Inspector`, and `SelectionToolbar` remain 100% opaque with zero bleed-through across Dark, Light, and Midnight.
6. **Seven Proposals Ready for Review:** See the **Part 8 — Seven New Feature Proposals** section in `ENGINEERING_AUDIT_REPORT.md` before authorizing the next phase.
