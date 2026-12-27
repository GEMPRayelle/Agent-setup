// Lucian Statusline spec: every design and the helpers they share (https://lucianlabs.dev/statusline/).
// Usage in node: const L = require('./engine.js'); const lines = L.DESIGNS.find(d => d.id === 't6').build(L.makeState('calm'), L.vp('dark'), 0, 116);
// Colours are 24-bit integers (0xRRGGBB). P.label means "no colour": print no SGR code for it.
// lucian-statusline engine: every design and the helpers they share. No DOM, runs in node and the browser.
// Source: research_notes/claude statusline 모음/lucian-statusline 갤러리 v14 (44종).html (copied 2026-12-21).
// A design is DESIGNS.push({ id, family, name, ko, lede, build(s, P, run, avail) }); build returns lines,
// each a list of segments [text, fg, bg, bold] (bg -1 = none) or { gauge: [...] }. layLine turns segments into cells.
'use strict';
// lucian-statusline engine.
// Pure helpers shared by the preview page and the node harness. No DOM.
// A design file pushes objects into DESIGNS and builds lines from these helpers.

/* ---------- color ---------- */
const hx = s => parseInt(s.slice(1), 16);
function mix(a, b, k) {
  k = Math.max(0, Math.min(1, k));
  const ar = a >> 16 & 255, ag = a >> 8 & 255, ab = a & 255, br = b >> 16 & 255, bg = b >> 8 & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * k) << 16) | (Math.round(ag + (bg - ag) * k) << 8) | Math.round(ab + (bb - ab) * k);
}

/* ---------- width (Korean = 2 cells) ---------- */
// Emoji that terminals draw 2 cells wide without a variation selector (Emoji_Presentation, East Asian Width W).
const WIDE_EMOJI_BMP = new Set([0x231A, 0x231B, 0x23E9, 0x23EA, 0x23EB, 0x23EC, 0x23F0, 0x23F3, 0x25FD, 0x25FE, 0x2614, 0x2615, 0x267F, 0x2693, 0x26A1,
  0x26AA, 0x26AB, 0x26BD, 0x26BE, 0x26C4, 0x26C5, 0x26CE, 0x26D4, 0x26EA, 0x26F2, 0x26F3, 0x26F5, 0x26FA, 0x26FD, 0x2705, 0x270A, 0x270B, 0x2728,
  0x274C, 0x274E, 0x2753, 0x2754, 0x2755, 0x2757, 0x2795, 0x2796, 0x2797, 0x27B0, 0x27BF, 0x2B1B, 0x2B1C, 0x2B50, 0x2B55]);
function isWideEmoji(cp) {
  return WIDE_EMOJI_BMP.has(cp) || (cp >= 0x1F300 && cp <= 0x1F320) || (cp >= 0x1F32D && cp <= 0x1F335) || (cp >= 0x1F337 && cp <= 0x1F37C) ||
    (cp >= 0x1F37E && cp <= 0x1F393) || (cp >= 0x1F3A0 && cp <= 0x1F3CA) || (cp >= 0x1F3CF && cp <= 0x1F3D3) || (cp >= 0x1F3E0 && cp <= 0x1F3F0) ||
    (cp >= 0x1F3F8 && cp <= 0x1F43E) || cp === 0x1F440 || (cp >= 0x1F442 && cp <= 0x1F4FC) || (cp >= 0x1F4FF && cp <= 0x1F53D) ||
    (cp >= 0x1F54B && cp <= 0x1F54E) || (cp >= 0x1F550 && cp <= 0x1F567) || cp === 0x1F57A || cp === 0x1F595 || cp === 0x1F596 || cp === 0x1F5A4 ||
    (cp >= 0x1F5FB && cp <= 0x1F64F) || (cp >= 0x1F680 && cp <= 0x1F6C5) || cp === 0x1F6CC || (cp >= 0x1F6D0 && cp <= 0x1F6D2) ||
    (cp >= 0x1F6D5 && cp <= 0x1F6D7) || (cp >= 0x1F6EB && cp <= 0x1F6EC) || (cp >= 0x1F6F4 && cp <= 0x1F6FC) || (cp >= 0x1F7E0 && cp <= 0x1F7EB) ||
    (cp >= 0x1F90C && cp <= 0x1F93A) || (cp >= 0x1F93C && cp <= 0x1F945) || (cp >= 0x1F947 && cp <= 0x1F9FF) || (cp >= 0x1FA70 && cp <= 0x1FAFF);
}
function isWide(cp) {
  return (cp >= 0x1100 && cp <= 0x115F) || (cp >= 0x2E80 && cp <= 0xA4CF) || (cp >= 0xAC00 && cp <= 0xD7A3) ||
    (cp >= 0xF900 && cp <= 0xFAFF) || (cp >= 0xFE30 && cp <= 0xFE4F) || (cp >= 0xFF00 && cp <= 0xFF60) || (cp >= 0xFFE0 && cp <= 0xFFE6) || isWideEmoji(cp);
}
function strW(s) { let w = 0; for (const c of s) w += isWide(c.codePointAt(0)) ? 2 : 1; return w; }
const padW = (s, w) => s + ' '.repeat(Math.max(0, w - strW(s)));
const padStartW = (s, w) => ' '.repeat(Math.max(0, w - strW(s))) + s;

/* ---------- formatting ---------- */
function fmtK(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  return String(Math.round(n));
}
function fmtReset(s) {               // 1h40m, 1d4h, 12m
  s = Math.max(0, Math.round(s));
  const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  if (d) return d + 'd' + h + 'h';
  if (h) return h + 'h' + String(m).padStart(2, '0') + 'm';
  return Math.max(1, m) + 'm';
}
function fmtElapsed(s) {             // 3h18m, 8m47s, 9s
  s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), ss = s % 60;
  if (h) return h + 'h' + String(m).padStart(2, '0') + 'm';
  if (m) return m + 'm' + String(ss).padStart(2, '0') + 's';
  return ss + 's';
}
function fmtAgo(s) { if (s < 60) return '방금'; if (s < 3600) return Math.floor(s / 60) + '분 전'; const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h + 'h' + String(m).padStart(2, '0') + 'm 전'; }
function fmtSpan(s) {                // 51분, 1시간 20분, 1일 4시간
  s = Math.max(0, s);
  if (s < 3600) return Math.max(1, Math.round(s / 60)) + '분';
  if (s < 86400) { const h = Math.floor(s / 3600), m = Math.round(s % 3600 / 60); return h + '시간' + (m ? ' ' + m + '분' : ''); }
  const d = Math.floor(s / 86400), h = Math.round(s % 86400 / 3600); return d + '일' + (h ? ' ' + h + '시간' : '');
}
function fmtSpanShort(s) { s = Math.max(0, s); if (s < 3600) return Math.max(1, Math.round(s / 60)) + '분'; if (s < 86400) return Math.round(s / 3600) + '시간'; return Math.round(s / 86400) + '일'; }
function fmtHMS(s) {                 // 00:51:25, 1일 04:00:00
  s = Math.max(0, Math.floor(s));
  const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), ss = s % 60;
  const hms = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(ss).padStart(2, '0');
  return d ? d + '일 ' + hms : hms;
}
const fmtMin = s => Math.max(1, Math.ceil(s / 60)) + '분';

/* ---------- vivid palette (the user's current statusline colours) ---------- */
const THEMES = {
  dark: { bg: hx('#1b1e1a'), fg: hx('#d9dccf'), rule: hx('#343930'), tool: hx('#c3ea4a'), prompt: hx('#d7fa68') },
  light: { bg: hx('#f7f7f2'), fg: hx('#26292b'), rule: hx('#d3d6ca'), tool: hx('#4d7c0f'), prompt: hx('#3f6212') }
};
// P.label = text with no colour set. Claude Code draws such text dim, so it reads as soft grey.
// Extra hues for designs that want their own colour identity. Same names in both themes; light values are darker so they read on a light background.
const EXTRA = {
  dark: { pink: '#f472b6', rose: '#fb7185', magenta: '#e879f9', yellow: '#facc15', amber: '#fbbf24', peach: '#fdba74', lime: '#a3e635', emerald: '#34d399',
    mint: '#6ee7b7', sky: '#38bdf8', blue: '#60a5fa', indigo: '#818cf8', lavender: '#c4b5fd', ice: '#a5f3fc', coral: '#ff8a70', navy: '#1e3a8a', white: '#ffffff' },
  light: { pink: '#db2777', rose: '#e11d48', magenta: '#c026d3', yellow: '#a16207', amber: '#d97706', peach: '#c2410c', lime: '#4d7c0f', emerald: '#047857',
    mint: '#059669', sky: '#0369a1', blue: '#2563eb', indigo: '#4f46e5', lavender: '#7c3aed', ice: '#0e7490', coral: '#dc4a2a', navy: '#1e3a8a', white: '#ffffff' }
};
function vp(themeKey) {
  const th = THEMES[themeKey];
  const base = themeKey === 'dark'
    ? { bg: th.bg, badge: hx('#a3e635'), ink: hx('#111827'), bright: hx('#f3f4f6'), dim: hx('#b4bac4'), gray: hx('#7c8290'),
      empty: hx('#3f4350'), tile: hx('#2c313a'), cyan: hx('#22d3ee'), violet: hx('#a78bfa'), teal: hx('#2dd4bf'), orange: hx('#fb923c'), red: hx('#f87171'), green: hx('#4ade80'), label: mix(th.fg, th.bg, 0.45) }
    : { bg: th.bg, badge: hx('#a3e635'), ink: hx('#111827'), bright: hx('#111827'), dim: hx('#4b5563'), gray: hx('#6b7280'),
      empty: hx('#c9cdd4'), tile: hx('#e3e5e9'), cyan: hx('#0891b2'), violet: hx('#7c3aed'), teal: hx('#0d9488'), orange: hx('#ea580c'), red: hx('#dc2626'), green: hx('#16a34a'), label: mix(th.fg, th.bg, 0.45) };
  for (const [k, v] of Object.entries(EXTRA[themeKey])) base[k] = hx(v);
  base.dark = themeKey === 'dark';
  return base;
}
// Soft background made from a hue (for chips, tiles, row highlights). k closer to 1 = closer to the terminal background.
const tint = (c, P, k = 0.78) => mix(c, P.bg, k);
// Highlight = a pale tint of the hue behind, the hue itself as text. Every chip, tab and filled cell uses this pair:
// never a solid block of colour with dark text on it, so a warning stands out without shouting and neighbouring rows never fuse into one slab.
const hiBg = (hue, P) => mix(hue, P.bg, P.dark ? 0.78 : 0.86);
const hiFg = (hue, P) => P.dark ? hue : mix(hue, P.ink, 0.3);
const hiDim = (hue, P) => mix(hiFg(hue, P), hiBg(hue, P), 0.5);   // blink-off state of a highlight: only the text dims, the background stays
// Readable text colour on top of a filled background colour.
function onColor(c, P) { const r = c >> 16 & 255, g = c >> 8 & 255, b = c & 255; return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? P.ink : P.white; }
const warnBy = (p, base, P) => p >= 90 ? P.red : p >= 70 ? P.orange : base;
// Usage bar for one limit on a 0-100% scale across W cells, so its length always matches the % beside it:
// solid = used so far, ● = now, dotted = room left, ┤ = 100%. No forecast drawn on the bar: the forecast is written in words beside it.
// The solid part turns orange when the forecast is tight and red when it runs out before the reset. Always W + 2 cells.
function usageAxis(used, f, acc, W, P, run, o = {}) {
  const cell = v => Math.max(0, Math.min(W, Math.round(Math.max(0, Math.min(100, v)) / 100 * W)));
  let u = cell(used); if (used > 0 && u === 0) u = 1;
  const solid = f.kind === 'out' ? P.red : f.kind === 'tight' ? P.orange : f.kind === 'idle' ? P.gray : o.quiet ? mix(acc, P.bg, 0.3) : acc;
  const segs = [];
  if (u) segs.push(['━'.repeat(u), solid]);
  segs.push(['●', P.bright]);
  if (W - u) segs.push(['┄'.repeat(W - u), P.empty]);
  segs.push(['┤', P.gray]);
  return segs;
}

/* ---------- demo session data ---------- */
// Every field here is something a real statusline can get: stdin JSON, its own saved samples, or the transcript file.
const BASE = { model: 'Opus 5.5', effort: 'xhigh', folder: 'my-app', branch: 'feature/auth', dirty: false, win: 600000 };
const SCEN = {
  fresh: { ctxTok: 31200, h5: 12.4, h5Reset: 16800, h5Rate: null, d7: 22.1, d7Reset: 198000, d7Rate: null, measureLeft: 420, compacts: [], elapsed: 180 },
  calm: { ctxTok: 94400, h5: 32.0, h5Reset: 3660, h5Rate: 9.0, d7: 18.0, d7Reset: 198000, d7Rate: 0.25, measureLeft: 0, compacts: [], elapsed: 527 },
  tight: { ctxTok: 288000, h5: 71.0, h5Reset: 6000, h5Rate: 16.0, d7: 41.0, d7Reset: 280800, d7Rate: 0.6, measureLeft: 0, elapsed: 7420,
    compacts: [{ trigger: 'auto', ago: 4320, pre: 512000, post: 24100 }] },
  out: { ctxTok: 162000, h5: 82.0, h5Reset: 6000, h5Rate: 21.0, d7: 64.0, d7Reset: 100800, d7Rate: 1.6, measureLeft: 0, elapsed: 11880,
    compacts: [{ trigger: 'auto', ago: 9000, pre: 506000, post: 22800 }, { trigger: 'manual', ago: 5400, pre: 530400, post: 21500 }, { trigger: 'auto', ago: 720, pre: 505900, post: 23900 }] },
  after: { ctxTok: 21500, h5: 47.0, h5Reset: 9000, h5Rate: 9.0, d7: 29.0, d7Reset: 251000, d7Rate: 0.4, measureLeft: 0, elapsed: 9300,
    compacts: [{ trigger: 'auto', ago: 5400, pre: 507100, post: 22000 }, { trigger: 'auto', ago: 8, pre: 505900, post: 21500 }] }
};
function makeState(k) { return JSON.parse(JSON.stringify(Object.assign({}, BASE, SCEN[k]))); }
function tick(L, dt) {
  L.elapsed += dt; L.h5Reset = Math.max(0, L.h5Reset - dt); L.d7Reset = Math.max(0, L.d7Reset - dt);
  if (L.h5Rate) L.h5 = Math.min(100, L.h5 + L.h5Rate * dt / 3600);
  if (L.d7Rate) L.d7 = Math.min(100, L.d7 + L.d7Rate * dt / 3600);
  for (const c of L.compacts) c.ago += dt;
  if (L.measureLeft > 0) { L.measureLeft = Math.max(0, L.measureLeft - dt); if (L.measureLeft === 0) { L.h5Rate = 5.2; L.d7Rate = 0.3; } }
}

/* ---------- forecast and facts ---------- */
// rate = %/hour from the last 30 min of samples. kind: measuring | idle | ok (<75% at reset) | tight (75-99%) | out (>=100%: eta = seconds until 100%, blocked = seconds stuck before reset)
function forecast(used, rate, resetSec) {
  if (rate == null) return { kind: 'measuring' };
  if (rate <= 0.05) return { kind: 'idle', at: used };
  const at = used + rate * resetSec / 3600, shown = Math.round(at);
  if (shown < 75) return { kind: 'ok', at, rate };
  if (shown < 100) return { kind: 'tight', at, rate };
  const eta = (100 - used) / rate * 3600;
  return { kind: 'out', eta, blocked: Math.max(0, resetSec - eta), rate };
}
function facts(s) {
  const pc = Math.round(s.ctxTok / s.win * 100), cs = s.compacts, n = cs.length, last = n ? cs[n - 1] : null;
  return { f5: forecast(s.h5, s.h5Rate, s.h5Reset), f7: forecast(s.d7, s.d7Rate, s.d7Reset), pc, left: Math.max(0, s.win - s.ctxTok),
    n, last, justNow: !!last && last.ago < 60, autoN: cs.filter(c => c.trigger === 'auto').length, mark: s.dirty ? '*' : '✓' };
}

/* ---------- segments ---------- */
// A line is an array of segments. A segment is either
//   [text, fg, bg, bold]   fg/bg are colour ints from P (bg -1 = none), bold 1/0, bg and bold optional
//   { gauge: [n, used%, predicted%, colour, ghostColour, emptyColour] }  drawn as n cells of ▰ (used, then ghost up to predicted) and ▱ (empty)
const segW = segs => segs.reduce((w, s) => w + (s.gauge ? s.gauge[0] : strW(s[0])), 0);
const pick = (avail, tiers) => tiers.find(t => segW(t) <= avail) || tiers[tiers.length - 1];   // first tier that fits
const on = run => run % 2 === 0;                                                                  // blink phase, flips every second
const SEP = P => ['  │  ', P.gray];
const LIMITS = (s, X, P) => [['5시간', s.h5, s.h5Reset, X.f5, P.cyan], ['주간', s.d7, s.d7Reset, X.f7, P.violet]];
const stateColor = (f, P, calm) => f.kind === 'out' ? P.red : f.kind === 'tight' ? P.orange : calm;
function gauge(n, used, f, acc, P) {
  const pred = f.kind === 'ok' || f.kind === 'tight' ? f.at : f.kind === 'out' ? 100 : used;
  const ghost = f.kind === 'out' ? mix(P.red, P.bg, 0.55) : mix(acc, P.bg, 0.6);
  return { gauge: [n, used, pred, warnBy(used, acc, P), ghost, P.empty] };
}
function identity(s, P, X, avail, extra = []) {   // vivid's first line: model badge (see BADGES), effort, folder / branch, elapsed
  const badge = [[' ✦ ', P.ink, P.badge], [s.model, P.ink, P.badge, 1], [' ', P.ink, P.badge]];
  return pick(avail, [
    [...badge, ['  ' + s.effort, P.gray], SEP(P), [s.folder, P.bright], [' / ', P.gray], [s.branch, P.dim], [' ' + X.mark, P.dim], SEP(P), [fmtElapsed(s.elapsed), P.gray], ...extra],
    [...badge, ['  ' + s.effort, P.gray], SEP(P), [s.folder, P.bright], [' / ', P.gray], [s.branch, P.dim], ...extra],
    [...badge, [' ', P.gray], [s.folder, P.bright], ...extra]
  ]);
}
function fText(f, P, run, mode, s) {   // forecast phrase. mode: full | mid | short
  if (f.kind === 'out') {
    const tri = ['▲ ', on(run) ? P.red : mix(P.red, P.bg, 0.6), -1, 1];
    if (mode === 'full') return [tri, [fmtSpan(f.eta) + ' 뒤 바닥', P.red, -1, 1], [' · ' + fmtSpan(f.blocked) + ' 막힘', P.red]];
    if (mode === 'mid') return [tri, [fmtSpanShort(f.eta) + ' 뒤 바닥', P.red, -1, 1]];
    return [tri, [fmtSpanShort(f.eta), P.red, -1, 1]];
  }
  if (f.kind === 'tight') return mode === 'short' ? [['→' + Math.round(f.at) + '%', P.orange, -1, 1]] : [['리셋 때 ', P.label], [Math.round(f.at) + '%', P.orange, -1, 1], [' 빠듯', P.orange]];
  if (f.kind === 'ok') return mode === 'short' ? [['→' + Math.round(f.at) + '%', P.gray]] : [['리셋 때 ', P.label], [Math.round(f.at) + '%', P.bright, -1, 1], [' 여유', P.green]];
  if (f.kind === 'measuring') return mode === 'full' ? [['예보 측정 중 · ' + fmtMin(s.measureLeft) + ' 뒤', P.gray]] : [['측정 중', P.gray]];
  return [['사용 멈춤', P.gray]];
}
function compactText(X, P, mode) {     // compact record phrase. mode: full | mid | short
  if (X.justNow) return mode === 'short' ? [['compact ' + X.n, P.green, -1, 1]] : [['방금 compact ', P.green], [fmtK(X.last.pre) + '→' + fmtK(X.last.post), P.green, -1, 1]];
  if (!X.n) return [['compact 없음', P.gray]];
  if (mode === 'full') return [['compact ', P.label], [X.n + '회', P.bright, -1, 1], [' · ' + fmtAgo(X.last.ago) + ' · ' + (X.last.trigger === 'auto' ? '자동' : '수동'), P.gray]];
  if (mode === 'mid') return [['compact ', P.label], [X.n + '회', P.bright, -1, 1], [' · ' + fmtAgo(X.last.ago), P.gray]];
  return [['compact ', P.label], [String(X.n), P.bright, -1, 1]];
}

const DESIGNS = [];


