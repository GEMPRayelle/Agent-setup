#!/usr/bin/env node
// Claude Code status line: Lucian Statusline "Frames" (ref-frames).
// ./engine.js (https://lucianlabs.dev/statusline/spec/engine.js) decides how it looks.
// This file only turns the stdin JSON into the engine's state `s` and prints the cells as ANSI.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

// Icons kept from the previous statusline.sh; the original design shows the bare names.
const FOLDER_ICON = '📂 ', BRANCH_ICON = '🔀 ';
const MODEL_BADGE = 0xfa8a8a;   // light red behind the model name, paler than the warning red; the original is pink
// Palette names, not orange or red: those mean a limit warning in this design. The original draws every level gray.
const EFFORT_COLOR = { low: 'gray', medium: 'green', high: 'blue', xhigh: 'magenta', max: 'yellow' };
const STATE_FILE = path.join(__dirname, 'state', 'rate-limits.json');
// Seconds. The forecast rate comes from the last rateWindow of samples; "measuring" until they cover minSpan.
// The spec uses 30 min for both. The weekly % arrives in whole steps, so 30 min would read one step as 2 %/h and raise a false alarm.
const LIMITS = {
  five_hour: { length: 18000, rateWindow: 1800, minSpan: 600, sampleEvery: 60 },
  seven_day: { length: 604800, rateWindow: 86400, minSpan: 21600, sampleEvery: 600 }
};

/* ---------- state ---------- */
function gitInfo(dir) {
  const r = spawnSync('git', ['--no-optional-locks', '-C', dir, 'status', '--porcelain=v2', '--branch'],
    { encoding: 'utf8', timeout: 700, windowsHide: true, maxBuffer: 1 << 25 });
  if (r.status !== 0) return { branch: '', dirty: false };
  const lines = r.stdout.split('\n').filter(Boolean);
  const header = key => (lines.find(l => l.startsWith('# branch.' + key + ' ')) || '').slice(('# branch.' + key + ' ').length);
  const head = header('head');
  return { branch: head === '(detached)' ? header('oid').slice(0, 7) : head, dirty: lines.some(l => l[0] !== '#') };
}

// shortcut: rescans the whole transcript every run (26 MB takes 13 ms), remember the read offset if they reach hundreds of MB.
function readCompacts(file, now) {
  const out = [];
  try {
    const buf = fs.readFileSync(file), key = '"subtype":"compact_boundary"';
    for (let i = buf.indexOf(key), end; i >= 0; i = buf.indexOf(key, end)) {
      end = buf.indexOf(10, i);
      if (end < 0) end = buf.length;
      try {
        const j = JSON.parse(buf.toString('utf8', buf.lastIndexOf(10, i) + 1, end)), m = j.compactMetadata || {};
        if (j.type !== 'system' || j.subtype !== 'compact_boundary' || j.isSidechain) continue;
        out.push({ trigger: m.trigger, ago: Math.max(0, now - Date.parse(j.timestamp) / 1000), pre: m.preTokens || 0, post: m.postTokens || 0 });
      } catch { /* half-written line */ }
    }
  } catch { /* no transcript yet */ }
  return out;
}

// samples: [[time, used %, resets_at], ...], oldest first. Returns the values the design needs plus the samples to keep.
function limitState(name, raw, samples, now, active) {
  const { length, rateWindow, minSpan, sampleEvery } = LIMITS[name];
  const known = !!raw && Number.isFinite(raw.used_percentage) && raw.resets_at > now;
  let list = (samples || []).filter(x => x[2] > now && (!known || Math.abs(x[2] - raw.resets_at) < 3600));
  const last = list.at(-1);
  if (!known && !last) return { used: 0, reset: length, rate: null, wait: minSpan, list, added: false };
  const used = known ? raw.used_percentage : last[1], resetsAt = known ? raw.resets_at : last[2];
  // An idle session keeps reporting its old %, so only an active one records, and never below what another session just saw.
  const age = last ? now - last[0] : Infinity;
  const added = known && active && age >= sampleEvery && (age > rateWindow || used >= last[1]);
  if (added) list.push([now, used, resetsAt]);
  list = list.slice(Math.max(0, list.findLastIndex(x => x[0] <= now - rateWindow)));
  const span = list.length ? now - list[0][0] : 0;
  const rate = span < minSpan ? null : Math.max(0, (used - list[0][1]) / span * 3600);
  return { used, reset: resetsAt - now, rate, wait: rate === null ? minSpan - span : 0, list, added };
}

function readLimits(rateLimits, now, active) {
  let store = {};
  try { store = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) || {}; } catch { /* first run */ }
  const [h5, d7] = Object.keys(LIMITS).map(k => limitState(k, rateLimits[k], store[k], now, active));
  if (h5.added || d7.added) {
    const tmp = STATE_FILE + '.' + process.pid;
    try {
      fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify({ five_hour: h5.list, seven_day: d7.list }));
      fs.renameSync(tmp, STATE_FILE);
    } catch { try { fs.rmSync(tmp, { force: true }); } catch { /* next run samples again */ } }
  }
  return [h5, d7];
}

