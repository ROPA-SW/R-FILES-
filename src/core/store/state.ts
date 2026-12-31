import { create } from 'zustand';
import type {
  UIState,
  FilterKey,
  ViewMode,
  SortKey,
  SortDir,
  ThemeMode,
  InteractionMode,
  PerformanceMode,
  Node,
  ClipboardState,
  WorkspaceMenuState,
  SpatialOrigin,
  NavDirection,
} from '../../types';

interface AppStore extends UIState {
  setCurrentFolder: (id: string | null, origin?: SpatialOrigin | null) => void;
  setSelectedIds: (ids: Set<string>) => void;
  toggleSelected: (id: string) => void;
  setFocused: (id: string | null) => void;
  setLastSelectedId: (id: string | null) => void;
  setViewMode: (mode: ViewMode) => void;
  setSort: (key: SortKey, dir: SortDir) => void;
  setTheme: (theme: ThemeMode) => void;
  setInteractionMode: (mode: InteractionMode) => void;
  setPerformanceMode: (mode: PerformanceMode) => void;
  setShowHidden: (show: boolean) => void;
  setShowExtensions: (show: boolean) => void;
  setSidebarOpen: (open: boolean, origin?: SpatialOrigin | null) => void;
  setInspectorOpen: (open: boolean) => void;
  setInspectorId: (id: string | null, origin?: SpatialOrigin | null) => void;
  setSearchQuery: (q: string) => void;
  setActiveFilter: (f: FilterKey, options?: { keepFolder?: boolean; direction?: NavDirection; origin?: SpatialOrigin | null }) => void;
  setNavDirection: (dir: NavDirection) => void;
  setSpatialOrigin: (origin: SpatialOrigin | null) => void;
  navigateBack: () => void;
  navigateForward: () => void;
  resetSelection: () => void;
  // Touch / overlay helpers
  setMobileSelectMode: (enabled: boolean) => void;
  openQuickPeek: (node: Node) => void;
  closeQuickPeek: () => void;
  openWorkspaceMenu: (pos: WorkspaceMenuState) => void;
  closeWorkspaceMenu: () => void;
  setClipboard: (clipboard: ClipboardState | null) => void;
  // Compare and batch rename
  openCompare: (a: Node) => void;
  setCompareB: (b: Node) => void;
  closeCompare: () => void;
  openBatchRename: (ids: string[]) => void;
  closeBatchRename: () => void;
}

const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;

const defaultState: UIState = {
  currentFolderId: null,
  selectedIds: new Set(),
  focusedId: null,
  lastSelectedId: null,
  viewMode: 'grid',
  sortKey: 'name',
  sortDir: 'asc',
  theme: 'dark',
  interactionMode: 'auto',
  performanceMode: 'standard',
  showHidden: false,
  showExtensions: true,
  sidebarOpen: !isMobile,
  inspectorOpen: false,
  inspectorId: null,
  searchQuery: '',
  activeFilter: 'home',
  history: [null],
  historyIndex: 0,
  mobileSelectMode: false,
  quickPeekNode: null,
  workspaceMenu: null,
  clipboard: null,
  compareA: null,
  compareB: null,
  batchRenameIds: null,
  spatialOrigin: null,
  navDirection: 'none',
  lastFolderOrigin: null,
};

function isValidTheme(val: string | null): val is ThemeMode {
  return val === 'dark' || val === 'light' || val === 'midnight';
}