/* ===== designs-row.js ===== */
// Row family (r1 - r7): the spirit of A Timeline. One row per subject, fixed columns,
// label . number . (optional simple bar) . verdict words. The verdict is always the last column,
// so it starts at the same cell in every scenario and only its tail length varies.
// Wrapped in an IIFE so helpers never collide with other design files.
(function () {
  'use strict';

  /* ---------- helpers local to this file ---------- */
  const T = (t, fg, b) => [t, fg, -1, b ? 1 : 0];                       // plain segment, optional bold
  const by = (avail, tiers) => (tiers.find(t => avail >= t[0]) || tiers[tiers.length - 1])[1];   // pick by width only, never by value
  const sp = (n, P) => T(' '.repeat(n), P.label);
  const padSegs = (segs, w, P) => { const g = w - segW(segs); return g > 0 ? [...segs, T(' '.repeat(g), P.label)] : segs; };
  const pctTxt = v => Math.round(v) + '%';
  const kLeft = X => Math.round(X.left / 1000) + 'k 남음';              // tokens left in the context window, 9 cells at most
  const fw = x => String(x).replace(/[0-9]/g, d => String.fromCharCode(0xFF10 + Number(d)));   // fullwidth digits (2 cells each)
  const krSpan = sec => {                                               // 43분 / 1시간 01분 / 22시간 30분 / 2일 7시간
    const tm = Math.max(1, Math.round(sec / 60));
    const d = Math.floor(tm / 1440), h = Math.floor(tm % 1440 / 60), m = tm % 60;
    if (d) return d + '일 ' + h + '시간';
    if (h) return h + '시간 ' + String(m).padStart(2, '0') + '분';
    return tm + '분';
  };
  const agoKr = sec => sec < 60 ? '방금' : krSpan(sec) + ' 전';
  const autoWord = c => c.trigger === 'auto' ? '자동' : '수동';
  const chip = (txt, c, P) => [' ' + txt + ' ', hiFg(c, P), hiBg(c, P), 1];          // highlight chip: pale tint behind, hue text
  const soft = (txt, c, P) => [' ' + txt + ' ', hiDim(c, P), hiBg(c, P), 1];         // the same chip with its text dimmed
  const pulse = (txt, c, P, run) => on(run) ? chip(txt, c, P) : soft(txt, c, P);       // the run-out chip blinks its text, never its background
  // compact record in the row's own colours. c: { lead, hi, dim, now }
  const compactSegs = (X, c) => X.justNow
    ? [T('방금 compact ', c.now), T(fmtK(X.last.pre) + '→' + fmtK(X.last.post), c.now, 1)]
    : !X.n ? [T('compact 없음', c.dim)]
      : [T('compact ', c.lead), T(X.n + '회', c.hi, 1), T(' · ' + agoKr(X.last.ago) + ' · ' + autoWord(X.last), c.dim)];
  // identity line. o: { lead, sep, model, effort, folder, slash, branch, ok, dirty, time }
  const idLine = (P, s, X, avail, o) => {
    const head = [...o.lead, T(s.model, o.model, 1), ...(o.after || []), T('  ' + s.effort, o.effort)];
    const place = [T(s.folder, o.folder), T(' / ', o.slash), T(s.branch, o.branch)];
    return by(avail, [
      [60, [...head, o.sep, ...place, T(' ' + X.mark, X.mark === '✓' ? o.ok : o.dirty), o.sep, T(fmtElapsed(s.elapsed), o.time)]],
      [44, [...head, o.sep, ...place]],
      [0, [...head, o.sep, T(s.folder, o.folder)]]
    ]);
  };
  const LW = 8;                                                         // label column: 컨텍스트 is the widest label

  /* ===================================================================================
     r1  Traffic light. An emoji lamp opens every row and gives the verdict at a glance.
     =================================================================================== */
  DESIGNS.push({
    id: 'r1', family: 'row', name: 'Traffic light', ko: '신호등',
    lede: '줄 맨 앞의 색 점이 먼저 답합니다. 초록 ● 여유, 노랑 ● 빠듯, 빨강 ● 리셋 전에 바닥, 빈 점 ○ 측정 중입니다. 같은 답이 오른쪽에 말로도 적혀 있고, 바닥나는 줄만 붉은 칩과 깜빡이는 점이 붙습니다.',
    build(s, P, run, avail) {
      const X = facts(s), wide = avail >= 72;
      const lamp = f => f.kind === 'out' ? ['●', on(run) ? P.red : mix(P.red, P.bg, 0.65)] : f.kind === 'tight' ? ['●', P.yellow] : f.kind === 'measuring' ? ['○', P.gray] : ['●', P.green];
      const verdict = f => {
        if (f.kind === 'out') return [chip(krSpan(f.eta) + ' 뒤 바닥', P.red, P), ...(wide ? [T(' · ' + krSpan(f.blocked) + ' 막힘', P.red, 1)] : [])];
        if (f.kind === 'tight') return [T('리셋 때 ', P.gray), T(pctTxt(f.at), P.yellow, 1), T(' 빠듯', P.yellow, 1)];
        if (f.kind === 'ok') return [T('리셋 때 ', P.gray), T(pctTxt(f.at), P.bright, 1), T(' 여유', P.green)];
        if (f.kind === 'measuring') return [T('예보 측정 중 · ' + fmtMin(s.measureLeft) + ' 뒤', P.gray)];
        return [T('사용 멈춤', P.gray)];
      };
      const mid = (txt) => wide ? [T(padW(txt, 11), P.gray), sp(3, P)] : [sp(2, P)];
      const head = (lp, label, pc, pcCol) => [T(lp[0], lp[1]), sp(1, P), T(padW(label, LW), P.label), T(padStartW(pc, 4), pcCol, 1), sp(3, P)];
      const limit = (label, used, reset, f) => [
        ...head(lamp(f), label, pctTxt(used), f.kind === 'out' ? P.red : f.kind === 'tight' ? P.yellow : P.bright),
        ...mid('리셋 ' + fmtReset(reset)), ...verdict(f)];
      const cl = ['●', X.pc >= 85 ? P.red : X.pc >= 65 ? P.yellow : P.green];
      const ctx = [...head(cl, '컨텍스트', X.pc + '%', X.pc >= 85 ? P.red : P.bright), ...mid(kLeft(X)),
        ...compactSegs(X, { lead: P.gray, hi: P.bright, dim: P.gray, now: P.green })];
      return [
        idLine(P, s, X, avail, { lead: [T('  ', P.label)], sep: T('  ·  ', P.gray), model: P.bright, effort: P.gray, folder: P.bright, slash: P.gray, branch: P.dim, ok: P.green, dirty: P.yellow, time: P.gray }),
        limit('5시간', s.h5, s.h5Reset, X.f5),
        limit('주간', s.d7, s.d7Reset, X.f7),
        ctx
      ];
    }
  });

  /* ===================================================================================
     r2  Battery. Every number is what is LEFT, like a phone battery. ↻ marks the recharge (reset / compact).
     =================================================================================== */
  DESIGNS.push({
    id: 'r2', family: 'row', name: 'Battery', ko: '배터리',
    lede: '쓴 양이 아니라 남은 양을 휴대폰 배터리처럼 보여 줍니다. [■□] 막대와 "남음 %"는 모두 남은 몫이고, ↻ 뒤는 리셋(컨텍스트는 compact)으로 충전되는 때입니다. 오른쪽 말은 리셋 때 몇 % 남을지, 바닥나면 몇 분 뒤 0%인지를 적습니다.',
    build(s, P, run, avail) {
      const X = facts(s);
      // layout by width only: n = bar cells (0 = no bar), g = gap, rw = width of the reset text after ⚡
      const t = by(avail, [[112, { n: 12, g: 3, rw: 11, full: true }], [92, { n: 10, g: 2, rw: 11, full: true }], [0, { n: 0, g: 2, rw: 6, full: false }]]);
      const lvl = (rem, f) => {
        let c = rem >= 50 ? P.emerald : rem >= 25 ? P.amber : P.rose;
        if (f && f.kind === 'out') c = P.rose; else if (f && f.kind === 'tight' && c === P.emerald) c = P.amber;
        return c;
      };
      const gap = sp(t.g, P);
      const barSegs = (rem, c) => {
        if (!t.n) return [];
        let k = Math.round(rem / 100 * t.n); if (rem > 0 && k === 0) k = 1;
        return [T('[', P.gray), T('■'.repeat(k), c), T('□'.repeat(t.n - k), P.empty), T(']', P.gray), gap];
      };
      const verdict = f => {
        if (f.kind === 'out') return [pulse(krSpan(f.eta) + ' 뒤 0%', P.rose, P, run), T(' · ' + krSpan(f.blocked) + ' 막힘', P.rose, 1)];
        if (f.kind === 'tight') return [T('리셋 때 ', P.gray), T((100 - Math.round(f.at)) + '% 남음', P.amber, 1), T(' · 빠듯', P.amber)];
        if (f.kind === 'ok') return [T('리셋 때 ', P.gray), T((100 - Math.round(f.at)) + '% 남음', P.emerald, 1), T(' · 여유', P.emerald)];
        if (f.kind === 'measuring') return [T('예보 측정 중 · ' + fmtMin(s.measureLeft) + ' 뒤', P.gray)];
        return [T('사용 멈춤', P.gray)];
      };
      const row = (label, rem, c, tail) => [T(padW(label, LW), P.label), sp(1, P), ...barSegs(rem, c),
        ...padSegs([T('남음 ', P.gray), T(rem + '%', c, 1)], 9, P), gap, ...tail];
      const limit = (label, used, reset, f) => {
        const rem = Math.max(0, 100 - Math.round(used));
        return row(label, rem, lvl(rem, f),
          [T('↻ ', P.amber), T(padW((t.full ? '리셋 ' : '') + fmtReset(reset), t.rw), P.gray), gap, ...verdict(f)]);
      };
      const rem = Math.max(0, 100 - X.pc), cc = lvl(rem, null);
      const ctx = row('컨텍스트', rem, cc,
        [T('↻ ', P.amber), ...compactSegs(X, { lead: P.gray, hi: P.bright, dim: P.gray, now: P.emerald })]);
      return [
        idLine(P, s, X, avail, { lead: [T('■ ', P.emerald)], sep: T('  │  ', P.gray), model: P.bright, effort: P.gray, folder: P.bright, slash: P.gray, branch: P.dim, ok: P.emerald, dirty: P.amber, time: P.gray }),
        limit('5시간', s.h5, s.h5Reset, X.f5),
        limit('주간', s.d7, s.d7Reset, X.f7),
        ctx
      ];
    }
  });

  /* ===================================================================================
     r3  Countdown. The key time is written in fullwidth digits so it pops.
     =================================================================================== */
  DESIGNS.push({
    id: 'r3', family: 'row', name: 'Countdown', ko: '카운트다운',
    lede: '가장 중요한 시간을 굵게 씁니다. 바닥나는 줄은 ▲와 "51분 뒤 바닥", 아닌 줄은 "리셋까지 1시간 01분"이고, 그 뒤에 예보와 막히는 시간이 이어집니다. 컨텍스트 줄의 큰 시간은 마지막 compact 이후입니다.',
    build(s, P, run, avail) {
      const X = facts(s), wide = avail >= 92, KW = 29;
      const col = f => f.kind === 'out' ? P.rose : f.kind === 'tight' ? P.magenta : P.ice;
      const limit = (label, used, reset, f) => {
        const c = col(f), out = f.kind === 'out';
        const key = out
          ? [T('▲', on(run) ? P.rose : mix(P.rose, P.bg, 0.6), 1), sp(1, P), chip(krSpan(f.eta) + ' 뒤 바닥', P.rose, P)]
          : [sp(2, P), T('리셋까지 ', P.dim), T(krSpan(reset), c, 1)];
        let detail;
        if (out) detail = [T(krSpan(f.blocked) + ' 막힘', P.rose, 1), T(' · 리셋 ' + (wide ? krSpan(reset) : fmtReset(reset)), P.gray)];
        else if (f.kind === 'ok') detail = [T('리셋 때 ', P.gray), T(pctTxt(f.at), c, 1), T(' 여유', c)];
        else if (f.kind === 'tight') detail = [T('리셋 때 ', P.gray), T(pctTxt(f.at), c, 1), T(' 빠듯', c, 1)];
        else if (f.kind === 'measuring') detail = [T('예보 측정 중 · ' + fmtMin(s.measureLeft) + ' 뒤', P.gray)];
        else detail = [T('사용 멈춤', P.gray)];
        return [T(padW(label, LW), P.label), T(padStartW(pctTxt(used), 4), out ? P.rose : P.bright, 1), sp(2, P), ...padSegs(key, KW, P), sp(2, P), ...detail];
      };
      let key, detail;
      if (X.justNow) { key = [sp(2, P), T('방금 compact', P.pink, 1)]; detail = [T(fmtK(X.last.pre) + '→' + fmtK(X.last.post), P.pink, 1)]; }
      else if (!X.n) { key = [sp(2, P), T('compact 없음', P.gray)]; detail = [T(kLeft(X), P.gray)]; }
      else {
        key = [sp(2, P), T('compact ', P.dim), T(agoKr(X.last.ago), P.pink, 1)];
        detail = [T(X.n + '회', P.bright, 1), T(' · ' + autoWord(X.last) + (wide ? ' · ' + kLeft(X) : ''), P.gray)];
      }
      const ctx = [T(padW('컨텍스트', LW), P.label), T(padStartW(X.pc + '%', 4), X.pc >= 85 ? P.rose : P.bright, 1), sp(2, P), ...padSegs(key, KW, P), sp(2, P), ...detail];
      return [
        idLine(P, s, X, avail, { lead: [T('【', P.magenta, 1)], after: [T('】', P.magenta, 1)], sep: T('  ◇  ', P.magenta), model: P.pink, effort: P.ice, folder: P.bright, slash: P.gray, branch: P.dim, ok: P.ice, dirty: P.pink, time: P.ice }),
        limit('5시간', s.h5, s.h5Reset, X.f5),
        limit('주간', s.d7, s.d7Reset, X.f7),
        ctx
      ];
    }
  });

  /* ===================================================================================
     r4  Heat bar. A short fixed bar of ▰ cells; each used cell is coloured by its position (blue, yellow, red).
     =================================================================================== */
  DESIGNS.push({
    id: 'r4', family: 'row', name: 'Heat bar', ko: '열 막대',
    lede: '한도마다 고정 길이의 ▰ 막대로 쓴 양을 보여 줍니다. 칸 색은 위치에 따라 파랑→노랑→빨강이고, 예보로 더 차는 칸은 흐리게, 빈 칸은 ▱입니다. 막대 뒤 같은 자리에 예보를 말로 적고, 🔥는 바닥나는 줄에만 붙습니다.',
    build(s, P, run, avail) {
      const X = facts(s);
      const t = by(avail, [[112, { n: 14, g: 3 }], [92, { n: 12, g: 2 }], [0, { n: 7, g: 2 }]]);
      // blue, a touch of teal so blue-to-yellow does not go muddy, yellow, orange, red. Each cell takes the colour of its position.
      const stops = [[0, P.blue], [0.28, P.teal], [0.55, P.yellow], [0.78, P.orange], [1, P.red]];
      const heat = k => { for (let i = 1; i < stops.length; i++) if (k <= stops[i][0]) return mix(stops[i - 1][1], stops[i][1], (k - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0])); return P.red; };
      const bar = (used, pred) => {
        const n = t.n, u0 = Math.round(Math.max(0, Math.min(100, used)) / 100 * n), u = used >= 1 && u0 === 0 ? 1 : u0, p = Math.max(u, Math.round(Math.max(0, Math.min(100, pred)) / 100 * n));
        const segs = [];
        for (let i = 0; i < n; i++) {
          const c = heat(n > 1 ? i / (n - 1) : 0);
          segs.push(i < u ? ['▰', c, -1, 0] : i < p ? ['▰', mix(c, P.bg, 0.62), -1, 0] : ['▱', P.empty, -1, 0]);
        }
        return segs;
      };
      const predOf = (f, used) => f.kind === 'out' ? 100 : f.kind === 'ok' || f.kind === 'tight' ? f.at : used;
      const verdict = f => {
        if (f.kind === 'out') return [pulse(krSpan(f.eta) + ' 뒤 바닥', P.red, P, run), T(' · ' + krSpan(f.blocked) + ' 막힘', P.red, 1)];
        if (f.kind === 'tight') return [T('리셋 때 ', P.gray), T(pctTxt(f.at), P.yellow, 1), T(' 빠듯', P.yellow, 1)];
        if (f.kind === 'ok') return [T('리셋 때 ', P.gray), T(pctTxt(f.at), P.sky, 1), T(' 여유', P.sky)];
        if (f.kind === 'measuring') return [T('예보 측정 중 · ' + fmtMin(s.measureLeft) + ' 뒤', P.gray)];
        return [T('사용 멈춤', P.gray)];
      };
      const flame = f => f.kind === 'out' ? [T('▲', P.red, 1), sp(2, P)] : [sp(3, P)];
      const row = (label, used, f, mid, flameSegs, tail) => [T(padW(label, LW), P.label),
        T(padStartW(pctTxt(used), 4), used >= 90 ? P.red : P.bright, 1), sp(1, P), ...bar(used, predOf(f, used)), sp(t.g, P), T(padW(mid, 9), P.gray), sp(2, P), ...flameSegs, ...tail];
      const limit = (label, used, reset, f) => row(label, used, f, '↻ ' + fmtReset(reset), flame(f), verdict(f));
      const none = { kind: 'idle' };
      const ctx = row('컨텍스트', X.pc, none, kLeft(X), [sp(3, P)], compactSegs(X, { lead: P.gray, hi: P.bright, dim: P.gray, now: P.sky }));
      const logo = [0, 1, 2].map(i => ['▰', heat(i / 2), -1, 0]);
      return [
        idLine(P, s, X, avail, { lead: [...logo, sp(1, P)], sep: T('  ·  ', P.gray), model: P.bright, effort: P.gray, folder: P.bright, slash: P.gray, branch: P.dim, ok: P.sky, dirty: P.yellow, time: P.gray }),
        limit('5시간', s.h5, s.h5Reset, X.f5),
        limit('주간', s.d7, s.d7Reset, X.f7),
        ctx
      ];
    }
  });

  /* ===================================================================================
     r5  Pastel. Quiet quarter-circle glyphs, soft mint / peach / lavender rows, ⟶ before the words.
     =================================================================================== */
  DESIGNS.push({
    id: 'r5', family: 'row', name: 'Pastel', ko: '파스텔',
    lede: '○ ◔ ◑ ◕ ●가 사용량을 4분의 1씩 보여 주는 조용한 줄입니다. 줄마다 민트, 복숭아, 라벤더 색이고 ⟶ 뒤에 예보를 말로 적습니다. 바닥나는 줄만 코랄 굵은 글씨로 바뀌고 ● 하나가 깜빡입니다.',
    build(s, P, run, avail) {
      const X = facts(s), wide = avail >= 72;
      const quarter = v => ['○', '◔', '◑', '◕', '●'][Math.max(0, Math.min(4, Math.round(v / 25)))];
      const RC = [P.mint, P.peach, P.lavender];
      const limit = (i, label, used, reset, f) => {
        const out = f.kind === 'out', c = out ? P.coral : RC[i];
        const glyph = out ? (on(run) ? '●' : quarter(used)) : quarter(used), gc = out && !on(run) ? mix(P.coral, P.bg, 0.5) : c;
        let words;
        if (out) words = [[' ' + krSpan(f.eta) + ' 뒤 바닥 ', hiFg(P.coral, P), hiBg(P.coral, P), 1], T(' · ' + krSpan(f.blocked) + ' 막힘', P.coral, 1)];
        else if (f.kind === 'tight') words = [T('리셋 때 ', P.label), T(pctTxt(f.at), P.amber, 1), T(' 빠듯', P.amber, 1)];
        else if (f.kind === 'ok') words = [T('리셋 때 ', P.label), T(pctTxt(f.at), c, 1), T(' 여유', c)];
        else if (f.kind === 'measuring') words = [T('예보 측정 중 · ' + fmtMin(s.measureLeft) + ' 뒤', P.gray)];
        else words = [T('사용 멈춤', P.gray)];
        const arrow = f.kind === 'tight' ? P.amber : out ? P.coral : P.gray;
        return [T(glyph, gc, 1), sp(1, P), T(padW(label, LW), out ? c : P.label, out ? 1 : 0), T(padStartW(pctTxt(used), 4), c, 1), sp(2, P),
          T(padW(wide ? '↻ ' + krSpan(reset) : '↻ ' + fmtReset(reset), wide ? 13 : 8), out ? c : P.gray, out ? 1 : 0), T(' ⟶ ', arrow, out ? 1 : 0), ...words];
      };
      const ctxC = P.lavender;
      const ctx = [T(quarter(X.pc), ctxC, 1), sp(1, P), T(padW('컨텍스트', LW), P.label), T(padStartW(X.pc + '%', 4), ctxC, 1), sp(2, P),
        T(padW(kLeft(X), wide ? 13 : 8), P.gray), T(' ⟶ ', P.gray), ...compactSegs(X, { lead: P.label, hi: ctxC, dim: P.gray, now: P.mint })];
      return [
        idLine(P, s, X, avail, { lead: [T('✧ ', P.lavender, 1)], sep: T('  ·  ', P.gray), model: P.lavender, effort: P.gray, folder: P.dim, slash: P.gray, branch: P.gray, ok: P.mint, dirty: P.peach, time: P.gray }),
        limit(0, '5시간', s.h5, s.h5Reset, X.f5),
        limit(1, '주간', s.d7, s.d7Reset, X.f7),
        ctx
      ];
    }
  });

  /* ===================================================================================
     r6  Mono + one accent. Everything is grey; only the single most urgent fact gets a yellow chip with ▲.
     =================================================================================== */
  DESIGNS.push({
    id: 'r6', family: 'row', name: 'Mono + one accent', ko: '흑백 + 한 점',
    lede: '화면 전체가 흑백이고, 가장 급한 사실 하나만 노란 칩과 ▲로 표시합니다. 바닥나는 줄이 있으면 그 줄의 칩 글자가 깜빡이고, 빠듯하기만 하면 깜빡이지 않으며, 급한 것이 없으면 색이 하나도 없습니다.',
    build(s, P, run, avail) {
      const X = facts(s), bar = avail >= 92;
      // the one urgent fact: earliest run-out, else tightest forecast, else a nearly full context
      const rowsF = [X.f5, X.f7];
      const outs = rowsF.map((f, i) => [f, i]).filter(([f]) => f.kind === 'out').sort((a, b) => a[0].eta - b[0].eta);
      const tights = rowsF.map((f, i) => [f, i]).filter(([f]) => f.kind === 'tight').sort((a, b) => b[0].at - a[0].at);
      const urgent = outs.length ? { row: outs[0][1], lvl: 'out' } : tights.length ? { row: tights[0][1], lvl: 'tight' } : X.pc >= 85 ? { row: 2, lvl: 'ctx' } : null;
      const A = P.amber;
      const accent = (row, text) => {            // highlight chip with ▲. out = its text blinks, tight/ctx = steady
        if (!urgent || urgent.row !== row) return null;
        const body = ' ▲ ' + text + ' ';
        return [body, urgent.lvl === 'out' && !on(run) ? hiDim(A, P) : hiFg(A, P), hiBg(A, P), 1];
      };
      const barSegs = (used, pred) => {
        if (!bar) return [];
        const n = 10, u0 = Math.round(Math.max(0, Math.min(100, used)) / 10), u = used >= 1 && u0 === 0 ? 1 : u0, p = Math.max(u, Math.round(Math.max(0, Math.min(100, pred)) / 10));
        return [T('■'.repeat(u), P.dim), T('■'.repeat(p - u), P.gray), T('□'.repeat(n - p), P.empty), sp(2, P)];
      };
      const predOf = (f, used) => f.kind === 'out' ? 100 : f.kind === 'ok' || f.kind === 'tight' ? f.at : used;
      const verdict = (row, f) => {
        if (f.kind === 'out') {
          const txt = krSpan(f.eta) + ' 뒤 바닥 · ' + krSpan(f.blocked) + ' 막힘', a = accent(row, txt);
          return a ? [a] : [T(krSpan(f.eta) + ' 뒤 바닥', P.bright, 1), T(' · ' + krSpan(f.blocked) + ' 막힘', P.dim)];
        }
        if (f.kind === 'tight') {
          const a = accent(row, '리셋 때 ' + pctTxt(f.at) + ' 빠듯');
          return a ? [a] : [T('리셋 때 ', P.gray), T(pctTxt(f.at), P.bright, 1), T(' 빠듯', P.bright)];
        }
        if (f.kind === 'ok') return [T('리셋 때 ', P.gray), T(pctTxt(f.at), P.dim, 1), T(' 여유', P.dim)];
        if (f.kind === 'measuring') return [T('예보 측정 중 · ' + fmtMin(s.measureLeft) + ' 뒤', P.gray)];
        return [T('사용 멈춤', P.gray)];
      };
      // Every verdict starts after a 4-cell slot that holds ' ⚡ ' only on the accented row, so the words stay in one column.
      const slot = segs => (segs[0] && typeof segs[0][0] === 'string' && segs[0][0].startsWith(' ▲ ')) ? segs : [T('   ', P.gray), ...segs];
      const pcSeg = (v, hot) => hot ? [' ' + padStartW(pctTxt(v), 3) + ' ', onColor(A, P), A, 1] : T(padStartW(pctTxt(v), 4) + ' ', P.bright, 1);
      const limit = (row, label, used, reset, f) => [T(padW(label, LW), P.gray), pcSeg(used, false), sp(1, P), ...barSegs(used, predOf(f, used)),
        T(padW('리셋 ' + fmtReset(reset), 10), P.gray), T('  » ', P.gray), ...slot(verdict(row, f))];
      const ctxHot = urgent && urgent.lvl === 'ctx';
      const ctxTail = ctxHot ? [accent(2, '곧 compact'), sp(1, P), ...(X.n && !X.justNow ? [T(X.n + '회', P.bright, 1), T(' · ' + agoKr(X.last.ago) + ' · ' + autoWord(X.last), P.gray)] : compactSegs(X, { lead: P.gray, hi: P.bright, dim: P.gray, now: P.bright }))]
        : compactSegs(X, { lead: P.gray, hi: P.bright, dim: P.gray, now: P.bright });
      const ctx = [T(padW('컨텍스트', LW), P.gray), pcSeg(X.pc, false), sp(1, P), ...barSegs(X.pc, X.pc),
        T(padW(kLeft(X), 10), P.gray), T('  » ', P.gray), ...slot(ctxTail)];
      return [
        idLine(P, s, X, avail, { lead: [], sep: T(' › ', P.gray), model: P.bright, effort: P.gray, folder: P.bright, slash: P.gray, branch: P.dim, ok: P.gray, dirty: P.bright, time: P.gray }),
        limit(0, '5시간', s.h5, s.h5Reset, X.f5),
        limit(1, '주간', s.d7, s.d7Reset, X.f7),
        ctx
      ];
    }
  });

  /* ===================================================================================
     r7  Checklist. Each row is a checklist item with its own check mark.
     =================================================================================== */
  DESIGNS.push({
    id: 'r7', family: 'row', name: 'Checklist', ko: '체크리스트',
    lede: '줄마다 체크리스트 항목처럼 ✓(여유), !(빠듯), ✗(바닥남), …(측정 중)가 앞에 붙고 뒤에 예보를 말로 적습니다. 컨텍스트 줄도 같은 표시로 사용량과 compact 기록을 적습니다.',
    build(s, P, run, avail) {
      const X = facts(s);
      const mark = f => f.kind === 'out' ? '✗' : f.kind === 'tight' ? '!' : f.kind === 'measuring' ? '…' : '✓';
      const col = f => f.kind === 'out' ? P.rose : f.kind === 'tight' ? P.amber : f.kind === 'measuring' ? P.sky : P.emerald;
      const verdict = f => {
        const c = col(f);
        if (f.kind === 'out') return [pulse(krSpan(f.eta) + ' 뒤 바닥', P.rose, P, run), T(' · ' + krSpan(f.blocked) + ' 막힘', P.rose, 1)];
        if (f.kind === 'tight') return [T('리셋 때 ', P.gray), T(pctTxt(f.at), c, 1), T(' 빠듯', c, 1)];
        if (f.kind === 'ok') return [T('리셋 때 ', P.gray), T(pctTxt(f.at), c, 1), T(' 여유', c)];
        if (f.kind === 'measuring') return [T('예보 측정 중 · ' + fmtMin(s.measureLeft) + ' 뒤', c)];
        return [T('사용 멈춤', P.gray)];
      };
      const limit = (label, used, reset, f) => [T(mark(f), f.kind === 'out' && !on(run) ? mix(P.rose, P.bg, 0.6) : col(f), 1), sp(1, P), T(padW(label, LW), P.sky), T(padStartW(pctTxt(used), 4), f.kind === 'out' ? P.rose : P.bright, 1), sp(2, P),
        T(padW('↻ ' + fmtReset(reset), 10), P.gray), sp(2, P), ...verdict(f)];
      const ctx = [T(X.pc >= 65 ? '!' : '✓', X.pc >= 85 ? P.rose : X.pc >= 65 ? P.amber : P.emerald, 1), sp(1, P), T(padW('컨텍스트', LW), P.sky), T(padStartW(X.pc + '%', 4), X.pc >= 85 ? P.rose : P.bright, 1), sp(2, P),
        T(padW(kLeft(X), 10), P.gray), sp(2, P),
        ...compactSegs(X, { lead: P.gray, hi: P.bright, dim: P.gray, now: P.emerald })];
      return [
        idLine(P, s, X, avail, { lead: [T('  ', P.label)], sep: T(' · ', P.gray), model: P.sky, effort: P.gray, folder: P.bright, slash: P.gray, branch: P.dim, ok: P.emerald, dirty: P.rose, time: P.gray }),
        limit('5시간', s.h5, s.h5Reset, X.f5),
        limit('주간', s.d7, s.d7Reset, X.f7),
        ctx
      ];
    }
  });
})();

