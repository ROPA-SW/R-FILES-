# R-FILES Architecture & Information Architecture (Pass 2)

## Primary Destinations

- **Files** (`home` / `all`): Primary uncluttered file browser with grid/list modes, breadcrumbs, sort, search, Quick Peek, and Workspace Menu.
- **Collections** (`collections`): Groups Smart Collections (`Recent`, `Favorites`, `Categories`, `Saved Searches`) and `Saved Views`.
- **Tools** (`tools`): Groups **Analyse** (`Duplicates`, `Compare Files`, `Large Files`, `Storage`), **Organise** (`Batch Rename`, `Cleanup`, `Search Tools`), and **Archives**.
- **Activity** (`activity`): Unified view with segmented tabs for **History** (with Undo) and **Tasks** (live background queue + cancellation).

## Secondary Destinations

- **Trash** (`trash`): Recoverable deleted items and non-undoable permanent deletion.
- **Lab — Safe Folder** (`lab`): Experimental client-side encrypted vault stored in isolated IndexedDB database `rfiles-vault`.
- **Settings**: Theme, Interaction Mode override (`Auto` / `Touch` / `Desktop`), File Display toggles, Storage estimate, and atomic demo-only reset.

## Adaptive Navigation

- **Desktop (`>= 768px`):** Collapsible left `Sidebar` with primary & secondary sections.
- **Mobile (`< 768px`):** Compact `BottomNav` with 4 primary tabs (`Files`, `Collections`, `Tools`, `Activity`) plus a `More` bottom sheet (`Trash`, `Lab — Safe Folder`, `Settings`).

## Interaction Mode Separation

`src/ui/hooks/useInteractionMode.ts` separates input behavior cleanly without mixing desktop and touch assumptions:

- **Desktop Mode:** Visible working checkboxes, single-click select, Ctrl/Cmd multi-select, real Shift-click range selection, double-click open, right-click context menu, keyboard navigation (`Arrow`, `Enter`, `Space`, `Escape`).
- **Touch Mode:** No checkboxes in normal mode, **single tap immediately opens** folders & files in both grid and list views (zero 350ms double-tap delay). Explicit multi-select mode toggled from the item sheet with a compact action bar (`All`, `Star`, `Trash`, `Done`). Long press (~500ms, cancelled on >10px move/scroll/`touchcancel`) opens bottom-sheet menu. Two-finger tap opens `QuickPeek`. Double-tap blank workspace opens `WorkspaceMenu`.

## Core Layer Separation

- `src/core/fs/`: `adapter.ts` (Dexie v1–v4 schema, mutation queue, ancestry validation, atomic transactions), `operations.ts` (strict rollback with `RecoveryError`, worker offload), `errors.ts` (structured errors).
- `src/core/archive/`: `engine.ts` (streaming bounded ZIP via `fflate.Unzip`, default `enforceRatio: true`, TAR/TAR.GZ/TGZ/GZIP), `worker.ts`, `workerClient.ts` (`workerHash`, `workerInspect`, `workerExtract`, `workerCompress`).
- `src/core/tasks/`: `manager.ts` (`pumpPending` queue race guard, `settledTaskIds` single-settlement guard).
- `src/core/vault/`: Isolated `rfiles-vault` IndexedDB database + real Web Crypto API module (`crypto.ts`) + lifecycle manager (`manager.ts`).
