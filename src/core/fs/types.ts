import type { Node, SavedSearch, SavedView } from '../../types';
import type { SearchQuery } from '../search/query';

export interface CreateInput {
  parentId: string | null;
  name: string;
  kind: 'file' | 'folder';
  mime?: string;
  size?: number;
  blob?: Blob;
  origin?: 'demo' | 'imported';
}

export interface StorageStats {
  total: number | null;
  used: number;
  byType: Record<string, number>;
  browserEstimate?: {
    usage: number;
    quota: number | null;
  };
}

export interface FileSystemAdapter {
  // Queries
  listChildren(parentId: string | null): Promise<Node[]>;
  listAll(includeTrashed?: boolean): Promise<Node[]>;
  getNode(id: string): Promise<Node | null>;
  getBreadcrumbs(id: string): Promise<Node[]>;
  search(query: SearchQuery): Promise<Node[]>;
  searchText(text: string): Promise<Node[]>;
  getRecent(limit?: number): Promise<Node[]>;
  getFavorites(): Promise<Node[]>;
  getLargeFiles(threshold?: number): Promise<Node[]>;
  getByExtension(ext: string): Promise<Node[]>;
  getTrashed(): Promise<Node[]>;
  getDuplicates(): Promise<Node[]>;
  getArchives(): Promise<Node[]>;
  getStorageStats(): Promise<StorageStats>;

  // Saved searches
  saveSearch(name: string, query: string): Promise<SavedSearch>;
  listSavedSearches(): Promise<SavedSearch[]>;
  deleteSavedSearch(id: string): Promise<void>;

  // Saved views
  saveView(input: Omit<SavedView, 'id' | 'createdAt'>): Promise<SavedView>;
  listViews(): Promise<SavedView[]>;
  deleteView(id: string): Promise<void>;

  // Mutations
  create(input: CreateInput): Promise<Node>;
  rename(id: string, newName: string): Promise<Node>;
  copy(id: string, targetParentId: string | null, newName?: string): Promise<Node>;
  move(id: string, targetParentId: string | null, newName?: string): Promise<Node>;
  trash(id: string): Promise<Node>;
  restore(id: string): Promise<Node>;
  permanentlyDelete(id: string): Promise<void>;
  toggleFavorite(id: string): Promise<Node>;
  touchAccessed(id: string): Promise<void>;
  updateNode(id: string, fields: Partial<Pick<Node, 'name' | 'hash' | 'favorite' | 'modifiedAt'>>): Promise<void>;

  // Blob content
  saveContent(nodeId: string, blob: Blob): Promise<string>;
  getContent(contentId: string): Promise<Blob | null>;
  deleteContent(contentId: string): Promise<void>;

  // Meta
  isSeeded(): Promise<boolean>;
  seedIfEmpty(): Promise<void>;
  resetDemo(): Promise<void>;
}