/* ===== designs-box.js ===== */
// Box family (b1-b7): things grouped in boxes, tiles or panels with a fixed layout.
// The verdict is always words in a fixed place. Box lines only frame; nothing is encoded in border length or marker position.
// Wrapped in an IIFE so the helpers below never collide with other design files.
(function () {
  /* ---------- helpers local to this file ---------- */
  const dashes = (n, ch) => ch.repeat(Math.max(0, n));
  const soft = (c, P, k = 0.5) => mix(c, P.bg, k);                              // toward the terminal background
  const lumOf = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c >> 16 & 255) + 0.7152 * f(c >> 8 & 255) + 0.0722 * f(c & 255); };
  const contrast = (a, b) => { const x = lumOf(a), y = lumOf(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const onC = (bg, P) => contrast(P.ink, bg) >= contrast(P.white, bg) ? P.ink : P.white;   // like onColor, but picks whichever of ink / white reads better
  const deep = (c, P) => P.dark ? c : mix(c, P.bright, 0.28);                       // a hue for TEXT: darker on the light theme so it reads on pale tints
  const chip = (text, hue, P, bold = 1) => [text, hiFg(hue, P), hiBg(hue, P), bold];   // highlight chip: pale tint of the hue, hue text
  const spc = (n, P, bg) => [' '.repeat(Math.max(0, n)), P.label, bg === undefined ? -1 : bg];
  const partsW = ps => ps.reduce((w, p) => w + strW(p[0]), 0);
  const fitParts = (tiers, w) => tiers.find(t => partsW(t) <= w) || tiers[tiers.length - 1];
  const plainOf = ps => ps.map(p => p[0]).join('');
  // parts are [text, role]; a map says how each role is drawn: role -> [fg, bold]
  const paint = (parts, map, bg) => parts.map(p => { const m = map[p[1]] || map.dim; return [p[0], m[0], bg === undefined ? -1 : bg, m[1] ? 1 : 0]; });
  const clean = segs => segs.filter(sg => sg.gauge || sg[0] !== '');
  const stateOf = f => f.kind === 'measuring' ? 'meas' : f.kind === 'idle' ? 'ok' : f.kind;   // meas | ok | tight | out
  const ctxStateOf = X => X.pc >= 90 ? 'out' : X.pc >= 70 ? 'tight' : 'ok';
  const pctTxt = v => Math.round(v) + '%';
  const remK = n => Math.round(n / 1000) + 'k';                                   // remaining tokens, always 2-4 cells wide
  const LIM = (s, X) => [['5시간', s.h5, s.h5Reset, X.f5], ['주간', s.d7, s.d7Reset, X.f7]];
  // Only one thing may blink: the most urgent run-out (smallest eta). Every other run-out element stays lit.
  const firstOut = X => { const o = [X.f5, X.f7].map((f, i) => [f, i]).filter(p => p[0].kind === 'out').sort((a, b) => a[0].eta - b[0].eta)[0]; return o ? o[1] : -1; };
  const fullwidth = v => String(Math.round(v)).replace(/\d/g, d => String.fromCharCode(0xFF10 + (+d))) + '％';

  // The forecast words as tiers (widest first). Roles: lead (bold alarm), sub (alarm tail), lab, num, st (state word), dim.
  function verdictTiers(f, s) {
    if (f.kind === 'out') {
      const e = fmtSpan(f.eta), b = fmtSpan(f.blocked), es = fmtSpanShort(f.eta), bs = fmtSpanShort(f.blocked);
      return [[[e + ' 뒤 바닥', 'lead'], [' · ' + b + ' 막힘', 'sub']], [[es + ' 뒤 바닥', 'lead'], [' · ' + bs + ' 막힘', 'sub']],
        [[e + ' 뒤 바닥', 'lead']], [[es + ' 뒤 바닥', 'lead']], [['바닥 ' + es, 'lead']]];
    }
    const at = Math.round(f.at);
    if (f.kind === 'tight') return [[['리셋 때 ', 'lab'], [at + '%', 'num'], [' 빠듯', 'st']], [[at + '%', 'num'], [' 빠듯', 'st']], [['빠듯', 'st']]];
    if (f.kind === 'ok') return [[['리셋 때 ', 'lab'], [at + '%', 'num'], [' 여유', 'st']], [[at + '%', 'num'], [' 여유', 'st']], [['여유', 'st']]];
    if (f.kind === 'measuring') return [[['예보 측정 중 · ' + fmtMin(s.measureLeft) + ' 뒤', 'dim']], [['측정 중', 'dim']]];
    return [[['사용 멈춤', 'dim']]];
  }
  // The compact record as tiers. Roles: hot / hotnum (right after a compact), lab, num, dim.
  function compactTiers(X) {
    if (X.justNow) {
      const r = fmtK(X.last.pre) + '→' + fmtK(X.last.post);
      return [[['방금 compact ', 'hot'], [r, 'hotnum'], [' · ' + X.n + '회', 'dim']], [['방금 compact ', 'hot'], [r, 'hotnum']],
        [['방금 ', 'hot'], [r, 'hotnum']], [['compact ' + X.n + '회', 'hotnum']]];
    }
    if (!X.n) return [[['compact 없음', 'dim']]];
    const ago = fmtAgo(X.last.ago), how = X.last.trigger === 'auto' ? '자동' : '수동';
    return [[['compact ', 'lab'], [X.n + '회', 'num'], [' · ' + ago + ' · ' + how, 'dim']], [['compact ', 'lab'], [X.n + '회', 'num'], [' · ' + ago, 'dim']],
      [[X.n + '회', 'num'], [' · ' + ago, 'dim']], [['compact ', 'lab'], [String(X.n), 'num']]];
  }

  // Compact record next to an icon. Prefers keeping the word "compact" over the icon when the room is tight. Returns { ico, parts }.
  function iconFit(w, tiers, iconW) {
    const cand = [];
    tiers.forEach((tr, i) => { cand.push([true, tr]); if (i === 1 || tiers.length === 1) cand.push([false, tr]); });
    const hit = cand.find(([ico, tr]) => partsW(tr) + (ico ? iconW : 0) <= w);
    return hit ? { ico: hit[0], parts: hit[1] } : { ico: false, parts: tiers[tiers.length - 1] };
  }

  // Identity line. o: badge (segments), sep (segment), meta/dir/br (colours), narrowBase (which base tier to keep when extras are present).
  // Without extras it picks the richest tier that fits. With extras (the ctx + compact words, used when there is no ctx card) the base is fixed
  // and the extras tier shrinks, so the columns do not move between scenarios.
  function identLine(s, P, X, A, o, extras) {
    const b = o.badge, sep = o.sep;
    const eff = ['  ' + s.effort, o.meta], dir = [s.folder, o.dir, -1, 1], sl = [' / ', o.meta], br = [s.branch, o.br];
    const base = [
      [...b, eff, sep, dir, sl, br, [' ' + X.mark, o.br], sep, [fmtElapsed(s.elapsed), o.meta]],
      [...b, eff, sep, dir, sl, br],
      [...b, [' ', o.meta], dir],
      [...b]
    ];
    if (!extras) return pick(A, base);
    const nb = base[o.narrowBase === undefined ? 2 : o.narrowBase];
    return pick(A, extras.map(e => [...nb, ...e]));
  }

  // One border line: corners, lead segments on the left, fill, tail segments on the right.
  const edge = (w, cl, cr, ch, bc, lead, tail) => {
    const used = strW(cl) + strW(cr) + segW(lead) + segW(tail);
    return clean([[cl, bc], ...lead, [dashes(w - used, ch), bc], ...tail, [cr, bc]]);
  };
  // One card body line: side border, a space, content, padding, a space, side border. bg (optional) tints the inside.
  const bodyRow = (P, w, v, bc, content, bg) => {
    const cw = segW(content), b = bg === undefined ? -1 : bg;
    return [[v, bc], [' ', P.label, b], ...content, [' '.repeat(Math.max(0, w - 4 - cw)) + ' ', P.label, b], [v, bc]];
  };
  // Side-by-side cards (each card is an array of rows)
  const joinCards = (cards, gap, P) => cards[0].map((_, r) => cards.reduce((acc, c, i) => i ? [...acc, spc(gap, P), ...c[r]] : [...c[r]], []));
  // Shared three-card layout: 5h, weekly, context cards side by side; below 94 columns the context moves onto the identity line.
  function cardLayout(P, A, M) {
    if (A >= 112) return [M.id(false), ...joinCards([M.limit(0, 38), M.limit(1, 38), M.ctx(A - 78)], 1, P)];
    if (A >= 94) return [M.id(false), ...joinCards([M.limit(0, 33), M.limit(1, 33), M.ctx(A - 68)], 1, P)];
    const half = Math.floor((A - 1) / 2);
    return [M.id(true), ...joinCards([M.limit(0, half), M.limit(1, A - 1 - half)], 1, P)];
  }

  /* ================================================================ b1 */
  /* Colour header: one card per subject; a filled colour chip sits in the top border as the title. */
  DESIGNS.push({
    id: 'b1', family: 'box', name: 'Colour header', ko: '컬러 머리띠',
    lede: '한도마다 카드가 하나씩 있고, 카드 윗줄에 옅은 색 머리띠가 붙습니다(5시간 하늘색, 주간 남색, 컨텍스트 민트색). 예보는 카드 안에 글자로 적히고, 빠듯하면 머리띠가 호박색, 바닥나면 장미색으로 바뀝니다.',
    build(s, P, run, A) {
      const X = facts(s), HUE = [P.sky, P.indigo, P.mint], bi = firstOut(X);
      const dp = c => deep(c, P);
      const stc = (k, hue) => k === 'out' ? P.rose : k === 'tight' ? P.amber : hue;
      const map = (k, hue) => ({ lab: [P.dim, 0], num: [P.bright, 1], st: [dp(stc(k, hue)), 1], lead: [dp(P.rose), 1], sub: [dp(P.rose), 0], dim: [P.gray, 0], hot: [dp(hue), 1], hotnum: [dp(hue), 1] });
      const pctSeg = v => [' ' + padStartW(v, 4) + ' ', P.bright, -1, 1];
      const limit = (i, w) => {
        const [label, used, reset, f] = LIM(s, X)[i], k = stateOf(f), hue = HUE[i], c = stc(k, hue);
        const border = k === 'out' ? P.rose : k === 'tight' ? P.amber : soft(hue, P, 0.45);
        const cbg = k === 'out' && i === bi && !on(run) ? soft(P.rose, P, 0.35) : c;   // the only thing that blinks: the most urgent rose chip
        const lead = [chip(' ' + label + ' ', cbg, P), pctSeg(pctTxt(used))];
        const tails = [[[' ↻ ' + padStartW(fmtReset(reset), 6) + ' ', P.gray]], []];
        const tail = tails.find(t => 4 + segW(lead) + segW(t) <= w);
        const bg = k === 'out' ? tint(P.rose, P, 0.84) : undefined, b = bg === undefined ? -1 : bg;
        const vb = fitParts(verdictTiers(f, s), w - 6);
        return [edge(w, '╭─', '─╮', '─', border, lead, tail),
          bodyRow(P, w, '│', border, [['▸ ', c, b, 1], ...paint(vb, map(k, hue), bg)], bg),
          edge(w, '╰─', '─╯', '─', border, [], [])];
      };
      const ctx = w => {
        const k = ctxStateOf(X), hue = P.mint, c = stc(k, hue), border = k === 'ok' ? soft(hue, P, 0.45) : c;
        const lead = [chip(' 컨텍스트 ', c, P), pctSeg(X.pc + '%')];
        const tails = [[[' ' + remK(X.left) + ' 남음 ', P.gray]], []];
        const tail = tails.find(t => 4 + segW(lead) + segW(t) <= w);
        const cb = iconFit(w - 4, compactTiers(X), 3);
        return [edge(w, '╭─', '─╮', '─', border, lead, tail),
          bodyRow(P, w, '│', border, paint(cb.parts, map('ok', hue))),
          edge(w, '╰─', '─╯', '─', border, [], [])];
      };
      const idO = { badge: [[' ' + s.model + ' ', P.bright, soft(P.gray, P, 0.65), 1]], sep: [' │ ', P.gray], meta: P.gray, dir: P.bright, br: P.dim };
      const sep = idO.sep;
      const id = narrow => identLine(s, P, X, A, idO, narrow
        ? compactTiers(X).map(ct => [sep, ['ctx ' + padStartW(X.pc + '%', 3), dp(P.mint), -1, 1], sep, ...paint(ct, map('ok', P.mint))]) : null);
      return cardLayout(P, A, { id, limit, ctx });
    }
  });

  /* ================================================================ b2 */
  /* Tiles: no lines at all. Each subject is a 3-row tile of background-tinted cells side by side. */
  DESIGNS.push({
    id: 'b2', family: 'box', name: 'Tiles', ko: '타일',
    lede: '배경색이 깔린 타일 세 장이 나란히 있고 선은 하나도 없습니다. 첫 줄은 이름, 둘째 줄은 큰 숫자, 셋째 줄은 예보(컨텍스트는 compact 기록)이며, 바닥나는 타일만 장미색으로 바뀝니다.',
    build(s, P, run, A) {
      const X = facts(s), HUE = [P.teal, P.violet, P.amber], bi = firstOut(X);
      const dp = c => deep(c, P), tk = x => P.dark ? x : 1 - (1 - x) * 0.55;      // tint strength: paler on the light theme so text keeps its contrast
      const bar = (used, c, bg, n = 10) => {
        const f = Math.round(Math.max(0, Math.min(100, used)) / 100 * n);
        return clean([['▰'.repeat(f), c, bg, 1], ['▱'.repeat(n - f), soft(P.gray, P, 0.45), bg, 0]]);
      };
      // one tile: three rows of exactly w cells
      const tile = (w, t) => {
        const bgH = t.out ? tint(P.rose, P, tk(0.66)) : tint(t.hue, P, tk(0.68)), bgB = t.out ? tint(P.rose, P, tk(0.74)) : tint(t.hue, P, tk(0.8));
        const lc = dp(t.out ? P.rose : t.hue);
        const mk = (left, right, bg) => {
          const gap = w - 2 - segW(left) - segW(right);
          return clean([[' ', P.label, bg], ...left, [' '.repeat(Math.max(0, gap)), P.label, bg], ...right, [' ', P.label, bg]]);
        };
        return [mk([[t.label, lc, bgH, 1]], [[t.r1, t.out ? dp(P.rose) : P.dim, bgH]], bgH),
          mk([[t.big, t.numColor, bgB, 1]], bar(t.used, t.barColor, bgB), bgB),
          mk(t.verdict(w - 2, bgB), [], bgB)];
      };
      const limit = (i, w) => {
        const [label, used, reset, f] = LIM(s, X)[i], k = stateOf(f), hue = HUE[i], out = k === 'out';
        const map = out ? { lead: [dp(P.rose), 1], sub: [dp(P.rose), 1], dim: [dp(P.rose), 1] }
          : { lab: [P.dim, 0], num: [P.bright, 1], st: [dp(k === 'tight' ? P.orange : hue), 1], dim: [P.dim, 0] };
        return tile(w, {
          label, hue, out, used, r1: '↻ ' + padStartW(fmtReset(reset), 6), big: padW(Math.round(used) + '%', 8),
          numColor: out ? dp(P.rose) : k === 'tight' ? dp(P.orange) : P.bright, barColor: out ? P.rose : k === 'tight' ? P.orange : hue,
          verdict: (iw, bg) => {
            const vt = fitParts(verdictTiers(f, s), iw - (out || k === 'tight' ? 2 : 0));
            if (out) return [['▲ ', i !== bi || on(run) ? dp(P.rose) : soft(P.rose, P, 0.6), bg, 1], ...paint(vt, map, bg)];   // the only thing that blinks
            return [...(k === 'tight' ? [['△ ', dp(P.orange), bg, 1]] : []), ...paint(vt, map, bg)];
          }
        });
      };
      const ctx = w => {
        const k = ctxStateOf(X), hue = P.amber, map = { lab: [P.dim, 0], num: [P.bright, 1], dim: [P.dim, 0], hot: [dp(hue), 1], hotnum: [dp(hue), 1] };
        return tile(w, {
          label: '컨텍스트', hue, out: false, used: X.pc, r1: '남음 ' + padStartW(remK(X.left), 4), big: padW(Math.round(X.pc) + '%', 8),
          numColor: k === 'out' ? dp(P.rose) : k === 'tight' ? dp(P.orange) : P.bright, barColor: k === 'out' ? P.rose : k === 'tight' ? P.orange : hue,
          verdict: (iw, bg) => { const r = iconFit(iw, compactTiers(X), 3); return paint(r.parts, map, bg); }
        });
      };
      const idO = { badge: [['◆ ', P.teal, -1, 1], [s.model, P.bright, -1, 1]], sep: ['  ▪  ', P.gray], meta: P.gray, dir: P.bright, br: P.dim };
      const sep = idO.sep, cm = { lab: [P.dim, 0], num: [P.bright, 1], dim: [P.gray, 0], hot: [dp(P.amber), 1], hotnum: [dp(P.amber), 1] };
      const id = narrow => identLine(s, P, X, A, idO, narrow
        ? compactTiers(X).map(ct => [sep, ['ctx ' + padStartW(X.pc + '%', 3), dp(P.amber), -1, 1], sep, ...paint(ct, cm)]) : null);
      // like cardLayout but tiles are separated by 2 cells
      if (A >= 112) return [id(false), ...joinCards([limit(0, 38), limit(1, 38), ctx(A - 80)], 2, P)];
      if (A >= 94) return [id(false), ...joinCards([limit(0, 32), limit(1, 32), ctx(A - 68)], 2, P)];
      const half = Math.floor((A - 2) / 2);
      return [id(true), ...joinCards([limit(0, half), limit(1, A - 2 - half)], 2, P)];
    }
  });

  /* ================================================================ b3 */
  /* Warning sign: the frame style itself shouts only when needed. Calm = light grey ┌─┐, tight = amber heavy ┏━┓, out = red double ╔═╗ with 🚨 경고. */
  DESIGNS.push({
    id: 'b3', family: 'box', name: 'Warning sign', ko: '경고판',
    lede: '평소에는 연한 회색 실선 카드, 빠듯하면 호박색 굵은 선 카드, 바닥나면 빨간 이중선 카드에 ▲ 경고가 붙습니다. 테두리 모양이 바뀌는 것만으로 상태가 보이고, 예보는 언제나 카드 안 글자로 적힙니다.',
    build(s, P, run, A) {
      const X = facts(s), grey = mix(P.gray, P.bg, 0.3), dp = c => deep(c, P);
      const FR = {
        calm: { cl: '┌─', cr: '─┐', bl: '└─', br: '─┘', h: '─', v: '│' },
        tight: { cl: '┏━', cr: '━┓', bl: '┗━', br: '━┛', h: '━', v: '┃' },
        out: { cl: '╔═', cr: '═╗', bl: '╚═', br: '═╝', h: '═', v: '║' }
      };
      const frameOf = k => k === 'out' ? 'out' : k === 'tight' ? 'tight' : 'calm';
      const colOf = k => k === 'out' ? P.red : k === 'tight' ? P.amber : grey;
      const bi = firstOut(X), siren = i => i !== bi || on(run) ? '▲' : '△';            // the only thing that blinks: the most urgent siren
      const box = (w, k, top, bot, content, bg) => {
        const fr = FR[frameOf(k)], bc = colOf(k);
        return [edge(w, fr.cl, fr.cr, fr.h, bc, top, []), bodyRow(P, w, fr.v, bc, content, bg), edge(w, fr.bl, fr.br, fr.h, bc, bot, [])];
      };
      const titleLead = (k, label, pct, i) => {
        const num = [' ' + padStartW(pct, 4) + ' ', k === 'out' ? dp(P.red) : k === 'tight' ? dp(P.amber) : P.bright, -1, 1];
        return k === 'out' ? [[' ', P.label], [siren(i), P.red], [' 경고 ', dp(P.red), -1, 1], ['· ' + label, dp(P.red), -1, 1], num]
          : [[' ' + label, k === 'tight' ? dp(P.amber) : P.dim, -1, 1], num];
      };
      const MARK = { meas: ['· ', P.gray], ok: ['◇ ', P.dim], tight: ['△ ', dp(P.amber)], out: ['▲ ', dp(P.red)] };
      const limit = (i, w) => {
        const [label, used, reset, f] = LIM(s, X)[i], k = stateOf(f);
        const map = { lab: [P.gray, 0], num: [P.bright, 1], st: [k === 'tight' ? dp(P.amber) : P.dim, 1], lead: [dp(P.red), 1], sub: [dp(P.red), 1], dim: [P.gray, 0] };
        const bg = k === 'out' ? tint(P.red, P, P.dark ? 0.85 : 0.9) : undefined, b = bg === undefined ? -1 : bg;
        const vb = fitParts(verdictTiers(f, s), w - 6);
        return box(w, k, titleLead(k, label, pctTxt(used), i), [[' ↻ ' + padStartW(fmtReset(reset), 6) + ' ', k === 'out' ? dp(P.red) : P.gray]],
          [[MARK[k][0], MARK[k][1], b, 1], ...paint(vb, map, bg)], bg);
      };
      const ctx = w => {
        const k = ctxStateOf(X), cm = { lab: [P.gray, 0], num: [P.bright, 1], dim: [P.gray, 0], hot: [P.bright, 1], hotnum: [P.bright, 1] };
        return box(w, k, titleLead(k, '컨텍스트', X.pc + '%', 9), [[' ' + padW(remK(X.left) + ' 남음', 8) + ' ', P.gray]],
          [['◇ ', P.dim], ...paint(fitParts(compactTiers(X), w - 4 - 2), cm)]);
      };
      const idO = { badge: [['■ ', P.gray, -1, 1], [s.model, P.bright, -1, 1]], sep: ['  ┆  ', P.gray], meta: P.gray, dir: P.bright, br: P.dim };
      const sep = idO.sep, cm = { lab: [P.gray, 0], num: [P.bright, 1], dim: [P.gray, 0], hot: [P.bright, 1], hotnum: [P.bright, 1] };
      const id = narrow => identLine(s, P, X, A, idO, narrow
        ? compactTiers(X).map(ct => [sep, ['ctx ' + padStartW(X.pc + '%', 3), P.bright, -1, 1], sep, ['◇ ', P.dim], ...paint(ct, cm)]) : null);
      return cardLayout(P, A, { id, limit, ctx });
    }
  });

  /* ================================================================ b4 */
  /* Retro panel: navy DOS panel, double cyan borders, white labels, yellow numbers, ► ◄ markers, out verdict in a red cell. */
  DESIGNS.push({
    id: 'b4', family: 'box', name: 'Retro panel', ko: '레트로 패널',
    lede: '옅은 남색 바탕에 이중선 테두리를 두른 도스 패널입니다. 5시간과 주간이 한 줄씩이고 컨텍스트와 compact는 아래 테두리에 적히며, 바닥나는 줄은 옅은 붉은 칸에 빨간 글씨로 적힙니다.',
    build(s, P, run, A) {
      const X = facts(s), bi = firstOut(X);
      // A quiet navy panel: navy is only mixed into the terminal background, so the panel reads as a panel without becoming a block of colour.
      const NV = mix(P.navy, P.bg, P.dark ? 0.55 : 0.9);
      const CY = mix(P.cyan, NV, P.dark ? 0.35 : 0.15), YL = P.dark ? mix(P.yellow, NV, 0.12) : deep(P.yellow, P), WH = P.bright, DM = mix(P.bright, NV, 0.45), GN = P.green, RD = P.red;
      const S = (t, fg, bold) => [t, fg, NV, bold ? 1 : 0];
      const inner = A - 4;
      const map = k => ({ lab: [WH, 0], num: [YL, 1], st: [k === 'tight' ? YL : WH, k === 'tight' ? 1 : 0], lead: [WH, 1], sub: [WH, 0], dim: [DM, 0], hot: [GN, 1], hotnum: [GN, 1] });
      const bar = (used, k) => {
        const n = 10, f = Math.round(Math.max(0, Math.min(100, used)) / 100 * n), c = k === 'out' ? RD : k === 'tight' ? YL : CY;
        return clean([S('■'.repeat(f), c, 1), S('□'.repeat(n - f), DM)]);
      };
      const limRow = (label, used, reset, f, i) => {
        const k = stateOf(f);
        const head = [S(padW(label, 8) + ' ', WH, 1), S(padStartW(pctTxt(used), 4), YL, 1), ...(A >= 112 ? [S('  ', WH), ...bar(used, k)] : []), S('  ', WH)];
        const verdictSegs = vt => {
          if (k === 'out') {
            const lit = i !== bi || on(run);                                          // the only thing that blinks: the most urgent red cell
            const rb = mix(P.red, NV, P.dark ? 0.74 : 0.84);
            return [[' ► ' + plainOf(vt) + ' ◄ ', lit ? RD : mix(RD, rb, 0.5), rb, 1]];
          }
          const mc = k === 'tight' ? YL : CY;
          return [S(' ► ', mc, 1), ...paint(vt, map(k), NV), S(' ◄', mc, 1)];
        };
        const room = inner - segW(head);
        let sel = null;
        for (const withReset of [true, false]) {
          for (const vt of verdictTiers(f, s)) {
            const vs = verdictSegs(vt);
            if (segW(vs) + (withReset ? 9 : 0) <= room) { sel = [withReset, vs]; break; }
          }
          if (sel) break;
        }
        if (!sel) sel = [false, verdictSegs(verdictTiers(f, s).slice(-1)[0])];
        const [withReset, vs] = sel;
        const gap = inner - segW(head) - segW(vs) - (withReset ? 8 : 0);
        return clean([S('║ ', CY), ...head, ...vs, S(' '.repeat(Math.max(0, gap)), WH), ...(withReset ? [S('↻ ' + padStartW(fmtReset(reset), 6), DM)] : []), S(' ║', CY)]);
      };
      const top = () => {
        const L = [S('╔═', CY), S('╡', CY), S(' ► ', YL, 1), S(s.model, WH, 1), S('  ' + s.effort, DM), S(' ◄ ', YL, 1), S('╞', CY)];
        const t0 = [...L, S('═ ', CY), S(s.folder, WH, 1), S(' / ', DM), S(s.branch, DM), S(' ' + X.mark, DM), S(' ═ ', CY), S(fmtElapsed(s.elapsed), DM), S(' ', CY)];
        const t1 = [...L, S('═ ', CY), S(s.folder, WH, 1), S(' / ', DM), S(s.branch, DM), S(' ', CY)];
        const t2 = [...L, S('═ ', CY), S(s.folder, WH, 1), S(' ', CY)];
        const t = [t0, t1, t2, L].find(x => segW(x) + 1 <= A) || L;
        return [...t, S(dashes(A - segW(t) - 1, '═'), CY), S('╗', CY)];
      };
      const bottom = () => {
        const kc = ctxStateOf(X);
        const L = [S('╚═', CY), S('╡', CY), S(' 컨텍스트 ', WH, 1), S(padStartW(X.pc + '%', 3), kc === 'out' ? RD : YL, 1), S(' ', WH), S('╞', CY), S('═ ', CY)];
        const ct = fitParts(compactTiers(X), A - 1 - segW(L) - 1);
        const segs = [...L, ...paint(ct, map('ok'), NV), S(' ', CY)];
        return [...segs, S(dashes(A - segW(segs) - 1, '═'), CY), S('╝', CY)];
      };
      return [top(), ...LIM(s, X).map((l, i) => limRow(...l, i)), bottom()];
    }
  });

  /* ================================================================ b5 */
  /* Alert blocks: like GitHub callouts. A heavy coloured bar and an icon start each row; the bar colour is the state of that row. */
  DESIGNS.push({
    id: 'b5', family: 'box', name: 'Alert blocks', ko: '알림 블록',
    lede: '줄마다 굵은 세로 막대와 아이콘이 붙는 알림 블록입니다. 막대 색이 그 줄의 상태(파랑 측정 중, 초록 여유, 호박 빠듯, 빨강 바닥, 보라 compact)를 말하고, 예보는 줄 안 글자로 적힙니다.',
    build(s, P, run, A) {
      const X = facts(s), PUR = P.lavender, dp = c => deep(c, P), bi = firstOut(X);
      const SC = { meas: P.blue, ok: P.emerald, tight: P.amber, out: P.red };
      const IC = { meas: '●', ok: '✓', tight: '▲', out: '✖' };
      const bgOf = (c, k) => tint(c, P, P.dark ? (k === 'out' ? 0.78 : 0.9) : (k === 'out' ? 0.88 : 0.93));
      const line = (bc, icon, body, bg) => {
        const segs = [['┃', bc, bg, 1], [' ', P.label, bg], icon, [' ', P.label, bg], ...body];
        return [...segs, [' '.repeat(Math.max(0, A - segW(segs))), P.label, bg]];
      };
      const START = 5;                                                               // bar, space, icon (2), space
      // choose a verdict tier and whether the right-hand column (reset / remaining) still fits
      const place = (headW, tiersSegs, right) => {
        const room = A - START - headW - 1;                                          // 1 = trailing cell
        for (const wr of [true, false]) for (const vs of tiersSegs) if (segW(vs) + (wr ? 10 : 0) <= room) return [wr, vs];
        return [false, tiersSegs[tiersSegs.length - 1]];
      };
      const finish = (bc, icon, head, vs, wr, rightTxt, rightCol, bg) => {
        const gap = A - START - segW(head) - segW(vs) - (wr ? 10 : 1);
        return line(bc, icon, [...head, ...vs, [' '.repeat(Math.max(0, gap)), P.label, bg], ...(wr ? [[padStartW(rightTxt, 9), rightCol, bg]] : [])], bg);
      };
      const limRow = (label, used, reset, f, i) => {
        const k = stateOf(f), c = SC[k], bg = bgOf(c, k);
        const ic = k === 'out' && i === bi && !on(run) ? soft(P.red, P, 0.5) : c;   // the only thing that blinks: the most urgent ✖
        const map = { lab: [P.dim, 0], num: [P.bright, 1], st: [dp(c), 1], lead: [dp(P.red), 1], sub: [dp(P.red), 0], dim: [k === 'meas' ? dp(P.blue) : P.dim, 0] };
        const head = [[padW(label, 9), P.bright, bg, 1], [padStartW(pctTxt(used), 4), k === 'ok' || k === 'meas' ? P.bright : dp(c), bg, 1], ['  ', P.label, bg]];
        const tiers = verdictTiers(f, s).map(vt => paint(vt, map, bg));
        const [wr, vs] = place(segW(head), tiers);
        return finish(c, [padW(IC[k], 2), ic, bg, 1], head, vs, wr, '↻ ' + fmtReset(reset), P.dim, bg);
      };
      const ctxRow = () => {
        const kc = ctxStateOf(X), bg = bgOf(PUR, 'ok');
        const map = { lab: [P.dim, 0], num: [P.bright, 1], dim: [P.dim, 0], hot: [dp(PUR), 1], hotnum: [dp(PUR), 1] };
        const head = [[padW('컨텍스트', 9), P.bright, bg, 1], [padStartW(X.pc + '%', 4), kc === 'ok' ? P.bright : dp(SC[kc]), bg, 1], ['  ', P.label, bg]];
        const tiers = compactTiers(X).map(ct => paint(ct, map, bg));
        const [wr, vs] = place(segW(head), tiers);
        return finish(PUR, [padW('◇', 2), PUR, bg, 1], head, vs, wr, '남음 ' + remK(X.left), P.dim, bg);
      };
      const idRow = () => {
        const bg = bgOf(P.gray, 'ok'), sp = ['  ·  ', P.gray, bg];
        const m = [[s.model, P.bright, bg, 1]], ef = [['  ' + s.effort, P.dim, bg]];
        const dirb = [[s.folder, P.bright, bg, 1], [' / ', P.gray, bg], [s.branch, P.dim, bg], [' ' + X.mark, P.dim, bg]];
        const el = [[fmtElapsed(s.elapsed), P.gray, bg]];
        const tiers = [[...m, ...ef, sp, ...dirb, sp, ...el], [...m, ...ef, sp, ...dirb], [...m, sp, [s.folder, P.bright, bg, 1]], m];
        return line(P.gray, ['◆ ', P.gray, bg, 1], pick(A - START, tiers), bg);
      };
      return [idRow(), ...LIM(s, X).map((l, i) => limRow(...l, i)), ctxRow()];
    }
  });

  /* ================================================================ b6 */
  /* Headline card: one wide rounded card. The top border carries one chip with the most important sentence right now. */
  DESIGNS.push({
    id: 'b6', family: 'box', name: 'Headline card', ko: '헤드라인 카드',
    lede: '둥근 카드 윗줄에 지금 가장 중요한 한 문장이 칩으로 붙고, 아래에 5시간, 주간, 컨텍스트가 같은 칸 위치로 줄지어 있습니다. 컨텍스트 줄은 카드 아래 테두리를 겸하고, 장미색, 복숭아색, 모래색 따뜻한 색을 씁니다.',
    build(s, P, run, A) {
      const X = facts(s), BD = soft(P.peach, P, 0.3), SAND = mix(P.amber, P.dim, 0.5), dp = c => deep(c, P);
      const DOT = { meas: '○', ok: '●', tight: '●', out: '●' };
      const stc = k => k === 'out' ? dp(P.rose) : k === 'tight' ? dp(P.peach) : k === 'meas' ? P.dim : SAND;
      const rowBg = k => k === 'out' ? tint(P.rose, P, P.dark ? 0.84 : 0.9) : k === 'tight' ? tint(P.peach, P, P.dark ? 0.88 : 0.92) : undefined;
      // the most important sentence right now (tiers, widest first) and its state
      const headline = () => {
        const L = LIM(s, X), outs = L.filter(x => x[3].kind === 'out').sort((p, q) => p[3].eta - q[3].eta);
        if (outs.length) {
          const w = outs[0], o = outs[1], e = fmtSpan(w[3].eta), b = fmtSpan(w[3].blocked), es = fmtSpanShort(w[3].eta), bs = fmtSpanShort(w[3].blocked), base = '▲ ' + w[0] + ' ';
          return { k: 'out', tiers: [base + e + ' 뒤 바닥 · ' + b + ' 막힘' + (o ? ' · ' + o[0] + '도 바닥' : ''), base + e + ' 뒤 바닥 · ' + b + ' 막힘',
            base + es + ' 뒤 바닥 · ' + bs + ' 막힘', base + es + ' 뒤 바닥'] };
        }
        const tights = L.filter(x => x[3].kind === 'tight').sort((p, q) => q[3].at - p[3].at);
        if (tights.length) {
          const w = tights[0], o = tights[1], base = '△ ' + w[0] + ' ', at = Math.round(w[3].at);
          return { k: 'tight', tiers: [base + '리셋 때 ' + at + '% 빠듯' + (o ? ' · ' + o[0] + '도 ' + Math.round(o[3].at) + '%' : ''), base + '리셋 때 ' + at + '% 빠듯', base + at + '% 빠듯'] };
        }
        if (L.some(x => x[3].kind === 'measuring')) return { k: 'meas', tiers: ['예보 측정 중 · ' + fmtMin(s.measureLeft) + ' 뒤', '예보 측정 중'] };
        return { k: 'ok', tiers: ['두 한도 모두 여유', '여유'] };
      };
      const top = () => {
        const h = headline(), text = h.tiers.find(t => 4 + 2 + strW(t) <= A) || h.tiers[h.tiers.length - 1];
        const hue = h.k === 'out' ? P.rose : h.k === 'tight' ? P.amber : h.k === 'ok' ? P.green : P.gray, bg = hiBg(hue, P);
        const fg = h.k === 'out' && !on(run) ? hiDim(hue, P) : h.k === 'meas' ? P.dim : hiFg(hue, P);   // the only thing that blinks: the rose chip's text
        return edge(A, '╭─', '─╮', '─', BD, [[' ' + text + ' ', fg, bg, 1]], []);
      };
      const limRow = (label, used, reset, f) => {
        const k = stateOf(f), c = stc(k), bg = rowBg(k), b = bg === undefined ? -1 : bg, inner = A - 2;
        const map = { lab: [P.dim, 0], num: [P.bright, 1], st: [c, 1], lead: [dp(P.rose), 1], sub: [dp(P.rose), 0], dim: [P.dim, 0] };
        const head = [[' ', P.label, b], [DOT[k], stc(k), b, 1], [' ', P.label, b], [label, SAND, b, 1], [' ', P.label, b],
          [pctTxt(used), k === 'out' ? dp(P.rose) : k === 'tight' ? dp(P.peach) : P.bright, b, 1], [' '.repeat(Math.max(1, 13 - strW(label) - 1 - strW(pctTxt(used))) + 3), P.label, b]];
        const tiers = verdictTiers(f, s).map(vt => paint(vt, map, bg));
        let sel = null;
        for (const wr of [true, false]) { for (const vs of tiers) if (segW(head) + segW(vs) + (wr ? 10 : 1) <= inner) { sel = [wr, vs]; break; } if (sel) break; }
        const [wr, vs] = sel || [false, tiers[tiers.length - 1]];
        const gap = inner - segW(head) - segW(vs) - (wr ? 10 : 0);
        return clean([['│', BD], ...head, ...vs, [' '.repeat(Math.max(0, gap)), P.label, b], ...(wr ? [[padStartW('↻ ' + fmtReset(reset), 9), P.dim, b], [' ', P.label, b]] : []), ['│', BD]]);
      };
      const footer = () => {
        const kc = ctxStateOf(X), cm = { lab: [P.dim, 0], num: [P.bright, 1], dim: [P.dim, 0], hot: [dp(P.rose), 1], hotnum: [dp(P.rose), 1] };
        const L = [['╰ ', BD], ['●', stc(kc), -1, 1], [' ', BD], ['컨텍스트', SAND, -1, 1], [' ', BD], [X.pc + '%', kc === 'ok' ? P.bright : stc(kc), -1, 1], [' '.repeat(Math.max(1, 13 - 9 - strW(X.pc + '%')) + 3), BD]];
        const idp = [[s.model, P.bright, -1, 1]];
        if (A >= 94) idp.push([' · ' + s.effort, P.dim], [' · ', P.gray], [s.folder, P.bright, -1, 1]);
        if (A >= 112) idp.push([' / ', P.gray], [s.branch, P.dim], [' ' + X.mark + ' · ', P.dim], [padStartW(fmtElapsed(s.elapsed), 6), P.gray]);
        const right = [[' ', BD], ...idp, [' ─╯', BD]];
        for (const ct of compactTiers(X)) {
          const cs = paint(ct, cm), fill = A - segW(L) - segW(cs) - 1 - segW(right);
          if (fill >= 1) return clean([...L, ...cs, [' ', BD], [dashes(fill, '─'), BD], ...right]);
        }
        const cs = paint(compactTiers(X).slice(-1)[0], cm);
        return clean([...L, ...cs, [' ', BD], [dashes(A - segW(L) - segW(cs) - 1 - 3, '─'), BD], ['─╯', BD]]);
      };
      return [top(), ...LIM(s, X).map(l => limRow(...l)), footer()];
    }
  });

  /* ================================================================ b7 */
  /* Stickers: one card per subject with an emoji sticker on the top-left corner. The verdict is written in the bottom border. Sunset colours. */
  DESIGNS.push({
    id: 'b7', family: 'box', name: 'Stickers', ko: '스티커',
    lede: '카드 왼쪽 위 테두리에 이모지 스티커가 붙고(바닥나면 🔥), 예보는 카드 아래 테두리에 글자로 적힙니다. 카드마다 노을색 테두리(주황, 분홍, 보라)를 쓰고, 빠듯하면 금색, 바닥나면 빨간색으로 바뀝니다.',
    build(s, P, run, A) {
      const X = facts(s), HUE = [P.orange, P.pink, P.violet], GOLD = P.amber, dp = c => deep(c, P), bi = firstOut(X);
      const stc = (k, hue) => k === 'out' ? P.red : k === 'tight' ? GOLD : hue;
      const map = (k, hue) => ({ lab: [P.dim, 0], num: [P.bright, 1], st: [dp(k === 'tight' ? GOLD : hue), 1], dim: [P.gray, 0], hot: [dp(hue), 1], hotnum: [dp(hue), 1] });
      const gaugeN = w => w >= 36 ? 12 : w >= 30 ? 10 : 8;
      const card = (w, o) => [
        edge(w, '╭', '─╮', '─', o.border, [[' ', o.border], [o.sticker, o.border], [' ' + o.label + ' ', P.bright, -1, 1]], [[' ' + padStartW(o.pct, 4) + ' ', o.numColor, -1, 1]]),
        bodyRow(P, w, '│', o.border, o.body),
        edge(w, '╰─', '─╯', '─', o.border, o.bot, [])];
      const limit = (i, w) => {
        const [label, used, reset, f] = LIM(s, X)[i], k = stateOf(f), hue = HUE[i], c = stc(k, hue), m = map(k, hue);
        let bot;
        if (k === 'out') {
          const vt = fitParts(verdictTiers(f, s), w - 4 - 2);                          // chip: 1 space each side
          const lit = i !== bi || on(run);                                           // the only thing that blinks: the most urgent red chip
          bot = [[' ' + plainOf(vt) + ' ', lit ? hiFg(P.red, P) : hiDim(P.red, P), hiBg(P.red, P), 1]];
        } else {
          const mark = k === 'tight' ? ['★ ', dp(GOLD)] : k === 'ok' ? ['☆ ', dp(hue)] : ['○ ', P.gray];
          bot = [[' ', c], [mark[0], mark[1], -1, 1], ...paint(fitParts(verdictTiers(f, s), w - 4 - 4), m), [' ', c]];
        }
        return card(w, {
          border: c, sticker: k === 'out' ? '🔥' : i === 0 ? '⏳' : '🌙', label, pct: pctTxt(used), numColor: k === 'ok' || k === 'meas' ? P.bright : dp(c),
          body: [{ gauge: [gaugeN(w), used, used, c, P.empty, P.empty] }, ['  ↻ ' + padStartW(fmtReset(reset), 6), P.gray]], bot
        });
      };
      const ctx = w => {
        const k = ctxStateOf(X), hue = P.violet, c = stc(k, hue), m = map('ok', hue);
        return card(w, {
          border: c, sticker: '🧠', label: '컨텍스트', pct: X.pc + '%', numColor: k === 'ok' ? P.bright : dp(c),
          body: [{ gauge: [gaugeN(w), X.pc, X.pc, c, P.empty, P.empty] }, ['  ' + padStartW(remK(X.left), 4) + ' 남음', P.gray]],
          bot: (() => { const r = iconFit(w - 4 - 2, compactTiers(X), 3); return [[' ', c], ...(r.ico ? [['🧹 ', P.label]] : []), ...paint(r.parts, m), [' ', c]]; })()
        });
      };
      const idO = { badge: [['☆ ', GOLD, -1, 1], [s.model, P.violet, -1, 1]], sep: ['  │  ', P.gray], meta: P.pink, dir: P.bright, br: P.peach };
      const sep = idO.sep;
      const id = narrow => identLine(s, P, X, A, idO, narrow
        ? compactTiers(X).map(ct => [sep, ['🧠 ' + padStartW(X.pc + '%', 3), dp(P.violet), -1, 1], sep, ['🧹 ', P.label], ...paint(ct, map('ok', P.violet))]) : null);
      return cardLayout(P, A, { id, limit, ctx });
    }
  });
})();

