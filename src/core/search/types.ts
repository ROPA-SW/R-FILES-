// Stage 2 interfaces — stubs only, no implementation yet.

export interface SearchQuery {
  text: string;
  filters: SearchFilters;
}

export interface SearchFilters {
  type?: string;        // e.g. "pdf", "image"
  sizeMin?: number;
  sizeMax?: number;
  modifiedAfter?: number;
  modifiedBefore?: number;
  createdAfter?: number;
  createdBefore?: number;
  caseSensitive?: boolean;
  fuzzy?: boolean;
  origin?: 'demo' | 'imported' | 'both';
  trashed?: boolean;
}

export interface SearchResult {
  nodeId: string;
  score: number;
  matches: { field: string; snippet: string }[];
}

export interface SearchEngine {
  index(): Promise<void>;
  query(q: SearchQuery): Promise<SearchResult[]>;
  saveSearch(name: string, q: SearchQuery): Promise<void>;
  listSaved(): Promise<{ name: string; query: SearchQuery }[]>;
}

// Parser for Stage 2 query syntax like: type:pdf size:>10mb modified:30d
export function parseQueryString(input: string): SearchQuery {
  // Stage 1: simple text search only. Full parser in Stage 2.
  return { text: input, filters: {} };
}
