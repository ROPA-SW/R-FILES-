import { db } from '../store/db';
import type { ActivityEntry, UndoPayload } from '../tasks/types';
import { adapter } from '../fs/adapter';

function emitEvent(name: string, detail?: unknown) {
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent(name, detail !== undefined ? { detail } : undefined));
  }
}

// ── Activity Log ─────────────────────────────────────────

export async function logActivity(
  action: ActivityEntry['action'],
  nodeIds: string[],
  label: string,
  undo?: UndoPayload,
): Promise<ActivityEntry> {
  const entry: ActivityEntry = {
    id: crypto.randomUUID(),
    at: Date.now(),
    action,
    nodeIds,
    label,
    undo,
  };
  await db.activity.add(entry);
  const count = await db.activity.count();
  if (count > 500) {
    const excess = await db.activity.orderBy('at').limit(count - 500).toArray();
    await db.activity.bulkDelete(excess.map(e => e.id));
  }
  emitEvent('rfiles:activity', entry);
  return entry;
}

export function showUndoToast(entry: ActivityEntry) {
  if (!entry.undo) return;
  emitEvent('rfiles:undo-toast', entry);
}

// ── Undo Execution ───────────────────────────────────────

export async function executeUndo(entry: ActivityEntry): Promise<{ success: boolean; message: string }> {
  if (!entry.undo) return { success: false, message: 'Not undoable' };
  if (entry.action === 'undo') return { success: false, message: 'Undo cannot be undone' };
  if (entry.undoneAt) return { success: false, message: 'Action has already been undone' };

  const payload = entry.undo;
  try {
    switch (payload.type) {
      case 'rename': {
        const node = await adapter.getNode(payload.id);
        if (!node) return { success: false, message: 'Node not found' };
        await adapter.rename(payload.id, payload.to);
        break;
      }
      case 'batch-rename': {
        const staged: { id: string; to: string; from: string }[] = [];
        try {
          for (const c of payload.changes) {
            await adapter.rename(c.id, '__rfiles_tmp_' + c.id);
            staged.push(c);
          }
          for (const c of payload.changes) {
            await adapter.rename(c.id, c.from);
          }
        } catch (err) {
          for (const c of staged) {
            try { await adapter.rename(c.id, c.to); } catch { /* best-effort rollback */ }
          }
          throw err;
        }
        break;
      }
      case 'move': {
        if (!Array.isArray(payload.moves)) {
          return { success: false, message: 'Cannot undo this older action' };
        }
        for (const m of payload.moves) {
          await adapter.move(m.id, m.fromParentId, m.fromName);
        }
        break;
      }
      case 'trash': {
        for (const id of payload.ids) {
          const node = await adapter.getNode(id);
          if (node) await adapter.trash(id);
        }
        break;
      }
      case 'restore': {
        for (const id of payload.ids) {
          const node = await adapter.getNode(id);
          if (node) await adapter.restore(id);
        }
        break;
      }
      case 'favorite': {
        if (!Array.isArray(payload.changes)) {
          return { success: false, message: 'Cannot undo this older action' };
        }
        for (const c of payload.changes) {
          const node = await adapter.getNode(c.id);
          if (node && node.favorite !== c.was) await adapter.toggleFavorite(c.id);
        }
        break;
      }
      case 'create': {
        for (const id of payload.ids) {
          const node = await adapter.getNode(id);
          if (node) await adapter.trash(id);
        }
        break;
      }
      default:
        return { success: false, message: 'Cannot undo this older action' };
    }
    await db.activity.update(entry.id, { undoneAt: Date.now() });
    await logActivity('undo', entry.nodeIds, `Undid: ${entry.label}`);
    emitEvent('rfiles:refresh');
    return { success: true, message: 'Undone' };
  } catch (e) {
    return { success: false, message: e instanceof Error ? e.message : 'Undo failed' };
  }
}

// ── Queries ──────────────────────────────────────────────

export async function getActivity(limit = 100): Promise<ActivityEntry[]> {
  const all = await db.activity.toArray();
  return all.sort((a, b) => b.at - a.at).slice(0, limit);
}

export async function getUndoableActivity(): Promise<ActivityEntry[]> {
  const all = await db.activity.toArray();
  return all.filter(e => e.undo && e.action !== 'undo' && !e.undoneAt).sort((a, b) => b.at - a.at);
}