/* ===== designs-mark.js ===== */
// Mark family: designs led by typography, filled chips, emoji and special characters rather than lines.
// m1 Brackets, m2 Scoreboard, m3 Sky tone, m4 Fill bar, m5 Chips, m6 Type only.
// One subject per row, fixed columns (padded), the verdict is always written in words.
(function () {
  const PCT = n => Math.round(n) + '%';
  const FW = s => String(s).replace(/[0-9]/g, d => String.fromCharCode(0xFF10 + Number(d))).replace(/%/g, '％');   // fullwidth digits: "bigger" type
  const led = (c, P) => (P.dark ? c : mix(c, P.white, 0.5));                // bright LED colour that also reads on a dark tile in the light theme
  const deep = (c, P) => (P.dark ? c : mix(c, P.ink, 0.2));                  // text colour that keeps contrast on the light page
  const padSegs = (segs, w, col) => { const n = w - segW(segs); return n > 0 ? [...segs, [' '.repeat(n), col]] : segs; };
  const how = X => (X.last && X.last.trigger === 'auto' ? '자동' : '수동');
  const swing = X => fmtK(X.last.pre) + '→' + fmtK(X.last.post);
  const limits = (s, X) => [
    { label: '5시간', used: s.h5, reset: s.h5Reset, f: X.f5, tw: 8 },
    { label: '주간', used: s.d7, reset: s.d7Reset, f: X.f7, tw: 12 }
  ];
  const sty = f => (f.kind === 'out' ? 'out' : f.kind === 'tight' ? 'tight' : 'ok');

  /* m1. Brackets: print-like typography. 【name】 『forecast sentence』 〔reset〕. Ink + vermilion + gold. */
  DESIGNS.push({
    id: 'm1', family: 'mark', name: 'Brackets', ko: '괄호',
    lede: '한도마다 한 줄이고, 이름은 【】, 예보 문장은 『』, 리셋은 〔〕 괄호 안에 적힙니다. 바닥나는 예보는 주홍 글씨에 괄호가 깜빡이고, 빠듯함은 주홍 글씨, 여유는 흰 글씨입니다.',
    build(s, P, run, avail) {
      const X = facts(s);
      const INK = P.bright, DIM = P.dim, FADE = P.gray, GOLD = deep(P.amber, P), VERM = P.coral;
      const wide = avail >= 96, LW = wide ? 12 : 9, G = avail >= 110 ? '   ' : '  ', VW = 42;
      const warn = n => (n >= 90 ? VERM : GOLD);
      const gap = [G, FADE];
      const name = t => padSegs([['【', FADE], [t, INK, -1, 1], ['】', FADE]], LW, FADE);
      const verdict = f => {
        if (f.kind === 'out') {
          const lit = on(run) ? VERM : mix(VERM, P.bg, 0.5);
          return [['『', lit, -1, 1], [fmtSpan(f.eta) + ' 뒤 바닥', VERM, -1, 1], [' · ' + fmtSpan(f.blocked) + ' 막힘', VERM], ['』', lit, -1, 1]];
        }
        if (f.kind === 'tight') return [['『', VERM], ['리셋 때 ', DIM], [PCT(f.at), GOLD, -1, 1], [' 빠듯', VERM, -1, 1], ['』', VERM]];
        if (f.kind === 'ok') return [['『', FADE], ['리셋 때 ', DIM], [PCT(f.at), GOLD, -1, 1], [' 여유', INK], ['』', FADE]];
        if (f.kind === 'measuring') return [['『', FADE], ['측정 중 · ' + fmtMin(s.measureLeft) + ' 뒤 예보', FADE], ['』', FADE]];
        return [['『', FADE], ['사용 멈춤', FADE], ['』', FADE]];
      };
      const compactV = () => {
        if (X.justNow) return [['『', GOLD], ['방금 compact ', INK, -1, 1], [swing(X), GOLD, -1, 1], ['』', GOLD]];
        if (!X.n) return [['『', FADE], ['compact 없음', FADE], ['』', FADE]];
        return [['『', FADE], ['compact ', DIM], [X.n + '회', GOLD, -1, 1], [' · ' + fmtAgo(X.last.ago) + ' · ' + how(X), DIM], ['』', FADE]];
      };
      const idFull = [['《', FADE], [s.model, INK, -1, 1], ['》', FADE], [' ' + s.effort, DIM], [' ・ ', FADE], [s.folder, INK, -1, 1], [' ・ ', FADE], [s.branch, DIM], [' ' + X.mark, FADE], [' ・ ', FADE], [fmtElapsed(s.elapsed), GOLD, -1, 1]];
      const idMid = [['《', FADE], [s.model, INK, -1, 1], ['》', FADE], [' ' + s.effort, DIM], [' ・ ', FADE], [s.folder, INK, -1, 1], [' ・ ', FADE], [s.branch, DIM]];
      const idMin = [['《', FADE], [s.model, INK, -1, 1], ['》', FADE], [' ', FADE], [s.folder, INK, -1, 1]];
      const out = [pick(avail, [idFull, idMid, idMin])];
      for (const L of limits(s, X)) {
        out.push([...name(L.label), [padStartW(PCT(L.used), 4), warn(L.used), -1, 1], gap, ...padSegs(verdict(L.f), VW, FADE), gap,
          ['〔', FADE], ['리셋 ', DIM], [fmtReset(L.reset), INK], ['〕', FADE]]);
      }
      out.push([...name(wide ? '컨텍스트' : 'ctx'), [padStartW(X.pc + '%', 4), warn(X.pc), -1, 1], gap, ...padSegs(compactV(), VW, FADE), gap,
        ['〔', FADE], ['남음 ', DIM], [fmtK(X.left), INK], ['〕', FADE]]);
      return out;
    }
  });

  /* m2. Scoreboard: numbers and times sit in dark tiles like an LED panel. The run-out tile flashes red. */
  DESIGNS.push({
    id: 'm2', family: 'mark', name: 'Scoreboard', ko: '전광판',
    lede: '숫자가 어두운 타일 안에 들어갑니다. 사용 %와 남은 시간(시:분:초)이 타일에 찍히고, 바닥나기까지의 시간 타일은 빨간 숫자가 깜빡입니다. 예보는 타일 옆에 말로 그대로 적힙니다.',
    build(s, P, run, avail) {
      const X = facts(s), wide = avail >= 96, VW = 44;
      const TILE = mix(P.ink, P.navy, 0.4);
      const AMB = led(P.amber, P), GRN = led(P.emerald, P), RED = led(P.red, P), DIML = mix(AMB, TILE, 0.3);
      const tile = (t, fg, bg, b) => [' ' + t + ' ', fg, bg === undefined ? TILE : bg, b === undefined ? 1 : b];
      const sp = n => [' '.repeat(n), P.label];
      const verdict = (f, tw) => {
        const T = x => padStartW(fmtHMS(x), tw);
        if (f.kind === 'out') {
          const fl = on(run);
          return [tile(T(f.eta), fl ? RED : mix(RED, TILE, 0.55)), [' 뒤 바닥', P.red, -1, 1], [' · ', P.gray], tile(T(f.blocked), RED), [' 막힘', P.red, -1, 1]];
        }
        if (f.kind === 'tight') return [['리셋 때 ', P.label], tile(PCT(f.at), AMB), [' 빠듯', deep(P.amber, P), -1, 1]];
        if (f.kind === 'ok') return [['리셋 때 ', P.label], tile(PCT(f.at), GRN), [' 여유', P.emerald, -1, 1]];
        if (f.kind === 'measuring') return [['측정 중', P.gray, -1, 1], [' · ', P.gray], tile(fmtHMS(s.measureLeft), DIML), [' 뒤 예보', P.gray]];
        return [['사용 멈춤', P.gray]];
      };
      const pcCol = f => (f.kind === 'out' ? RED : f.kind === 'tight' ? AMB : f.kind === 'ok' ? GRN : DIML);
      const head = [tile(s.model, P.white), tile(s.effort, AMB), [' ' + s.folder, P.bright, -1, 1], [' / ' + s.branch + ' ' + X.mark, P.dim], sp(2), tile(fmtHMS(s.elapsed), DIML)];
      const headMin = [tile(s.model, P.white), tile(s.effort, AMB), [' ' + s.folder, P.bright, -1, 1], [' / ' + s.branch, P.dim]];
      const headMini = [tile(s.model, P.white), [' ' + s.folder, P.bright, -1, 1]];
      const out = [pick(avail, [head, headMin, headMini])];
      for (const L of limits(s, X)) {
        const rst = wide ? [['리셋 ', P.label], tile(padStartW(fmtHMS(L.reset), L.tw), DIML)] : [['↻' + fmtReset(L.reset), P.gray]];
        out.push([[padW(L.label, 9), P.bright, -1, 1], tile(padStartW(PCT(L.used), 4), pcCol(L.f)), sp(2), ...padSegs(verdict(L.f, L.tw), VW, P.label), sp(2), ...rst]);
      }
      const cv = X.justNow ? [['방금 compact ', P.emerald, -1, 1], tile(swing(X), GRN)]
        : !X.n ? [['compact 없음', P.gray]]
          : [['compact ', P.label], tile(X.n + '회', AMB), [' · ' + fmtAgo(X.last.ago) + ' · ' + how(X), P.dim]];
      const cc = X.pc >= 90 ? RED : X.pc >= 75 ? AMB : GRN;
      const right = wide ? [['남음 ', P.label], tile(fmtK(X.left), DIML)] : [['남음 ' + fmtK(X.left), P.gray]];
      out.push([[padW('컨텍스트', 9), P.bright, -1, 1], tile(padStartW(X.pc + '%', 4), cc), sp(2), ...padSegs(cv, VW, P.label), sp(2), ...right]);
      return out;
    }
  });

  /* m3. Sky tone: the verdict words carry the state in colour only. Sky = ample, amber = tight, rose = runs out. No icons, no row band. */
  DESIGNS.push({
    id: 'm3', family: 'mark', name: 'Sky tone', ko: '하늘색',
    lede: '아이콘 없이 예보 글자의 색만으로 상태를 보여 줍니다. 여유는 하늘색, 빠듯은 호박색, 바닥은 장미색과 깜빡이는 ▲입니다. 바탕을 칠하는 곳은 모델 이름 하나뿐입니다.',
    build(s, P, run, avail) {
      const X = facts(s);
      const SKY = P.sky, ROSE = P.rose, SLATE = mix(P.indigo, P.dim, 0.45);
      const G = avail >= 110 ? '   ' : '  ', VW = 40;
      const verdict = f => {
        if (f.kind === 'out') {
          const fl = on(run);
          return [['▲ ', fl ? ROSE : mix(ROSE, P.bg, 0.6), -1, 1], [fmtSpan(f.eta) + ' 뒤 바닥', ROSE, -1, 1], [' · ' + fmtSpan(f.blocked) + ' 막힘', ROSE]];
        }
        // Severity order: ample in calm sky blue, tight in amber, out in rose.
        if (f.kind === 'tight') return [['리셋 때 ', SLATE], [PCT(f.at), P.amber, -1, 1], [' 빠듯', P.amber, -1, 1]];
        if (f.kind === 'ok') return [['리셋 때 ', SLATE], [PCT(f.at), SKY, -1, 1], [' 여유', SKY]];
        if (f.kind === 'measuring') return [['측정 중', SLATE, -1, 1], [' · ' + fmtMin(s.measureLeft) + ' 뒤 예보', SLATE]];
        return [['사용 멈춤', SLATE, -1, 1]];
      };
      const idFull = [[' ' + s.model + ' ', hiFg(SKY, P), hiBg(SKY, P), 1], [' ' + s.effort, SLATE], ['  ', P.label], [s.folder, P.bright, -1, 1], [' · ', SLATE], [s.branch, P.dim], [' ' + X.mark, SLATE], ['  ', P.label], [fmtElapsed(s.elapsed), SLATE]];
      const idMin = [[' ' + s.model + ' ', hiFg(SKY, P), hiBg(SKY, P), 1], [' ' + s.effort, SLATE], ['  ', P.label], [s.folder, P.bright, -1, 1], [' · ', SLATE], [s.branch, P.dim]];
      const idMini = [[' ' + s.model + ' ', hiFg(SKY, P), hiBg(SKY, P), 1], ['  ', P.label], [s.folder, P.bright, -1, 1]];
      const out = [pick(avail, [idFull, idMin, idMini])];
      for (const L of limits(s, X)) {
        const f = L.f, isOut = f.kind === 'out';
        const segs = [[padW(L.label, 9), isOut ? ROSE : P.dim, -1, 1], [padStartW(PCT(L.used), 4), isOut ? ROSE : P.bright, -1, 1], [G, P.label],
          ...padSegs(verdict(f), VW, P.label), [G, P.label], ['리셋 ', SLATE], [fmtReset(L.reset), isOut ? P.bright : P.dim]];
        out.push(segs);
      }
      const cv = X.justNow ? [['방금 compact ', SKY, -1, 1], [swing(X), SKY, -1, 1]]
        : !X.n ? [['compact 없음', SLATE]]
          : [['compact ', SLATE], [X.n + '회', P.bright, -1, 1], [' · ' + fmtAgo(X.last.ago) + ' · ' + how(X), P.dim]];
      out.push([[padW('컨텍스트', 9), P.dim, -1, 1], [padStartW(X.pc + '%', 4), P.bright, -1, 1], [G, P.label],
        ...padSegs(cv, VW, P.label), [G, P.label], [fmtK(X.left) + ' 남음', SLATE]]);
      return out;
    }
  });

  /* m4. Fill bar: each row has a track whose background fills from the left in proportion to usage. No text ever sits on the track,
     so the edge of the fill never cuts through a word, and filled and empty cells differ clearly in brightness. */
  DESIGNS.push({
    id: 'm4', family: 'mark', name: 'Fill bar', ko: '채움 막대',
    lede: '이름과 % 옆의 막대 칸이 쓴 만큼 왼쪽부터 배경색으로 찹니다. 빈 칸은 점선이고 ┤가 100%입니다. 막대 칸에는 글자를 얹지 않아 채움 경계가 글자를 자르지 않습니다. 채움 색은 줄마다 고정(하늘·라벤더·민트)이고, 빠듯·바닥은 %와 예보 글자 색으로 보여 줍니다.',
    build(s, P, run, avail) {
      const X = facts(s), SKY = P.sky, LAV = P.lavender, MINT = P.mint, LW = 9;
      const keep = segs => segs.filter(sg => sg[0] !== '');
      // Filled cells take the row's own hue (never the state colour), so two rows filled at once never melt into one block;
      // the unfilled part is a dotted line with no background and ┤ marks 100%. The state shows in the % and the forecast words.
      const track = (used, hue, TW) => {
        const u0 = Math.round(Math.max(0, Math.min(100, used)) / 100 * TW), u = used >= 1 && u0 === 0 ? 1 : u0;
        return keep([[' '.repeat(u), P.label, mix(hue, P.bg, P.dark ? 0.45 : 0.55)], ['┄'.repeat(TW - u), P.empty], ['┤', P.gray]]);
      };
      const chipM = [' ' + s.model + ' ', deep(SKY, P), tint(SKY, P, 0.8), 1];
      const ident = [[chipM, [' ' + s.effort, P.dim], ['   ' + s.folder, P.bright, -1, 1], [' / ' + s.branch + ' ' + X.mark, P.dim], ['   ' + fmtElapsed(s.elapsed), P.gray]],
        [chipM, [' ' + s.effort, P.dim], ['   ' + s.folder, P.bright, -1, 1], [' / ' + s.branch, P.dim]], [chipM, ['  ' + s.folder, P.bright, -1, 1]]];
      const rows = limits(s, X).map((L, i) => ({ label: L.label, used: L.used, hue: [SKY, LAV][i], tail: m => fText(L.f, P, run, m, s), right: '↻' + fmtReset(L.reset) }));
      rows.push({ label: '컨텍스트', short: 'ctx', used: X.pc, hue: MINT, tail: m => compactText(X, P, m), right: fmtK(X.left) + ' 남음' });
      const lineOf = (r, o, vw) => {
        const tail = r.tail(o.mode);
        return keep([[padW(o.narrow && r.short ? r.short : r.label, LW), deep(r.hue, P), -1, 1], [padStartW(Math.round(r.used) + '%', 4), warnBy(r.used, P.bright, P), -1, 1], ['  ', P.label],
          ...track(r.used, r.hue, o.TW), [o.G, P.label], ...tail, ...(o.right ? [[' '.repeat(Math.max(0, vw - segW(tail))) + o.G, P.label], [r.right, P.gray]] : [])]);
      };
      const tiers = [{ TW: 24, G: '   ', mode: 'full', right: 1 }, { TW: 20, G: '   ', mode: 'full', right: 1 }, { TW: 16, G: '  ', mode: 'full', right: 1 }, { TW: 16, G: '  ', mode: 'mid', right: 1 },
        { TW: 12, G: '  ', mode: 'mid', right: 1 }, { TW: 12, G: '  ', mode: 'mid', right: 0 }, { TW: 10, G: '  ', mode: 'short', right: 0, narrow: 1 }];
      for (const o of tiers) {
        const vw = Math.max(...rows.map(r => segW(r.tail(o.mode))));
        const ls = rows.map(r => lineOf(r, o, vw));
        if (ls.every(l => segW(l) <= avail) || o === tiers[tiers.length - 1]) return [pick(avail, ident), ...ls];
      }
    }
  });

  /* m5. Chips: each row is the same fixed sequence of emoji chips on a tinted strip. */
  DESIGNS.push({
    id: 'm5', family: 'mark', name: 'Chips', ko: '칩',
    lede: '줄마다 같은 자리에 칩이 놓입니다. 이름과 %, 예보 말, 리셋 순서입니다. 예보 칩은 민트, 노랑, 장미로 바뀌고, 바닥나면 장미 칩의 글자가 깜빡입니다.',
    build(s, P, run, avail) {
      const X = facts(s);
      const wide = avail >= 90, LB = wide ? 8 : 5, G = avail >= 110 ? 2 : 1, ROSEF = mix(P.rose, P.white, 0.15);
      const ctxName = wide ? '컨텍스트' : 'ctx';
      const chip = (txt, w, bg, fg, b) => [' ' + padW(txt, w) + ' ', fg === undefined ? onColor(bg, P) : fg, bg, b === undefined ? 1 : b];
      const soft = hue => tint(hue, P, 0.86);
      const pale = hue => tint(hue, P, 0.8);                                  // chip background: a hint of the hue, text carries the colour
      const strip = (hue, chips) => {
        const bg = -1, sp = n => [' '.repeat(n), P.label, bg], o = [];
        if (wide) o.push(sp(1));
        chips.forEach((c, i) => { if (i) o.push(sp(G)); o.push(c); });
        if (wide) o.push(sp(1));
        return o;
      };
      const c1 = (label, p) => padW(label, LB) + padStartW(p, 4);
            const verdict = f => {
        if (f.kind === 'out') {
          const fl = on(run), t = '▲ ' + fmtSpan(f.eta) + ' 뒤 바닥 · ' + fmtSpan(f.blocked) + ' 막힘';
          return chip(t, 38 + 3, pale(P.rose), fl ? deep(P.rose, P) : mix(deep(P.rose, P), pale(P.rose), 0.5));
        }
        if (f.kind === 'tight') return chip('△ 리셋 때 ' + PCT(f.at) + ' 빠듯', 41, pale(P.yellow), deep(P.yellow, P));
        if (f.kind === 'ok') return chip('✓ 리셋 때 ' + PCT(f.at) + ' 여유', 41, pale(P.mint), deep(P.mint, P));
        if (f.kind === 'measuring') return chip('예보 측정 중 · ' + fmtMin(s.measureLeft) + ' 뒤', 41, pale(P.lavender), deep(P.lavender, P));
        return chip('사용 멈춤', 41, mix(P.gray, P.bg, 0.55), P.bright);
      };
      const idFull = [[' ' + s.model + ' · ' + s.effort + ' ', deep(P.pink, P), pale(P.pink), 1], ['  ' + s.folder, P.bright, -1, 1], [' / ' + s.branch + ' ' + X.mark, P.dim], ['   ' + fmtElapsed(s.elapsed), P.dim]];
      const idMid = [[' ' + s.model + ' · ' + s.effort + ' ', deep(P.pink, P), pale(P.pink), 1], ['  ' + s.folder, P.bright, -1, 1], [' / ' + s.branch, P.dim]];
      const idMin = [[' ' + s.model + ' ', deep(P.pink, P), pale(P.pink), 1], ['  ' + s.folder, P.bright, -1, 1]];
      const out = [pick(avail, [idFull, idMid, idMin])];
      const rows = [[P.pink], [P.sky]];
      limits(s, X).forEach((L, i) => {
        const hue = rows[i][0];
        out.push(strip(hue, [chip(c1(L.label, PCT(L.used)), LB + 4, pale(hue), deep(hue, P)), verdict(L.f), chip('↻ ' + padStartW(fmtReset(L.reset), 5), 13, soft(hue), P.bright, 0)]));
      });
      const peach = P.peach;
      const cc = X.justNow ? chip('방금 compact ' + swing(X), 41, pale(P.mint), deep(P.mint, P))
        : !X.n ? chip('compact 없음', 41, mix(P.gray, P.bg, 0.55), P.bright)
          : chip('compact ' + X.n + '회 · ' + fmtAgo(X.last.ago) + ' · ' + how(X), 41, pale(P.lavender), deep(P.lavender, P));
      out.push(strip(peach, [chip(c1(ctxName, X.pc + '%'), LB + 4, pale(peach), deep(peach, P)), cc, chip(fmtK(X.left) + ' 남음', 13, soft(peach), P.bright, 0)]));
      return out;
    }
  });

  /* m6. Type only: no symbols, no emoji, no lines, no chips. Bold state-coloured verdict (fullwidth digits), everything else dim. */
  DESIGNS.push({
    id: 'm6', family: 'mark', name: 'Type only', ko: '글자만',
    lede: '기호, 이모지, 선 없이 글자만 씁니다. 예보 말만 굵게 상태 색(초록, 호박, 장미)으로 적히고, 나머지는 흐리게 물러납니다. 바닥나면 첫 단어가 장미색과 흰색으로 번갈아 바뀝니다.',
    build(s, P, run, avail) {
      const X = facts(s);
      const VW = 46, G = avail >= 96 ? '   ' : '  ';
      const N = FW;
      const EM = P.emerald, AM = deep(P.amber, P), RO = P.rose, DIM = P.dim, GR = P.gray;
      const verdict = f => {
        if (f.kind === 'out') {
          const first = on(run) ? RO : P.bright, w = fmtSpan(f.eta).split(' ');
          const segs = [[N(w[0]), first, -1, 1]];
          if (w.length > 1) segs.push([' ' + N(w.slice(1).join(' ')), RO, -1, 1]);
          segs.push([' 뒤 바닥 · ' + N(fmtSpan(f.blocked)) + ' 막힘', RO, -1, 1]);
          return segs;
        }
        if (f.kind === 'tight') return [['리셋 때 ', DIM], [N(PCT(f.at)) + ' 빠듯', AM, -1, 1]];
        if (f.kind === 'ok') return [['리셋 때 ', DIM], [N(PCT(f.at)) + ' 여유', EM, -1, 1]];
        if (f.kind === 'measuring') return [['측정 중 · ' + fmtMin(s.measureLeft) + ' 뒤 예보', DIM]];
        return [['사용 멈춤', DIM]];
      };
      const compactV = () => {
        if (X.justNow) return [['방금 compact · ' + fmtK(X.last.pre) + '에서 ' + fmtK(X.last.post) + '로', EM, -1, 1]];
        if (!X.n) return [['compact 없음', DIM]];
        return [['compact ', DIM], [X.n + '회', P.bright, -1, 1], [' · ' + fmtAgo(X.last.ago) + ' · ' + how(X), DIM]];
      };
      const idFull = [[s.model, P.bright, -1, 1], ['  ' + s.effort, GR], ['  ·  ', GR], [s.folder, P.bright], ['  ' + s.branch + (s.dirty ? '  수정 있음' : ''), DIM], ['  ·  ', GR], [fmtElapsed(s.elapsed), GR]];
      const idMid = [[s.model, P.bright, -1, 1], ['  ' + s.effort, GR], ['  ·  ', GR], [s.folder, P.bright], ['  ' + s.branch, DIM]];
      const idMin = [[s.model, P.bright, -1, 1], ['  ·  ', GR], [s.folder, P.bright]];
      const out = [pick(avail, [idFull, idMid, idMin])];
      for (const L of limits(s, X)) {
        out.push([[padW(L.label, 9), GR], [padStartW(PCT(L.used), 4), P.bright], [G, GR], ...padSegs(verdict(L.f), VW, GR), [G, GR], ['리셋 ' + fmtReset(L.reset), GR]]);
      }
      out.push([[padW('컨텍스트', 9), GR], [padStartW(X.pc + '%', 4), P.bright], [G, GR], ...padSegs(compactV(), VW, GR), [G, GR], ['남음 ' + fmtK(X.left), GR]]);
      return out;
    }
  });
})();

/* ===== designs-simple.js ===== */
// Simple family (s1-s10): very clean, almost no symbols, no emoji.
// Same rules as the others: the answer is words in a fixed column, one subject per row, nothing moves with values.
(function () {
  const LIM = (s, X) => [['5시간', s.h5, s.h5Reset, X.f5], ['주간', s.d7, s.d7Reset, X.f7]];
  const pct = v => Math.round(v) + '%';
  const blink = (c, P, run) => on(run) ? c : mix(c, P.bg, 0.45);
  const ST = P => ({ ok: P.emerald, tight: P.amber, out: P.rose, wait: P.gray });
  const state = f => f.kind === 'out' ? 'out' : f.kind === 'tight' ? 'tight' : f.kind === 'ok' || f.kind === 'idle' ? 'ok' : 'wait';
  const numC = (f, P) => f.kind === 'out' ? ST(P).out : f.kind === 'tight' ? ST(P).tight : P.bright;
  const resetCol = (reset, w) => padW('리셋 ' + fmtReset(reset), w);

  // Verdict words in the state colours. mode full | mid
  function words(f, s, P, run, mode) {
    const c = ST(P);
    if (f.kind === 'out') {
      const head = [(mode === 'full' ? fmtSpan(f.eta) : fmtSpanShort(f.eta)) + ' 뒤 바닥', blink(c.out, P, run), -1, 1];
      return mode === 'full' ? [head, [' · ' + fmtSpan(f.blocked) + ' 막힘', c.out]] : [head];
    }
    if (f.kind === 'tight') return [['리셋 때 ', P.gray], [Math.round(f.at) + '%', c.tight, -1, 1], [' 빠듯', c.tight]];
    if (f.kind === 'ok') return [['리셋 때 ', P.gray], [Math.round(f.at) + '%', P.bright], [' 여유', c.ok]];
    if (f.kind === 'measuring') return [[mode === 'full' ? '예보 측정 중 · ' + fmtMin(s.measureLeft) + ' 뒤' : '측정 중', P.gray]];
    return [['사용 멈춤', P.gray]];
  }
  // Compact record. mode full | mid | short
  function cwords(X, P, mode, hi = P.bright) {
    if (X.justNow) return [['방금 compact ', P.emerald], [fmtK(X.last.pre) + '→' + fmtK(X.last.post), P.emerald, -1, 1]];
    if (!X.n) return [['compact 없음', P.gray]];
    const head = [['compact ', P.gray], [X.n + '회', hi, -1, 1]];
    if (mode === 'short') return head;
    return [...head, [' · ' + fmtAgo(X.last.ago) + (mode === 'full' ? ' · ' + (X.last.trigger === 'auto' ? '자동' : '수동') : ''), P.gray]];
  }
  // Plain identity line: model, effort, folder / branch, elapsed.
  function ident(s, P, X, avail, extra = []) {
    const m = [s.model, P.bright, -1, 1];
    return pick(avail, [
      [m, ['  ' + s.effort, P.gray], ['   ', P.label], [s.folder, P.dim], [' / ' + s.branch, P.gray], ['   ' + fmtElapsed(s.elapsed), P.gray], ...extra],
      [m, ['  ' + s.effort, P.gray], ['   ', P.label], [s.folder, P.dim], [' / ' + s.branch, P.gray], ...extra],
      [m, ['   ', P.label], [s.folder, P.dim], ...extra]
    ]);
  }

  /* s1 Plain: four rows, one fixed column layout. Colour only on the verdict. */
  DESIGNS.push({
    id: 's1', family: 'simple', name: 'Plain', ko: '단정',
    lede: '기호 없이 네 줄입니다. 항목, 사용량, 리셋, 예보가 늘 같은 열에 있고, 색은 예보 글자에만 씁니다.',
    build(s, P, run, avail) {
      const X = facts(s), out = [ident(s, P, X, avail)];
      for (const [lab, used, reset, f] of LIM(s, X))
        out.push([[padW(lab, 9), P.label], [padStartW(pct(used), 4), numC(f, P), -1, 1], ['   ', P.label], [resetCol(reset, 13), P.gray], ...words(f, s, P, run, 'full')]);
      out.push([[padW('컨텍스트', 9), P.label], [padStartW(X.pc + '%', 4), warnBy(X.pc, P.bright, P), -1, 1], ['   ', P.label], [padW(fmtK(X.left) + ' 남음', 13), P.gray], ...cwords(X, P, 'full')]);
      return out;
    }
  });

  /* s2 Two edges: name and number on the left, the verdict in a fixed column against the right edge. Grey only; red appears only when a limit runs out. */
  DESIGNS.push({
    id: 's2', family: 'simple', name: 'Two edges', ko: '양 끝',
    lede: '왼쪽은 항목과 사용량, 오른쪽 끝 열은 예보입니다. 평소엔 회색뿐이고, 빠듯하면 굵은 흰 글자, 리셋 전에 바닥날 때만 빨간색이 나옵니다.',
    build(s, P, run, avail) {
      const X = facts(s), VW = 38;
      const mono = f => {
        if (f.kind === 'out') return [[fmtSpan(f.eta) + ' 뒤 바닥', blink(P.red, P, run), -1, 1], [' · ' + fmtSpan(f.blocked) + ' 막힘', P.red]];
        if (f.kind === 'tight') return [['리셋 때 ', P.gray], [Math.round(f.at) + '% 빠듯', P.bright, -1, 1]];
        if (f.kind === 'ok') return [['리셋 때 ' + Math.round(f.at) + '% 여유', P.gray]];
        if (f.kind === 'measuring') return [['예보 측정 중 · ' + fmtMin(s.measureLeft) + ' 뒤', P.gray]];
        return [['사용 멈춤', P.gray]];
      };
      const row = (left, right) => {
        const gap = Math.max(2, avail - segW(left) - VW);
        return [...left, [' '.repeat(gap), P.label], ...right];
      };
      const cmono = () => X.justNow ? [['방금 compact ' + fmtK(X.last.pre) + '→' + fmtK(X.last.post), P.bright, -1, 1]]
        : !X.n ? [['compact 없음', P.gray]] : [['compact ', P.gray], [X.n + '회', P.bright, -1, 1], [' · ' + fmtAgo(X.last.ago) + ' · ' + (X.last.trigger === 'auto' ? '자동' : '수동'), P.gray]];
      const out = [row(pick(avail - VW - 2, [
        [[s.model, P.bright, -1, 1], ['  ' + s.effort, P.gray], ['   ' + s.folder, P.dim], [' / ' + s.branch, P.gray]],
        [[s.model, P.bright, -1, 1], ['   ' + s.folder, P.dim]]
      ]), [[fmtElapsed(s.elapsed) + ' 경과', P.gray]])];
      for (const [lab, used, reset, f] of LIM(s, X))
        out.push(row([[padW(lab, 9), P.dim], [padStartW(pct(used), 4), f.kind === 'out' ? P.red : P.bright, -1, 1], ['   ' + resetCol(reset, 11), P.gray]], mono(f)));
      out.push(row([[padW('컨텍스트', 9), P.dim], [padStartW(X.pc + '%', 4), X.pc >= 90 ? P.red : P.bright, -1, 1], ['   ' + padW(fmtK(X.left) + ' 남음', 11), P.gray]], cmono()));
      return out;
    }
  });

  /* s3 Three rows: no identity line. Labels in sky blue; the model sits quietly at the end of the context row. */
  DESIGNS.push({
    id: 's3', family: 'simple', name: 'Three rows', ko: '세 줄',
    lede: '모델 줄을 빼고 세 줄만 씁니다. 항목 이름만 하늘색이고, 예보는 같은 열에, 리셋은 그 뒤 고정 열에 있습니다. 모델과 폴더는 컨텍스트 줄 끝에 작게 붙습니다.',
    build(s, P, run, avail) {
      const X = facts(s), VW = 40, out = [];
      const fit = (segs, w) => [...segs, [' '.repeat(Math.max(0, w - segW(segs))), P.label]];
      for (const [lab, used, reset, f] of LIM(s, X))
        out.push([[padW(lab, 9), P.sky, -1, 1], [padStartW(pct(used), 4), numC(f, P), -1, 1], ['  ', P.label], ...fit(words(f, s, P, run, 'full'), VW), ['리셋 ' + fmtReset(reset), P.gray]]);
      const tail = pick(avail - 15 - VW, [[[s.model + ' · ' + s.folder, P.gray]], [[s.model, P.gray]], []]);
      out.push([[padW('컨텍스트', 9), P.sky, -1, 1], [padStartW(X.pc + '%', 4), warnBy(X.pc, P.bright, P), -1, 1], ['  ', P.label], ...fit(cwords(X, P, 'full'), VW), ...tail]);
      return out;
    }
  });

  /* s4 One dot: a single coloured dot per row, like a service status page. */
  DESIGNS.push({
    id: 's4', family: 'simple', name: 'One dot', ko: '점 하나',
    lede: '서비스 상태 페이지처럼 줄마다 점 하나로 상태를 알립니다. 초록은 여유, 주황은 빠듯, 빨강은 리셋 전에 바닥, 빈 점은 측정 중입니다. 나머지는 모두 무채색입니다.',
    build(s, P, run, avail) {
      const X = facts(s), c = ST(P);
      const dot = f => { const k = state(f); return k === 'wait' ? ['○', P.gray] : k === 'out' ? ['●', blink(c.out, P, run)] : ['●', c[k]]; };
      const quiet = f => {
        if (f.kind === 'out') return [[fmtSpan(f.eta) + ' 뒤 바닥', c.out, -1, 1], [' · ' + fmtSpan(f.blocked) + ' 막힘', P.dim]];
        if (f.kind === 'tight') return [['리셋 때 ' + Math.round(f.at) + '% · 빠듯', P.bright]];
        if (f.kind === 'ok') return [['리셋 때 ' + Math.round(f.at) + '% · 여유', P.dim]];
        if (f.kind === 'measuring') return [['예보 측정 중 · ' + fmtMin(s.measureLeft) + ' 뒤', P.gray]];
        return [['사용 멈춤', P.gray]];
      };
      const out = [[['●', P.gray], ['  ', P.label], ...ident(s, P, X, avail - 3)]];
      for (const [lab, used, reset, f] of LIM(s, X))
        out.push([dot(f), ['  ', P.label], [padW(lab, 9), P.dim], [padStartW(pct(used), 4), P.bright, -1, 1], ['   ', P.label], [resetCol(reset, 13), P.gray], ...quiet(f)]);
      const cdot = X.justNow ? ['●', c.ok] : X.pc >= 90 ? ['●', c.out] : X.pc >= 70 ? ['●', c.tight] : ['●', P.gray];
      out.push([cdot, ['  ', P.label], [padW('컨텍스트', 9), P.dim], [padStartW(X.pc + '%', 4), P.bright, -1, 1], ['   ', P.label], [padW(fmtK(X.left) + ' 남음', 13), P.gray], ...cwords(X, P, 'full', P.bright)]);
      return out;
    }
  });

  /* s5 Thin bar: one thin heavy line per row next to the number. Used part in sky, the rest of the forecast faint, empty part dark. */
  DESIGNS.push({
    id: 's5', family: 'simple', name: 'Thin bar', ko: '가는 막대',
    lede: '숫자 옆에 가는 막대 하나만 둡니다. 진한 부분이 지금까지, 옅은 부분이 리셋 때까지 더 쓸 양입니다. 막대는 거들 뿐이고 예보는 오른쪽 글자로 읽습니다.',
    build(s, P, run, avail) {
      const X = facts(s), c = ST(P), B = avail >= 116 ? 20 : avail >= 96 ? 12 : 8;
      const bar = (used, f) => {
        const hue = f.kind === 'out' ? c.out : f.kind === 'tight' ? c.tight : P.sky;
        const pred = f.kind === 'ok' || f.kind === 'tight' ? f.at : f.kind === 'out' ? 100 : used;
        const u = Math.round(Math.min(100, used) / 100 * B), p = Math.max(u, Math.round(Math.min(100, pred) / 100 * B));
        const segs = [];
        if (u) segs.push(['━'.repeat(u), hue]);
        if (p > u) segs.push(['━'.repeat(p - u), mix(hue, P.bg, 0.62)]);
        if (B > p) segs.push(['━'.repeat(B - p), P.empty]);
        return segs;
      };
      const out = [ident(s, P, X, avail)];
      for (const [lab, used, reset, f] of LIM(s, X))
        out.push([[padW(lab, 9), P.label], [padStartW(pct(used), 4), numC(f, P), -1, 1], ['  ', P.label], ...bar(used, f), ['  ', P.label], [resetCol(reset, 13), P.gray], ...words(f, s, P, run, 'full')]);
      out.push([[padW('컨텍스트', 9), P.label], [padStartW(X.pc + '%', 4), warnBy(X.pc, P.bright, P), -1, 1], ['  ', P.label], ...bar(X.pc, { kind: 'none' }), ['  ', P.label], [padW(fmtK(X.left) + ' 남음', 13), P.gray], ...cwords(X, P, 'full')]);
      return out;
    }
  });

  /* s6 Now to reset: "now % → % at reset" read as numbers first, then when, then one word. */
  DESIGNS.push({
    id: 's6', family: 'simple', name: 'Now → reset', ko: '지금 → 리셋',
    lede: '숫자부터 읽습니다. "지금 82% → 리셋 때 100%"처럼 두 숫자를 화살표로 잇고, 그 뒤에 리셋까지 남은 시간과 한 마디 판정이 옵니다.',
    build(s, P, run, avail) {
      const X = facts(s), c = ST(P), out = [ident(s, P, X, avail)];
      const atCol = f => f.kind === 'out' ? ['100%', blink(c.out, P, run), -1, 1] : f.kind === 'tight' ? [Math.round(f.at) + '%', c.tight, -1, 1]
        : f.kind === 'ok' ? [Math.round(f.at) + '%', P.bright, -1, 1] : f.kind === 'idle' ? [pct(f.at), P.gray] : ['··', P.gray];
      const say = f => f.kind === 'out' ? [[fmtSpan(f.eta) + ' 뒤 바닥', c.out, -1, 1], [' · ' + fmtSpan(f.blocked) + ' 막힘', c.out]]
        : f.kind === 'tight' ? [['빠듯', c.tight, -1, 1]] : f.kind === 'ok' ? [['여유', c.ok]]
        : f.kind === 'measuring' ? [['예보 측정 중 · ' + fmtMin(s.measureLeft) + ' 뒤', P.gray]] : [['사용 멈춤', P.gray]];
      for (const [lab, used, reset, f] of LIM(s, X)) {
        const a = atCol(f);
        out.push([[padW(lab, 9), P.label], [padStartW(pct(used), 4), P.bright, -1, 1], [' → ', P.indigo], [padStartW(a[0], 4), a[1], -1, a[3] || 0], ['   ', P.label], [resetCol(reset, 13), P.gray], ...say(f)]);
      }
      out.push([[padW('컨텍스트', 9), P.label], [padStartW(X.pc + '%', 4), warnBy(X.pc, P.bright, P), -1, 1], [' '.repeat(10), P.label], [padW(fmtK(X.left) + ' 남음', 13), P.gray], ...cwords(X, P, 'full')]);
      return out;
    }
  });

  /* s7 Sentence: each row is one plain Korean sentence; numbers bold. */
  DESIGNS.push({
    id: 's7', family: 'simple', name: 'Sentence', ko: '문장',
    lede: '줄마다 평범한 한 문장입니다. "5시간 82%. 지금 속도면 51분 뒤 바닥나고 리셋 전 49분 동안 막힙니다." 숫자만 굵게, 판정만 색으로 표시합니다.',
    build(s, P, run, avail) {
      const X = facts(s), c = ST(P), long = avail >= 96;
      const out = [pick(avail, [
        [[s.model, P.bright, -1, 1], [' (' + s.effort + ') · ' + s.folder + ' / ' + s.branch + ' · ' + fmtElapsed(s.elapsed) + ' 경과', P.gray]],
        [[s.model, P.bright, -1, 1], [' · ' + s.folder + ' / ' + s.branch, P.gray]],
        [[s.model, P.bright, -1, 1], [' · ' + s.folder, P.gray]]
      ])];
      for (const [lab, used, reset, f] of LIM(s, X)) {
        const head = [[padW(lab, 9), P.dim], [pct(used), numC(f, P), -1, 1], ['. ', P.gray]];
        let body;
        if (f.kind === 'out') body = [[long ? '지금 속도면 ' : '', P.gray], [fmtSpan(f.eta) + ' 뒤', blink(c.out, P, run), -1, 1], [' 바닥나고 리셋 전 ', c.out], [fmtSpan(f.blocked), c.out, -1, 1], [' 동안 막힙니다.', c.out]];
        else if (f.kind === 'tight') body = [[fmtReset(reset) + ' 뒤 리셋 때 ', P.gray], [Math.round(f.at) + '%', c.tight, -1, 1], ['로 빠듯합니다.', c.tight]];
        else if (f.kind === 'ok') body = [[fmtReset(reset) + ' 뒤 리셋 때 ', P.gray], [Math.round(f.at) + '%', P.bright, -1, 1], ['로 여유 있습니다.', c.ok]];
        else if (f.kind === 'measuring') body = [['예보는 ', P.gray], [fmtMin(s.measureLeft) + ' 뒤', P.bright, -1, 1], ['에 나옵니다.', P.gray]];
        else body = [['지금은 쓰지 않고 있습니다.', P.gray]];
        out.push([...head, ...body.filter(b => b[0])]);
      }
      const ch = [[padW('컨텍스트', 9), P.dim], [X.pc + '%', warnBy(X.pc, P.bright, P), -1, 1], ['. ', P.gray]];
      if (X.justNow) out.push([...ch, ['방금 compact로 ', P.gray], [fmtK(X.last.pre) + '→' + fmtK(X.last.post), c.ok, -1, 1], [' 줄었습니다.', P.gray]]);
      else if (!X.n) out.push([...ch, ['아직 compact가 없습니다.', P.gray]]);
      else out.push([...ch, ['compact ', P.gray], [X.n + '번', P.bright, -1, 1], [', 마지막은 ' + fmtAgo(X.last.ago) + (long ? '(' + (X.last.trigger === 'auto' ? '자동' : '수동') + ')' : '') + '입니다.', P.gray]]);
      return out;
    }
  });

  /* s8 Header table: a dim column header row, then the two limits. Context and compact join the identity line. */
  DESIGNS.push({
    id: 's8', family: 'simple', name: 'Table', ko: '머리글 표',
    lede: '흐린 머리글 줄(한도 · 사용 · 리셋 · 예보) 아래 두 한도가 표처럼 놓입니다. 컨텍스트와 compact 기록은 맨 윗줄 모델 옆으로 옮겼습니다.',
    build(s, P, run, avail) {
      const X = facts(s);
      const ctx = [['   컨텍스트 ', P.gray], [X.pc + '%', warnBy(X.pc, P.bright, P), -1, 1], ['   ', P.label]];
      const top = pick(avail, [
        [[s.model, P.bright, -1, 1], ['  ' + s.effort, P.gray], ['   ' + s.folder + ' / ' + s.branch, P.dim], ...ctx, ...cwords(X, P, 'full')],
        [[s.model, P.bright, -1, 1], ['   ' + s.folder, P.dim], ...ctx, ...cwords(X, P, 'full')],
        [[s.model, P.bright, -1, 1], ['   ' + s.folder, P.dim], ...ctx, ...cwords(X, P, 'mid')],
        [[s.model, P.bright, -1, 1], ...ctx, ...cwords(X, P, 'short')]
      ]);
      const H = mix(P.label, P.bg, 0.25);
      const out = [top, [[padW('한도', 9), H], [padStartW('사용', 4), H], ['   ', H], [padW('리셋', 11), H], ['예보', H]]];
      for (const [lab, used, reset, f] of LIM(s, X))
        out.push([[padW(lab, 9), P.bright], [padStartW(pct(used), 4), numC(f, P), -1, 1], ['   ', P.label], [padW(fmtReset(reset), 11), P.gray], ...words(f, s, P, run, 'full')]);
      return out;
    }
  });

  /* s9 Brackets: terminal-log style with plain ASCII brackets. */
  DESIGNS.push({
    id: 's9', family: 'simple', name: 'Brackets', ko: '대괄호',
    lede: '터미널 로그처럼 [ ] 안에 항목을 넣습니다. 앞의 두 칸은 폭이 고정이라 예보 글자는 늘 같은 자리에서 시작합니다. 판정 색은 로그처럼 초록, 노랑, 빨강입니다.',
    build(s, P, run, avail) {
      const X = facts(s), g = P.gray;
      const box = (inner, w) => [['[', g], ...inner, [' '.repeat(Math.max(0, w - segW(inner))), P.label], [']', g]];
      const logw = f => {
        if (f.kind === 'out') return [[fmtSpan(f.eta) + ' 뒤 바닥', blink(P.red, P, run), -1, 1], [' · ' + fmtSpan(f.blocked) + ' 막힘', P.red]];
        if (f.kind === 'tight') return [['리셋 때 ' + Math.round(f.at) + '% 빠듯', P.yellow, -1, 1]];
        if (f.kind === 'ok') return [['리셋 때 ' + Math.round(f.at) + '% 여유', P.green]];
        if (f.kind === 'measuring') return [['예보 측정 중 · ' + fmtMin(s.measureLeft) + ' 뒤', g]];
        return [['사용 멈춤', g]];
      };
      const out = [pick(avail, [
        [...box([[s.model, P.bright, -1, 1], [' ' + s.effort, g]], 14), [' ', P.label], ...box([[s.folder + '/' + s.branch, P.dim]], 0), [' ', P.label], ...box([[fmtElapsed(s.elapsed), g]], 0)],
        [...box([[s.model, P.bright, -1, 1], [' ' + s.effort, g]], 14), [' ', P.label], ...box([[s.folder, P.dim]], 0)]
      ])];
      for (const [lab, used, reset, f] of LIM(s, X))
        out.push([...box([[padW(lab, 9), P.dim], [padStartW(pct(used), 4), numC(f, P), -1, 1]], 13), [' ', P.label], ...box([['리셋 ' + fmtReset(reset), g]], 11), ['  ', P.label], ...logw(f)]);
      out.push([...box([[padW('컨텍스트', 9), P.dim], [padStartW(X.pc + '%', 4), warnBy(X.pc, P.bright, P), -1, 1]], 13), [' ', P.label], ...box([[fmtK(X.left) + ' 남음', g]], 11), ['  ', P.label], ...cwords(X, P, 'full')]);
      return out;
    }
  });

  /* s10 Status first: a one-word verdict tag leads each row, then the details. */
  DESIGNS.push({
    id: 's10', family: 'simple', name: 'Status first', ko: '판정 먼저',
    lede: '줄 맨 앞에 한 단어 판정(여유 · 빠듯 · 바닥 · 측정)이 옵니다. 왼쪽 끝만 훑어도 상태를 알 수 있고, 자세한 숫자는 그 뒤 고정된 열에 있습니다.',
    build(s, P, run, avail) {
      const X = facts(s), c = ST(P);
      const tag = f => f.kind === 'out' ? ['바닥', blink(c.out, P, run), -1, 1] : f.kind === 'tight' ? ['빠듯', c.tight, -1, 1]
        : f.kind === 'ok' ? ['여유', c.ok, -1, 1] : f.kind === 'idle' ? ['멈춤', P.gray] : ['측정', P.gray];
      const detail = f => f.kind === 'out' ? [[fmtSpan(f.eta) + ' 뒤', c.out, -1, 1], [' · ' + fmtSpan(f.blocked) + ' 막힘', P.dim]]
        : f.kind === 'tight' || f.kind === 'ok' ? [['리셋 때 ' + Math.round(f.at) + '%', P.dim]]
        : f.kind === 'measuring' ? [[fmtMin(s.measureLeft) + ' 뒤 예보', P.gray]] : [['', P.gray]];
      const out = [[['모델', mix(P.label, P.bg, 0.3)], ['  ', P.label], ...ident(s, P, X, avail - 6)]];
      for (const [lab, used, reset, f] of LIM(s, X))
        out.push([tag(f), ['  ', P.label], [padW(lab, 9), P.dim], [padStartW(pct(used), 4), P.bright, -1, 1], ['   ', P.label], [resetCol(reset, 13), P.gray], ...detail(f).filter(d => d[0])]);
      const ctag = X.justNow ? ['방금', c.ok, -1, 1] : ['기록', mix(P.label, P.bg, 0.3)];
      out.push([ctag, ['  ', P.label], [padW('컨텍스트', 9), P.dim], [padStartW(X.pc + '%', 4), warnBy(X.pc, P.bright, P), -1, 1], ['   ', P.label], [padW(fmtK(X.left) + ' 남음', 13), P.gray], ...(X.justNow ? [['compact ', P.gray], [fmtK(X.last.pre) + '→' + fmtK(X.last.post), c.ok, -1, 1]] : cwords(X, P, 'full'))]);
      return out;
    }
  });
})();

