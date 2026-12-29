'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const source = readFileSync(join(__dirname, '../frontend/dashboard/app.js'), 'utf8');

async function examine(payload) {
  const elements = new Map();
  const element = () => ({
    firstChild: {}, rows: [], replaceChildren() { this.rows = []; },
    append(child) { this.rows.push(child); }, addEventListener() {},
    focus() {}, removeAttribute() {}
  });
  const get = id => {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  };
  vm.runInNewContext(source, {
    document: { getElementById: get, createElement: element, createTextNode: value => value },
    window: { addEventListener() {}, resolveAgriShieldApiOrigin: () => 'http://127.0.0.1:8000' }, localStorage: { getItem() { return null; } },
    URL: { createObjectURL() { return 'blob:fixture'; }, revokeObjectURL() {} },
    Image: class { naturalWidth = 1; naturalHeight = 1; async decode() {} },
    AbortSignal, AbortController, setTimeout, clearTimeout,
    FormData: class { append() {} },
    fetch: async () => ({ ok: true, json: async () => payload })
  });
  get('photo-file').onchange({ target: { files: [{ type: 'image/png', size: 64 }] } });
  await new Promise(setImmediate);
  await get('analyze').onclick();
  return [get('result-title').textContent, get('predictions').hidden,
    get('save-exam-date').disabled, get('analyze').disabled];
}

const good = {
  predicted_class: 'Fixture_A', confidence: 0.8,
  top_3_predictions: [
    { class: 'Fixture_A', confidence: 0.8 },
    { class: 'Fixture_B', confidence: 0.2 }
  ]
};

test('contradictory or malformed rank details are unavailable and leave photo selected', async () => {
  for (const list of [
    [{ class: 'Fixture_B', confidence: 0.9 }, good.top_3_predictions[0]],
    [], null,
    [good.top_3_predictions[0], { class: 'Fixture_A', confidence: 0.1 }],
    [{ class: 'Fixture_A', confidence: 0.7 }],
    [good.top_3_predictions[0], { class: 'Fixture_B', confidence: 0.9 }],
    [good.top_3_predictions[0], { class: 'Fixture_B', confidence: -1 }],
    [good.top_3_predictions[0], { class: 'Fixture A', confidence: 0.1 }],
    [good.top_3_predictions[0], { class: 'Fixture_B', confidence: 0.4 }],
    [good.top_3_predictions[0], { class: 'Fixture_B', confidence: 0.05 }, { class: 'Fixture_C', confidence: 0.1 }],
    [good.top_3_predictions[0], { class: '_   _', confidence: 0.1 }]
  ]) {
    assert.deepEqual(await examine({ ...good, top_3_predictions: list }),
      ['Result unavailable', true, true, false]);
  }
});

test('valid ranks and the existing legacy single-result path remain usable', async () => {
  assert.deepEqual(await examine(good), ['Fixture A', false, false, false]);
  assert.deepEqual(await examine({ ...good, top_3_predictions: [
    good.top_3_predictions[0], { class: 'Fixture_B', confidence: 0.20005 }
  ] }), ['Fixture A', false, false, false]);
  assert.deepEqual(await examine({ predicted_class: 'Fixture_A', confidence: 0.8 }),
    ['Fixture A', false, false, false]);
  const tied = {
    ...good, confidence: 0.45,
    top_3_predictions: [{ class: 'Fixture_A', confidence: 0.45 }, { class: 'Fixture_B', confidence: 0.45 }]
  };
  assert.deepEqual(await examine(tied), ['Inconclusive result', false, false, false]);
});