function isActive(transcript, now) {
  try { return now - fs.statSync(transcript).mtimeMs / 1000 < 120; } catch { return false; }
}

const folderOf = j => j.workspace?.current_dir || j.cwd || process.cwd();

function toState(j, now) {
  const dir = folderOf(j), git = gitInfo(dir), cw = j.context_window || {};
  const branch = git.branch || j.worktree?.branch, compacts = readCompacts(j.transcript_path, now);
  const [h5, d7] = readLimits(j.rate_limits || {}, now, isActive(j.transcript_path, now));
  return {
    model: j.model?.display_name || 'Claude', effort: j.effort?.level || '',
    folder: FOLDER_ICON + (path.basename(dir) || dir), branch: branch ? BRANCH_ICON + branch : '-', dirty: git.dirty,
    win: cw.context_window_size || 200000,
    ctxTok: cw.total_input_tokens || compacts.at(-1)?.post || 0,   // 0 right after a compact, until the next response
    h5: h5.used, h5Reset: h5.reset, h5Rate: h5.rate, d7: d7.used, d7Reset: d7.reset, d7Rate: d7.rate,
    measureLeft: h5.wait, d7MeasureLeft: d7.wait, compacts, elapsed: (j.cost?.total_duration_ms || 0) / 1000
  };
}

/* ---------- drawing ---------- */
const rgb = c => (c >> 16 & 255) + ';' + (c >> 8 & 255) + ';' + (c & 255);

function render(s, run, columns) {
  const L = require('./engine.js');
  const P = L.vp('dark'), avail = Math.max(1, Math.min(400, (columns || 120) - 4));   // layLine's scratch row is 400 cells
  const design = L.DESIGNS.find(d => d.id === 'ref-frames'), lines = design.build(s, P, run, avail);
  if (s.d7MeasureLeft) {
    // The design has one countdown for both cards. Take the weekly card's bottom border from a build with the weekly countdown.
    const span = segs => {
      const from = segs.findIndex((seg, i) => i > 0 && seg[0] === '╰─ ');
      return [from, segs.findIndex((seg, i) => i > from && seg[0].endsWith('╯')) + 1];
    };
    const bottom = lines.at(-1), weekly = design.build({ ...s, measureLeft: s.d7MeasureLeft }, P, run, avail).at(-1);
    const [from, to] = span(bottom);
    bottom.splice(from, to - from, ...weekly.slice(...span(weekly)));
  }
  for (const seg of lines[0]) if (seg[2] > 0) seg[2] = MODEL_BADGE;   // only the badge has a background here
  const effort = lines[0].find(seg => s.effort && seg[0] === '  ' + s.effort);
  if (effort) effort[1] = P[EFFORT_COLOR[s.effort]] ?? effort[1];
  const g = new L.Grid(avail, lines.length);
  lines.forEach((segs, y) => L.layLine(g, y, 0, avail, segs, L.THEMES.dark));
  return lines.map((_, y) => {
    let out = '', prev = '';
    for (let i = y * avail; i < (y + 1) * avail; i++) {
      if (g.w[i] === 2) continue;   // second half of a wide character
      const sgr = (g.b[i] ? '\x1b[1m' : '') + (g.fg[i] === -1 || g.fg[i] === P.label ? '' : '\x1b[38;2;' + rgb(g.fg[i]) + 'm') +
        (g.bg[i] === -1 ? '' : '\x1b[48;2;' + rgb(g.bg[i]) + 'm');
      if (sgr !== prev) out += (prev && '\x1b[0m') + sgr;
      out += g.ch[i];
      prev = sgr;
    }
    return (out + (prev && '\x1b[0m')).trimEnd();
  }).join('\n');
}

/* ---------- main ---------- */
function main() {
  let input = '', done = false;
  const finish = () => {
    if (done) return;
    done = true;
    let j = {}, out;
    try { j = JSON.parse(input) || {}; } catch { /* draw with defaults */ }
    try {
      const now = Math.floor(Date.now() / 1000);
      out = render(toState(j, now), now, Number(process.env.COLUMNS));
    } catch (e) {
      out = [j.model?.display_name || 'Claude', path.basename(String(folderOf(j))), 'statusline: ' + e.message.split('\n')[0]].join(' · ');
    }
    process.stdout.write(out + '\n', () => process.exit(0));
  };
  process.stdin.setEncoding('utf8').on('data', d => { input += d; }).on('end', finish).on('error', finish);
  setTimeout(finish, 1000);   // stdin never closed
}

if (require.main === module) main();
module.exports = { render, limitState, EFFORT_COLOR, MODEL_BADGE };
