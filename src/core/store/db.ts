import Dexie, { type Table } from 'dexie';
import type { Node, BlobContent, SavedSearch, SavedView } from '../../types';
import type { Task, ActivityEntry } from '../tasks/types';

export class RFilesDB extends Dexie {
  nodes!: Table<Node, string>;
  blobs!: Table<BlobContent, string>;
  savedSearches!: Table<SavedSearch, string>;
  tasks!: Table<Task, string>;
  activity!: Table<ActivityEntry, string>;
  savedViews!: Table<SavedView, string>;

  constructor() {
    super('rfiles');
    this.version(1).stores({
      nodes: 'id, parentId, kind, name, ext, favorite, trashedAt, origin, modifiedAt, accessedAt, size',
      blobs: 'id, nodeId',
    });
    this.version(2).stores({
      nodes: 'id, parentId, kind, name, ext, favorite, trashedAt, origin, modifiedAt, accessedAt, size',
      blobs: 'id, nodeId',
      savedSearches: 'id, name, createdAt',
    });
    this.version(3).stores({
      nodes: 'id, parentId, kind, name, ext, favorite, trashedAt, origin, modifiedAt, accessedAt, size',
      blobs: 'id, nodeId',
      savedSearches: 'id, name, createdAt',
      tasks: 'id, state, kind, createdAt',
      activity: 'id, at, action',
    });
    this.version(4).stores({
      nodes: 'id, parentId, kind, name, ext, favorite, trashedAt, origin, modifiedAt, accessedAt, size',
      blobs: 'id, nodeId',
      savedSearches: 'id, name, createdAt',
      tasks: 'id, state, kind, createdAt',
      activity: 'id, at, action',
      savedViews: 'id, name, createdAt',
    });
  }
}

export const db = new RFilesDB();
