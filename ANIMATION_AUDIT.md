# R-FILES — Animation & Motion Audit (Pass 6)

## Consolidated Motion System (`src/styles/theme.css`)

All themes (Light, Dark, Midnight aqua-sky) share one calibrated set of motion tokens:

| Token | Value | Intended Use |
|-------|-------|--------------|
| `--dur-press` | `90ms` | Immediate tactile button/card press feedback (`scale(0.97)`) |
| `--dur-menu` | `130ms` | Context menus and recent-item 3-dot popovers |
| `--dur-fast` | `140ms` | Hover, focus, active state transitions, fade-ins |
| `--dur-base` | `220ms` | Dialogs, sheets, session slides, Details expansion/contraction |
| `--dur-spatial` | `250ms` | Folder spatial FLIP expansion/contraction |
| `--dur-slow` | `300ms` | Reserved for major surface shifts |
| `--ease-out` | `cubic-bezier(0.2, 0.8, 0.2, 1)` | General enter/exit motion |
| `--ease-standard` | `cubic-bezier(0.2, 0, 0, 1)` | Micro-interactions & state toggles |
| `--ease-decel` | `cubic-bezier(0, 0, 0.2, 1)` | Fast-appearing menus and popovers |
| `--ease-spatial` | `cubic-bezier(0.22, 1, 0.36, 1)` | Spatial FLIP transitions |

---

## Transition Improvements Applied

### 1. Spatial FLIP Layer (`src/ui/components/SpatialTransitionLayer.tsx`)
- **Viewport clamping:** Clamps captured origin rects before computing `translate`/`scale`, preventing wild off-screen jumps when a folder or recent card is scrolled partially out of view or the viewport resizes.
- **Interrupted transition cleanup:** Explicitly cancels any active Web Animation via `activeAnimRef.current.cancel()` before starting a new transition on rapid taps.
- **Details close contraction:** `App.tsx` now remembers the last `details` origin while `Inspector` is open and triggers a reverse `contract` FLIP animation when `Inspector` closes (previously `setInspectorId(null)` cleared `spatialOrigin` immediately, so no exit contraction ran).
- **Duration tuned by kind:** `220ms` for Details panel, `250ms` for folder transitions.
- **Lite mode & Reduced motion:** Respects both `prefers-reduced-motion: reduce` and `performanceMode === 'lite'`.

### 2. Details Panel Origin Coordinate Frame (`src/ui/components/Inspector.tsx`)
- **Bug fixed:** `Inspector` previously applied raw viewport `spatialOrigin.x` as `transformOrigin`, even though the panel is docked on the right edge (`left = vw - panelW`).
- **Fix:** Subtracts `panelLeft` so the CSS `transformOrigin` resolves in the panel's local coordinate frame.

### 3. Directional Navigation (`src/ui/views/ToolsView.tsx`)
- Forward drill-ins from `Tools` (`Duplicates`, `Storage`, `Large Files`, `Files`, `Cleanup`, `Search Tools`, `Archives`) now pass `{ direction: 'left' }` so session slide motion consistently reflects drilling forward.

### 4. Mobile Drawer (`src/ui/components/Sidebar.tsx` & `src/styles/components.css`)
- Preserved the `.sidebar.open.drawer-spatial` resting visibility fix from Pass 5 so the drawer never snaps off-screen after animating open.
- Fixed the `768px` breakpoint mismatch (`min-width: 769px` → `min-width: 768px`) so `.sidebar-backdrop` never lingers on desktop viewports at `768px`.

### 5. Loading Skeletons & Layout Stability
- Added GPU-friendly gradient shimmer (`.skeleton-block`, `rf-shimmer`) for:
  - `HomeView` horizontal Recent Items strip (matches final card dimensions — zero layout jump).
  - `HomeView` storage bar (replaces initial `0%` flash).
  - `FileBrowser` grid and list views (replaces plain `"Loading files…"` text).
  - `Inspector` loading state.

### 6. Micro-Interactions & Reduced Motion
- Added crisp, restrained press feedback (`scale(0.97)`, `90ms`) on `.icon-btn`, `.btn`, `.sel-action-btn`, `.bottom-nav-item`, `.sidebar-nav-item`, `.home-cat-card`, `.home-storage-card`, and `.home-storage-mini`.
- Zero bounce, zero overshoot, zero constant idle motion (except skeleton shimmer while actively loading).
- Extended `@media (prefers-reduced-motion: reduce)` to cover `.skeleton-block`, `.undo-toast`, `.home-notice-toast`, `.selection-toolbar`, `.context-menu`, `.sheet-panel`, `.modal`, and `:active` transforms.