/* ===== designs-ref.js ===== */
// Reference designs: A Timeline and B Frames from v6, ported to the DESIGNS format.
// The user liked these two. New designs should feel like siblings of these.

/* A. Timeline: each limit is a time axis from now (●) to reset (┤). ▲ marks where usage hits 100%, red ┄ after it is time you will be blocked. */
DESIGNS.push({
  id: 'ref-timeline', family: 'ref', name: 'Timeline', ko: '타임라인',
  lede: '막대 길이가 그 줄의 %입니다. 선이 지금까지 쓴 양이고 ●가 지금 위치, ┤가 100%입니다. 예보는 막대 뒤에 글자로 적고, 막대 색만 빠듯하면 주황, 리셋 전에 바닥날 예정이면 빨강으로 바뀝니다.',
  build(s, P, run, avail) {
    const X = facts(s), out = [identity(s, P, X, avail)], LW = 9;
    const axis = (f, reset, acc, W) => {
      const segs = [['●', P.bright]];
      if (f.kind === 'out') {
        const e = Math.max(1, Math.min(W - 1, Math.round(f.eta / reset * W)));
        segs.push(['━'.repeat(e - 1), acc], ['▲', on(run) ? P.red : mix(P.red, P.bg, 0.6), -1, 1], ['┄'.repeat(W - e), P.red]);
      } else if (f.kind === 'measuring') segs.push(['┄'.repeat(W), P.gray]);
      else segs.push(['━'.repeat(W), f.kind === 'tight' ? P.orange : acc]);
      segs.push(['┤', P.gray]);
      return segs;
    };
    const row = (label, used, reset, f, acc, W, fmode) => [[padW(label, LW), P.label], [padStartW(Math.round(used) + '%', 4), warnBy(used, P.bright, P), -1, 1], ['  ', P.label],
      ...usageAxis(used, f, acc, W, P, run), [' 리셋 ' + fmtReset(reset), P.gray], ['   ', P.label], ...fText(f, P, run, fmode, s)];
    for (const [label, used, reset, f, acc] of LIMITS(s, X, P)) {
      out.push(pick(avail, [46, 40, 32, 24, 18].map((W, i) => row(label, used, reset, f, acc, W, i === 4 ? 'short' : i === 0 ? 'full' : 'mid'))));
    }
    const crow = (W, cmode) => {
      const u = Math.max(0, Math.min(W, Math.round(X.pc / 100 * W)));
      return [[padW('컨텍스트', LW), P.label], [padStartW(X.pc + '%', 4), warnBy(X.pc, P.bright, P), -1, 1], ['  ', P.label],
        ['━'.repeat(u), warnBy(X.pc, P.teal, P)], ['●', P.bright], ['┄'.repeat(W - u), P.empty], ['┤', P.gray], [' 압축', P.gray], ['   ', P.label], ...compactText(X, P, cmode)];
    };
    out.push(pick(avail, [46, 40, 32, 24, 18].map((W, i) => crow(W, i === 4 ? 'short' : i === 0 ? 'full' : 'mid'))));
    return out;
  }
});

/* B. Frames: one rounded card per limit. The forecast is written into the bottom border; the border turns orange or red with the forecast. */
DESIGNS.push({
  id: 'ref-frames', family: 'ref', name: 'Frames', ko: '카드',
  lede: '한도마다 둥근 카드 하나. 예보는 카드 아래 테두리에 적히고, 위험해지면 테두리 색이 바뀝니다.',
  build(s, P, run, avail) {
    const X = facts(s);
    const card = (w, title, border, content, footers) => {
      const dash = n => '─'.repeat(Math.max(0, n));
      const top = [['╭─ ', border], [title, P.label, -1, 1], [' ' + dash(w - 5 - strW(title)) + '╮', border]];
      const cw = segW(content);
      const mid = [['│ ', border], ...content, [' '.repeat(Math.max(0, w - 4 - cw)) + ' │', border]];
      const foot = footers.find(fs => segW(fs) <= w - 6) || [];
      const bot = [['╰─ ', border], ...foot, [' ' + dash(w - 5 - segW(foot)) + '╯', border]];
      return [top, mid, bot];
    };
    const calmBorder = mix(P.gray, P.bg, 0.35);
    const limitCard = (label, used, reset, f, acc, w) => card(w, label, stateColor(f, P, calmBorder),
      [[Math.round(used) + '%', warnBy(used, P.bright, P), -1, 1], ['  ', P.label], gauge(10, used, f, acc, P), ['  ↻' + fmtReset(reset), P.gray]],
      [fText(f, P, run, 'full', s), fText(f, P, run, 'mid', s), fText(f, P, run, 'short', s)]);
    const ctxBody = (n, tail) => [[X.pc + '%', warnBy(X.pc, P.bright, P), -1, 1], ['  ', P.label], { gauge: [n, X.pc, X.pc, warnBy(X.pc, P.teal, P), P.empty, P.empty] }, ...(tail ? [['  ' + fmtK(X.left) + tail, P.gray]] : [])];
    const ctxCard = w => card(w, '컨텍스트', X.justNow ? P.green : calmBorder,
      pick(w - 4, [ctxBody(10, ' 남음'), ctxBody(8, ' 남음'), ctxBody(8, ''), ctxBody(6, '')]),
      [compactText(X, P, 'full'), compactText(X, P, 'mid'), compactText(X, P, 'short')]);
    const join = cards => [0, 1, 2].map(r => cards.reduce((acc, c, i) => i ? [...acc, [' ', P.label], ...c[r]] : [...c[r]], []));
    const [a, b] = LIMITS(s, X, P);
    if (avail >= 112) return [identity(s, P, X, avail), ...join([limitCard(...a, 40), limitCard(...b, 40), ctxCard(avail - 82)])];
    if (avail >= 94) return [identity(s, P, X, avail), ...join([limitCard(...a, 32), limitCard(...b, 32), ctxCard(avail - 66)])];
    const half = Math.floor((avail - 1) / 2);
    return [identity(s, P, X, avail, [SEP(P), ['ctx ', P.label], [X.pc + '%', warnBy(X.pc, P.bright, P), -1, 1], [' · ', P.gray], ...compactText(X, P, 'short')]),
      ...join([limitCard(...a, half), limitCard(...b, avail - 1 - half)])];
  }
});

/* ===== designs-v6.js ===== */
// The first round (v6) drafts C-F, ported as they were: Route, Countdown, Receipt, Edge.
(function () {
function routeLines(s, P, run, avail) {
  const X = facts(s), out = [identity(s, P, X, avail)], LW = 9;
  const tail = [[' 지금 ', P.label], [X.pc + '%', warnBy(X.pc, P.bright, P), -1, 1], ['  압축까지 ' + fmtK(X.left), P.gray]];
  const W = Math.max(16, avail - LW - segW(tail));
  const cells = Array.from({ length: W }, () => ['━', mix(P.teal, P.bg, 0.15)]);
  const labels = [];
  const place = (x, ch, c, label, lc) => { x = Math.max(0, Math.min(W - 1, x)); cells[x] = [ch, c, -1, 1]; if (label) labels.push([x, label, lc]); };
  place(0, '○', P.gray, '출발', P.gray);
  for (const c of s.compacts) {
    const t = s.elapsed - c.ago, x = Math.round(t / s.elapsed * (W - 1));
    const auto = c.trigger === 'auto';
    if (c.ago < 60) continue;
    place(x, auto ? '●' : '◆', auto ? P.cyan : P.violet, fmtAgo(c.ago).replace(' 전', ''), auto ? P.cyan : P.violet);
  }
  place(W - 1, '◉', X.justNow ? P.green : P.badge, X.justNow ? '방금 compact' : '지금', X.justNow ? P.green : P.badge);
  out.push([[padW('노선', LW), P.label], ...cells, ...tail]);
  const lab = [[padW('언제', LW), mix(P.label, P.bg, 0.3)]];   // a label, not spaces: Claude Code trims leading spaces
  let cursor = 0;
  labels.sort((p, q) => p[0] - q[0]);
  const lastLabel = labels[labels.length - 1];
  for (const [x, text, c] of labels) {
    let at = x;
    if (text === lastLabel[1] && x === lastLabel[0]) at = Math.max(cursor, x + 1 - strW(text));
    if (at < cursor) continue;
    lab.push([' '.repeat(at - cursor), P.label], [text, c]);
    cursor = at + strW(text) + 1;
    lab.push([' ', P.label]);
  }
  out.push(lab);
  const lim = (mode) => {
    const segs = [];
    LIMITS(s, X, P).forEach(([label, used, reset, f], i) => {
      if (i) segs.push(['     ', P.label]);
      segs.push([label + ' ', P.label], [Math.round(used) + '%', warnBy(used, P.bright, P), -1, 1], ['  ', P.label], ...fText(f, P, run, mode, s));
    });
    return [[padW('한도', LW), P.label], ...segs, ['     ', P.label], ...compactText(X, P, mode === 'full' ? 'mid' : 'short')];
  };
  out.push(pick(avail, [lim('full'), lim('mid'), lim('short')]));
  return out;
}

/* ---------- D. Countdown ---------- */
function countdownLines(s, P, run, avail) {
  const X = facts(s), out = [identity(s, P, X, avail)], LW = 9;
  const chip = (text, bg, fg) => [' ' + text + ' ', fg, bg, 1];
  const row = (label, used, reset, f, mode) => {
    const head = [[padW(label, LW), P.label], [padStartW(Math.round(used) + '%', 4), warnBy(used, P.bright, P), -1, 1], ['   ', P.label]];
    if (f.kind === 'out') {
      const segs = [...head, ['바닥까지 ', P.label], chip(fmtHMS(f.eta), hiBg(P.red, P), on(run) ? hiFg(P.red, P) : hiDim(P.red, P))];
      if (mode !== 'short') segs.push(['   리셋까지 ', P.label], chip(fmtHMS(reset), P.tile, P.bright));
      if (mode === 'full') segs.push(['   ', P.label], [fmtSpan(f.blocked) + ' 막힘', P.red, -1, 1]);
      return segs;
    }
    const segs = [...head, ['리셋까지 ', P.label], chip(fmtHMS(reset), P.tile, P.bright)];
    if (mode !== 'short') segs.push(['   ', P.label], ...fText(f, P, run, 'full', s));
    return segs;
  };
  for (const [label, used, reset, f] of LIMITS(s, X, P)) out.push(pick(avail, [row(label, used, reset, f, 'full'), row(label, used, reset, f, 'mid'), row(label, used, reset, f, 'short')]));
  const crow = (mode) => [[padW('컨텍스트', LW), P.label], [padStartW(X.pc + '%', 4), warnBy(X.pc, P.bright, P), -1, 1], ['   ' + fmtK(X.left) + ' 남음', P.gray], ['   ', P.label], ...compactText(X, P, mode)];
  out.push(pick(avail, [crow('full'), crow('mid'), crow('short')]));
  return out;
}

/* ---------- E. Receipt ---------- */
function receiptLines(s, P, run, avail) {
  const X = facts(s), GAP = 3;
  const DOT = mix(P.empty, P.gray, 0.35);
  const lead = n => [' ' + '·'.repeat(Math.max(1, n - 2)) + ' ', DOT];
  const item = (label, value, w) => { const lw = strW(label), vw = segW(value); return [[label, P.label], lead(w - lw - vw), ...value]; };
  const cols = avail >= 112 ? [20, 18] : avail >= 94 ? [18, 17] : [17];
  // build every row's cells first, so the last column can be as wide as its longest entry instead of running to the edge
  const rows = [];
  for (const [label, used, reset, f] of LIMITS(s, X, P)) {
    const cells = [[label + ' 사용', [[Math.round(used) + '%', warnBy(used, P.bright, P), -1, 1]]]];
    if (cols.length > 1) cells.push(['리셋까지', [[fmtReset(reset), P.bright]]]);
    cells.push(['예상', fText(f, P, run, avail >= 112 ? 'full' : 'mid', s)]);
    rows.push(cells);
  }
  const cc = [['컨텍스트', [[X.pc + '%', warnBy(X.pc, P.bright, P), -1, 1]]]];
  if (cols.length > 1) cc.push(['압축까지', [[fmtK(X.left), P.bright]]]);
  const cval = X.justNow ? [['방금 ', P.green], [fmtK(X.last.pre) + '→' + fmtK(X.last.post), P.green, -1, 1]]
    : !X.n ? [['없음', P.gray]]
    : [[X.n + '회', P.bright, -1, 1], [' · ' + fmtAgo(X.last.ago) + (avail >= 112 ? ' · ' + (X.last.trigger === 'auto' ? '자동' : '수동') : ''), P.gray]];
  cc.push(['compact', cval]);
  rows.push(cc);
  const fixedW = cols.reduce((a, w) => a + w + GAP, 0);
  const need = Math.max(...rows.map(r => { const c = r[r.length - 1]; return strW(c[0]) + 3 + segW(c[1]); }));
  const lastW = Math.min(Math.max(need, 24), avail - fixedW);   // a row that still does not fit only grows itself (rowOf)
  const total = fixedW + lastW;
  const rowOf = cells => {
    const segs = [];
    cells.forEach((c, i) => {
      const last = i === cells.length - 1;
      segs.push(...item(c[0], c[1], last ? Math.max(lastW, strW(c[0]) + 3 + segW(c[1])) : cols[i]));
      if (!last) segs.push([' '.repeat(GAP), P.label]);
    });
    return segs;
  };
  // header: model on the left, folder where the second column starts, elapsed on the table's right edge
  const left = [['✦ ', P.badge, -1, 1], [s.model, P.bright, -1, 1], [' · ' + s.effort, P.gray]];
  const mids = [[[s.folder, P.bright], [' / ' + s.branch + ' ' + X.mark, P.dim]], [[s.folder, P.bright]]];   // drop the branch before the elapsed time
  const right = [[fmtElapsed(s.elapsed), P.gray]];
  const id = (() => {
    const at = cols[0] + GAP, a = segW(left) + 3 <= at ? at - segW(left) : 3;
    for (const mid of mids) for (const aa of [a, 3]) {
      const b = total - segW(left) - aa - segW(mid) - segW(right);
      if (b >= 3) return [...left, lead(aa), ...mid, lead(b), ...right];
    }
    return [...left, ['  ', P.label], ...mids[0]];
  })();
  return [id, ...rows.map(rowOf)];
}

/* ---------- F. Edge ---------- */
function edgeLines(s, P, run, avail) {
  const X = facts(s);
  const rail = n => [' ' + '─'.repeat(Math.max(0, n - 2)) + ' ', mix(P.empty, P.bg, 0.25)];
  const both = (lefts, rights) => {
    for (const l of lefts) for (const r of rights) { const gap = avail - segW(l) - segW(r); if (gap >= 4) return [...l, rail(gap), ...r]; }
    return [...lefts[lefts.length - 1], ['  ', P.label], ...rights[rights.length - 1]];
  };
  const badge = [[' ✦ ', P.ink, P.badge], [s.model, P.ink, P.badge, 1], [' ', P.ink, P.badge]];
  const l1 = both([
    [...badge, ['  ' + s.effort, P.gray], ['   ', P.label], [s.folder, P.bright], [' / ', P.gray], [s.branch, P.dim], [' ' + X.mark, P.dim]],
    [...badge, ['  ', P.label], [s.folder, P.bright]], badge
  ], [[[fmtElapsed(s.elapsed), P.gray]], []]);
  const lim = mode => {
    const segs = [];
    LIMITS(s, X, P).forEach(([label, used, reset, f], i) => {
      if (i) segs.push(['   ', P.label]);
      segs.push([label + ' ', P.label], [Math.round(used) + '%', warnBy(used, P.bright, P), -1, 1], [' ', P.label], ...fText(f, P, run, mode, s));
    });
    return segs;
  };
  const l2 = both([
    [['컨텍스트 ', P.label], [X.pc + '%', warnBy(X.pc, P.bright, P), -1, 1], ['   ', P.label], ...compactText(X, P, 'full')],
    [['컨텍스트 ', P.label], [X.pc + '%', warnBy(X.pc, P.bright, P), -1, 1], ['   ', P.label], ...compactText(X, P, 'mid')],
    [['ctx ', P.label], [X.pc + '%', warnBy(X.pc, P.bright, P), -1, 1], ['  ', P.label], ...compactText(X, P, 'short')]
  ], [lim('full'), lim('mid'), lim('short')]);
  return [l1, l2];
}

DESIGNS.push({ id: 'v6-route', family: 'v6', name: 'Route', ko: '노선도', lede: '세션을 지하철 노선처럼 그립니다. 출발에서 지금(◉)까지 compact가 일어난 곳마다 역이 찍히고(자동 ●, 수동 ◆), 아래에 언제였는지 적힙니다. 역 사이가 짧을수록 컨텍스트가 빨리 찼다는 뜻입니다.', build: routeLines });
DESIGNS.push({ id: 'v6-countdown', family: 'v6', name: 'Countdown', ko: '카운트다운', lede: '바닥까지, 리셋까지 남은 시간을 시:분:초로 보여 주고 1초마다 줄어듭니다. 바닥 예보가 있으면 옅은 붉은 칸에 빨간 숫자, 없으면 회색 칸 하나만 남습니다.', build: countdownLines });
DESIGNS.push({ id: 'v6-receipt', family: 'v6', name: 'Receipt', ko: '영수증', lede: '항목과 값을 점선으로 이었습니다. 값은 열마다 오른쪽 끝에 맞춰지고, 모든 줄이 같은 칸에서 끝납니다. 색은 경고에만 쓰고 나머지는 회색과 흰색입니다.', build: receiptLines });
DESIGNS.push({ id: 'v6-edge', family: 'v6', name: 'Edge', ko: '양쪽 정렬', lede: '두 줄만 씁니다. 왼쪽은 어디서 무엇을 하는지, 오른쪽 끝은 한도입니다. 가운데는 옅은 선으로 이어서 눈이 양 끝으로 갑니다. 경고는 오른쪽 끝에 빨갛게 붙습니다.', build: edgeLines });
})();

