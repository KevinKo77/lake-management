// Public-repository safeguard: private model code never returns; the pilot demonstration ships frozen outputs only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {scan} from '../scripts/check_proprietary.mjs';

const SNAP = 'lanova/markets/tennis/workspace/pilot-snapshot.json';

test('the repository passes the guard: no private model, calculator, acceptance package or source map is tracked', () => {
  assert.deepEqual(scan(), []);
  for (const f of ['lanova/markets/tennis/decision/pilot/vendor/model.js', 'lanova/markets/tennis/decision/pilot/engine.js', 'scripts/markets/tennis/pilot/pr35_reference.py', 'tests/fixtures/tennis/pilot/pr35-acceptance.json']) assert.equal(existsSync(f), false, f);
});

test('the guard refuses re-introduction by fingerprint, by code signature, by path and source maps', () => {
  const run = files => scan({tracked: () => Object.keys(files), read: p => Buffer.from(files[p])});
  assert.match(run({'a/b.js': 'const outcomes = (e, route, p, scenario, guardScenario) => 1;'}).join(' '), /cash-guard/);
  assert.match(run({'x.js': 'const admission = clamp((.57+.32*(event.cutoff-rank)/event.cutoff));'}).join(' '), /admission proxy/);
  assert.match(run({'lanova/markets/tennis/decision/pilot/vendor/anything.js': '// empty'}).join(' '), /vendored private model/);
  assert.match(run({'assets/app.js.map': '{}'}).join(' '), /source map/);
  assert.match(run({'docs/acc.json': '{"schemaVersion": "lanova.pr35.validation.v1"}'}).join(' '), /private acceptance package/);
  assert.deepEqual(run({'ok.js': 'export const x = 1;'}), []);
});

test('the public pilot snapshot holds fictional outputs only: no code, no model inputs, labelled hypothetical', () => {
  const raw = readFileSync(SNAP, 'utf8'), s = JSON.parse(raw);
  assert.equal(s.schema, 'lanova-tennis-pilot-snapshot-v1'); assert.match(s.notice, /HYPOTHETICAL/);
  assert.deepEqual(Object.keys(s).sort(), ['classification', 'explorer', 'notice', 'provenance', 'realDecision', 'schema', 'walkthrough']);
  assert.doesNotMatch(raw, /function|=>|admission|roundWin|cutoff|templates|permit/);
  assert.equal(s.explorer.rows.length, 9); for (const r of s.explorer.rows) assert.match(r.traceSha256, /^[0-9a-f]{64}$/);
  assert.deepEqual([s.walkthrough.byReserve[1500].early.expected.closingCash, s.walkthrough.byReserve[1500].preserve.expected.closingCash, s.walkthrough.byReserve[2000].early.expected.closingCash], [3900, 4256, 4100]);
});

test('the workspace computes nothing for the pilot: it imports no pilot module and fetches only the snapshot', () => {
  const app = readFileSync('lanova/markets/tennis/workspace/app.js', 'utf8');
  assert.doesNotMatch(app, /decision\/pilot\//); assert.match(app, /fetch\('pilot-snapshot\.json'/);
});
