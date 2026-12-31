# R-FILES — Performance Report (Pass 6)

**Measurement Note:** Runtime profiling (FPS, LCP, heap snapshots, IndexedDB timing benchmarks) could **not** be executed inside the offline sandbox because `node_modules` is absent and the app cannot be built/served without Vite dependencies. All observations below are verified statically from code inspection.

---

## Concrete Algorithmic & Memory Improvements Applied

| Area | Before | After | Impact |
|------|--------|-------|--------|
| `HomeView` Downloads category count | Nested `for (const n of allNodes)` inside `while (stack.length > 0)` — **O(N × depth)** | Single-pass `childrenByParent` `Map` — **O(N)** | Faster Home load on deep folder trees |
| `BrowserView` selected node lookup | Sequential `for (const id of selectedIds) await adapter.getNode(id)` | Parallel `Promise.all(...)` | Cuts multi-select toolbar resolution latency significantly |
| `BrowserView` context menu multi-select | Sequential `await adapter.getNode(id)` loop | Parallel `Promise.all(...)` | Faster right-click / long-press menu opening on large selections |
| `Inspector` text preview | `await blob.text()` (loaded entire file into RAM just to slice 500 chars) + `data:` URI encode/decode round-trip | `await blob.slice(0, 500).text()` stored as plain string | Eliminates large-file memory spikes and unnecessary URI encoding |
| `QuickPeek` text preview | `await blob.text()` (loaded entire file into RAM just to slice 4,000 chars) | `await blob.slice(0, 4000).text()` | Prevents OOM/jank when peeking large logs, JSON, or CSV files |
| `UndoToast` timers | Re-created effect timeouts without explicit ref cleanup | Single `timerRef` cancelled on every update/unmount | Prevents overlapping toast clears and stale timer leaks |
| `SpatialTransitionLayer` | Did not cancel stored `Animation` ref before starting next | Explicit `activeAnimRef.current.cancel()` + `display: none` cleanup | Prevents stacked GPU compositor layers during rapid navigation |
| Preview LRU cache (`previews.ts`) | Verified intact: 80 entries (24 in Lite mode), `URL.revokeObjectURL()` on eviction | Unchanged (verified 100% paired) | Prevents object URL memory leaks |

---

## Items to Benchmark Live After `npm install`

1. Scroll frame rate (mobile 60Hz/120Hz) in folders with 200+ items and mixed image/video previews.
2. Peak JS heap usage when opening/closing `Inspector` and `QuickPeek` on 5–20 MB images and 10 MB log files.
3. Backdrop-filter compositor cost on mid-range Android Chrome with `HomeView` floating glass capsule + cards.
4. `npm run bench` baseline metrics for IndexedDB queries.
