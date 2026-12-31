import { taskReducer, recoverTasksOnLoad, makeUndoPayload, pruneActivity, type Task, type TaskEvent, type ActivityEntry } from '../src/core/tasks/types';

let passed = 0;
let failed = 0;
const failures: string[] = [];

function test(name: string, fn: () => boolean) {
  try {
    if (fn()) { console.log(`PASS: ${name}`); passed++; }
    else { console.log(`FAIL: ${name}`); failed++; failures.push(name); }
  } catch (e) {
    console.log(`ERROR: ${name} — ${(e as Error).message}`); failed++; failures.push(name);
  }
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    kind: 'extract',
    label: 'Test task',
    state: 'queued',
    progress: 0,
    createdAt: Date.now(),
    ...overrides,
  };
}

console.log('=== TASK REDUCER TESTS ===\n');

test('queued -> running (START) is legal', () => {
  const t = makeTask({ state: 'queued' });
  const result = taskReducer(t, { type: 'START', at: Date.now() });
  return result.state === 'running' && result.startedAt !== undefined;
});

test('running -> done (DONE) is legal', () => {
  const t = makeTask({ state: 'running' });
  const result = taskReducer(t, { type: 'DONE', at: Date.now(), summary: 'done!' });
  return result.state === 'done' && result.progress === 1 && result.resultSummary === 'done!';
});

test('running -> failed (FAIL) is legal', () => {
  const t = makeTask({ state: 'running' });
  const result = taskReducer(t, { type: 'FAIL', at: Date.now(), code: 'CORRUPT', message: 'bad' });
  return result.state === 'failed' && result.errorCode === 'CORRUPT';
});

test('running -> cancelled (CANCEL) is legal', () => {
  const t = makeTask({ state: 'running' });
  const result = taskReducer(t, { type: 'CANCEL', at: Date.now() });
  return result.state === 'cancelled';
});

test('queued -> cancelled (CANCEL) is legal', () => {
  const t = makeTask({ state: 'queued' });
  const result = taskReducer(t, { type: 'CANCEL', at: Date.now() });
  return result.state === 'cancelled';
});

test('ILLEGAL: done -> running (START) is rejected', () => {
  const t = makeTask({ state: 'done' });
  const result = taskReducer(t, { type: 'START', at: Date.now() });
  return result.state === 'done'; // unchanged
});

test('ILLEGAL: done -> running via any event is rejected', () => {
  const t = makeTask({ state: 'done' });
  const events: TaskEvent[] = [
    { type: 'START', at: Date.now() },
    { type: 'PROGRESS', progress: 0.5 },
    { type: 'DONE', at: Date.now() },
  ];
  return events.every(e => taskReducer(t, e).state === 'done');
});

test('ILLEGAL: cancelled -> running is rejected', () => {
  const t = makeTask({ state: 'cancelled' });
  const result = taskReducer(t, { type: 'START', at: Date.now() });
  return result.state === 'cancelled';
});

test('ILLEGAL: failed -> running is rejected', () => {
  const t = makeTask({ state: 'failed' });
  const result = taskReducer(t, { type: 'START', at: Date.now() });
  return result.state === 'failed';
});

test('PROGRESS only works when running', () => {
  const queued = makeTask({ state: 'queued' });
  const running = makeTask({ state: 'running' });
  const done = makeTask({ state: 'done' });
  return taskReducer(queued, { type: 'PROGRESS', progress: 0.5 }).progress === 0
    && taskReducer(running, { type: 'PROGRESS', progress: 0.5 }).progress === 0.5
    && taskReducer(done, { type: 'PROGRESS', progress: 0.5 }).progress === 0;
});

test('PROGRESS clamps to [0, 1]', () => {
  const t = makeTask({ state: 'running' });
  return taskReducer(t, { type: 'PROGRESS', progress: 1.5 }).progress === 1
    && taskReducer(t, { type: 'PROGRESS', progress: -0.5 }).progress === 0;
});

test('INTERRUPT only works on running tasks', () => {
  const running = makeTask({ state: 'running' });
  const queued = makeTask({ state: 'queued' });
  const done = makeTask({ state: 'done' });
  return taskReducer(running, { type: 'INTERRUPT' }).state === 'interrupted'
    && taskReducer(queued, { type: 'INTERRUPT' }).state === 'queued'
    && taskReducer(done, { type: 'INTERRUPT' }).state === 'done';
});

test('CANCEL_QUEUED only works on queued tasks', () => {
  const queued = makeTask({ state: 'queued' });
  const running = makeTask({ state: 'running' });
  return taskReducer(queued, { type: 'CANCEL_QUEUED' }).state === 'cancelled'
    && taskReducer(running, { type: 'CANCEL_QUEUED' }).state === 'running';
});

console.log('\n=== RECOVERY ON LOAD TESTS ===\n');

test('running tasks become interrupted on load', () => {
  const tasks = [makeTask({ id: 't1', state: 'running' })];
  const recovered = recoverTasksOnLoad(tasks);
  return recovered[0].state === 'interrupted';
});

