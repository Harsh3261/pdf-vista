// Suggested balloons (1.13.0): the page's dimensions, part names and ratings are found, listed and ticked; what stays ticked gets its balloon, numbered
// across the drawing, its spec filled in. A head start only – balloons are still placed, moved and removed by hand. pick() is the judging part: plain data in
// (the lines of text with their places), plain data out; the rest of this file is the sheet.
//
// What gets a balloon is what inspectors balloon: dimensions, threads and ports, part names and shop notes on leader lines, and a ratings list. Reference
// dimensions ( ), numbered notes and lone whole numbers are found too but left unticked; title block, change log, signatures and tables are left out.
import { parseDim, textSpec, frame, NAMELESS } from './isirspec.js?v=1.19.0';

const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1] || 0; };
// a line as it was read → tidied: the leader line taken for a dash, Ø in its many misreadings, the brackets of a reference dimension
export function tidy(t) {
  t = String(t || '').replace(NAMELESS, ' ').replace(/[Φφ∅⌀ϕ]/g, 'Ø').replace(/\{/g, '(').replace(/\}/g, ')').replace(/[–—−]/g, '-').replace(/\s+/g, ' ').trim();
  t = t.replace(/^[-_|~.,'`^<>\\/↑→←↓…\s]+(?=[^\s\d])/, '').replace(/^[-_|~'`^<>\\/↑→←↓…\s]+(?=\.?\d)/, '').replace(/[-_|~'`^<>\\/↑→←↓…√\s]+$/, '');
  t = t.replace(/\bIbf\b/g, 'lbf').replace(/\bIbs?\b/g, (m) => m.replace('I', 'l')).replace(/\]\]$/, '])').replace(/^\$\s*(?=\d)|(?<=[\s(X×])\$\s*(?=\d)/gi, 'Ø').replace(/±\s*,(?=\d)/g, '±.').replace(/(\d)\s+±/g, '$1 ±');
  t = t.replace(/\]\s*\)?\s*[A4Δ△]?$/, (m) => /\)/.test(m) ? '])' : ']'); // (a revision flag after the value)
  if (/^[^[]*\d\][)\]]*$/.test(t)) t = t.replace(/\]+/, ''); // (its opening bracket was not read)
  t = t.replace(/^(\(?(?:\d+\s*[xX×]\s*)?)0(?=\d+\.\d)/, '$1Ø'); // (010.88: no number is written so – its Ø was taken for a nought)
  { const m = /^(\(?Ø?)(\d*\.\d{2,3})(\d+\.\d{1,2})$/.exec(t); if (m && Math.abs(+m[2] * 25.4 - m[3]) < 0.03) t = `${m[1]}${m[2]}[${m[3]}]`; } // (both units run together: the bracket was not read)
  return t;
}
// both units written: 3.50[88.90] – the one is 25.4 times the other. → 'in' | 'mm' (the unit of the first), false when the two do not agree (one was misread)
export function dual(t) {
  const m = /(?<![\d.])(\d*\.?\d+)(?:\s*±\s*[\d.]+)?(?:\s*(?:MIN|MAX))?\s*[[(]\s*(\d[\d,]*\.?\d*)/i.exec(t); if (!m) return null;
  const a = +m[1], b = +m[2].replace(',', '.'), d = (s) => 0.6 * 10 ** -((/[.,](\d+)$/.exec(s) || ['', ''])[1].length); if (!a || !b) return null;
  if (Math.abs(a * 25.4 - b) <= d(m[2]) + d(m[1]) * 25.4 + b * 0.0004) return 'in'; if (Math.abs(a / 25.4 - b) <= d(m[2]) + d(m[1]) / 25.4 + b * 0.0004) return 'mm'; return false;
}
// the title block's general tolerances: .XX ± .010 → { 2: '.010' }, ALL ANGLES ± 2° → { a: '2' }. What was read two ways is left out
export function tolBox(lines) { // where they stand, to be looked at larger: the box around them, or null
  const T = lines.filter(l => /TOLERANCE|^\W*(ALL )?ANGLE|^\W*ANGULAR\b|^FRACTION|^\W*X{1,4}[\s.…±]/i.test(l.t)); if (T.length < 2) return null; const h = med(T.map(l => l.h));
  const g = [T.find(l => /ANGLES?|ANGULAR|^\W*X/i.test(l.t)) || T[0]]; for (let k = 0; k < g.length; k++) for (const l of T) if (!g.includes(l) && Math.hypot(l.cx - g[k].cx, l.cy - g[k].cy) < h * 14) g.push(l);
  const b = [Infinity, Infinity, -Infinity, -Infinity]; for (const l of g) { const r = Math.max(l.w, l.h) / 2, c = Math.abs(Math.cos(l.a * Math.PI / 180)), s = Math.abs(Math.sin(l.a * Math.PI / 180)), x = Math.max(r * c, l.h / 2), y = Math.max(r * s, l.h / 2); b[0] = Math.min(b[0], l.cx - x); b[1] = Math.min(b[1], l.cy - y); b[2] = Math.max(b[2], l.cx + x); b[3] = Math.max(b[3], l.cy + y); } return [b[0] - h * 5, b[1] - h * 5, b[2] + h * 5, b[3] + h * 5];
}
export function generalTol(lines) {
  const g = {}, put = (k, v) => { v = v.replace(',', '.'); if (/^0\d+$/.test(v)) v = '.' + v; g[k] = g[k] == null || g[k] === v ? v : ''; };
  // the X's and their value read apart (.XX........   ± .010): put together when they stand on one row
  const left = lines.filter(l => /^[^\w.]*\.?X{1,4}[\s.…·]*$/i.test(l.t)), right = lines.filter(l => /^[\s.…·]*±\s*[.,]?\d/.test(l.t)), rows = left.map(l => { const r = (l.a || 0) * Math.PI / 180, q = right.map(m => { const dx = m.cx - l.cx, dy = m.cy - l.cy; return [m, dx * Math.cos(r) + dy * Math.sin(r), -dx * Math.sin(r) + dy * Math.cos(r)]; }).filter(([m, u, v]) => u > 0 && u < l.h * 20 && Math.abs(v) < l.h * 0.5).sort((p, q) => Math.abs(p[2]) - Math.abs(q[2]))[0]; return q ? { t: l.t.trim() + ' ' + q[0].t.replace(/^[\s.…·]+/, '') } : null; }).filter(Boolean);
  const PLACES = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4 };
  for (const l of [...lines, ...rows]) { const t = String(l.t).replace(/\s+/g, ' ').replace(/\+\s*\/\s*-/g, '±'); let m;
    // (written in words, or several on one line: 2 PLACE DECIMALS ±.01 · .XX ±.01 .XXX ±.005 ANGLES ±1°, 1.19.0)
    for (const q of t.matchAll(/\b(\d|ONE|TWO|THREE|FOUR)[\s-]*(?:DECIMAL\s*)?PL(?:ACES?|CS?)?\b[^\d±]*±\s*([.,]?\d[\d.,]*)/gi)) put(+q[1] || PLACES[q[1].toUpperCase()], q[2]);
    { const many = [...t.matchAll(/(?:^|[\s:;,(])((?:0|X{1,3})?[.,](X{1,4}|0{1,4}))\s*[=:.… ]*±\s*([.,]?\d+(?:[.,]\d+)?)(?![\d.,]*\s*[°'′])/gi)]; if (many.length > 1 || many[0] && /0$/.test(many[0][2])) { for (const q of many) put(q[2].length, q[3]); if ((m = /ANG(?:LES?|ULAR)\b[^\d±]*±\s*(\d*\.?\d+)\s*°(?!\s*\d)/i.exec(t))) put('a', m[1]); continue; } }
    if ((m = /^[^\w.]*[.0]?\.?(X+)(?:\.(X+))?[^\dX±]*±\s*([.,]?\d[\d.,]*)/i.exec(t)) && !/^\W*X±/i.test(t)) put((m[2] || (/^\W*X$/i.test(m[1]) && !/^[^X]*\./i.test(t) ? '' : m[1])).length, m[3]);
    else if ((m = /\bANG(?:LES?|ULAR)\b[^\d±]*±?\s*(?:(\d+)\s*°\s*)?(\d+)\s*['′’]/i.exec(t))) put('a', String(+((+(m[1] || 0)) + m[2] / 60).toFixed(4)));
    else if ((m = /\bANGLES?\b[^\d±]*±?\s*(\d*\.?\d+)\s*°/i.exec(t)) || (m = /\bANGULAR\b[^\d±]*±?\s*(\d*\.?\d+)/i.exec(t))) put('a', m[1]); }
  for (const k in g) if (!g[k] || k === '0' || !(+g[k] > 0)) delete g[k]; return g;
}
// title block, change log, approval box: what their lines say
const ADMIN = /\b(DWG|DRAWING|PART|CUSTOMER PART|ORDER)\s*(NO\b|N°|NUMBER|#)|\bSCALE\b|\bDRAWN\b|\bCHECKED\b|APPROV(ED|AL)\b|\bSHEET\b|\bTOLERANCES?\b|\bUNLESS OTHERWISE\b|\bPROPERTY OF\b|\bPROJECTION\b|\bORTHOGRAPHIC\b|^MATERIAL\b|\bPHONE\b|\bFAX\b|^SIGNATURE\b|^PRINT NAME\b|^CUSTOMER\b|\bREVISIONS?\b|\bCHANGE LOG\b|^CHG\b|^ECO\b|^ECN\b|^DESCRIPTION$|^DATE\b|^CONFIDENTIAL$|^SIZE$|\bTHIRD ANGLE\b|\bFIRST ANGLE\b|^(ALL )?ANGLES\b|^FRACTIONAL|^DENSITY\b|^MASS\b|^WEIGHT\b|^TITLE\b|^REV\.?$|^ZONE$|\bPRIOR CONSENT\b|\bMANUFACTURING PURPOSES\b|\bUNITS? IN\b|^INTERPRET\b|^X+\.*\s*±|^\.X+\b|\bDO NOT SCALE\b|\bBREAK ALL SHARP\b|\bBILL OF MATERIALS\b|^QTY\b|^ITEM\b|\b(INC|LTD|LLC|GMBH|CORP)\b\.?|\b[A-Z]\d[A-Z] ?\d[A-Z]\d\b/i;
const TITLE = /^(DWG|DRAWING)\b|^SCALE\b|^DRAWN\b|^CHECKED\b|APPROV|^SHEET\b|\bSHEET\s*:?\s*\d|^SIZE\b|^DATE\b|\bPHONE\b|\b(INC|LTD|LLC|GMBH|CORP)\b/i, LOG = /^DESCRIPTION$|CHANGE LOG|^REVISIONS?$|^CHG\b|^EC[ON]\b|^REV\b/i;
const VIEW = /^(SECTION|DETAIL|VIEW|SCALE)\b|^SEE\s+(SHEET|DETAIL|VIEW)/i;
const NUM = '(?:\\d+(?:[.,]\\d+)?|\\.\\d+)';
const DIM = new RegExp(`^(?:\\d+\\s*[xX×]\\s*|\\(?\\d+\\s*(?:PLACES|PLCS?)\\)?\\s*)?(?:Ra|Rz|Ø|SØ|SR|R|CR|□|M|⌴|⌵|↧)?\\s*[-+]?${NUM}\\s*°?`);
// the dimension without its other unit in [ ], and the words after it (18.40±.03[467.36±0.76] OVERALL)
function dimension(t) {
  const fr = frame(t); if (fr) return { core: t, words: '', ref: false, firm: true }; // (a tolerance frame whose symbol is a letter of the text: ⏥ 0.05)
  const ref = /^\(/.test(t) || /\)$/.test(t) && !/\(/.test(t.slice(1)), s = t.replace(/^\(\s*|\s*\)$/g, '').replace(/\s*\[[^\]]*\]?/g, ' ').replace(/\s+/g, ' ').trim();
  const m = DIM.exec(s); if (!m) return null;
  const rest = s.slice(m[0].length), tail = /(?<![A-Za-z])([A-Z][A-Z .,/&'()-]{2,}[0-9]?.*)$/.exec(rest.replace(/^\s*(MIN|MAX|REF|TYP)\b\.?/i, (w) => ' '.repeat(w.length)));
  const words = tail && !/^(MM|IN|INCH|MIN|MAX|REF|THRU|DEEP|UN[CFEJ]?|NPT|BSP|H\d)/.test(tail[1]) ? tail[1].trim() : '', core = (words ? s.slice(0, s.length - tail[0].length) : s).trim();
  const firm = /\d\.\d|(^|[^\d])\.\d|±|Ø|°|\bM\d|^\d*\s*[xX×]?\s*R\s*\d|\d\s*(MM|IN)\b|\+\s*[\d.]/i.test(core) || /\[\s*[ØR]?\s*\d/.test(t);
  if (/[A-Za-z]{4,}/.test(core.replace(/\b(THRU|DEEP|PLACES|PLCS|EQUAL|SPACED|APART|HOLES?)\b/gi, '')) && !words) return null;
  return { core, words, ref: ref || /\b(REF|BSC|BASIC)\b/i.test(s), firm };
}
// two names side by side read as one line (PORT A   PORT B) with a line of their own under each: taken apart again
function apart(lines) {
  const out = [];
  for (const l of lines) {
    const W = l.words, r = l.a * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), rel = (m) => { const dx = m.cx - l.cx, dy = m.cy - l.cy; return [dx * c + dy * s, -dx * s + dy * c]; };
    const part = (i) => { const a = W.slice(0, i), b = W.slice(i), mk = (q) => { const x0 = q[0].x0, x1 = q[q.length - 1].x1, u = (x0 + x1) / 2 - l.w / 2; return { ...l, words: q.map(w => ({ ...w, x0: w.x0 - x0, x1: w.x1 - x0 })), t: q.map(w => w.t).join(' '), w: x1 - x0, cx: l.cx + u * c, cy: l.cy + u * s }; }; return [mk(a), mk(b)]; };
    if (!W || W.length < 2) { out.push(l); continue; }
    const gap = W.map((w, i) => i ? w.x0 - W[i - 1].x1 : 0), solid = (q) => /[A-Za-z]{3}|\d\.\d/.test(q.map(w => w.t).join(' ')); let at = 0;
    const wide = gap.findIndex((g, i) => i && g > l.h * 2.2 && solid(W.slice(0, i)) && solid(W.slice(i)) && !/:$/.test(W[i - 1].t)); if (wide > 0) at = wide;
    else { const under = lines.filter(m => m !== l && Math.abs(((m.a - l.a + 540) % 360) - 180) < 8 && Math.abs(m.h - l.h) < l.h * 0.45).map(m => [m, ...rel(m)]).filter(([m, u, v]) => v > l.h * 0.55 && v < l.h * 1.8 && Math.abs(u) < l.w / 2 && m.w < l.w * 0.75 && m.w > l.h * 3).sort((p, q) => p[1] - q[1]);
      if (under.length === 2) { const [p, q] = under, e = p[1] + p[0].w / 2 + l.w / 2, f = q[1] - q[0].w / 2 + l.w / 2; if (f - e > l.h * 0.6) { let best = 0; for (let i = 1; i < W.length; i++) { const m = (W[i].x0 + W[i - 1].x1) / 2; if (m > e - l.h * 2.5 && m < f + l.h * 1.2 && gap[i] > l.h * 0.3 && gap[i] > best) { best = gap[i]; at = i; } } } } }
    at ? out.push(...apart(part(at)).map(m => m)) : out.push(l);
  }
  return out;
}
// lines: [{ t, cx, cy, w, h, a, p }] – the middle, the size along and across the text, its direction (degrees, 0 = to the right, 90 = downwards), how sure (0…1).
// words: [{ t, x0, x1 }] along the line from its start, when they are known. look(line) → { dia, open, close }: what is drawn right before and after the line (a Ø or a bracket that was not read); left out where there is no picture.
export function pick(lines, look = null) {
  const L = apart(lines.filter(l => l.t && l.w > 0)).map((l, i) => {
    const a = ((Math.round(l.a / 90) * 90) % 360 + 360) % 360, flat = a % 180 === 0, hw = (flat ? l.w : l.h) / 2, hh = (flat ? l.h : l.w) / 2;
    return { ...l, i, a, raw: l.t, t: tidy(l.t), p: l.p ?? 1, box: [l.cx - hw, l.cy - hh, l.cx + hw, l.cy + hh], lead: /^[-_—–]{1,}\s*[A-Z]|[A-Z)]\s*[-_—–]+$/.test(String(l.t).trim()) };
  }).filter(l => l.t);
  if (!L.length) return [];
  const H = med(L.map(l => l.h)), wide = (b, d) => [b[0] - d, b[1] - d, b[2] + d, b[3] + d], hit = (p, q) => p[0] < q[2] && p[2] > q[0] && p[1] < q[3] && p[3] > q[1], inBox = (l, b) => l.cx > b[0] && l.cx < b[2] && l.cy > b[1] && l.cy < b[3], join = (p, q) => [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[2], q[2]), Math.max(p[3], q[3])];
  const turns = [0, 90, 180, 270].map(a => [a, L.filter(l => l.a === a).reduce((s, l) => s + l.t.length, 0)]).sort((x, y) => y[1] - x[1]), main = turns[0][0];
  // in a line's own frame: along it and below it
  const rel = (l, m) => { const r = l.a * Math.PI / 180, c = Math.round(Math.cos(r)), s = Math.round(Math.sin(r)), dx = m.cx - l.cx, dy = m.cy - l.cy; return [dx * c + dy * s, -dx * s + dy * c]; };
  // --- the title block and its like: three or more of their words near each other, and all between them
  const view = L.filter(l => VIEW.test(l.t) && !/^SCALE/i.test(l.t)), seeds = L.filter(l => ADMIN.test(l.t) && !(/^SCALE/i.test(l.t) && view.some(v => v.a === l.a && Math.abs(rel(v, l)[0]) < v.w && Math.abs(rel(v, l)[1]) < v.h * 2.5)));
  const zones = [], soft = [], heads = []; { const near = (p, q) => hit(wide(p.box, H * 5), wide(q.box, H * 1.5)), left = new Set(seeds); while (left.size) { const g = [left.values().next().value]; left.delete(g[0]); for (let k = 0; k < g.length; k++) for (const s of left) if (near(g[k], s)) { g.push(s); left.delete(s); } const ti = g.filter(s => TITLE.test(s.t)), lo = g.filter(s => LOG.test(s.t)); if (ti.length >= 3 && !lo.length) { const b = ti.map(s => s.box).reduce(join); zones.push(wide(b, H * 0.5)); heads.push(wide(b, H * 5)); } /* (and the part's name in larger letters just above) */ if (lo.length >= 2) soft.push(wide(lo.map(s => s.box).reduce(join), H * 6)); if (g.length >= 3) for (let i = 0; i < g.length; i++) for (let j = i; j < g.length; j++) if (i === j || near(g[i], g[j])) zones.push(wide(join(g[i].box, g[j].box), H * 2.2)); } } // (from each to its neighbours, never one box around all: what stands beside an L-shaped title block is left)
  // --- tables: three rows or more with three or more short cells, one under the other
  { const rows = []; for (const l of L.filter(l => l.a === main && l.t.length < 20).sort((p, q) => rel(L[0], p)[1] - rel(L[0], q)[1])) { const r = rows.find(r => Math.abs(rel(r[0], l)[1]) < r[0].h * 0.45 && r.some(m => Math.abs(rel(m, l)[0]) < (m.w + l.w) / 2 + H * 9)); r ? r.push(l) : rows.push([l]); }
    const full = rows.filter(r => r.length >= 3), under = (p, q) => { const v = rel(p[0], q[0])[1]; return v > 0 && v < H * 3 && q.filter(c => p.some(d => Math.abs(rel(d, c)[0]) < H * 1.3)).length >= 3; };
    for (const r of full) { const g = [r]; for (;;) { const n = full.find(q => under(g[g.length - 1], q)); if (!n) break; g.push(n); } if (g.length >= 3) { let b = g.flat().map(l => l.box).reduce(join); const t = L.filter(l => l.a === main && !g.flat().includes(l) && hit(wide(b, H * 1.2), l.box) && inBox(l, wide(b, H * 1.6))); for (const x of t) b = join(b, x.box); zones.push(wide(b, H * 0.4)); } } }
  const used = new Set(L.filter(l => zones.some(z => inBox(l, z)) || seeds.includes(l) || VIEW.test(l.t) || /\b(DWG|DRAWING)\b/.test(l.t) && !/\b(SEE|PER|AS|TO|IN|ON|FROM)\b/.test(l.t) || /[A-Z]:\\|\\\w+\\/i.test(l.t) || /^\W*$/.test(l.t)).map(l => l.i));
  const free = (l) => !used.has(l.i), next = (l, d, side) => L.filter(m => m !== l && free(m) && m.a === l.a && Math.abs(m.h - l.h) < l.h * 0.45).map(m => [m, rel(l, m)]).filter(([m, [u, v]]) => v * side > l.h * 0.55 && v * side < l.h * d && Math.abs(u) < (l.w + m.w) / 2).sort((p, q) => Math.abs(p[1][1]) - Math.abs(q[1][1]))[0]?.[0];
  const out = [], add = (ls, o) => { for (const l of ls) used.add(l.i); out.push({ ...o, box: ls.map(l => l.box).reduce(join), a: ls[0].a, h: med(ls.map(l => l.h)), p: Math.min(...ls.map(l => l.p)), other: ls.find(l => l.other)?.other, n: ls.length, cx: ls[0].cx, cy: ls[0].cy }); };
  // --- a ratings list: label, colon, value (or its neighbours in the same column)
  const rate = (l) => /^[•·*]?\s*[A-Z][A-Za-z .,/&()-]{2,}:\s*\S/.test(l.t) && !/^\*?\s*NOTES?\b/i.test(l.t), list = L.filter(l => free(l) && rate(l));
  const inList = new Set(); for (const l of list) if (list.filter(m => m !== l && m.a === l.a && Math.abs(rel(l, m)[1]) < l.h * 6 && Math.abs((rel(l, m)[0] - m.w / 2) + l.w / 2) < l.h * 2).length >= 2) inList.add(l);
  for (let more = true; more;) { more = false; for (const m of L) if (free(m) && !inList.has(m) && m.t.length > 6 && /[A-Z]{3}/.test(m.t) && !/\.$/.test(m.t) && [...inList].some(l => l.a === m.a && Math.abs(Math.abs(rel(l, m)[1]) - l.h) < l.h * 0.9 && Math.abs((rel(l, m)[0] - m.w / 2) + l.w / 2) < l.h * 1.2 && Math.abs(l.h - m.h) < l.h * 0.35)) { inList.add(m); more = true; } }
  for (const l of inList) { const t = l.t.replace(/^[•·*]\s*/, ''), s = textSpec(t)?.spec; add([l], { kind: 'rating', t, spec: { ...(s || { kind: 'attr' }), desc: t.replace(/(\d),(?=\d{3}\b)/g, '$1') } }); }
  // --- dimensions, with what is stacked under them (the other limit, BORE, TYP 2)
  const see = new Map(), eyes = (l) => { if (!see.has(l)) see.set(l, look?.(l) || {}); return see.get(l); };
  const dims = new Map(); for (const l of L) if (free(l)) { const d = dimension(l.t); if (d) { const e = eyes(l); if (e.dia && !/Ø/.test(d.core)) { d.core = d.core.replace(/^((?:\d+\s*[xX×]\s*)?)(?:0(?=\d)|O|\$)?\s*/, '$1Ø'); d.firm = true; } if (e.open || e.close) d.ref = true; d.box = e.box; d.frame = e.frame; dims.set(l, d); } }
  for (const [l, d] of [...dims].sort((p, q) => rel(L[0], p[0])[1] - rel(L[0], q[0])[1] || 0)) {
    if (!free(l)) continue; const g = [l]; let { core, words, ref } = d, t = l.t, low = next(l, 1.7, 1);
    const e = low && dims.get(low), pure = (s) => new RegExp(`^(Ø|R)?\\s*${NUM}$`).test(s), val = (s) => +s.replace(/[^\d.,]/g, '').replace(',', '.');
    if (e && pure(core) && pure(e.core) && val(core) !== val(e.core) && Math.abs(val(core) - val(e.core)) < Math.max(0.3, val(core) * 0.03) && Math.abs(rel(l, low)[0]) < l.h * 2) { const [a, b] = [val(core) < val(e.core) ? core : e.core, val(core) < val(e.core) ? e.core : core].map(s => s.replace(/^(Ø|R)\s*/, '')), sign = /^(Ø|R)/.exec(core + '') || /^(Ø|R)/.exec(e.core); core = (sign?.[1] || '') + a + '/' + b; ref ||= e.ref; t += ' / ' + low.t; g.push(low); low = next(low, 1.7, 1); }
    for (let k = 0; low && k < 2; k++) { if (dims.has(low) || !/^\(?\s*[A-Z][A-Z0-9 .()/'-]{1,24}\)?$/.test(low.t) || low.w > l.w * 1.6 || Math.abs(rel(l, low)[0]) > Math.max(l.h * 1.5, Math.abs(l.w - low.w) / 2 + l.h * 0.5) || ADMIN.test(low.t) || low.lead || low.t.replace(/[()]/g, '').replace(/\b(TYP\.?( \d+)?|\d+ PLCS?)\b/g, '').trim().split(' ').length > 2) break; words = (words + ' ' + low.t).trim(); g.push(low); if (/\)$/.test(low.t)) ref = true; low = next(low, 1.7, 1); }
    const plain = core.replace(/\s*REF\b\.?/i, ''), gdt = g.length === 1 && frame(core === l.t ? core : (plain + ' ' + words).trim());
    let spec = gdt ? { kind: 'minmax', min: '', max: gdt.val.replace(/[^\d.,]/g, '').replace(',', '.') } : parseDim(plain) || parseDim(plain.replace(/\s+[A-Z].*$/, ''));
    // (a lone number in a box is a basic dimension, in a frame whose symbol is drawn a tolerance zone: neither gets the title block's tolerance, 1.19.0)
    if (spec?.general && g.length === 1) { if (d.frame && val(plain) < 3) spec = { kind: 'minmax', min: '', max: spec.nom, unit: spec.unit }; else if (d.box) ref = true; } if (spec?.kind === 'ref') ref = true;
    if (!d.firm && g.length === 1 && (!spec || !/^[^\d]*\d{2,4}\b/.test(plain))) continue;
    const desc = [plain, gdt ? '' : words.replace(/^[()\s]+|[()\s]+$/g, '')].filter(Boolean).join(' '); spec = { ...(spec || { kind: 'attr' }), desc }; if (ref) { spec = { kind: 'ref', nom: spec.nom ?? spec.max ?? spec.min ?? '', unit: spec.unit, desc }; if (!spec.nom || /\//.test(core)) spec.nom = core.replace(/^(Ø|R)\s*/, ''); }
    const two = dual(l.t); if (two && !spec.unit) spec.unit = two; 
    add(g, { doubt: two === false, kind: ref ? 'ref' : d.firm ? 'dim' : 'plain', t: desc, spec });
  }
  // --- part names, ports and shop notes: capitals on a leader line, one name of one or more lines
  const name = (l) => /[A-Z]{3}/.test(l.t) && !/^\(.*\)$/.test(l.t) && l.h > H * 0.6 && !soft.some(z => inBox(l, z)) && !(l.h > H * 1.2 && heads.some(z => inBox(l, z))) && (l.t.match(/[a-z]/g) || []).length <= l.t.length * 0.12 && l.p > 0.8;
  for (const l of [...L].sort((p, q) => rel(L[0], p)[1] - rel(L[0], q)[1])) {
    if (!free(l) || !name(l)) continue; const g = [l]; let cur = l;
    for (;;) { const m = next(cur, 1.75, 1); if (!m || dims.get(m)?.firm || g.length > 5 || m.lead || eyes(l).lead && eyes(m).lead || !/[A-Z0-9]{3}/.test(m.t)) break; const [u] = rel(l, m), near = l.h * 0.75, off = [u - m.w / 2 + l.w / 2, u, u + m.w / 2 - l.w / 2].map(Math.abs); if (Math.min(...off) > near) break; g.push(m); cur = m; }
    const t = g.map(m => m.t).join(' ').replace(/^[•·]\s*/, ''), num = /^\d{1,2}[.)]\s/.test(t), long = t.split(' ').length > 9 || /\.$/.test(t) && !/\b(DIA|REF|TYP|MIN|MAX|NO)\.$/.test(t);
    add(g, { kind: num || (long && !/^\*?\s*NOTE\b/i.test(t)) ? 'note' : 'name', t: t.replace(/^\*\s*/, ''), spec: { kind: 'attr', desc: t.replace(/^\*\s*/, '') } });
  }
  // --- in the order they are read: band by band across the page; the ratings after them, then what is not ticked at first
  const r0 = main * Math.PI / 180, c0 = Math.round(Math.cos(r0)), s0 = Math.round(Math.sin(r0)); for (const o of out) { const x = (o.box[0] + o.box[2]) / 2, y = (o.box[1] + o.box[3]) / 2; o.u = x * c0 + y * s0; o.v = -x * s0 + y * c0; }
  const A = out.filter(o => o.kind !== 'rating' && o.kind !== 'note').sort((p, q) => p.v - q.v), bands = []; for (const o of A) { const b = bands[bands.length - 1]; b && o.v - b[0].v < H * 5 ? b.push(o) : bands.push([o]); } for (const b of bands) b.sort((p, q) => p.u - q.u);
  const own = (o) => o.kind === 'dim' || o.kind === 'name', rest = (k) => bands.flat().filter(o => o.kind === k); return [...bands.flat().filter(own), ...out.filter(o => o.kind === 'rating').sort((p, q) => p.v - q.v), ...rest('ref'), ...rest('plain'), ...out.filter(o => o.kind === 'note').sort((p, q) => p.v - q.v)];
}
