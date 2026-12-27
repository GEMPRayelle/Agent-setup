// node ~/.claude/statusline/lucian-ref-frames.test.js
'use strict';
const assert = require('assert');
const L = require('./engine.js');
const { render, limitState, EFFORT_COLOR, MODEL_BADGE } = require('./lucian-ref-frames.js');
const P = L.vp('dark'), design = L.DESIGNS.find(d => d.id === 'ref-frames');

// ANSI text -> one entry per cell: char, fg, bg, bold
function parse(line) {
  const cells = []; let fg = -1, bg = -1, b = 0;
  for (const [, code, ch] of line.matchAll(/\x1b\[([\d;]*)m|([^\x1b])/gu)) {
    if (code === undefined) { cells.push([ch, fg, bg, b]); if (L.isWide(ch.codePointAt(0))) cells.push(['', fg, bg, b]); continue; }
    const n = code.split(';').map(Number), c = n[2] << 16 | n[3] << 8 | n[4];
    if (code === '0') { fg = bg = -1; b = 0; } else if (code === '1') b = 1;
    else if (n[0] === 38 && n[1] === 2) fg = c; else if (n[0] === 48 && n[1] === 2) bg = c; else assert.fail('unexpected SGR ' + code);
  }
  return cells;
}
// build()'s segments -> the same cells, written without layLine so both are checked
function expand(segs) {
  return segs.flatMap(s => {
    if (!s.gauge) return [...s[0]].flatMap(ch => { const c = [s[1] === P.label ? -1 : s[1], s[2] ?? -1, s[3] ? 1 : 0]; return L.isWide(ch.codePointAt(0)) ? [[ch, ...c], ['', ...c]] : [[ch, ...c]]; });
    const [n, used, pred, c, ghost, empty] = s.gauge, at = v => Math.round(Math.max(0, Math.min(100, v)) / 100 * n);
    return Array.from({ length: n }, (_, i) => [i < Math.max(at(used), at(pred)) ? '▰' : '▱', i < at(used) ? c : i < at(pred) ? ghost : empty, -1, 0]);
  });
}
let cellCount = 0;
for (const effort of [...Object.keys(EFFORT_COLOR), 'other', '']) for (const scenario of Object.keys(L.SCEN)) for (const columns of [120, 80, 100]) for (const run of [0, 1]) {
  const s = { ...L.makeState(scenario), effort }, want = design.build(s, P, run, columns - 4), got = render(s, run, columns).split('\n');
  assert.equal(got.length, want.length);
  // the intended differences from the design: the badge and effort colours
  for (const x of want[0]) if (x[2] > 0) x[2] = MODEL_BADGE;
  const seg = want[0].find(x => effort && x[0] === '  ' + effort);
  if (seg && EFFORT_COLOR[effort]) seg[1] = P[EFFORT_COLOR[effort]];
  want.forEach((segs, y) => {
    const a = parse(got[y]), e = expand(segs), where = `${scenario} ${columns} run${run} line${y}`;
    if (e.length > columns - 4) { assert.equal(a.at(-1)[0], '…', where); e.length = a.length = a.length - 1; }
    assert.deepEqual(a, e, where); cellCount += e.length;
  });
}

// forecast samples
const t = 1e6, reset = t + 9000, raw = u => ({ used_percentage: u, resets_at: reset });
assert.deepEqual([limitState('five_hour', undefined, undefined, t, true)].map(x => [x.used, x.reset, x.rate, x.wait])[0], [0, 18000, null, 600]);
assert.equal(limitState('five_hour', raw(20), [[t - 180, 19, reset]], t, true).wait, 420);
assert.equal(limitState('five_hour', raw(25), [[t - 1800, 20, reset]], t, true).rate, 10);
assert.equal(limitState('five_hour', raw(20), [[t - 7200, 20, reset]], t, false).rate, 0);
assert.equal(limitState('five_hour', raw(20), [[t - 300, 40, reset]], t, true).added, false);          // stale session next to a busy one
assert.equal(limitState('five_hour', raw(5), [[t - 900, 90, t - 60]], t, true).rate, null);            // window rolled over
assert.equal(limitState('five_hour', undefined, [[t - 900, 33, reset]], t, true).used, 33);            // new session, no response yet
// weekly: 24 h of samples, so one whole-number step is no alarm
const week = t + 442663, weekly = (u, samples) => limitState('seven_day', { used_percentage: u, resets_at: week }, samples, t, true);
assert.equal(weekly(2, [[t - 1800, 1, week]]).wait, 19800);
assert.equal(L.forecast(2, weekly(2, [[t - 21600, 1, week]]).rate, 442663).kind, 'ok');
assert.equal(weekly(26, [[t - 172800, 1, week], [t - 86400, 2, week], [t - 600, 26, week]]).rate, 1);
// each card shows its own countdown, and every line keeps its width
for (const columns of [120, 100, 80]) for (const h5Rate of [null, 9]) {
  const s = { ...L.makeState('fresh'), h5Rate, d7MeasureLeft: 19800 }, got = render(s, 0, columns).split('\n').map(parse);
  const bottom = got[3].map(c => c[0]).join('');
  assert.ok(bottom.includes('330분 뒤') && bottom.includes('7분 뒤') === (h5Rate === null), bottom);
  assert.ok(got.slice(1).every(l => l.length === got[1].length), 'width ' + columns);
}
console.log('ok,', cellCount, 'cells compared');