test('queued tasks become cancelled on load', () => {
  const tasks = [makeTask({ id: 't1', state: 'queued' })];
  const recovered = recoverTasksOnLoad(tasks);
  return recovered[0].state === 'cancelled';
});

test('done/failed/cancelled tasks unchanged on load', () => {
  const tasks = [
    makeTask({ id: 't1', state: 'done' }),
    makeTask({ id: 't2', state: 'failed' }),
    makeTask({ id: 't3', state: 'cancelled' }),
    makeTask({ id: 't4', state: 'interrupted' }),
  ];
  const recovered = recoverTasksOnLoad(tasks);
  return recovered.every(t => ['done', 'failed', 'cancelled', 'interrupted'].includes(t.state));
});

console.log('\n=== UNDO PAYLOAD TESTS ===\n');

test('rename generates correct undo payload', () => {
  const payload = makeUndoPayload('rename', {
    nodeIds: ['n1'],
    previousName: 'old.txt',
    newName: 'new.txt',
  });
  return payload?.type === 'rename'
    && payload.id === 'n1'
    && payload.from === 'new.txt'
    && payload.to === 'old.txt';
});

test('move generates correct undo payload (reversed, array shape)', () => {
  const payload = makeUndoPayload('move', {
    nodeIds: ['n1'],
    moves: [{ id: 'n1', fromParentId: 'folder-b' }],
  });
  return payload?.type === 'move'
    && Array.isArray(payload.moves)
    && payload.moves[0].id === 'n1'
    && payload.moves[0].fromParentId === 'folder-b';
});

test('trash generates undo payload', () => {
  const payload = makeUndoPayload('trash', { nodeIds: ['n1', 'n2'] });
  return payload?.type === 'trash' && payload.ids.length === 2;
});

test('restore generates undo payload', () => {
  const payload = makeUndoPayload('restore', { nodeIds: ['n1'] });
  return payload?.type === 'restore' && payload.ids[0] === 'n1';
});

test('favorite generates undo payload with previous state (array shape)', () => {
  const payload = makeUndoPayload('favorite', {
    nodeIds: ['n1'],
    favoriteChanges: [{ id: 'n1', was: false }],
  });
  return payload?.type === 'favorite'
    && Array.isArray(payload.changes)
    && payload.changes[0].id === 'n1'
    && payload.changes[0].was === false;
});

test('create generates undo payload (undo = trash)', () => {
  const payload = makeUndoPayload('create', { nodeIds: ['n1', 'n2'] });
  return payload?.type === 'create' && payload.ids.length === 2;
});

test('extract generates undo payload (undo = trash created)', () => {
  const payload = makeUndoPayload('extract', { nodeIds: ['n1'] });
  return payload?.type === 'create' && payload.ids[0] === 'n1';
});

test('compress generates undo payload (undo = trash created)', () => {
  const payload = makeUndoPayload('compress', { nodeIds: ['n1'] });
  return payload?.type === 'create';
});

test('import generates undo payload (undo = trash created)', () => {
  const payload = makeUndoPayload('import', { nodeIds: ['n1'] });
  return payload?.type === 'create';
});

test('copy IS undoable (undo = trash the copy)', () => {
  const payload = makeUndoPayload('copy', { nodeIds: ['n1'] });
  return payload?.type === 'create' && payload.ids[0] === 'n1';
});

test('permanent-delete is NOT undoable', () => {
  const payload = makeUndoPayload('permanent-delete', { nodeIds: ['n1'] });
  return payload === undefined;
});

test('undo is NOT undoable (no loops)', () => {
  const payload = makeUndoPayload('undo', { nodeIds: ['n1'] });
  return payload === undefined;
});

console.log('\n=== ACTIVITY PRUNING TESTS ===\n');

function makeActivity(at: number): ActivityEntry {
  return { id: `a-${at}`, at, action: 'create', nodeIds: [], label: 'test' };
}

test('pruneActivity keeps latest 500', () => {
  const entries = Array.from({ length: 600 }, (_, i) => makeActivity(i));
  const pruned = pruneActivity(entries, 500);
  return pruned.length === 500
    && pruned[0].at === 599 // newest first
    && pruned[499].at === 100; // oldest kept
});

test('pruneActivity does nothing when under limit', () => {
  const entries = [makeActivity(1), makeActivity(2), makeActivity(3)];
  const pruned = pruneActivity(entries, 500);
  return pruned.length === 3;
});

test('pruneActivity with custom limit', () => {
  const entries = Array.from({ length: 10 }, (_, i) => makeActivity(i));
  const pruned = pruneActivity(entries, 3);
  return pruned.length === 3 && pruned[0].at === 9 && pruned[2].at === 7;
});

console.log(`\n=== RESULTS: ${passed} PASS, ${failed} FAIL ===`);
if (failures.length) console.log('FAILURES:\n' + failures.join('\n'));
process.exit(failed > 0 ? 1 : 0);
