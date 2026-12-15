import test from 'node:test';
import assert from 'node:assert/strict';
import { clearState, exportState, importState } from '../src/assets/library.js';

const dispatchedEvents = [];
globalThis.window = {
  dispatchEvent(event) {
    dispatchedEvents.push(event);
    return true;
  }
};

function entry(id, title, extra = {}) {
  return {
    store: 'steam',
    id,
    title,
    state: 'owned',
    confidence: 'exact-id',
    evidence: { type: 'test' },
    importedAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    ...extra
  };
}

function stateFile(items) {
  return {
    schema: 'bobdavies.deals/library/v1',
    generatedAt: '2025-01-01T00:00:00.000Z',
    agent: { name: 'test', version: '1' },
    items,
    preferences: []
  };
}

test('canonical state-file import merges into existing browser state instead of replacing it', () => {
  clearState();
  importState(stateFile([entry('1', 'Existing Game')]), { source: 'test-seed', merge: true });

  const result = importState(JSON.stringify(stateFile([
    entry('1', 'Existing Game'),
    entry('2', 'New Game')
  ])), { source: 'state-file-upload', merge: true });

  assert.equal(result.imported, 2);
  assert.equal(result.rejected, 0);
  assert.equal(result.merged, 2);
  assert.equal(result.changed, 1);
  const exported = exportState();
  assert.deepEqual(exported.items.map((item) => item.title).sort(), ['Existing Game', 'New Game']);
  assert.equal(exported.items.find((item) => item.id === '1').state, 'owned');
  assert.equal(exported.schema, 'bobdavies.deals/library/v1');
});

test('state-file merge does not clobber a newer existing row with an older transfer row', () => {
  clearState();
  importState(stateFile([entry('1', 'Existing Game', {
    state: 'ignored',
    confidence: 'manual',
    updatedAt: '2026-01-01T00:00:00.000Z'
  })]), { source: 'test-seed', merge: true });

  const result = importState(JSON.stringify(stateFile([entry('1', 'Existing Game', {
    state: 'owned',
    confidence: 'manual',
    updatedAt: '2025-01-01T00:00:00.000Z'
  })])), { source: 'state-file-upload', merge: true });

  assert.equal(result.changed, 0);
  assert.equal(result.merged, 1);
  assert.equal(exportState().items[0].state, 'ignored');
});