export const useAppStore = create<AppStore>((set) => ({
  ...defaultState,

  setCurrentFolder: (id, origin = null) => set((s) => {
    const MAX_HISTORY = 50;
    const history = s.history.slice(0, s.historyIndex + 1);
    history.push(id);
    const bounded = history.length > MAX_HISTORY ? history.slice(history.length - MAX_HISTORY) : history;
    return {
      currentFolderId: id,
      history: bounded,
      historyIndex: bounded.length - 1,
      selectedIds: new Set(),
      lastSelectedId: null,
      mobileSelectMode: false,
      searchQuery: '',
      workspaceMenu: null,
      spatialOrigin: origin,
      lastFolderOrigin: origin ?? s.lastFolderOrigin,
      navDirection: 'none',
    };
  }),
  setSelectedIds: (ids) => set({ selectedIds: ids }),
  toggleSelected: (id) => set((s) => {
    const next = new Set(s.selectedIds);
    if (next.has(id)) next.delete(id); else next.add(id);
    return { selectedIds: next, lastSelectedId: id };
  }),
  setFocused: (id) => set({ focusedId: id }),
  setLastSelectedId: (lastSelectedId) => set({ lastSelectedId }),
  setViewMode: (viewMode) => set({ viewMode }),
  setSort: (sortKey, sortDir) => set({ sortKey, sortDir }),
  setTheme: (theme) => {
    set({ theme });
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', theme);
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('rfiles-theme', theme);
    }
  },
  setInteractionMode: (interactionMode) => {
    set({ interactionMode, mobileSelectMode: false });
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('rfiles-interactionMode', interactionMode);
    }
  },
  setPerformanceMode: (performanceMode) => {
    set({ performanceMode });
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('rfiles-performanceMode', performanceMode);
    }
  },
  setShowHidden: (showHidden) => {
    set({ showHidden });
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('rfiles-showHidden', String(showHidden));
    }
  },
  setShowExtensions: (showExtensions) => {
    set({ showExtensions });
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('rfiles-showExtensions', String(showExtensions));
    }
  },
  setSidebarOpen: (sidebarOpen, origin) => set((s) => ({
    sidebarOpen,
    spatialOrigin: origin !== undefined ? origin : s.spatialOrigin,
  })),
  setInspectorOpen: (inspectorOpen) => set((s) => ({
    inspectorOpen,
    spatialOrigin: inspectorOpen ? s.spatialOrigin : null,
  })),
  setInspectorId: (inspectorId, origin = null) => set({
    inspectorId,
    inspectorOpen: inspectorId !== null,
    spatialOrigin: inspectorId !== null ? origin : null,
  }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setActiveFilter: (activeFilter, options) => set((s) => ({
    activeFilter,
    currentFolderId: options?.keepFolder ? s.currentFolderId : null,
    selectedIds: new Set(),
    lastSelectedId: null,
    mobileSelectMode: false,
    searchQuery: '',
    workspaceMenu: null,
    navDirection: options?.direction ?? 'none',
    spatialOrigin: options?.origin ?? null,
    history: activeFilter === 'files' && !options?.keepFolder ? [null] : s.history,
    historyIndex: activeFilter === 'files' && !options?.keepFolder ? 0 : s.historyIndex,
  })),
  setNavDirection: (navDirection) => set({ navDirection }),
  setSpatialOrigin: (spatialOrigin) => set({ spatialOrigin }),
  navigateBack: () => set((s) => {
    if (s.historyIndex <= 0) return {};
    const idx = s.historyIndex - 1;
    return {
      historyIndex: idx,
      currentFolderId: s.history[idx],
      selectedIds: new Set(),
      lastSelectedId: null,
      mobileSelectMode: false,
      spatialOrigin: s.lastFolderOrigin,
      navDirection: 'right',
    };
  }),
  navigateForward: () => set((s) => {
    if (s.historyIndex >= s.history.length - 1) return {};
    const idx = s.historyIndex + 1;
    return {
      historyIndex: idx,
      currentFolderId: s.history[idx],
      selectedIds: new Set(),
      lastSelectedId: null,
      mobileSelectMode: false,
      spatialOrigin: s.lastFolderOrigin,
      navDirection: 'left',
    };
  }),
  resetSelection: () => set({ selectedIds: new Set(), lastSelectedId: null, mobileSelectMode: false }),
  setMobileSelectMode: (mobileSelectMode) => set((s) => ({
    mobileSelectMode,
    selectedIds: mobileSelectMode ? s.selectedIds : new Set(),
  })),
  openQuickPeek: (quickPeekNode) => set({ quickPeekNode }),
  closeQuickPeek: () => set({ quickPeekNode: null }),
  openWorkspaceMenu: (workspaceMenu) => set({ workspaceMenu }),
  closeWorkspaceMenu: () => set({ workspaceMenu: null }),
  setClipboard: (clipboard) => set({ clipboard }),
  openCompare: (a) => set({ compareA: a, compareB: null }),
  setCompareB: (b) => set({ compareB: b }),
  closeCompare: () => set({ compareA: null, compareB: null }),
  openBatchRename: (ids) => set({ batchRenameIds: ids }),
  closeBatchRename: () => set({ batchRenameIds: null }),
}));

export function hydratePrefs() {
  if (typeof localStorage === 'undefined') return;
  const savedTheme = localStorage.getItem('rfiles-theme');
  const theme: ThemeMode = isValidTheme(savedTheme) ? savedTheme : 'dark';
  const savedMode = localStorage.getItem('rfiles-interactionMode');
  const interactionMode: InteractionMode =
    savedMode === 'touch' || savedMode === 'desktop' || savedMode === 'auto' ? savedMode : 'auto';
  const showHidden = localStorage.getItem('rfiles-showHidden') === 'true';
  const showExtensions = localStorage.getItem('rfiles-showExtensions') !== 'false';
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', theme);
  }
  const savedPerf = localStorage.getItem('rfiles-performanceMode');
  const performanceMode: PerformanceMode = savedPerf === 'lite' ? 'lite' : 'standard';
  useAppStore.setState({ theme, interactionMode, performanceMode, showHidden, showExtensions });
}