/* ===== v7/designs-timeline.js ===== */
// Timeline family (t1 - t7): time is the axis. "Now" is a point, the reset is the end,
// and the forecast (where you run out, how long you are blocked) is placed in time.
// Wrapped in an IIFE so helpers never collide with other design files.
(function () {
  const LW = 9, G = 15;                                   // label column width; prefix width (label + pct + gap)
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rep = (ch, n) => ch.repeat(Math.max(0, n));
  const quiet = P => mix(P.gray, P.bg, 0.4);              // thin dim line: past, scale, empty
  const clean = line => line.filter(s => s.gauge || s[0] !== '');
  const pre = (label, used, P) => [[padW(label, LW), P.label], [padStartW(Math.round(used) + '%', 4), warnBy(used, P.bright, P), -1, 1], ['  ', P.label]];
  const lineCol = (f, acc, P) => f.kind === 'tight' ? P.orange : f.kind === 'out' ? acc : mix(acc, P.bg, 0.2);   // ok states stay a little quieter
  const triSeg = (P, run) => ['▲', on(run) ? P.red : mix(P.red, P.bg, 0.6), -1, 1];
  const urgent = f => f.kind === 'out' && f.eta < 3 * 3600;   // only a near run-out gets the filled chip
  const F = 'full', M = 'mid', S = 'short';

  // red highlight chip (pale red behind red text): the one highlighted thing on screen. The triangle inside blinks.
  const chip = (txt, P, run) => { const b = hiBg(P.red, P), t = hiFg(P.red, P); return [[' ', t, b], ['▲', on(run) ? t : hiDim(P.red, P), b, 1], [' ' + txt + ' ', t, b, 1]]; };

  // forecast phrase for a row tail. chipOK: a near run-out becomes a filled chip.
  function tailOf(f, P, run, mode, s, chipOK) {
    if (f.kind === 'out' && chipOK && urgent(f)) {
      if (mode === F) return [...chip(fmtSpan(f.eta) + ' 뒤 바닥', P, run), [' ' + fmtSpan(f.blocked) + ' 막힘', P.red, -1, 1]];
      if (mode === M) return chip(fmtSpanShort(f.eta) + ' 뒤 바닥', P, run);
      return chip(fmtSpanShort(f.eta), P, run);
    }
    return fText(f, P, run, mode, s);
  }

  // what you will be at when the window resets (ok / tight / still measuring / idle)
  function verdict(f, P, s, mode) {
    if (f.kind === 'tight') return mode === S ? [['→' + Math.round(f.at) + '%', P.orange, -1, 1]] : [['→ ', P.gray], [Math.round(f.at) + '% 빠듯', P.orange, -1, 1]];
    if (f.kind === 'ok') return mode === S ? [['→' + Math.round(f.at) + '%', P.gray]] : [['→ ', P.gray], [Math.round(f.at) + '% ', P.bright, -1, 1], ['여유', P.green]];
    if (f.kind === 'measuring') return [[mode === F ? '예보 측정 중 · ' + fmtMin(s.measureLeft) + ' 뒤' : '측정 중', P.gray]];
    return [['사용 멈춤', P.gray]];
  }

  // cells between ● and ┤ (W cells, plus the ┤). o.e overrides the ▲ cell; o.blk is the blocked-zone glyph.
  function fut(f, reset, acc, W, P, run, o) {
    o = o || {};
    const base = lineCol(f, acc, P), segs = [];
    if (f.kind === 'out') {
      const e = o.e != null ? o.e : clamp(Math.round(f.eta / reset * W), 1, W - 1);
      segs.push([rep('━', e - 1), base], triSeg(P, run), [rep(o.blk || '┄', W - e), P.red]);
    } else if (f.kind === 'measuring') segs.push([rep('┄', W), P.gray]);
    else segs.push([rep('━', W), base]);
    segs.push(['┤', P.gray]);
    return segs;
  }

  // text written on a line: ━━━ text ━━━ (or a red chip sitting on the line when bg is given)
  const onLine = (len, text, ch, lc, tc, bold, bg) => {
    const w = strW(text);
    if (len < w + 4) return null;
    const a = Math.floor((len - w - 2) / 2), b = len - w - 2 - a;
    return bg != null ? [[rep(ch, a), lc], [' ' + text + ' ', tc, bg, 1], [rep(ch, b), lc]]
      : [[rep(ch, a) + ' ', lc], [text, tc, -1, bold ? 1 : 0], [' ' + rep(ch, b), lc]];
  };

  // identity line that also carries context % and the compact record (for designs that spend their lines on axes)
  function header(s, P, X, avail) {
    const cx = [['ctx ', P.label], [X.pc + '%', warnBy(X.pc, P.bright, P), -1, 1]];
    const ex = [
      [SEP(P), ...cx, SEP(P), ...compactText(X, P, F)],
      [SEP(P), ...cx, SEP(P), ...compactText(X, P, M)],
      [SEP(P), ...cx, SEP(P), ...compactText(X, P, S)],
      [SEP(P), ...cx]
    ];
    return pick(avail, ex.map(e => identity(s, P, X, avail, e)));
  }

  const ctxGauge = (n, X, P) => ({ gauge: [n, X.pc, X.pc, warnBy(X.pc, P.teal, P), P.empty, P.empty] });
  const fitAll = (avail, tiers) => tiers.find(rows => rows.every(l => segW(l) <= avail)) || tiers[tiers.length - 1];

  /* =========================================================================
     t1 Split: now in the middle. Left = this session's compacts, right = 5h forecast, one row.
     ========================================================================= */
  DESIGNS.push({
    id: 't1', family: 'timeline', name: 'Split', ko: '과거·미래',
    lede: '5시간과 주간 막대가 같은 0–100% 눈금이라 위아래로 바로 비교됩니다. ●까지의 선이 지금까지 쓴 양, ┤가 100%이고, 예보는 오른쪽에 글자로 적습니다. compact 기록(◆ 자동, ◇ 수동)은 컨텍스트 줄에 적습니다.',
    build(s, P, run, avail) {
      const X = facts(s), q = quiet(P), WIN = 18000;
      const pastSpan = Math.max(0, Math.min(s.elapsed, WIN - s.h5Reset)), T = pastSpan + s.h5Reset;
      const geom = W => { const p = clamp(pastSpan > 0 ? Math.round(W * pastSpan / T) : 0, pastSpan > 0 ? 1 : 0, W - 8); return { p, f: W - p, spc: T / W }; };
      const pastSegs = g => {
        const cells = Array(g.p).fill(null);
        for (const c of s.compacts.slice().sort((a, b) => a.ago - b.ago)) {   // newest first, older ones slide left on collision
          if (c.ago > pastSpan + g.spc / 2) continue;
          let i = g.p - 1 - Math.round(c.ago / g.spc);
          while (i >= 0 && cells[i]) i--;
          if (i >= 0) cells[i] = [c.trigger === 'auto' ? '◆' : '◇', c.ago < 60 ? P.green : P.teal, -1, 1];
        }
        return cells.map(c => c || ['─', q]);
      };
      const row5 = (W, mode) => {
        const g = geom(W);
        return clean([...pre('5시간', s.h5, P), ...usageAxis(s.h5, X.f5, P.cyan, W + 1, P, run),
          [' 리셋 ' + fmtReset(s.h5Reset), P.gray], ['   ', P.label], ...tailOf(X.f5, P, run, mode, s, true)]);
      };
      const rowW = (W, mode) => {
        const g = geom(W);
        return clean([...pre('주간', s.d7, P), ...usageAxis(s.d7, X.f7, P.violet, W + 1, P, run),
          [' 리셋 ' + fmtReset(s.d7Reset), P.gray], ['   ', P.label], ...tailOf(X.f7, P, run, mode, s, true)]);
      };
      const cmp = mode => {
        if (X.justNow) return mode === S ? [['compact ' + X.n, P.green, -1, 1]] : [['방금 compact ', P.green], [fmtK(X.last.pre) + '→' + fmtK(X.last.post), P.green, -1, 1]];
        if (!X.n) return [['compact 없음', P.gray]];
        const gl = s.compacts.slice(-6).map(c => [c.trigger === 'auto' ? '◆' : '◇', P.teal, -1, 1]);
        const kind = X.last.trigger === 'auto' ? '자동' : '수동';
        if (mode === F) return [['compact ', P.label], ...gl, [' ' + X.n + '회 · ' + fmtAgo(X.last.ago) + ' · ' + kind, P.gray]];
        if (mode === M) return [['compact ', P.label], ...gl, [' ' + X.n + '회 · ' + fmtAgo(X.last.ago), P.gray]];
        return [['compact ', P.label], ...gl];
      };
      const ctxRow = (n, mode) => clean([...pre('컨텍스트', X.pc, P), ctxGauge(n, X, P), ['  ', P.label], ...cmp(mode)]);
      const tiers = [[46, F, F], [40, F, F], [38, F, M], [34, F, M], [30, F, M], [30, M, M], [26, M, M], [22, S, S], [16, S, S]]
        .map(([W, a, b]) => [row5(W, a), rowW(W, b)]);
      const ctx = pick(avail, [[14, F], [12, F], [10, M], [8, M], [8, S]].map(([n, m]) => ctxRow(n, m)));
      return [identity(s, P, X, avail), ...fitAll(avail, tiers), ctx];
    }
  });

  /* =========================================================================
     t2 Ruler: axis on top, labels sit directly under their markers.
     ========================================================================= */
  DESIGNS.push({
    id: 't2', family: 'timeline', name: 'Ruler', ko: '이름표 눈금',
    lede: '5시간 축 바로 아래 줄에 지금·바닥·리셋 이름표가 각 표시 밑에 붙습니다. 주간은 한 줄로 줄이고, 컨텍스트와 compact 기록은 맨 윗줄에 같이 둡니다.',
    build(s, P, run, avail) {
      const X = facts(s), q = quiet(P), f = X.f5, reset = s.h5Reset;
      const axis = W => clean([...pre('5시간', s.h5, P), ['●', P.bright], ...fut(f, reset, P.cyan, W, P, run)]);
      const labels = W => {
        const out = f.kind === 'out', e = out ? clamp(Math.round(f.eta / reset * W), 1, W - 1) : 0;
        const nowLab = [['└ ', q], ['지금', P.bright]];
        const resetBase = [['└ ', q], ['리셋 ' + fmtReset(reset), P.gray]];
        const blkTxt = out ? fmtSpan(f.blocked) + ' 막힘' : '';
        const vd = out ? [] : [[f.kind === 'ok' || f.kind === 'tight' ? ' ' : ' · ', P.gray], ...verdict(f, P, s, F)];
        const runVars = out ? (urgent(f)
          ? [[['└', P.red], [' ' + fmtSpan(f.eta) + ' 뒤 바닥 ', P.bg, P.red, 1]], [['└', P.red], [' ' + fmtSpanShort(f.eta) + ' ', P.bg, P.red, 1]]]
          : [[['└ ', P.red], [fmtSpan(f.eta) + ' 뒤 바닥', P.red, -1, 1]], [['└ ', P.red], [fmtSpanShort(f.eta), P.red, -1, 1]]]) : [];
        const mk = inGap => {
          const items = [{ col: 0, pr: 1, vars: [nowLab] }];
          if (out) items.push({ col: e, pr: 3, vars: runVars });
          const resetSegs = out ? (inGap ? resetBase : [...resetBase, [' · ' + blkTxt, P.red, -1, 1]]) : [...resetBase, ...vd];
          items.push({ col: W + 1, pr: 3, vars: [resetSegs, resetBase] });
          if (out && inGap) items.push({ col: -1, pr: 2, vars: [[[blkTxt, P.red, -1, 1]]] });
          return items;
        };
        const place = items => {
          items.forEach(it => { it.v = 0; });
          const sorted = () => items.filter(i => !i.drop && i.col >= 0).sort((a, b) => a.col - b.col);
          const wOf = it => segW(it.vars[it.v]);
          const blk = items.find(i => i.col < 0);          // block label: centred in the gap between the run label and the reset label
          if (blk) {
            const r = items.find(i => i.pr === 3 && i.col === W + 1), a = items.find(i => i.pr === 3 && i.col === e);
            const lo = a.col + segW(a.vars[0]) + 1, hi = r.col - 1, w = segW(blk.vars[0]);
            if (hi - lo >= w + 2) blk.col = lo + Math.floor((hi - lo - w) / 2); else blk.drop = true;
          }
          for (let guard = 0; guard < 20; guard++) {
            const l = sorted(); let bad = null;
            for (let i = 1; i < l.length; i++) if (l[i - 1].col + wOf(l[i - 1]) >= l[i].col) { bad = [l[i - 1], l[i]]; break; }
            if (!bad) break;
            const [a, b] = bad;
            if (a.v < a.vars.length - 1) a.v++; else if (b.v < b.vars.length - 1) b.v++; else (a.pr <= b.pr ? a : b).drop = true;
          }
          return items;
        };
        let items = place(mk(true));
        if (items.some(i => i.drop)) items = place(mk(false));
        const segs = [[padW('예보', G), P.label]];
        let cur = 0;
        for (const it of items.filter(i => !i.drop && i.col >= 0).sort((a, b) => a.col - b.col)) {
          segs.push([rep(' ', it.col - cur), P.label], ...it.vars[it.v]);
          cur = it.col + segW(it.vars[it.v]);
        }
        return clean(segs);
      };
      const weekly = (W, mode) => clean([...pre('주간', s.d7, P), ['●', P.bright], ...fut(X.f7, s.d7Reset, P.violet, W, P, run),
        [' 리셋 ' + fmtReset(s.d7Reset), P.gray], ['   ', P.label], ...tailOf(X.f7, P, run, mode, s, false)]);
      const tiers = [[44, F], [40, F], [36, M], [30, M], [24, S]].map(([W, m]) => [axis(W), labels(W), weekly(W, m)]);
      return [header(s, P, X, avail), ...fitAll(avail, tiers)];
    }
  });

  /* =========================================================================
     t3 Hour ticks: the whole window as a ruler (5h in hours, week in days), thin = gone, thick = ahead.
     ========================================================================= */
  DESIGNS.push({
    id: 't3', family: 'timeline', name: 'Hour ticks', ko: '시간 눈금',
    lede: '5시간 한도는 1시간마다, 주간은 하루마다 눈금(┼)이 있는 자 한 줄입니다. 가는 선은 지난 시간, 굵은 선은 남은 시간, ●가 지금이라서 창의 어디쯤인지와 ▲가 몇 번째 눈금 근처인지를 함께 봅니다.',
    build(s, P, run, avail) {
      const X = facts(s), q = quiet(P);
      const ruler = (label, used, f, reset, total, N, K, acc, mode) => {
        const np = clamp(Math.round((total - reset) / total * N), 0, N - 2);
        const ne = f.kind === 'out' ? clamp(np + Math.round(f.eta / total * N), np + 1, N - 1) : -1;
        const tick = new Set(); for (let k = 1; k <= K; k++) tick.add(Math.round(k * N / (K + 1)));
        const base = lineCol(f, acc, P), cells = [];
        for (let i = 0; i < N; i++) {
          const t = tick.has(i);
          if (i === np) cells.push(['●', P.bright, -1, 1]);
          else if (i === ne) cells.push(triSeg(P, run));
          else if (i < np) cells.push([t ? '┼' : '─', q]);
          else if (ne >= 0 && i > ne) cells.push([t ? '╋' : '┅', P.red]);
          else if (f.kind === 'measuring') cells.push([t ? '╋' : '┄', P.gray]);
          else cells.push([t ? '╋' : '━', base]);
        }
        return clean([...pre(label, used, P), ['├', q], ...cells, ['┤', P.gray], [' 리셋 ' + fmtReset(reset), P.gray], ['   ', P.label], ...tailOf(f, P, run, mode, s, true)]);
      };
      const ctxRow = (n, mode) => clean([...pre('컨텍스트', X.pc, P), ctxGauge(n, X, P), ['  ', P.label], ...compactText(X, P, mode)]);
      const tiers = [[8, 6, F, F], [7, 5, F, F], [7, 5, F, M], [6, 4, F, M], [6, 4, M, M], [5, 4, M, M], [4, 3, S, S]]
        .map(([h, d, a, b]) => [ruler('5시간', s.h5, X.f5, s.h5Reset, 18000, 5 * h, 4, P.cyan, a), ruler('주간', s.d7, X.f7, s.d7Reset, 604800, 7 * d, 6, P.violet, b)]);
      const ctx = pick(avail, [[14, F], [12, F], [10, M], [8, M], [8, S]].map(([n, m]) => ctxRow(n, m)));
      return [identity(s, P, X, avail), ...fitAll(avail, tiers), ctx];
    }
  });

  /* =========================================================================
     t4 Shared clock: both limits on one log-scaled "time from now" axis, so you can see which trouble comes first.
     ========================================================================= */
  DESIGNS.push({
    id: 't4', family: 'timeline', name: 'Shared clock', ko: '한 시계',
    lede: '두 한도가 같은 시계를 씁니다. 지금에서 가까운 시간일수록 넓게 보이는 눈금(맨 아래 줄)이라서, 5시간과 주간의 바닥·리셋이 시간 순서대로 가로 위치로 비교됩니다.',
    build(s, P, run, avail) {
      const X = facts(s), q = quiet(P), TMAX = 7 * 86400, T0 = 600;
      const x = (t, W) => Math.round((W + 1) * Math.log(1 + t / T0) / Math.log(1 + TMAX / T0));
      const row = (label, used, f, reset, acc, W, mode) => {
        const xr = clamp(x(reset, W), 3, W + 1), e = f.kind === 'out' ? clamp(x(f.eta, W), 1, xr - 2) : 0;
        return clean([...pre(label, used, P), ['●', P.bright], ...fut(f, reset, acc, xr - 1, P, run, { e }), [rep(' ', W + 1 - xr), P.label],
          [' 리셋 ' + fmtReset(reset), P.gray], ['   ', P.label], ...tailOf(f, P, run, mode, s, true)]);
      };
      const ruler = W => {
        const cand = [[3600, '1시간'], [86400, '1일'], [18000, '5시간'], [604800, '7일'], [600, '10분'], [259200, '3일']];
        const placed = [];
        for (const [t, lab] of cand) {
          const col = x(t, W), w = 1 + strW(lab);
          if (col < 1 || placed.some(p => col < p.col + p.w + 1 && p.col < col + w + 1)) continue;
          placed.push({ col, w, lab });
        }
        placed.sort((a, b) => a.col - b.col);
        const segs = [[padW('지금 뒤 (로그)', G), P.label], ['├', q]];
        let cur = 1;
        for (const p of placed) { segs.push([rep('─', p.col - cur), q], ['┴', q], [p.lab, P.gray]); cur = p.col + p.w; }
        return clean(segs);
      };
      const tiers = [[40, F, F], [34, F, F], [36, F, M], [30, F, M], [30, M, M], [24, M, M], [18, S, S]]
        .map(([W, a, b]) => [row('5시간', s.h5, X.f5, s.h5Reset, P.cyan, W, a), row('주간', s.d7, X.f7, s.d7Reset, P.violet, W, b), ruler(W)]);
      return [header(s, P, X, avail), ...fitAll(avail, tiers)];
    }
  });

  /* =========================================================================
     t5 Route: durations are written on the line itself. Last row is the session lane with the next compact estimate.
     ========================================================================= */
  function nextCompact(s) {            // seconds until the context reaches the size where earlier auto compacts happened, at this cycle's fill rate
    const cs = s.compacts, autos = cs.filter(c => c.trigger === 'auto');
    if (!autos.length) return null;
    const thr = autos.reduce((m, c) => Math.max(m, c.pre), 0), last = cs[cs.length - 1];
    let rate = null;
    if (last.ago >= 300) rate = (s.ctxTok - last.post) / last.ago;                  // this cycle so far
    else if (cs.length >= 2) { const prev = cs[cs.length - 2], dur = prev.ago - last.ago; if (dur > 300) rate = (last.pre - prev.post) / dur; }   // last full cycle
    if (!rate || rate <= 0) return null;
    return Math.max(0, (thr - s.ctxTok) / rate);
  }

  DESIGNS.push({
    id: 't5', family: 'timeline', name: 'Route', ko: '구간',
    lede: '선 위에 걸리는 시간을 직접 적습니다(●━ 51분 뒤 바닥 ━▲┄ 49분 막힘 ┄┤). 맨 아래 줄은 세션 레인으로, compact 위치(◆ 자동, ◇ 수동)와 지난 compact 간격으로 어림한 다음 compact 시점(점선 끝 ◆)을 보여 줍니다.',
    build(s, P, run, avail) {
      const X = facts(s), q = quiet(P);
      const route = (label, used, f, reset, acc, W, v, mode) => {
        const head = [...pre(label, used, P), ['●', P.bright]];
        const base = lineCol(f, acc, P);
        const asA = () => clean([...head, ...fut(f, reset, acc, W, P, run), [' 리셋 ' + fmtReset(reset), P.gray], ['   ', P.label], ...tailOf(f, P, run, mode, s, true)]);
        if (f.kind === 'out') {
          const fmt = v ? fmtSpanShort : fmtSpan;
          const t1 = fmt(f.eta) + ' 뒤 바닥', t2 = fmt(f.blocked) + ' 막힘';
          const min1 = strW(t1) + 4, min2 = strW(t2) + 4;
          if (W - 1 - min2 < min1) return asA();
          const l1 = clamp(Math.round(f.eta / reset * W) - 1, min1, W - 1 - min2), l2 = W - 1 - l1;
          const seg1 = urgent(f) ? onLine(l1, t1, '━', base, P.bg, true, P.red) : onLine(l1, t1, '━', base, P.red, true);
          return clean([...head, ...seg1, triSeg(P, run), ...onLine(l2, t2, '┄', P.red, P.red, true), ['┤', P.gray], [' 리셋 ' + fmtReset(reset), P.gray]]);
        }
        const txt = '리셋 ' + fmtReset(reset), meas = f.kind === 'measuring';
        const lab = onLine(W, txt, meas ? '┄' : '━', meas ? P.gray : base, P.gray, false) || [[rep('━', W), base]];
        return clean([...head, ...lab, ['┤', P.gray], ['  ', P.label], ...verdict(f, P, s, mode)]);
      };
      const lane = (pc, fmax, mode, withNext) => {
        const spc = Math.max(1, s.elapsed) / pc, cells = Array(pc).fill(null);
        let li = -1;
        for (const c of s.compacts.slice().sort((a, b) => a.ago - b.ago)) {
          let i = pc - 1 - Math.round(c.ago / spc);
          while (i >= 0 && cells[i]) i--;
          if (i >= 0) { cells[i] = [c.trigger === 'auto' ? '◆' : '◇', c.ago < 60 ? P.green : P.teal, -1, 1]; li = Math.max(li, i); }
        }
        const cur = X.pc >= 70 ? warnBy(X.pc, P.teal, P) : mix(P.teal, P.bg, 0.3);
        const body = cells.map((c, i) => c || (i < li ? ['─', q] : ['━', cur]));
        const eta = nextCompact(s);
        let fut2 = [];
        if (eta != null && withNext) { const fc = clamp(Math.round(eta / spc), 2, fmax); fut2 = [[rep('┄', fc - 1), q], ['◆', mix(P.teal, P.bg, 0.45)]]; }
        const etaTxt = eta == null ? '' : eta < 120 ? '곧' : '약 ' + fmtSpan(Math.round(eta / 300) * 300);
        const next = eta != null && withNext ? [[' · 다음 ', P.label], [etaTxt, P.gray]] : [];
        return clean([...pre('컨텍스트', X.pc, P), ['├', q], ...body, ['●', P.bright], ...fut2, ['   ', P.label], ...compactText(X, P, mode), ...next]);
      };
      const tiers = [[46, 0, F], [40, 0, F], [36, 1, M], [34, 1, M], [32, 1, M], [28, 1, S], [22, 1, S]]
        .map(([W, v, m]) => [route('5시간', s.h5, X.f5, s.h5Reset, P.cyan, W, v, m), route('주간', s.d7, X.f7, s.d7Reset, P.violet, W, v, m)]);
      const laneRow = pick(avail, [[30, 12, F, 1], [26, 10, F, 1], [22, 8, M, 1], [20, 6, M, 1], [18, 6, M, 0], [14, 4, S, 0]].map(([pc, fm, m, nx]) => lane(pc, fm, m, nx)));
      return [identity(s, P, X, avail), ...fitAll(avail, tiers), laneRow];
    }
  });

  /* =========================================================================
     t6 One row: both limits as small axes side by side. Two lines in total.
     ========================================================================= */
  DESIGNS.push({
    id: 't6', family: 'timeline', name: 'One row', ko: '한 줄 둘',
    lede: '두 줄만 씁니다. 윗줄은 모델·폴더에 컨텍스트와 compact 기록까지 붙인 줄, 아랫줄은 5시간과 주간의 작은 사용량 막대(길이 = %, ●가 지금)를 한 줄에 나란히 놓았습니다.',
    build(s, P, run, avail) {
      const X = facts(s);
      const half = (label, used, f, reset, acc, W, mode, showReset) => [[padW(label, 5), P.label], [padStartW(Math.round(used) + '%', 4), warnBy(used, P.bright, P), -1, 1], [' ', P.label],
        ...usageAxis(used, f, acc, W, P, run), [' ', P.label], ...tailOf(f, P, run, mode, s, true), ...(showReset ? [[' ↻' + fmtReset(reset), P.gray]] : [])];
      const rowAt = ([W, a, b, rs]) => clean([...half('5시간', s.h5, X.f5, s.h5Reset, P.cyan, W, a, rs), SEP(P), ...half('주간', s.d7, X.f7, s.d7Reset, P.violet, W, b, rs)]);
      const tiers = [[16, F, M, true], [22, F, M, false], [14, F, M, false], [12, F, M, false], [12, M, M, false], [10, M, M, false], [8, M, M, false], [6, M, M, false], [6, S, S, false], [4, S, S, false]]
        .map(t => [rowAt(t)]);
      return [header(s, P, X, avail), ...fitAll(avail, tiers)];
    }
  });

  /* =========================================================================
     t7 Agenda: what happens next, in order. Events of both limits on one chain, not to scale, each with its time.
     ========================================================================= */
  DESIGNS.push({
    id: 't7', family: 'timeline', name: 'Agenda', ko: '다음 일정',
    lede: '앞으로 일어날 일(바닥, 막힘, 리셋)을 두 한도 구분 없이 시간 순서대로 한 줄에 늘어놓습니다. 간격은 시간에 비례하지 않고, 항목마다 남은 시간이 적혀 있습니다. 아래 두 줄은 얼마나 썼는지와 compact 기록입니다.',
    build(s, P, run, avail) {
      const X = facts(s), q = quiet(P);
      const lim = [{ name: '5시간', f: X.f5, reset: s.h5Reset, acc: P.cyan }, { name: '주간', f: X.f7, reset: s.d7Reset, acc: P.violet }];
      const ev = [];
      for (const L of lim) {
        if (L.f.kind === 'out') ev.push({ t: L.f.eta, kind: 'run', L });
        ev.push({ t: L.reset, kind: 'reset', L });
      }
      ev.sort((a, b) => a.t - b.t);
      const spanOf = t => t < 6 * 3600 ? fmtSpan(t) : fmtSpanShort(t);   // far events do not need minutes
      const evSegs = (e, named, fmt) => {
        const L = e.L, nm = [L.name, L.acc, -1, 1];
        if (e.kind === 'run') {
          if (urgent(L.f)) return chip(fmt === 'a' || fmt === 'a2' ? spanOf(e.t) + ' 뒤 ' + L.name + ' 바닥' : fmt === 'b' ? L.name + ' 바닥 ' + fmtSpanShort(e.t) : L.name + ' ' + fmtSpanShort(e.t), P, run);
          const t = fmt === 'a' || fmt === 'a2' ? spanOf(e.t) : fmtSpanShort(e.t);
          if (fmt === 'a' || fmt === 'a2') return [triSeg(P, run), [' ' + t + ' 뒤 ', P.red, -1, 1], nm, [' 바닥', P.red, -1, 1]];
          if (fmt === 'b') return [triSeg(P, run), [' ', P.label], nm, [' 바닥 ' + t, P.red, -1, 1]];
          return [triSeg(P, run), [' ', P.label], nm, [' ' + t, P.red, -1, 1]];
        }
        const dim = L.f.kind === 'tight' ? P.orange : P.gray, when = fmtReset(e.t);
        const vd = fmt === 'c' ? [] : L.f.kind === 'out' ? [] : [[L.f.kind === 'ok' || L.f.kind === 'tight' ? ' · ' : ' · ', P.gray], ...verdict(L.f, P, s, M).filter((x, i) => !(i === 0 && x[0] === '→ '))];
        if (fmt === 'a') return [['┤ ', P.gray], [when + ' 뒤 ', dim], ...(named ? [nm, [' 리셋', dim]] : [['리셋', dim]]), ...vd];
        if (fmt === 'b' || fmt === 'a2') return [['┤ ', P.gray], ...(named ? [nm, [' ', P.label]] : []), ['리셋 ' + when, dim], ...vd];
        return [['┤ ', P.gray], ...(named ? [nm, [' ', P.label]] : []), [when, dim]];
      };
      const chain = ({ fmt, noWReset }) => {
        let list = ev.slice();
        if (noWReset) list = list.filter(e => !(e.kind === 'reset' && e.L === lim[1]));
        const segs = [['●', P.bright, -1, 1]], seen = new Set();
        list.forEach((e, i) => {
          const blocked = i > 0 && lim.some(L => L.f.kind === 'out' && L.f.eta <= list[i - 1].t + 1 && L.reset >= e.t - 1);
          if (blocked) {
            const lab = fmtSpan(e.t - list[i - 1].t) + ' 막힘';
            segs.push([' ', P.label], ...(onLine(strW(lab) + 4, lab, '┄', P.red, P.red, true) || [['┄┄', P.red]]), [' ', P.label]);
          } else segs.push([' ', P.label], [rep('─', i === 0 ? 3 : 2), q], [' ', P.label]);
          segs.push(...evSegs(e, e.kind === 'run' || !seen.has(e.L), fmt));
          seen.add(e.L);
        });
        return clean(segs);
      };
      const chainRow = pick(avail, [{ fmt: 'a' }, { fmt: 'a2' }, { fmt: 'a2', noWReset: true }, { fmt: 'b' }, { fmt: 'b', noWReset: true }, { fmt: 'c', noWReset: true }, { fmt: 'c', noWReset: true }].map(chain));
      const chipG = (name, used, f, acc, n) => [[name + ' ', P.label], [Math.round(used) + '% ', warnBy(used, P.bright, P), -1, 1], gauge(n, used, f, acc, P)];
      const gaugeRow = pick(avail, [14, 12, 10, 8, 6].map(n => clean([...chipG('5시간', s.h5, X.f5, P.cyan, n), SEP(P), ...chipG('주간', s.d7, X.f7, P.violet, n)])));
      const ledger = (n, mode) => {
        const head = [...pre('컨텍스트', X.pc, P), ctxGauge(n, X, P), ['  ', P.label]];
        if (!X.n) return clean([...head, ['compact 없음', P.gray]]);
        if (X.justNow) return clean([...head, ...compactText(X, P, F), ...(mode === S || X.n < 2 ? [] : [[' · ' + X.n + '회', P.gray]])]);
        if (mode === S) return clean([...head, ...compactText(X, P, S)]);
        const items = s.compacts.slice(mode === F ? -4 : -3).map((c, i) => [[i ? ' · ' : '', P.gray], [c.trigger === 'auto' ? '◆' : '◇', c.ago < 60 ? P.green : P.teal, -1, 1],
          [' ' + (c.ago < 60 ? '방금' : fmtAgo(c.ago)), c.ago < 60 ? P.green : P.gray], ...(mode === F ? [[' ' + fmtK(c.pre) + '→' + fmtK(c.post), c.ago < 60 ? P.green : P.label]] : [])]).flat(1);
        return clean([...head, ['compact ', P.label], [X.n + '회  ', P.bright, -1, 1], ...items]);
      };
      const ledgerRow = pick(avail, [[14, F], [10, F], [10, M], [8, M], [6, S]].map(([n, m]) => ledger(n, m)));
      return [identity(s, P, X, avail), chainRow, gaugeRow, ledgerRow];
    }
  });
})();

