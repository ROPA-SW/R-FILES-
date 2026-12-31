export type NodeKind = 'file' | 'folder';
export type NodeOrigin = 'demo' | 'imported';

export interface Node {
  id: string;
  parentId: string | null;
  name: string;
  kind: NodeKind;
  size: number;
  mime: string;
  ext: string;
  createdAt: number;
  modifiedAt: number;
  accessedAt: number;
  favorite: boolean;
  trashedAt: number | null;
  origin: NodeOrigin;
  hash?: string;
  contentId?: string;
}

export interface BlobContent {
  id: string;
  nodeId: string;
  blob: Blob;
}

export interface SavedSearch {
  id: string;
  name: string;
  query: string;
  createdAt: number;
}

export interface SavedView {
  id: string;
  name: string;
  filter: FilterKey | 'folder';
  folderId: string | null;
  query: string;
  sortKey: SortKey;
  sortDir: SortDir;
  viewMode: ViewMode;
  createdAt: number;
}

export type ViewMode = 'grid' | 'list';
export type SortKey = 'name' | 'size' | 'type' | 'createdAt' | 'modifiedAt';
export type SortDir = 'asc' | 'desc';
export type ThemeMode = 'dark' | 'light' | 'midnight';
export type InteractionMode = 'auto' | 'touch' | 'desktop';
export type PerformanceMode = 'standard' | 'lite';

export interface ClipboardState {
  mode: 'copy' | 'cut';
  nodes: Node[];
}

export interface WorkspaceMenuState {
  x: number;
  y: number;
}

export interface SpatialOrigin {
  x: number;
  y: number;
  width: number;
  height: number;
  kind: 'folder' | 'details' | 'drawer';
  nodeId?: string;
}

export type NavDirection = 'left' | 'right' | 'none';

export interface UIState {
  currentFolderId: string | null;
  selectedIds: Set<string>;
  focusedId: string | null;
  lastSelectedId: string | null;
  viewMode: ViewMode;
  sortKey: SortKey;
  sortDir: SortDir;
  theme: ThemeMode;
  interactionMode: InteractionMode;
  performanceMode: PerformanceMode;
  showHidden: boolean;
  showExtensions: boolean;
  sidebarOpen: boolean;
  inspectorOpen: boolean;
  inspectorId: string | null;
  searchQuery: string;
  activeFilter: FilterKey;
  history: (string | null)[];
  historyIndex: number;
  // Interaction & overlay state
  mobileSelectMode: boolean;
  quickPeekNode: Node | null;
  workspaceMenu: WorkspaceMenuState | null;
  clipboard: ClipboardState | null;
  // Transient UI state for dialogs and compare
  compareA: Node | null;
  compareB: Node | null;
  batchRenameIds: string[] | null;
  // Spatial motion & navigation transitions
  spatialOrigin: SpatialOrigin | null;
  navDirection: NavDirection;
  lastFolderOrigin: SpatialOrigin | null;
}

export type FilterKey =
  | 'home'
  | 'files'
  | 'settings'
  | 'all'
  | 'collections'
  | 'tools'
  | 'recent'
  | 'favorites'
  | 'large'
  | 'duplicates'
  | 'archives'
  | 'trash'
  | 'categories'
  | 'storage'
  | 'activity'
  | 'cleanup'
  | 'saved-searches'
  | 'lab';

export interface BrowserQuery {
  folderId: string | null;
  filter: FilterKey;
  search: string;
  sortKey: SortKey;
  sortDir: SortDir;
  showHidden: boolean;
}