/* ===== v7/designs-frames.js ===== */
// Frames family (f1-f7): box-drawing frames group the information, and the frame itself carries meaning
// (state colour, text written into the border, line weight, the border drawn as a gauge).
// Wrapped in an IIFE so the helpers below never collide with other design files.
(function () {
  /* ---------- shared helpers ---------- */
  const rep = (ch, n) => ch.repeat(Math.max(0, n));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const calmOf = P => mix(P.gray, P.bg, 0.35);                         // quiet border colour (same as B)
  const sevF = f => f.kind === 'out' ? 2 : f.kind === 'tight' ? 1 : 0;
  const hot = f => f.kind === 'out' || f.kind === 'tight';
  const limCol = (f, P, calm) => f.kind === 'out' ? P.red : f.kind === 'tight' ? P.orange : calm;
  const ctxCol = (X, P, calm) => X.justNow ? P.green : X.pc >= 90 ? P.red : X.pc >= 70 ? P.orange : calm;
  const pctCol = (used, f, P, sc) => hot(f) ? sc : warnBy(used, P.bright, P);
  const cgauge = (n, X, P) => ({ gauge: [n, X.pc, X.pc, warnBy(X.pc, P.teal, P), P.empty, P.empty] });
  const MODES = ['full', 'lite', 'mid', 'short'];
  const ctxTail = X => '  ' + fmtK(X.left) + ' 남음';

  // forecast phrase with an extra 'lite' mode for out: "23시간 뒤 바닥 · 6시간 막힘" (rounded spans, narrower than full)
  function ft(f, P, run, mode, s) {
    if (f.kind === 'out' && mode === 'lite') {
      return [['▲ ', on(run) ? P.red : mix(P.red, P.bg, 0.6), -1, 1], [fmtSpanShort(f.eta) + ' 뒤 바닥', P.red, -1, 1], [' · ' + fmtSpanShort(f.blocked) + ' 막힘', P.red]];
    }
    return fText(f, P, run, mode === 'lite' ? 'full' : mode, s);
  }
  // same, drawn ink-on-red for filled chips and cells (the blinking ▲ stays visible on the red)
  function outSegs(f, P, run, mode) {
    const bg = hiBg(P.red, P), fg = hiFg(P.red, P), tri = ['▲ ', on(run) ? fg : hiDim(P.red, P), bg, 1];
    if (mode === 'short') return [tri, [fmtSpanShort(f.eta), fg, bg, 1]];
    if (mode === 'mid') return [tri, [fmtSpanShort(f.eta) + ' 뒤 바닥', fg, bg, 1]];
    const e = mode === 'full' ? fmtSpan : fmtSpanShort;
    return [tri, [e(f.eta) + ' 뒤 바닥', fg, bg, 1], [' · ' + e(f.blocked) + ' 막힘', fg, bg]];
  }
  // compact record; right after a compact the narrow forms keep "방금 compact" instead of falling back to a bare count
  function cmpt(X, P, mode) {
    if (X.justNow && mode !== 'full') return [['방금 compact', P.green, -1, 1]];
    return compactText(X, P, mode);
  }
  // keep only tiers that are strictly narrower than the previous one
  function shrink(arr, w) { const out = []; for (const t of arr) if (!out.length || w(t) < w(out[out.length - 1])) out.push(t); return out; }

  // A column tier is an array of rows. A row is a segment list or a flexible gauge row (see flexRow).
  const flexRow = (fixed, minN, capN, make) => ({ min: fixed + minN, fixed, minN, capN, make, flex: w => make(clamp(w - fixed, minN, capN)) });
  const gaugeCell = (P, used, f, acc, tail, tailCol, minN, capN) =>
    flexRow(strW(tail), minN, capN, n => [gauge(n, used, f, acc, P), ...(tail ? [[tail, tailCol]] : [])]);
  const rowW = r => r.flex ? r.min : segW(r);
  const maxW = t => Math.max(...t.map(rowW));
  const cell = (r, w, n) => r.flex ? (n != null && isFinite(n) ? r.make(n) : r.flex(w)) : r;
  // one gauge length for every column of a row, so an 82% bar and a 64% bar are comparable
  const commonN = (tiers, ws, r, off = 0) => Math.min(...tiers.map((t, i) => t[r].flex ? clamp(ws[i] - off - t[r].fixed, t[r].minN, t[r].capN) : Infinity));
  // Choose one tier per column so the widths fit the budget, giving up detail in the widest (weighted) column first.
  function fitCols(budget, cols, wOf = maxW, weights) {
    const idx = cols.map(() => 0);
    for (;;) {
      const w = cols.map((c, i) => wOf(c[idx[i]])), sum = w.reduce((a, b) => a + b, 0);
      if (sum <= budget) {
        const extra = budget - sum, each = Math.floor(extra / cols.length);
        return { tiers: cols.map((c, i) => c[idx[i]]), ws: w.map((x, i) => x + each + (i === 0 ? extra - each * cols.length : 0)) };
      }
      let best = -1;
      const sc = i => w[i] * (weights ? weights[i] : 1);
      cols.forEach((c, i) => { if (idx[i] < c.length - 1 && (best < 0 || sc(i) > sc(best))) best = i; });
      if (best < 0) return { tiers: cols.map((c, i) => c[idx[i]]), ws: w };
      idx[best]++;
    }
  }

  /* ======================================================================
     f1 한 틀 (One Frame)
     One rounded box around everything. Limit name and % sit in the top border, gauges in the body, the forecast and
     the compact record are written into the bottom border. The border line is coloured stretch by stretch: each
     column owns the dashes after its chip, so a red stretch tells you which limit is in trouble.
     ====================================================================== */
  DESIGNS.push({
    id: 'f1', family: 'frames', name: 'One Frame', ko: '한 틀',
    lede: '상자 하나에 전부 담습니다. 위 테두리에 한도 이름과 사용량, 가운데에 게이지, 아래 테두리에 예보와 compact 기록이 적히고, 칸마다 테두리 색이 그 한도의 상태를 따릅니다.',
    build(s, P, run, avail) {
      const X = facts(s), calm = calmOf(P), gap = 3, W = Math.min(avail, 108);
      const limColumn = ([label, used, reset, f, acc]) => {
        const sc = limCol(f, P, calm), pc = pctCol(used, f, P, sc);
        const chip = [...(f.kind === 'out' ? [['▲ ', on(run) ? P.red : mix(P.red, P.bg, 0.6), -1, 1]] : []), [label, hot(f) ? sc : P.label, -1, 1], [' ', P.label], [Math.round(used) + '%', pc, -1, 1]];
        const body = gaugeCell(P, used, f, acc, '  ↻' + fmtReset(reset), P.gray, 8, 22);
        return { sc, tiers: shrink(MODES.map(m => [chip, body, ft(f, P, run, m, s)]), maxW) };
      };
      const ctxColumn = () => {
        const sc = ctxCol(X, P, calm);
        const chip = [['컨텍스트', X.justNow ? P.green : P.label, -1, 1], [' ', P.label], [X.pc + '%', warnBy(X.pc, P.bright, P), -1, 1]];
        const body = tail => flexRow(strW(tail), 6, 22, n => [cgauge(n, X, P), ...(tail ? [[tail, P.gray]] : [])]);
        const t1 = ctxTail(X);
        return { sc, tiers: shrink([[t1, 'full'], [t1, 'mid'], ['', 'mid'], ['', 'short']].map(([t, m]) => [chip, body(t), cmpt(X, P, m)]), maxW) };
      };
      const [a, b] = LIMITS(s, X, P);
      const cols = [limColumn(a), limColumn(b), ctxColumn()], cc = cols.map(c => c.sc), last = cols.length - 1;
      const { tiers, ws } = fitCols(W - 5 - 2 * gap, cols.map(c => c.tiers), maxW);
      const gn = commonN(tiers, ws, 1);
      const cells = r => tiers.map((t, i) => cell(t[r], ws[i], r === 1 ? gn : null));
      const edge = (L, R, cs) => {
        const out = [[L, cc[0]]];
        cs.forEach((c, i) => {
          out.push(...c);
          const n = ws[i] - segW(c);
          out.push(i < last ? [' ' + rep('─', n + gap - 2) + ' ', cc[i]] : [' ' + rep('─', n) + R, cc[i]]);
        });
        return out;
      };
      const bodyRow = cs => {
        const out = [['│', cc[0]], ['  ', P.label]];
        cs.forEach((c, i) => { out.push(...c); out.push([rep(' ', ws[i] - segW(c) + (i < last ? gap : 1)), P.label]); });
        out.push(['│', cc[last]]);
        return out;
      };
      return [identity(s, P, X, avail), edge('╭─ ', '╮', cells(0)), bodyRow(cells(1)), edge('╰─ ', '╯', cells(2))];
    }
  });

  /* ======================================================================
     f2 선 굵기 (Weight)
     The whole frame's line weight is the state: light rounded when fine, heavy when tight, double when out. The
     identity sits in the top border and a state word is written at its right end (filled red when out), so the
     state reads from the outline and the word alone, even without colour.
     ====================================================================== */
  DESIGNS.push({
    id: 'f2', family: 'frames', name: 'Weight', ko: '선 굵기',
    lede: '틀의 선 굵기가 상태입니다. 여유는 가는 선, 빠듯함은 굵은 선, 바닥은 붉은 이중선과 “▲ 한도 바닥” 표식이라 색 없이도 읽힙니다.',
    build(s, P, run, avail) {
      const X = facts(s), calm = calmOf(P), W = Math.min(avail, 92);
      const worst = Math.max(sevF(X.f5), sevF(X.f7));
      const G = [
        { tl: '╭', tr: '╮', bl: '╰', br: '╯', h: '─', v: '│' },
        { tl: '┏', tr: '┓', bl: '┗', br: '┛', h: '━', v: '┃' },
        { tl: '╔', tr: '╗', bl: '╚', br: '╝', h: '═', v: '║' }][worst];
      const bc = [calm, P.orange, P.red][worst];
      const known = X.f5.kind !== 'measuring' || X.f7.kind !== 'measuring';
      const chip = worst === 2 ? [[' ', hiFg(P.red, P), hiBg(P.red, P)], ['▲', on(run) ? hiFg(P.red, P) : hiDim(P.red, P), hiBg(P.red, P), 1], [' 한도 바닥 ', hiFg(P.red, P), hiBg(P.red, P), 1]]
        : worst === 1 ? [[' 한도 빠듯 ', P.orange, -1, 1]] : known ? [[' 한도 여유 ', P.green]] : [[' 측정 중 ', P.gray]];

      // top border: identity chunks + state chip
      const badge = [[' ✦ ', P.ink, P.badge], [s.model, P.ink, P.badge, 1], [' ', P.ink, P.badge]];
      const cA = [...badge, [' ' + s.effort, P.gray]];
      const cB = [[s.folder, P.bright], [' / ', P.gray], [s.branch, P.dim], [' ' + X.mark, P.dim]];
      const cB2 = [[s.folder, P.bright], [' / ', P.gray], [s.branch, P.dim]];
      const cC = [[fmtElapsed(s.elapsed), P.gray]];
      const sep = [' ' + G.h + ' ', bc];
      const topRow = ids => {
        const mid = [];
        ids.forEach((c, i) => { if (i) mid.push(sep); mid.push(...c); });
        const fixed = 3 + segW(mid) + 1 + segW(chip) + 2;
        return [[G.tl + G.h + ' ', bc], ...mid, [' ' + rep(G.h, Math.max(2, W - fixed)), bc], ...chip, [G.h + G.tr, bc]];
      };
      const top = pick(W, [[cA, cB, cC], [cA, cB], [cA, cB2], [badge, [[s.folder, P.bright]]]].map(topRow));

      // body: one row per limit. Same gauge width in both rows; each row shows as much forecast as fits.
      const lim = LIMITS(s, X, P), room = W - 25;
      const modeFor = f => MODES.find(m => 10 + segW(ft(f, P, run, m, s)) <= room) || 'short';
      const fts = lim.map(l => ft(l[3], P, run, modeFor(l[3]), s));
      const n = clamp(room - Math.max(...fts.map(segW)), 6, 24);
      const row = ([label, used, reset, f, acc], fs) => {
        const sc = limCol(f, P, calm), pc = pctCol(used, f, P, sc);
        const segs = [[G.v, bc], [' ', P.label], [padW(label, 5), hot(f) ? sc : P.label, -1, 1], [' ', P.label], [padStartW(Math.round(used) + '%', 4), pc, -1, 1], [' ', P.label],
          gauge(n, used, f, acc, P), [' ', P.label], [padW('↻' + fmtReset(reset), 7), P.gray], ['  ', P.label], ...fs];
        return [...segs, [rep(' ', W - segW(segs) - 1), P.label], [G.v, bc]];
      };

      // bottom border: context and compact record
      const ctxChip = (gn, tail) => [['컨텍스트', X.justNow ? P.green : P.label, -1, 1], [' ', P.label], [X.pc + '%', warnBy(X.pc, P.bright, P), -1, 1], [' ', P.label], cgauge(gn, X, P), ...(tail ? [[tail, P.gray]] : [])];
      const botRow = (a, b) => {
        const fixed = 3 + segW(a) + 3 + segW(b) + 2;
        return [[G.bl + G.h + ' ', bc], ...a, [' ' + G.h + ' ', bc], ...b, [' ' + rep(G.h, Math.max(1, W - fixed)) + G.br, bc]];
      };
      const t1 = ctxTail(X);
      const bot = pick(W, [botRow(ctxChip(10, t1), cmpt(X, P, 'full')), botRow(ctxChip(10, t1), cmpt(X, P, 'mid')),
        botRow(ctxChip(8, ''), cmpt(X, P, 'mid')), botRow(ctxChip(6, ''), cmpt(X, P, 'short'))]);
      return [top, row(lim[0], fts[0]), row(lim[1], fts[1]), bot];
    }
  });

  /* ======================================================================
     f3 표 (Table)
     A small dashboard table: limits are columns with shared walls (┬ ┴). Header cells (name, reset) sit in the top
     border, the value row has % and gauge, the next row is the forecast. When a limit runs out its forecast cell is
     filled red like a conditional-format cell. Model, folder and elapsed are the table's footer cells.
     ====================================================================== */
  DESIGNS.push({
    id: 'f3', family: 'frames', name: 'Table', ko: '표',
    lede: '한도를 열로 세운 작은 표입니다. 위에서부터 이름과 리셋, 게이지, 예보 순이고 바닥나는 칸은 옅은 붉은 바탕에 빨간 글씨이며, 모델과 폴더는 맨 아래 칸에 있습니다.',
    build(s, P, run, avail) {
      const X = facts(s), calm = calmOf(P), W = Math.min(avail, 108);
      const badge = [[' ✦ ', P.ink, P.badge], [s.model, P.ink, P.badge, 1], [' ', P.ink, P.badge]];
      const idA = [[...badge, [' ' + s.effort, P.gray]], badge];
      const idB = [[[s.folder, P.bright], [' / ', P.gray], [s.branch, P.dim], [' ' + X.mark, P.dim]], [[s.folder, P.bright], [' / ', P.gray], [s.branch, P.dim]], [[s.folder, P.bright]]];
      const idC = [[[fmtElapsed(s.elapsed), P.gray]]];
      const limColumn = ([label, used, reset, f, acc], pairs, ids) => {
        const sc = limCol(f, P, calm), pc = pctCol(used, f, P, sc);
        const head = [[label, hot(f) ? sc : P.bright, -1, 1], [' ↻' + fmtReset(reset), P.gray]];
        const pct = Math.round(used) + '%';
        const value = flexRow(strW(pct) + 1, 8, 30, n => [[pct, pc, -1, 1], [' ', P.label], gauge(n, used, f, acc, P)]);
        const fc = m => f.kind === 'out' ? outSegs(f, P, run, m) : ft(f, P, run, m, s);
        return { sc, sev: sevF(f), out: f.kind === 'out', tiers: pairs.map(([m, i]) => [head, value, fc(m), ids[i]]) };
      };
      const ctxColumn = () => {
        const sc = ctxCol(X, P, calm), sev = X.pc >= 90 ? 2 : X.pc >= 70 ? 1 : 0;
        const head = [['컨텍스트', X.justNow ? P.green : P.bright, -1, 1]];
        const pct = X.pc + '%';
        const value = tail => flexRow(strW(pct) + 1 + strW(tail), 6, 30, n => [[pct, warnBy(X.pc, P.bright, P), -1, 1], [' ', P.label], cgauge(n, X, P), ...(tail ? [[tail, P.gray]] : [])]);
        const t1 = ctxTail(X);
        return { sc, sev, out: false, tiers: [[t1, 'full'], [t1, 'mid'], ['', 'mid'], ['', 'short']].map(([t, m]) => [head, value(t), cmpt(X, P, m), idC[0]]) };
      };
      const [a, b] = LIMITS(s, X, P);
      const wOf = t => Math.max(rowW(t[0]) + 1, rowW(t[1]), rowW(t[2]), rowW(t[3]) + 1);
      const cols = [
        limColumn(a, [['full', 0], ['full', 1], ['lite', 1], ['mid', 1], ['short', 1]], idA),
        limColumn(b, [['full', 0], ['full', 1], ['full', 2], ['lite', 2], ['mid', 2], ['short', 2]], idB),
        ctxColumn()];
      cols.forEach(c => { c.tiers = shrink(c.tiers, wOf); });
      const { tiers, ws } = fitCols(W - 10, cols.map(c => c.tiers), wOf);
      const gn = commonN(tiers, ws, 1);
      const cc = cols.map(c => c.sc), last = cols.length - 1;
      const sevCol = i => [calm, P.orange, P.red][Math.max(cols[i].sev, cols[i + 1].sev)];
      const joint = (i, mid, end) => i < last ? [mid, sevCol(i)] : [end, cc[last]];
      const border = (L, mid, end, r) => {
        const out = [[L, cc[0]]];
        tiers.forEach((t, i) => {
          const c = cell(t[r], ws[i]);
          out.push(['─ ', cc[i]], ...c, [' ' + rep('─', ws[i] - segW(c) - 1), cc[i]], joint(i, mid, end));
        });
        return out;
      };
      const rowOf = (r, filled) => {
        const out = [['│', cc[0]]];
        tiers.forEach((t, i) => {
          const c = cell(t[r], ws[i], r === 1 ? gn : null), pad = ws[i] - segW(c);
          if (filled && cols[i].out) out.push([' ', P.label, hiBg(P.red, P)], ...c, [rep(' ', pad) + ' ', P.label, hiBg(P.red, P)]);
          else out.push([' ', P.label], ...c, [rep(' ', pad) + ' ', P.label]);
          out.push(i < last ? ['│', sevCol(i)] : ['│', cc[last]]);
        });
        return out;
      };
      return [border('╭', '┬', '╮', 0), rowOf(1, false), rowOf(2, true), border('╰', '┴', '╯', 3)];
    }
  });

  /* ======================================================================
     f4 알약 (Pills)
     Compact 3-line layout. Each fact is a small frame on a single line, a pill sitting on a rule: ─┤ 5시간 82% … ├─.
     Pill ends and the rule are light when fine and heavy (━ ┫ ┣) when tight or out, coloured by state. When a limit
     runs out its forecast is a solid red chip inside the pill.
     ====================================================================== */
  DESIGNS.push({
    id: 'f4', family: 'frames', name: 'Pills', ko: '알약',
    lede: '한 줄짜리 알약 테두리가 선 위에 놓여 세 줄로 끝납니다. 위험한 알약은 선이 굵어지고 예보가 옅은 붉은 바탕에 적힙니다.',
    build(s, P, run, avail) {
      const X = facts(s), calm = calmOf(P), W = avail;
      const glyph = sev => sev ? { l: '┫', r: '┣', h: '━' } : { l: '┤', r: '├', h: '─' };
      const limPill = ([label, used, reset, f, acc], o, mode) => {
        const sc = limCol(f, P, calm), pc = pctCol(used, f, P, sc), g = glyph(sevF(f));
        const segs = [[g.l + ' ', sc], [label, hot(f) ? sc : P.label, -1, 1], [' ', P.label], [Math.round(used) + '%', pc, -1, 1]];
        if (o.n) segs.push([' ', P.label], gauge(o.n, used, f, acc, P));
        if (o.reset) segs.push([' ↻' + fmtReset(reset), P.gray]);
        if (f.kind === 'out') segs.push([' ', P.label], [' ', P.label, hiBg(P.red, P)], ...outSegs(f, P, run, mode), [' ', P.label, hiBg(P.red, P)], [g.r, sc]);
        else segs.push([o.n || o.reset ? '  ' : ' ', P.label], ...ft(f, P, run, mode, s), [' ' + g.r, sc]);
        return { segs, sc, rule: g.h };
      };
      const line = pills => {   // pills sit on a rule; each stretch of rule takes the colour of the pill before it
        const out = [];
        pills.forEach(p => { out.push([p.rule, p.sc], ...p.segs); });
        const last = pills[pills.length - 1];
        out.push([rep(last.rule, Math.max(2, W - segW(out))), last.sc]);
        return out;
      };
      const [a, b] = LIMITS(s, X, P);
      const opts = [
        { m: ['full', 'full'], n: 8, reset: true }, { m: ['full', 'lite'], n: 8, reset: true }, { m: ['full', 'lite'], n: 6, reset: true },
        { m: ['full', 'lite'], n: 6, reset: false }, { m: ['full', 'lite'], n: 4, reset: false }, { m: ['full', 'lite'], n: 0, reset: true }, { m: ['full', 'lite'], n: 0, reset: false },
        { m: ['full', 'mid'], n: 0, reset: false }, { m: ['mid', 'mid'], n: 0, reset: false }, { m: ['short', 'short'], n: 0, reset: false }];
      const l2 = pick(W, opts.map(o => line([limPill(a, o, o.m[0]), limPill(b, o, o.m[1])])));

      const csc = ctxCol(X, P, calm), ksc = X.justNow ? P.green : calm;
      const ctxPill = (gn, tail) => {
        const sev = X.pc >= 70 ? 1 : 0, g = glyph(sev);
        const segs = [[g.l + ' ', csc], ['컨텍스트', X.justNow ? P.green : P.label, -1, 1], [' ', P.label], [X.pc + '%', warnBy(X.pc, P.bright, P), -1, 1]];
        if (gn) segs.push([' ', P.label], cgauge(gn, X, P));
        if (tail) segs.push([ctxTail(X), P.gray]);
        segs.push([' ' + g.r, csc]);
        return { segs, sc: csc, rule: g.h };
      };
      const compPill = m => ({ segs: [['┤ ', ksc], ...cmpt(X, P, m), [' ├', ksc]], sc: ksc, rule: '─' });
      const t3 = [[10, true, 'full'], [10, true, 'mid'], [8, false, 'mid'], [6, false, 'mid'], [0, false, 'mid'], [0, false, 'short']];
      const l3 = pick(W, t3.map(([gn, tail, m]) => line([ctxPill(gn, tail), compPill(m)])));
      return [identity(s, P, X, avail), l2, l3];
    }
  });

  /* ======================================================================
     f5 이름표 (Title Chip)
     Three cards, but the title is a filled chip set into the top border and the chip colour is the state: quiet grey
     tile when fine, orange when tight, solid red with the verdict written in it when out. Top = headline,
     middle = meter, bottom border = footnote (reset, blocked time, compact record).
     ====================================================================== */
  DESIGNS.push({
    id: 'f5', family: 'frames', name: 'Title Chip', ko: '이름표',
    lede: '카드 윗줄의 이름표 색이 상태입니다. 여유는 회색, 빠듯함은 주황, 바닥은 붉은 바탕에 “▲ 51분 뒤 바닥”이 적히고, 아랫줄에는 리셋과 막힘 시간이 있습니다.',
    build(s, P, run, avail) {
      const X = facts(s), calm = calmOf(P), W = Math.min(avail, 112);
      const mkChip = (bg, fg, parts) => [[' ', fg, bg], ...parts, [' ', fg, bg]];
      const limCard = ([label, used, reset, f, acc]) => {
        const sc = limCol(f, P, calm);
        const bg = f.kind === 'out' ? hiBg(P.red, P) : f.kind === 'tight' ? hiBg(P.orange, P) : P.tile, fg = f.kind === 'out' ? hiFg(P.red, P) : f.kind === 'tight' ? hiFg(P.orange, P) : P.bright;
        const verdict = m => {
          if (f.kind === 'out') {
            const e = m === 'full' ? fmtSpan : fmtSpanShort;
            return [['▲', on(run) ? fg : hiDim(P.red, P), bg, 1], [' ' + e(f.eta) + (m === 'short' ? '' : ' 뒤 바닥'), fg, bg, 1]];
          }
          if (f.kind === 'tight') return [['→' + Math.round(f.at) + '%' + (m === 'short' ? '' : ' 빠듯'), fg, bg, 1]];
          if (f.kind === 'ok') return m === 'short' ? [['→' + Math.round(f.at) + '%', P.dim, bg]] : [['→' + Math.round(f.at) + '% ', P.dim, bg], ['여유', P.green, bg]];
          if (f.kind === 'measuring') return [['측정 중', P.gray, bg]];
          return [['멈춤', P.gray, bg]];
        };
        const chip = m => mkChip(bg, fg, [[label, fg, bg, 1], [' ', fg, bg], ...verdict(m)]);
        const pct = Math.round(used) + '%', pc = pctCol(used, f, P, sc);
        const body = flexRow(strW(pct) + 1, 8, 16, n => [[pct, pc, -1, 1], [' ', P.label], gauge(n, used, f, acc, P)]);
        const foot = m => {
          if (f.kind === 'out') {
            if (m === 'full') return [['리셋 ' + fmtReset(reset), P.gray], [' · ' + fmtSpan(f.blocked) + ' 막힘', P.red, -1, 1]];
            if (m === 'mid') return [['↻' + fmtReset(reset), P.gray], [' · ' + fmtSpanShort(f.blocked) + ' 막힘', P.red, -1, 1]];
            return [['↻' + fmtReset(reset), P.gray]];
          }
          return m === 'full' ? [['리셋 ' + fmtReset(reset), P.gray]] : [['↻' + fmtReset(reset), P.gray]];
        };
        const pairs = [['full', 'full'], ['mid', 'full'], ['mid', 'mid'], ['short', 'mid'], ['short', 'short']];
        return { bc: sc, tiers: pairs.map(([cm, fm]) => [chip(cm), body, foot(fm)]) };
      };
      const ctxCard = () => {
        const bc = ctxCol(X, P, calm);
        const hue = X.justNow ? P.green : X.pc >= 90 ? P.red : X.pc >= 70 ? P.orange : null, bg = hue ? hiBg(hue, P) : P.tile, fg = hue ? hiFg(hue, P) : P.bright;
        const chip = mkChip(bg, fg, [['컨텍스트', fg, bg, 1], [' ' + X.pc + '%', fg, bg, 1]]);
        const pct = X.pc + '%';
        const body = tail => flexRow(strW(pct) + 1 + strW(tail), 6, 16, n => [[pct, warnBy(X.pc, P.bright, P), -1, 1], [' ', P.label], cgauge(n, X, P), ...(tail ? [[tail, P.gray]] : [])]);
        const t1 = ctxTail(X);
        return { bc, tiers: [[t1, 'full'], [t1, 'mid'], ['', 'mid'], ['', 'short']].map(([t, m]) => [chip, body(t), cmpt(X, P, m)]) };
      };
      const [a, b] = LIMITS(s, X, P);
      const cards = [limCard(a), limCard(b), ctxCard()];
      const wOf = t => Math.max(segW(t[0]) + 2, rowW(t[1]) + 2, segW(t[2]) + 3);
      const { tiers, ws } = fitCols(W - 2 - 6, cards.map(c => c.tiers), wOf, [1, 1, 0.8]);
      const gn = commonN(tiers, ws, 1, 2);
      const rows = [0, 1, 2].map(() => []);
      tiers.forEach((t, i) => {
        const w = ws[i], bc = cards[i].bc, sp = i ? [[' ', P.label]] : [];
        const c1 = cell(t[1], w - 2, gn), f2 = t[2];
        rows[0].push(...sp, ['╭─', bc], ...t[0], [rep('─', w - 1 - segW(t[0])) + '╮', bc]);
        rows[1].push(...sp, ['│ ', bc], ...c1, [rep(' ', w - 2 - segW(c1)) + ' │', bc]);
        rows[2].push(...sp, ['╰─ ', bc], ...f2, [' ' + rep('─', w - 3 - segW(f2)) + '╯', bc]);
      });
      return [identity(s, P, X, avail), ...rows];
    }
  });

  /* ======================================================================
     f6 탭 (Tabs)
     The top border is a tab strip. The most urgent item is the open tab, drawn connected to the body (solid red when
     it is out); its detail (gauge, reset, full forecast) is written below. Closed tabs keep a one-glance verdict.
     The frame takes the open tab's state colour. The compact record is always in the bottom border.
     ====================================================================== */
  DESIGNS.push({
    id: 'f6', family: 'frames', name: 'Tabs', ko: '탭',
    lede: '윗줄은 탭이고 가장 급한 항목의 탭이 열려 상세를 보여 줍니다. 바닥나는 탭은 옅은 붉은 바탕에 빨간 글씨로 열리고, 닫힌 탭에는 한 줄 요약만 남습니다.',
    build(s, P, run, avail) {
      const X = facts(s), calm = calmOf(P), W = Math.min(avail, 100);
      const lim = LIMITS(s, X, P);
      const items = [
        { label: lim[0][0], used: lim[0][1], reset: lim[0][2], f: lim[0][3], acc: lim[0][4] },
        { label: lim[1][0], used: lim[1][1], reset: lim[1][2], f: lim[1][3], acc: lim[1][4] },
        { label: '컨텍스트', ctx: true }];
      const score = it => it.ctx ? (X.pc >= 90 ? 520 : X.pc >= 70 ? 300 : X.pc * 0.2)
        : it.f.kind === 'out' ? 1000 - it.f.eta / 3600 : it.f.kind === 'tight' ? 500 + it.f.at : it.f.kind === 'ok' ? it.f.at : it.f.kind === 'idle' ? it.used * 0.3 : 20;
      let k = 0;
      items.forEach((it, i) => { if (score(it) > score(items[k])) k = i; });
      const op = items[k];
      const bc = op.ctx ? ctxCol(X, P, calm) : limCol(op.f, P, calm);
      const openFill = op.ctx ? X.pc >= 90 : op.f.kind === 'out';       // the open tab is a pale red tab when it is out
      const tabPad = [' ', P.label, openFill ? hiBg(P.red, P) : -1];

      const tabSegs = (it, open, cm) => {
        if (it.ctx) {
          if (open && openFill) return [['컨텍스트 ' + X.pc + '%', hiFg(P.red, P), hiBg(P.red, P), 1]];
          return [['컨텍스트', X.justNow ? P.green : open ? P.bright : P.label, -1, 1], [' ' + X.pc + '%', warnBy(X.pc, P.bright, P), -1, 1]];
        }
        const sc = limCol(it.f, P, calm), pc = pctCol(it.used, it.f, P, sc);
        if (open && openFill) return [[it.label + ' ' + Math.round(it.used) + '%', hiFg(P.red, P), hiBg(P.red, P), 1]];
        const base = [[it.label, hot(it.f) ? sc : open ? P.bright : P.label, -1, 1], [' ' + Math.round(it.used) + '%', pc, -1, 1]];
        if (open || cm === 'none') return base;
        return [...base, [' ', P.label], ...ft(it.f, P, run, cm, s)];
      };

      // identity chunks, used on the roof line
      const badge = [[' ✦ ', P.ink, P.badge], [s.model, P.ink, P.badge, 1], [' ', P.ink, P.badge]];
      const cA = [...badge, [' ' + s.effort, P.gray]];
      const cB = [[s.folder, P.bright], [' / ', P.gray], [s.branch, P.dim], [' ' + X.mark, P.dim]];
      const cB2 = [[s.folder, P.bright], [' / ', P.gray], [s.branch, P.dim]];
      const cC = [[fmtElapsed(s.elapsed), P.gray]];
      const join = ids => { const o = []; ids.forEach((c, i) => { if (i) o.push(SEP(P)); o.push(...c); }); return o; };
      const fitIds = (w, combos) => { const c = combos.find(x => segW(join(x)) <= w); return c ? join(c) : []; };

      const layout = cm => {
        const T = items.map((it, i) => tabSegs(it, i === k, cm)), wo = segW(T[k]);
        const before = [0, 1, 2].filter(i => i < k), after = [0, 1, 2].filter(i => i > k);
        const L2 = [], X0 = () => segW(L2);
        const tabs = idxs => idxs.forEach((i, j) => { if (j) L2.push([' ── ', bc]); L2.push(...T[i]); });
        let xL, left = [], right = [];
        if (k === 0) {
          xL = 0;
          L2.push(['│', bc], tabPad, ...T[k], tabPad, ['╰─ ', bc]); tabs(after);
          const fill = W - X0() - 2; if (fill < 0) return null;
          L2.push([' ' + rep('─', fill) + '╮', bc]);
          right = fitIds(W - (wo + 4) - 2, [[cA, cB, cC], [cA, cB], [cA, cB2], [badge, [[s.folder, P.bright]]]]);
        } else if (k === 1) {
          L2.push(['╭─ ', bc]); tabs(before); L2.push([' ─', bc]); xL = X0(); L2.push(['╯', bc], tabPad, ...T[k], tabPad, ['╰─ ', bc]); tabs(after);
          const fill = W - X0() - 2; if (fill < 0) return null;
          L2.push([' ' + rep('─', fill) + '╮', bc]);
          left = fitIds(xL - 1, [[cA], [badge]]);
          right = fitIds(W - (xL + wo + 4) - 2, [[cB, cC], [cB], [cB2], [[[s.folder, P.bright]]]]);
        } else {
          L2.push(['╭─ ', bc]); tabs(before); L2.push([' ', P.label]);
          const fill = W - X0() - (wo + 4); if (fill < 1) return null;
          L2.push([rep('─', fill), bc]); xL = X0(); L2.push(['╯', bc], tabPad, ...T[k], tabPad, ['│', bc]);
          left = fitIds(xL - 1, [[cA, cB, cC], [cA, cB], [cA, cB2], [badge, [[s.folder, P.bright]]]]);
        }
        const roof = [['╭' + rep('─', wo + 2) + '╮', bc]];
        const L1 = k === 0 ? [...roof, ...(right.length ? [['  ', P.label], ...right] : [])]
          : [...left, [rep(' ', xL - segW(left)), P.label], ...roof, ...(right.length ? [['  ', P.label], ...right] : [])];
        return { L1, L2 };
      };
      let lay = null;
      for (const cm of ['lite', 'mid', 'short', 'none']) { lay = layout(cm); if (lay) break; }
      if (!lay) lay = { L1: [['╭─╮', bc]], L2: [['│', bc]] };

      // body: detail of the open tab
      let detail;
      const room = W - 4;
      if (op.ctx) {
        const tail = '  ' + fmtK(s.ctxTok) + ' / ' + fmtK(s.win) + ' · ' + fmtK(X.left) + ' 남음';
        detail = [cgauge(clamp(room - strW(tail), 8, 30), X, P), [tail, P.gray]];
      } else {
        const rt = '  ↻' + fmtReset(op.reset), sepw = 3;
        const mode = MODES.find(m => 12 + strW(rt) + sepw + segW(ft(op.f, P, run, m, s)) <= room) || 'short';
        const fs = ft(op.f, P, run, mode, s);
        detail = [gauge(clamp(room - strW(rt) - sepw - segW(fs), 6, 30), op.used, op.f, op.acc, P), [rt, P.gray], ['   ', P.label], ...fs];
      }
      const bodyRow = [['│ ', bc], ...detail, [rep(' ', room - segW(detail)) + ' │', bc]];
      const cfoot = pick(W, ['full', 'mid', 'short'].map(m => { const c = cmpt(X, P, m); return [['╰─ ', bc], ...c, [' ' + rep('─', Math.max(1, W - 3 - segW(c) - 2)) + '╯', bc]]; }));
      return [lay.L1, lay.L2, bodyRow, cfoot];
    }
  });

  /* ======================================================================
     f7 테두리 게이지 (Edge Gauge)
     The frame's own edges are the gauges. The top edge is the 5시간 limit and the bottom edge is the 주간 limit:
     ━ is used, ╌ is the forecast, ─ is empty, and when the limit will run out the rest of the edge becomes a red
     double line ═. Inside the box is this session: context and the compact record.
     ====================================================================== */
  DESIGNS.push({
    id: 'f7', family: 'frames', name: 'Edge Gauge', ko: '테두리 게이지',
    lede: '테두리가 곧 게이지입니다. 위는 5시간, 아래는 주간 한도이고 ━ 가 사용량, ╌ 가 리셋 때 예상, 바닥나면 남은 테두리가 붉은 ═ 이중선이 되며, 상자 안은 이 세션의 컨텍스트와 compact 기록입니다.',
    build(s, P, run, avail) {
      const X = facts(s), calm = calmOf(P), W = Math.min(avail, 100);
      const lim = LIMITS(s, X, P);
      const head = ([label, used, , f]) => {
        const sc = limCol(f, P, calm), pc = pctCol(used, f, P, sc);
        return [[padW(label, 8), hot(f) ? sc : P.label, -1, 1], [' ', P.label], [padStartW(Math.round(used) + '%', 4), pc, -1, 1]];
      };
      const edgeGauge = (n, used, f, acc) => {
        const u = Math.round(clamp(used, 0, 100) / 100 * n);
        const pred = f.kind === 'ok' || f.kind === 'tight' ? f.at : f.kind === 'out' ? 100 : used;
        const q = Math.max(u, Math.round(clamp(pred, 0, 100) / 100 * n));
        const gh = f.kind === 'out' ? ['═', P.red] : f.kind === 'tight' ? ['╌', mix(P.orange, P.bg, 0.2)] : ['╌', mix(acc, P.bg, 0.4)];
        return [['━'.repeat(u), warnBy(used, acc, P)], [gh[0].repeat(q - u), gh[1]], ['─'.repeat(n - q), P.empty]].filter(x => x[0]);
      };
      // edge row width = 30 + n + fw: corner(3) head(13) space gauge(n) reset(8) gap(2) forecast(fw) then dashes + corner
      const edgeRow = (l, L, R, n, fs, slack) => {
        const [, used, reset, f, acc] = l, sc = limCol(f, P, calm);
        return [[L, sc], ...head(l), [' ', P.label], ...edgeGauge(n, used, f, acc), ['  ' + padW('↻' + fmtReset(reset), 6), P.gray], ['  ', P.label], ...fs,
          [' ' + rep('─', slack + 1) + R, sc]];
      };
      const ctxHead = [[padW('컨텍스트', 8), X.justNow ? P.green : P.label, -1, 1], [' ', P.label], [padStartW(X.pc + '%', 4), warnBy(X.pc, P.bright, P), -1, 1]];
      const wc = ctxCol(X, P, calm);
      const tiers = [['full', 'full', 'full', true], ['full', 'lite', 'full', true], ['full', 'lite', 'mid', true], ['full', 'mid', 'mid', true],
        ['full', 'mid', 'mid', false], ['mid', 'mid', 'short', false], ['short', 'short', 'short', false]];
      let ch = null;
      for (const [m1, m2, cm, tail] of tiers) {
        const f1 = ft(lim[0][3], P, run, m1, s), f2 = ft(lim[1][3], P, run, m2, s), comp = cmpt(X, P, cm), tl = tail ? ctxTail(X) : '';
        const fw = Math.max(segW(f1), segW(f2));
        const n = Math.min(36, W - 30 - fw, W - (22 + strW(tl) + segW(comp)));
        ch = { f1, f2, comp, tl, fw, n };
        if (n >= 14) break;
      }
      ch.n = Math.max(4, ch.n);
      const bodySegs = [['│', wc], ['  ', P.label], ...ctxHead, [' ', P.label], cgauge(ch.n, X, P), ...(ch.tl ? [[ch.tl, P.gray]] : []), ['   ', P.label], ...ch.comp];
      const body = [...bodySegs, [rep(' ', W - segW(bodySegs) - 1), P.label], ['│', wc]];
      const slack = (fs) => W - (30 + ch.n + segW(fs));
      return [identity(s, P, X, avail), edgeRow(lim[0], '╭─ ', '╮', ch.n, ch.f1, slack(ch.f1)), body, edgeRow(lim[1], '╰─ ', '╯', ch.n, ch.f2, slack(ch.f2))];
    }
  });
})();

/* ===== v7/designs-hybrid.js ===== */
// Hybrid designs h1-h6: the time axis of A (Timeline) and the frame of B (Frames) made into one thing.
// Concatenated after engine.js. Everything is wrapped in an IIFE so helper names cannot collide with other design files.
(function () {
  /* ---------- helpers local to this file ---------- */
  const dash = (n, ch = '─') => ch.repeat(Math.max(0, n));
  const calmEdge = P => mix(P.gray, P.bg, 0.35);                       // quiet border colour (same idea as B)
  const sevOf = f => f.kind === 'out' ? 2 : f.kind === 'tight' ? 1 : 0;
  const edgeCol = (f, P) => f.kind === 'out' ? P.red : f.kind === 'tight' ? P.orange : calmEdge(P);
  const quietAcc = (acc, P) => mix(acc, P.bg, 0.3);                    // calm axis tone: present but not loud
  const triC = (P, run) => on(run) ? P.red : mix(P.red, P.bg, 0.6);    // blinking ▲
  const pctSeg = (v, P) => [padStartW(Math.round(v) + '%', 4), warnBy(v, P.bright, P), -1, 1];
  const resetSeg = (reset, P) => [' ↻' + padW(fmtReset(reset), 6), P.gray];   // fmtReset is at most 6 wide (23h59m)
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const keep = segs => segs.filter(sg => sg.gauge || sg[0] !== '');
  const withBg = (segs, bg) => bg < 0 ? segs : segs.map(sg => sg.gauge ? sg : [sg[0], sg[1], sg[2] >= 0 ? sg[2] : bg, sg[3]]);
  // forecast phrase with one extra tier ('mid2' = both numbers, short spans) between full and mid
  const fT = (f, P, run, m, s) => (m === 'mid2' && f.kind === 'out')
    ? [['▲ ', triC(P, run), -1, 1], [fmtSpanShort(f.eta) + ' 뒤 바닥', P.red, -1, 1], [' · ' + fmtSpanShort(f.blocked) + ' 막힘', P.red]]
    : fText(f, P, run, m === 'mid2' ? 'mid' : m, s);
  const footerFor = (f, P, run, s, w) => ['full', 'mid2', 'mid', 'short'].map(m => fT(f, P, run, m, s)).find(fs => segW(fs) <= w - 6) || [];
  const compactExtra = (X, P) => [SEP(P), ['ctx ', P.label], [X.pc + '%', warnBy(X.pc, P.bright, P), -1, 1], [' · ', P.gray], ...compactText(X, P, 'mid')];

  // Forward axis: ● now, W cells, ┤ reset. Total width W + 2. out: ▲ where usage hits 100%, red dashes after it are blocked time.
  // mark = cell index (counted from ●) of the ▲ (out) or of ┤ (everything else).
  function axisF(f, reset, acc, W, P, run, o = {}) {
    const ln = o.ln || '━', blk = o.blk || '┅';
    const base = f.kind === 'tight' ? P.orange : o.quiet ? quietAcc(acc, P) : acc;
    const segs = [['●', P.bright]];
    let mark = W + 1;
    if (f.kind === 'out') {
      const e = clamp(Math.round((reset > 0 ? f.eta / reset : 1) * W), 1, W - 1);
      segs.push([ln.repeat(e - 1), acc], ['▲', triC(P, run), -1, 1], [blk.repeat(W - e), P.red]);
      mark = e;
    } else if (f.kind === 'measuring') segs.push(['┄'.repeat(W), P.gray]);
    else if (f.kind === 'idle') segs.push([ln.repeat(W), P.gray]);
    else segs.push([ln.repeat(W), base]);
    segs.push(['┤', P.gray]);
    return { segs: keep(segs), mark };
  }

  // Whole-window axis: ├ window start, past cells (◆ = a compact), ● now, forecast to ┤ reset. Total width L.
  function axisWin(f, reset, win, acc, L, P, run, comps, justNow) {
    const cells = L - 3, past = Math.max(1, win - reset);
    const pc = clamp(Math.round(past / win * cells), 1, Math.max(1, cells - 6)), fc = cells - pc;
    const mk = Array(pc).fill(0);
    comps.forEach((c, i) => { if (c.ago <= past) mk[clamp(Math.floor((past - c.ago) / past * pc), 0, pc - 1)] = (justNow && i === comps.length - 1) ? 2 : 1; });
    const dim = mix(P.empty, P.gray, 0.5), segs = [['├', P.gray]];
    let acc2 = '';
    mk.forEach(v => { if (!v) acc2 += '─'; else { if (acc2) segs.push([acc2, dim]); acc2 = ''; segs.push(['◆', v === 2 ? P.green : P.teal, -1, 1]); } });
    if (acc2) segs.push([acc2, dim]);
    segs.push(...axisF(f, reset, acc, fc, P, run, { quiet: true }).segs);
    return keep(segs);
  }

  // Cell canvas, for text that has to sit at an exact column (callouts under a marker).
  const cvNew = w => ({ w, c: Array.from({ length: w }, () => null) });
  function cvPut(cv, x, segs) {
    for (const sg of segs) for (const ch of sg[0]) {
      const wd = strW(ch);
      if (x >= 0 && x + wd <= cv.w) { cv.c[x] = [ch, sg[1], sg[2], sg[3]]; if (wd === 2) cv.c[x + 1] = ['', sg[1], sg[2], sg[3]]; }
      x += wd;
    }
  }
  function cvSegs(cv, P) {
    const out = []; let cur = null;
    for (const cell of cv.c) {
      const e = cell || [' ', P.label, -1, 0], bg = e[2] === undefined ? -1 : e[2], b = e[3] || 0, key = e[1] + '|' + bg + '|' + b;
      if (cur && cur.key === key) cur.seg[0] += e[0]; else { cur = { key, seg: [e[0], e[1], bg, b] }; out.push(cur.seg); }
    }
    return out;
  }

  // Frame pieces. L/R are the corner characters; segs sit after "L─ ".
  function edgeLine(w, L, R, col, segs, h = '─') {
    const sw = segW(segs);
    if (!sw) return [[L + dash(w - 2, h) + R, col]];
    return [[L + h + ' ', col], ...segs, [' ' + dash(w - 5 - sw, h) + R, col]];
  }
  function bodyLine(w, v, col, segs) {
    const cw = segW(segs);
    return [[v + ' ', col], ...segs, [' '.repeat(Math.max(0, w - 4 - cw)) + ' ' + v, col]];
  }
  const joinCols = (cols, sep) => [0, 1, 2].map(r => cols.reduce((acc, c, i) => i ? [...acc, sep, ...c[r]] : [...c[r]], []));

  /* =====================================================================
     h1 Sandwich: the top border is the 5시간 axis, the bottom border is the 주간 axis.
     ===================================================================== */
  DESIGNS.push({
    id: 'h1', family: 'hybrid', name: 'Sandwich', ko: '샌드위치',
    lede: '위쪽 테두리가 5시간, 아래쪽 테두리가 주간의 사용량 막대입니다. 막대 길이가 %이고 ●가 지금, ┤가 100%입니다. 빠듯하면 주황, 바닥날 예정이면 빨간 막대가 되고, 예보는 오른쪽에 글자로 적습니다. 가운데 줄은 컨텍스트와 compact 기록입니다.',
    build(s, P, run, avail) {
      const X = facts(s), w = avail, [a, b] = LIMITS(s, X, P);
      const sev = Math.max(sevOf(X.f5), sevOf(X.f7));
      const sideCol = X.justNow ? P.green : sev === 2 ? P.red : sev === 1 ? P.orange : calmEdge(P);
      const ftx = (f, m) => fText(f, P, run, m, s);
      let m = 'short', W = 8;
      for (const mm of ['full', 'mid', 'short']) {
        const fixed = 14 + 2 + 8 + 2 + Math.max(segW(ftx(a[3], mm)), segW(ftx(b[3], mm))) + 3;
        m = mm; W = Math.min(60, w - fixed);
        if (W >= 14) break;
      }
      W = Math.max(6, W);
      const edge = (L, R, lim) => {
        const [label, used, reset, f, acc] = lim, ec = edgeCol(f, P);
        const ax = { segs: usageAxis(used, f, acc, W, P, run, { quiet: true }) };
        const segs = [[L + '─ ', ec], [padW(label, 5), P.label, -1, 1], [' ', P.label], pctSeg(used, P), [' ', P.label], ...ax.segs, resetSeg(reset, P), ['  ', P.label], ...ftx(f, m)];
        const r = w - segW(segs);
        return [...segs, [(r >= 3 ? ' ' + dash(r - 2) : dash(r - 1)) + R, ec]];
      };
      const cb = (G, rem, cm) => [['컨텍스트 ', P.label, -1, 1], [X.pc + '%', warnBy(X.pc, P.bright, P), -1, 1], [' ', P.label],
        { gauge: [G, X.pc, X.pc, warnBy(X.pc, P.teal, P), P.empty, P.empty] }, ...(rem ? [['  ' + fmtK(X.left) + ' 남음', P.gray]] : []), ['   ', P.label], ...compactText(X, P, cm)];
      const body = pick(w - 4, [cb(10, true, 'full'), cb(8, true, 'mid'), cb(8, false, 'mid'), cb(6, false, 'short')]);
      return [identity(s, P, X, avail), edge('╭', '╮', a), bodyLine(w, '│', sideCol, body), edge('╰', '╯', b)];
    }
  });

  /* =====================================================================
     h2 Callout: two axes side by side; a small frame hangs under the marker like a tooltip.
     ===================================================================== */
  DESIGNS.push({
    id: 'h2', family: 'hybrid', name: 'Callout', ko: '말풍선',
    lede: '5시간과 주간 시간 축이 한 줄에 나란히 있고, 바닥나는 지점(▲) 바로 아래에 작은 말풍선이 매달려 "51분 뒤 바닥 · 49분 막힘"을 말합니다. 여유일 때는 리셋 끝(┤) 아래에 조용한 말풍선이 붙습니다.',
    build(s, P, run, avail) {
      const X = facts(s), [a, b] = LIMITS(s, X, P), gap = 5;
      const hw = Math.floor((avail - gap) / 2), hw2 = avail - gap - hw;
      const half = (lim, hwid) => {
        const [label, used, reset, f, acc] = lim, W = hwid - 21;
        const ax = axisF(f, reset, acc, W, P, run, { quiet: true, blk: '┄' });
        const segs = [[padW(label, 5), P.label, -1, 1], [' ', P.label], pctSeg(used, P), [' ', P.label], ...ax.segs, resetSeg(reset, P)];
        return { segs, anchor: 11 + (f.kind === 'measuring' ? 0 : ax.mark) };
      };
      const A = half(a, hw), B = half(b, hw2);
      const axes = [...A.segs, SEP(P), ...B.segs];
      const xA = A.anchor, xB = hw + gap + B.anchor;

      // a tooltip "╰─ text ─╯": its ╰ sits under the marker and it opens to the right, or its ╯ sits under the marker and it opens to the left.
      // When the line is crowded the far cap is dropped first, then the wording is cut. loss = how much each version gives up.
      const tint = mix(P.red, P.bg, 0.84);
      const ct = (f, m) => f.kind === 'out' ? fT(f, P, run, m, s).slice(1) : fT(f, P, run, m, s);
      const TIERS = [['full', 1, 0], ['mid2', 1, 1], ['full', 0, 1.5], ['mid2', 0, 2.5], ['mid', 1, 4], ['mid', 0, 4.5], ['short', 1, 9], ['short', 0, 9.5]];
      const tip = (f, [m, cap], dir) => {
        const ec = edgeCol(f, P), t = ct(f, m);
        const segs = cap ? [['╰─ ', ec], ...t, [' ─╯', ec]] : dir === 'R' ? [['╰─ ', ec], ...t] : [...t, [' ─╯', ec]];
        return withBg(segs, f.kind === 'out' ? tint : -1);
      };
      const dirs = f => (f.kind === 'out' || f.kind === 'measuring') ? ['R', 'L'] : ['L', 'R'];
      const combos = [];
      for (const i of TIERS.keys()) for (const j of TIERS.keys()) combos.push([i, j]);
      combos.sort((p, q) => (TIERS[p[0]][2] + TIERS[p[1]][2]) - (TIERS[q[0]][2] + TIERS[q[1]][2]) || p[0] - q[0]);
      const MINX = 6;                                   // the 예보 label sits at the start of the line
      let put = null;
      search: for (const [i, j] of combos) for (const da of dirs(a[3])) for (const db of dirs(b[3])) {
        if ((!TIERS[i][1] && da === 'L') || (!TIERS[j][1] && db === 'L')) continue;      // an open tooltip needs its ╰─ stem in front
        const ta = tip(a[3], TIERS[i], da), tb = tip(b[3], TIERS[j], db), wa = segW(ta), wb = segW(tb);
        const xa = da === 'R' ? xA : xA - wa + 1, xb = db === 'R' ? xB : xB - wb + 1;
        if (xa < MINX || xb < MINX || xa + wa > avail || xb + wb > avail) continue;
        if (xa < xb ? xa + wa + 1 > xb : xb + wb + 1 > xa) continue;
        put = [[ta, xa], [tb, xb]]; break search;
      }
      if (!put) { const ta = tip(a[3], TIERS[6], 'R'), tb = tip(b[3], TIERS[6], 'L'); put = [[ta, clamp(xA, MINX, avail - segW(ta))], [tb, clamp(xB - segW(tb) + 1, MINX, avail - segW(tb))]]; }
      const cv = cvNew(avail), anyOut = X.f5.kind === 'out' || X.f7.kind === 'out';
      cvPut(cv, 0, [['예보', anyOut ? P.red : P.label, -1, 1]]);
      for (const [sg, x] of put) cvPut(cv, x, sg);
      const callouts = cvSegs(cv, P);

      const cr = (G, cm) => [['컨텍스트 ', P.label, -1, 1], [X.pc + '%', warnBy(X.pc, P.bright, P), -1, 1], [' ', P.label],
        { gauge: [G, X.pc, X.pc, warnBy(X.pc, P.teal, P), P.empty, P.empty] }, ['  ' + fmtK(X.left) + ' 남음', P.gray], SEP(P), ...compactText(X, P, cm)];
      const ctxRow = pick(avail, [cr(10, 'full'), cr(8, 'mid'), cr(6, 'mid'), cr(6, 'short')]);
      return [identity(s, P, X, avail), axes, callouts, ctxRow];
    }
  });

  /* =====================================================================
     h3 Window cards: B's three cards, but the top border of the 5시간 card is the whole 5-hour window.
     ===================================================================== */
  DESIGNS.push({
    id: 'h3', family: 'hybrid', name: 'Window Cards', ko: '창 카드',
    lede: '5시간 카드의 위쪽 테두리가 5시간 창 전체입니다. ◆는 이 창에서 compact가 있었던 때, ●는 지금, ▲는 바닥나는 지점이고, 예보 문장은 카드 아래 테두리에 적힙니다.',
    build(s, P, run, avail) {
      const X = facts(s), calm = calmEdge(P);
      const limitCard = (lim, w, windowed) => {
        const [label, used, reset, f, acc] = lim, ec = edgeCol(f, P), L = w - 10;
        const ax = windowed ? axisWin(f, reset, 18000, acc, L, P, run, s.compacts, X.justNow) : axisF(f, reset, acc, L - 2, P, run, { quiet: true }).segs;
        const top = [['╭─ ', ec], [padW(label, 5), P.label, -1, 1], [' ', ec], ...ax, ['╮', ec]];
        const bd = g => [[Math.round(used) + '%', warnBy(used, P.bright, P), -1, 1], ['  ', P.label], gauge(g, used, f, acc, P), ['  ↻' + fmtReset(reset), P.gray]];
        const mid = bodyLine(w, '│', ec, pick(w - 4, [bd(10), bd(8), bd(6)]));
        return [top, mid, edgeLine(w, '╰', '╯', ec, footerFor(f, P, run, s, w))];
      };
      const ctxCard = w => {
        const ec = X.justNow ? P.green : calm;
        const cb = (g, tail) => [[X.pc + '%', warnBy(X.pc, P.bright, P), -1, 1], ['  ', P.label], { gauge: [g, X.pc, X.pc, warnBy(X.pc, P.teal, P), P.empty, P.empty] }, ...(tail ? [['  ' + fmtK(X.left) + ' 남음', P.gray]] : [])];
        const foot = [compactText(X, P, 'full'), compactText(X, P, 'mid'), compactText(X, P, 'short')].find(fs => segW(fs) <= w - 6) || [];
        return [edgeLine(w, '╭', '╮', ec, [['컨텍스트', P.label, -1, 1]]), bodyLine(w, '│', ec, pick(w - 4, [cb(10, true), cb(8, true), cb(8, false), cb(6, false)])), edgeLine(w, '╰', '╯', ec, foot)];
      };
      const [a, b] = LIMITS(s, X, P), sp = [' ', P.label];
      if (avail >= 112) return [identity(s, P, X, avail), ...joinCols([limitCard(a, 40, true), limitCard(b, 40, false), ctxCard(avail - 82)], sp)];
      if (avail >= 94) return [identity(s, P, X, avail), ...joinCols([limitCard(a, 32, true), limitCard(b, 32, false), ctxCard(avail - 66)], sp)];
      const half = Math.floor((avail - 1) / 2);
      return [identity(s, P, X, avail, compactExtra(X, P)), ...joinCols([limitCard(a, half, true), limitCard(b, avail - 1 - half, false)], sp)];
    }
  });

  /* =====================================================================
     h4 Now line: one frame, split by a vertical "now" line. Left of it is what has happened; right of it is what is ahead.
     The frame itself escalates with the state: light and grey, then heavy and orange, then double and red.
     ===================================================================== */
  const FR = [
    { tl: '╭', tr: '╮', bl: '╰', br: '╯', h: '─', v: '│', sp: '┝', jb: '┴' },
    { tl: '┏', tr: '┓', bl: '┗', br: '┛', h: '━', v: '┃', sp: '┣', jb: '┻' },
    { tl: '╔', tr: '╗', bl: '╚', br: '╝', h: '═', v: '║', sp: '╟', jb: '╩' }
  ];
  DESIGNS.push({
    id: 'h4', family: 'hybrid', name: 'Now Line', ko: '지금선',
    lede: '틀 가운데 세로선이 "지금"입니다. 왼쪽은 지금까지(쓴 양, compact 기록), 오른쪽은 앞으로(시간 축, 예보, 컨텍스트 남은 양)이고, 상태가 나빠지면 틀이 가는 선에서 굵은 선, 이중선으로 바뀌며 위쪽 테두리에 판정표가 붙습니다.',
    build(s, P, run, avail) {
      const X = facts(s), w = avail, [a, b] = LIMITS(s, X, P);
      const sev = Math.max(sevOf(X.f5), sevOf(X.f7)), F = FR[sev];
      const fc = sev === 2 ? P.red : sev === 1 ? P.orange : calmEdge(P);
      const spCol = sev === 2 ? P.red : sev === 1 ? P.orange : P.gray;
      const ftx = (f, m) => fT(f, P, run, m, s);

      // verdict in the top border
      const outs = [a, b].filter(l => l[3].kind === 'out').sort((p, q) => p[3].eta - q[3].eta);
      const tights = [a, b].filter(l => l[3].kind === 'tight').sort((p, q) => q[3].at - p[3].at);
      const meas = [a, b].some(l => l[3].kind === 'measuring');
      let pills;
      if (outs.length) { const [lb, , , f] = outs[0], tx = (t, bold) => [t, P.bg, P.red, bold ? 1 : 0];
        pills = [[tx(' ▲ ' + lb + ' ' + fmtSpan(f.eta) + ' 뒤 바닥 · ' + fmtSpan(f.blocked) + ' 막힘 ', 1)], [tx(' ▲ ' + lb + ' ' + fmtSpan(f.eta) + ' 뒤 바닥 ', 1)], [tx(' ▲ ' + fmtSpanShort(f.eta) + ' ', 1)]]; }
      else if (tights.length) { const [lb, , , f] = tights[0];
        pills = [[['빠듯 · ' + lb + ' 리셋 때 ' + Math.round(f.at) + '%', P.orange, -1, 1]], [['빠듯', P.orange, -1, 1]]]; }
      else if (meas) pills = [[['예보 측정 중', P.gray]], [['측정 중', P.gray]]];
      else pills = [[['✓ 여유', mix(P.green, P.bg, 0.3)]]];
      let pill = pills[pills.length - 1], id = identity(s, P, X, Math.max(19, w - segW(pill) - 9));
      for (const p of pills) { const iw = w - segW(p) - 9, cand = identity(s, P, X, iw); if (segW(cand) <= iw) { pill = p; id = cand; break; } }
      const top = [[F.tl + F.h + ' ', fc], ...id, [' ' + dash(w - segW(id) - segW(pill) - 8, F.h) + ' ', fc], ...pill, [' ' + F.h + F.tr, fc]];

      // the "now" line stays in the same column in every state; the compact record is cut to fit the left side, the forecast wording to fit the right
      const G = avail >= 112 ? 18 : 15, xdiv = 14 + G;
      const cmode = ['full', 'mid', 'short'].find(m => segW(compactText(X, P, m)) <= xdiv - 4) || 'short';
      let fmode = 'short', W = 6;
      for (const fm of ['full', 'mid2', 'mid', 'short']) {
        const fw = Math.max(segW(ftx(a[3], fm)), segW(ftx(b[3], fm)));
        fmode = fm; W = w - 28 - G - fw;
        if (W >= 18) break;
      }
      W = Math.max(6, W);
      const row = lim => {
        const [label, used, reset, f, acc] = lim;
        const ax = axisF(f, reset, acc, W, P, run, { quiet: true, blk: '┅' });
        ax.segs[0] = [F.sp, spCol, -1, 1];
        const segs = [[F.v + ' ', fc], [padW(label, 5), P.label, -1, 1], [' ', P.label], pctSeg(used, P), [' ', P.label],
          { gauge: [G, used, used, warnBy(used, acc, P), P.empty, P.empty] }, [' ', P.label], ...ax.segs, resetSeg(reset, P), ['  ', P.label], ...ftx(f, fmode)];
        return [...segs, [' '.repeat(Math.max(0, w - segW(segs) - 1)) + F.v, fc]];
      };
      const cmp = compactText(X, P, cmode);
      const cx = G2 => [['컨텍스트 ', P.label, -1, 1], [X.pc + '%', warnBy(X.pc, P.bright, P), -1, 1], [' ', P.label], { gauge: [G2, X.pc, X.pc, warnBy(X.pc, P.teal, P), P.empty, P.empty] }, ['  ' + fmtK(X.left) + ' 남음', P.gray]];
      const rightRoom = w - xdiv - 1 - 2 - 2;
      const ctxS = pick(rightRoom, [cx(10), cx(6), [['컨텍스트 ', P.label, -1, 1], [X.pc + '%', warnBy(X.pc, P.bright, P), -1, 1], ['  ' + fmtK(X.left) + ' 남음', P.gray]]]);
      const leftFill = xdiv - 4 - segW(cmp);
      const rest = w - (xdiv + 1) - 2 - segW(ctxS) - 2;
      const bottom = [[F.bl + F.h + ' ', fc], ...cmp, [' ' + dash(leftFill, F.h), fc], [F.jb, spCol, -1, 1], [F.h + ' ', fc], ...ctxS, [' ' + dash(rest, F.h) + F.br, fc]];
      return [top, row(a), row(b), bottom];
    }
  });

  /* =====================================================================
     h5 Hero card: the limit that will block first gets the framed axis; everything else is a quiet list beside it.
     ===================================================================== */
  DESIGNS.push({
    id: 'h5', family: 'hybrid', name: 'Hero Card', ko: '대표 카드',
    lede: '가장 먼저 막힐 한도 하나만 카드와 긴 사용량 막대(길이 = %, ●가 지금)를 받고, 나머지 한도·컨텍스트·compact 기록은 오른쪽에 조용한 목록으로 놓입니다. 먼저 막힐 한도가 바뀌면 카드의 주인도 바뀝니다.',
    build(s, P, run, avail) {
      const X = facts(s), lims = LIMITS(s, X, P);
      const rank = l => { const f = l[3]; return f.kind === 'out' ? f.eta : f.kind === 'tight' ? 1e7 - f.at * 1e4 : (f.kind === 'ok' || f.kind === 'idle') ? 2e7 - (f.at || l[1]) * 1e4 : 3e7; };
      const hi = rank(lims[0]) <= rank(lims[1]) ? 0 : 1, hero = lims[hi], other = lims[1 - hi];
      const [label, used, reset, f, acc] = hero, ec = edgeCol(f, P);
      const HW = avail >= 112 ? 64 : avail >= 94 ? 56 : 42, SW = avail - HW - 2;
      const tag = f.kind === 'out' ? [[' · ', P.gray], ['먼저 막힘', P.red, -1, 1]] : f.kind === 'tight' ? [[' · ', P.gray], ['가장 빠듯', P.orange, -1, 1]] : [];
      const top = edgeLine(HW, '╭', '╮', ec, [[label, P.label, -1, 1], ...tag]);
      const ax = { segs: usageAxis(used, f, acc, HW - 19, P, run, { quiet: true }) };
      const mid = bodyLine(HW, '│', ec, [pctSeg(used, P), [' ', P.label], ...ax.segs, resetSeg(reset, P)]);
      const bot = edgeLine(HW, '╰', '╯', ec, footerFor(f, P, run, s, HW));

      const [ol, ou, orr, of_, oacc] = other;
      const sideLimit = (W, m) => {
        const segs = [[padW(ol, 5), P.label, -1, 1], [' ', P.label], pctSeg(ou, P), [' ', P.label]];
        if (W) segs.push(...usageAxis(ou, of_, oacc, W, P, run, { quiet: true }), [' ', P.label]);
        return [...segs, ...fT(of_, P, run, m, s)];
      };
      const r1 = pick(SW, [sideLimit(10, 'mid2'), sideLimit(6, 'mid2'), sideLimit(0, 'mid2'), sideLimit(10, 'mid'), sideLimit(6, 'mid'), sideLimit(0, 'mid'), sideLimit(0, 'short')]);
      const cx = (g, tail) => [['컨텍스트 ', P.label, -1, 1], [X.pc + '%', warnBy(X.pc, P.bright, P), -1, 1], ...(g ? [[' ', P.label], { gauge: [g, X.pc, X.pc, warnBy(X.pc, P.teal, P), P.empty, P.empty] }] : []), ...(tail ? [['  ' + fmtK(X.left) + ' 남음', P.gray]] : [])];
      const r2 = pick(SW, [cx(10, true), cx(6, true), cx(0, true), cx(0, false)]);
      const r3 = pick(SW, [compactText(X, P, 'full'), compactText(X, P, 'mid'), compactText(X, P, 'short')]);
      const gp = ['  ', P.label];
      return [identity(s, P, X, avail), [...top, gp, ...r1], [...mid, gp, ...r2], [...bot, gp, ...r3]];
    }
  });

  /* =====================================================================
     h6 Morph: quiet = A's rows. The moment a limit runs out, the same information becomes red tinted cards.
     ===================================================================== */
  DESIGNS.push({
    id: 'h6', family: 'hybrid', name: 'Morph', ko: '변신',
    lede: '평소에는 A처럼 조용한 시간 축 세 줄이고, 한도가 바닥날 예정이 되는 순간 같은 정보가 붉은 배경의 카드로 바뀝니다. 높이는 그대로이고, 컨텍스트 줄의 ◆는 지난 compact가 시작된 크기입니다.',
    build(s, P, run, avail) {
      const X = facts(s), [a, b] = LIMITS(s, X, P);
      const alarm = X.f5.kind === 'out' || X.f7.kind === 'out';
      const ftx = (f, m) => fText(f, P, run, m, s);

      if (!alarm) {
        const LW = 9;
        const row = (lim, W, fm) => { const [label, used, reset, f, acc] = lim;
          return [[padW(label, LW), P.label, -1, 1], pctSeg(used, P), ['  ', P.label], ...axisF(f, reset, acc, W, P, run, { quiet: true, blk: '┄' }).segs,
            [' 리셋 ' + fmtReset(reset), P.gray], ['   ', P.label], ...ftx(f, fm)]; };
        const rows = lim => pick(avail, [46, 40, 32, 24, 18].map((W, i) => row(lim, W, i === 4 ? 'short' : i === 0 ? 'full' : 'mid')));
        const crow = (W, cm, tail) => {
          const u = clamp(Math.round(X.pc / 100 * W), 0, W), t = X.last && u < W ? clamp(Math.round(X.last.pre / s.win * W), u, W - 1) : -1;
          const segs = [['●', P.bright], ['━'.repeat(u), warnBy(X.pc, P.teal, P)]];
          if (t >= 0) segs.push(['┄'.repeat(t - u), P.empty], ['◆', P.teal, -1, 1], ['┄'.repeat(W - t - 1), P.empty]); else segs.push(['┄'.repeat(W - u), P.empty]);
          segs.push(['┤', P.gray]);
          const tl = tail === 2 && X.last ? [[' 남음 ' + fmtK(X.left) + '  ◆ ' + fmtK(X.last.pre), P.gray]] : tail ? [[' 남음 ' + fmtK(X.left), P.gray]] : [];
          return [[padW('컨텍스트', LW), P.label, -1, 1], pctSeg(X.pc, P), ['  ', P.label], ...keep(segs), ...tl, ['   ', P.label], ...compactText(X, P, cm)];
        };
        const cr = pick(avail, [[40, 'full', 2], [34, 'full', 2], [28, 'mid', 2], [24, 'mid', 1], [18, 'short', 1], [14, 'short', 0]].map(([W, cm, t]) => crow(W, cm, t)));
        return [identity(s, P, X, avail), rows(a), rows(b), cr];
      }

      // alarm: cards
      const tint = mix(P.red, P.bg, 0.84);
      const limitCard = (lim, w) => {
        const [label, used, reset, f, acc] = lim, isOut = f.kind === 'out', ec = edgeCol(f, P), bg = isOut ? tint : -1;
        const ax = axisF(f, reset, acc, w - 19, P, run, { quiet: true });
        return [edgeLine(w, '╭', '╮', ec, [[label, P.label, -1, 1]]), bodyLine(w, '│', ec, [pctSeg(used, P), [' ', P.label], ...ax.segs, resetSeg(reset, P)]), edgeLine(w, '╰', '╯', ec, footerFor(f, P, run, s, w))]
          .map(l => withBg(l, bg));
      };
      const ctxCard = w => {
        const ec = X.justNow ? P.green : calmEdge(P), inner = w - 4;
        const body = tail => { const W = inner - 4 - 1 - 2 - (tail ? 10 : 0);
          const u = clamp(Math.round(X.pc / 100 * W), 0, W), t = X.last && u < W ? clamp(Math.round(X.last.pre / s.win * W), u, W - 1) : -1;
          const segs = [['●', P.bright], ['━'.repeat(u), warnBy(X.pc, P.teal, P)]];
          if (t >= 0) segs.push(['┄'.repeat(t - u), P.empty], ['◆', P.teal, -1, 1], ['┄'.repeat(W - t - 1), P.empty]); else segs.push(['┄'.repeat(W - u), P.empty]);
          segs.push(['┤', P.gray]);
          return [pctSeg(X.pc, P), [' ', P.label], ...keep(segs), ...(tail ? [[' ' + fmtK(X.left) + ' 남음', P.gray]] : [])]; };
        const foot = [compactText(X, P, 'full'), compactText(X, P, 'mid'), compactText(X, P, 'short')].find(fs => segW(fs) <= w - 6) || [];
        return [edgeLine(w, '╭', '╮', ec, [['컨텍스트', P.label, -1, 1]]), bodyLine(w, '│', ec, pick(inner, [body(true), body(false)])), edgeLine(w, '╰', '╯', ec, foot)];
      };
      const sp = [' ', P.label];
      if (avail >= 112) return [identity(s, P, X, avail), ...joinCols([limitCard(a, 40), limitCard(b, 40), ctxCard(avail - 82)], sp)];
      if (avail >= 94) return [identity(s, P, X, avail), ...joinCols([limitCard(a, 32), limitCard(b, 32), ctxCard(avail - 66)], sp)];
      const half = Math.floor((avail - 1) / 2);
      return [identity(s, P, X, avail, compactExtra(X, P)), ...joinCols([limitCard(a, half), limitCard(b, avail - 1 - half)], sp)];
    }
  });
})();

/* ---------- model badge colours ---------- */
// Each design has its own neon model badge, so neighbours in the gallery differ. Not listed = lime (P.badge from vp).
const BADGES = {
  'ref-frames': '#ff6ec7', 'v6-countdown': '#22e6f5', 'v6-receipt': '#ff8a7a', 'v6-edge': '#ffe83d', t1: '#b794ff', t6: '#ffa23d', f1: '#35f2a8',
  f2: '#ff6bf2', f3: '#5cb8ff', f6: '#ff8a7a', h1: '#ffe83d', h5: '#b794ff'
};
for (const d of DESIGNS) {
  if (!BADGES[d.id]) continue;
  const draw = d.build, badge = hx(BADGES[d.id]);
  d.build = (s, P, run, avail) => draw.call(d, s, { ...P, badge }, run, avail);
}

/* ---------- cells ---------- */
class Grid {
  constructor(cols, rows) {
    this.cols = cols; this.rows = rows; const n = cols * rows;
    this.ch = new Array(n); this.fg = new Int32Array(n); this.bg = new Int32Array(n); this.b = new Uint8Array(n); this.w = new Uint8Array(n);
    this.clear();
  }
  clear() { this.ch.fill(' '); this.fg.fill(-1); this.bg.fill(-1); this.b.fill(0); this.w.fill(0); }
  put(x, y, s, fg = -1, bg = -1, bold = 0) {
    if (y < 0 || y >= this.rows) return x;
    for (const c of s) {
      const wd = isWide(c.codePointAt(0)) ? 2 : 1;
      if (x + wd > this.cols) return this.cols;
      if (x >= 0) {
        const i = y * this.cols + x;
        this.ch[i] = c; this.fg[i] = fg; this.bg[i] = bg; this.b[i] = bold ? 1 : 0; this.w[i] = wd === 2 ? 1 : 0;
        if (wd === 2) { this.ch[i + 1] = ' '; this.fg[i + 1] = fg; this.bg[i + 1] = bg; this.b[i + 1] = 0; this.w[i + 1] = 2; }
      }
      x += wd;
    }
    return x;
  }
}

const scratch = new Grid(400, 1);
function layLine(g, y, x0, avail, segs, th) {
  scratch.clear(); let x = 0;
  for (const s of segs) {
    if (s.gauge) {
      const [n, used, pred, c, ghost, empty] = s.gauge;
      const f = Math.round(Math.max(0, Math.min(100, used)) / 100 * n), p = Math.round(Math.max(0, Math.min(100, pred)) / 100 * n);
      for (let i = 0; i < n; i++) scratch.put(x + i, 0, i < Math.max(f, p) ? '▰' : '▱', i < f ? c : i < p ? ghost : empty);
      x += n;
    } else x = scratch.put(x, 0, s[0], s[1], s[2] === undefined ? -1 : s[2], s[3] ? 1 : 0);
  }
  const keep = x > avail ? avail - 1 : x;
  for (let i = 0; i < keep; i++) {
    if (i === keep - 1 && scratch.w[i] === 1) break;
    const j = y * g.cols + x0 + i;
    g.ch[j] = scratch.ch[i]; g.fg[j] = scratch.fg[i]; g.bg[j] = scratch.bg[i]; g.b[j] = scratch.b[i]; g.w[j] = scratch.w[i];
  }
  if (x > avail) g.put(x0 + keep, y, '…', mix(th.fg, th.bg, 0.5));
}

if (typeof module !== 'undefined') module.exports = { DESIGNS, THEMES, vp, BASE, SCEN, makeState, facts, forecast, layLine, Grid, isWide, strW, mix };
