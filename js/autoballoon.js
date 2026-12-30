// The sheet behind “Suggest balloons” (1.13.0). It reads the page – a typed drawing from its own text, a scanned one with the stronger reader (reader.js) –
// lets suggest.js say what would get a balloon, shows each find as a cut-out of the drawing beside what was read, ticked or not, and puts down the balloons
// that stay ticked: numbered on from the last one, beside their dimension where the drawing is empty, spec filled in. One Undo takes them all away again.
import { el, freeCanvas, isTouch, uid } from './lib.js?v=1.19.0';
import { S, checkpoint, emit, textLines, ocrLines, balloonLook, pageMeta, pageAnnots, delKey } from './state.js?v=1.19.0';
import { openSheet, closeSheet, toast } from './ui.js?v=1.19.0';
import { icon } from './icons.js?v=1.19.0';
import { V, redrawAll, scrollToPage } from './viewer.js?v=1.19.0';
import { pick, generalTol, tolBox } from './suggest.js?v=1.19.0';
import { dimAt } from './isir.js?v=1.19.0';
import { NAMELESS } from './isirspec.js?v=1.19.0';
import { known } from './ocrfuse.js?v=1.19.0';
import * as Reader from './reader.js?v=1.19.0';
import * as Ocr from './ocr.js?v=1.19.0';
import { specText, readDimension, fill, drawingUnit, applyGeneral, GEN } from './isir.js?v=1.19.0';

const KINDS = [['dim', 'Dimensions'], ['name', 'Part names & notes on leaders'], ['rating', 'Ratings list'], ['ref', 'Reference and basic'], ['plain', 'Whole numbers'], ['note', 'General notes']];
const START = { dim: true, name: true, rating: true, ref: false, plain: false, note: false }, KEY = 'pdfvista.suggest';
const kept = () => { try { return { ...START, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...START }; } }, keep = (k) => { try { localStorage.setItem(KEY, JSON.stringify(k)); } catch { } };

// the page's own lines, in user space → in the dots of its picture
// a line without the nameless letters at its start (a frame's symbol from a drawing font): its place is that of the text
function named(l) {
  if (!l.items || l.str.trim().search(NAMELESS) !== 0) return l; NAMELESS.lastIndex = 0; const I = l.items.filter(i => i.str.replace(NAMELESS, '').trim()); if (!I.length) return l;
  const i = I[0], k = i.str.length - i.str.replace(/^[\s\u0000-\u001f\ue000-\uf8ff\ufffd]+/, '').length, u = i.x - l.x + k * i.w / i.str.length, r = l.angle * Math.PI / 180; if (!(u > 0)) return l;
  return { ...l, str: l.str.replace(/^[\s\u0000-\u001f\ue000-\uf8ff\ufffd]+/, ''), x: l.x + u * Math.cos(r), y: l.y + u * Math.sin(r), w: l.w - u, items: I.map((q, n) => ({ ...q, str: n ? q.str : q.str.slice(k), x: (n ? q.x : q.x + k * q.w / q.str.length) - u + u * Math.cos(r), w: n ? q.w : q.w * (1 - k / q.str.length) })) };
}
export function placed(lines, vp) {
  return lines.filter(l => l.str?.trim()).map(l0 => {
    const l = named(l0), r = l.angle * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), at = (u, v) => vp.convertToViewportPoint(l.x + u * c - v * s, l.y + u * s + v * c), a = at(0, l.size * 0.35), b = at(l.w, l.size * 0.35);
    const k = Math.hypot(b[0] - a[0], b[1] - a[1]) / Math.max(0.01, l.w), words = (l.items || []).filter(i => i.str.trim()).flatMap(i => { const per = i.w / i.str.length, out = []; let n = 0; for (const p of i.str.split(/(\s+)/)) { if (p.trim()) out.push({ t: p.trim(), x0: (i.x - l.x + n * per) * k, x1: (i.x - l.x + (n + p.length) * per) * k }); n += p.length; } return out; });
    return { t: l.str.trim(), cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, w: l.w * k, h: l.size * k, a: Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI, p: 1, words };
  });
}
// the text of a drawing that was not scanned; null where there is none to go by
const typed = async (e) => { const L = e.src && !e.hiddenText ? await textLines(e) : []; return L.filter(l => /\d/.test(l.str)).length >= 3 ? L : null; };
// a leader's bend read as an L before the name (LBUSHING): taken off where the rest is a word and the whole is not
const unbend = (t) => t.replace(/\bL(L[A-Z]{4,})\b/g, (m, w) => /^LAMA/.test(w) ? m : w).replace(/\b[LJTI1]([A-Z]{4,})\b/g, (m, w) => !known(m) && known(w) ? w : m);

// a part of the page drawn larger (the small print of the general tolerances): box in dots of the page's picture
async function larger(e, R, b) {
  if (!e.src) return null; // (a picture page is read at its full size already)
  const m = await pageMeta(e), x0 = Math.max(0, b[0]), y0 = Math.max(0, b[1]), w = Math.min(R.canvas.width, b[2]) - x0, h = Math.min(R.canvas.height, b[3]) - y0, z = Math.min(2.4, 1800 / Math.max(w, h)); if (!(w > 0 && h > 0) || z < 1.15) return null;
  const c = document.createElement('canvas'); c.width = Math.round(w * z); c.height = Math.round(h * z); const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  await m.page.render({ canvasContext: g, viewport: m.page.getViewport({ scale: R.vp.scale * z, rotation: R.vp.rotation, offsetX: -x0 * z, offsetY: -y0 * z }), annotationMode: 0 }).promise; return c;
}
// rows matched to columns, every row to one, the sum as small as can be (the assignment problem, solved exactly: Kuhn and Munkres) → the column of each row
function solve(M) {
  const n = M.length, m = M[0]?.length || 0;
  const U = new Float64Array(n + 1), V1 = new Float64Array(m + 1), p = new Int32Array(m + 1), way = new Int32Array(m + 1);
  for (let i = 1; i <= n; i++) { p[0] = i; let j0 = 0; const low = new Float64Array(m + 1).fill(Infinity), used = new Uint8Array(m + 1); do { used[j0] = 1; const i0 = p[j0]; let d = Infinity, j1 = 0; for (let j = 1; j <= m; j++) if (!used[j]) { const c = M[i0 - 1][j - 1] - U[i0] - V1[j]; if (c < low[j]) { low[j] = c; way[j] = j0; } if (low[j] < d) { d = low[j]; j1 = j; } } for (let j = 0; j <= m; j++) if (used[j]) { U[p[j]] += d; V1[j] -= d; } else low[j] -= d; j0 = j1; } while (p[j0]); do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0); }
  const got = M.map(() => -1); for (let j = 1; j <= m; j++) if (p[j]) got[p[j] - 1] = j - 1; return got;
}
// balloons another program left on the page as comments: a number in a circle → [{ n, sub, label, c: middle, d: size, ids }] in user space
async function foreign(e) {
  if (!e.src) return []; const A = (await pageAnnots(e).catch(() => [])).filter(a => a.rect && !S.delAnnots[delKey(e, a.id)]), mid = (r) => [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2], out = [];
  const T = A.filter(a => a.subtype === 'FreeText').map(a => ({ a, m: /^(\d{1,3})\s*[.-]?\s*([a-z]?)$/i.exec(String(a.contentsObj?.str || a.contents || (a.textContent || []).join('') || '').trim()) })).filter(t => t.m && +t.m[1]), rings = A.filter(o => ['Circle', 'Square', 'Polygon'].includes(o.subtype) && o.rect[2] - o.rect[0] < 80);
  // (the number's own box is often longer than the circle and lies off its middle; circles stand close: each number gets the circle that suits all of them best)
  const cost = (a, o) => { const w = Math.min(o.rect[2], a.rect[2]) - Math.max(o.rect[0], a.rect[0]), h = Math.min(o.rect[3], a.rect[3]) - Math.max(o.rect[1], a.rect[1]), c = w > 0 && h > 0 ? w * h / ((o.rect[2] - o.rect[0]) * (o.rect[3] - o.rect[1])) : 0, p = mid(a.rect), q = mid(o.rect); return c < 0.3 ? 99 : 1 - c + Math.hypot(p[0] - q[0], p[1] - q[1]) / 100; };
  const got = T.length ? solve(T.map(t => [...rings.map(o => cost(t.a, o)), ...T.map(() => 5)])) : [];
  T.forEach(({ a, m }, i) => { const ring = rings[got[i]], box = ring ? ring.rect : a.rect, d = Math.min(box[2] - box[0], box[3] - box[1]); if (d > 80 || !ring && box[2] - box[0] > d * 3) return; out.push({ n: +m[1], sub: m[2].toLowerCase(), c: mid(box), d: Math.max(8, Math.min(64, d)), ids: [a.id, ring?.id].filter(Boolean) }); });
  return out.length > 1 ? out : [];
}
// a find in user space: its middle, half its length along the text and half its height
const along = (o, vp) => { const r = o.a * Math.PI / 180, flat = o.a % 180 === 0, hw = (flat ? o.box[2] - o.box[0] : o.box[3] - o.box[1]) / 2, hh = (flat ? o.box[3] - o.box[1] : o.box[2] - o.box[0]) / 2, x = (o.box[0] + o.box[2]) / 2, y = (o.box[1] + o.box[3]) / 2, at = (u, v) => vp.convertToPdfPoint(x + u * Math.cos(r) - v * Math.sin(r), y + u * Math.sin(r) + v * Math.cos(r)), m = at(0, 0), e = at(hw, 0), k = Math.hypot(e[0] - m[0], e[1] - m[1]) / hw; return { m, ux: (e[0] - m[0]) / (hw * k), uy: (e[1] - m[1]) / (hw * k), hw: hw * k, hh: hh * k }; };
// which balloon belongs to which find: each find at most one, the sum of the distances as small as can be. In a list the rows lie close: a balloon belongs
// to the row it is level with, not to the one it touches
function match(F, P) {
  const cost = (f, p) => { const dx = f.c[0] - p.m[0], dy = f.c[1] - p.m[1], u = Math.max(0, Math.abs(dx * p.ux + dy * p.uy) - p.hw), row = p.o.kind === 'rating', v = Math.abs(-dx * p.uy + dy * p.ux); return u + (row ? v * 2.2 : Math.max(0, v - p.hh)) + (START[p.o.kind] ? 0 : f.d * 0.5); };
  const none = (f) => f.d * 2.4, got = solve(F.map(f => [...P.map(p => cost(f, p)), ...F.map(() => none(f))]));
  F.forEach((f, i) => { f.o = null; if (P[got[i]]) { f.o = P[got[i]].o; f.o.f = f; } });
}
// the lines of a page, with its picture → { lines, R, scan }
export async function linesOf(e, say, live = () => true) {
  const R = await Ocr.pageRaster(e), own = await typed(e); if (own) return { lines: placed(own, R.vp), R, scan: false };
  if (Reader.state() === 'on') {
    const L = await Reader.read(Reader.snap(R.canvas), (f) => say(f), { side: isTouch ? 1440 : 1600, upright: true, stacked: true });
    const plain = (L) => L.filter(l => l.text && l.p > 0.45).map(l => ({ t: unbend(l.text), cx: l.cx, cy: l.cy, w: l.w, h: l.h, a: l.t * 180 / Math.PI, p: l.p, other: l.other, words: l.words?.map(w => ({ t: w.t, x0: w.x0, x1: w.x1 })) }));
    if (L) { const lines = plain(L), b = Object.keys(generalTol(lines)).length < 3 && tolBox(lines); let fine = []; if (b) { const c = await larger(e, R, b).catch(() => null); if (c) { fine = plain(await Reader.read(Reader.snap(c), null, { side: 1280, upright: true }) || []); freeCanvas(c); } } return { R, scan: true, lines, fine }; }
  }
  if (!live()) throw new Error('stopped'); // (Stop, or the panel closed: not read on with the other reader)
  const r = await Ocr.readPage(e, say); await Ocr.stop(); return { R, scan: true, lines: placed(ocrLines({ ...e, ocr: { words: r.words } }), R.vp) };
}
// What is drawn right before and after a line: a Ø or a reference bracket the reader passed over, a leader line. → { dia, open, close, lead }
export function looker(canvas) {
  const g = canvas.getContext('2d', { willReadFrequently: true });
  return (l) => {
    const k = Math.min(1, 26 / l.h), h = Math.max(6, l.h * k), pad = Math.round(h * 3.2), W = Math.round(l.w * k) + 2 * pad, H = Math.round(h * 4), c = document.createElement('canvas'); c.width = W; c.height = H;
    const q = c.getContext('2d', { willReadFrequently: true }); q.fillStyle = '#fff'; q.fillRect(0, 0, W, H); q.translate(W / 2, H / 2); q.scale(k, k); q.rotate(-l.a * Math.PI / 180); const m = Math.hypot(W, H) / k / 2 + 2; q.drawImage(canvas, l.cx - m, l.cy - m, 2 * m, 2 * m, -m, -m, 2 * m, 2 * m);
    const d = q.getImageData(0, 0, W, H).data; freeCanvas(c); const Y = new Uint8Array(W * H); let lo = 255; for (let i = 0; i < Y.length; i++) { Y[i] = (d[4 * i] * 77 + d[4 * i + 1] * 150 + d[4 * i + 2] * 29) >> 8; if (Y[i] < lo) lo = Y[i]; } const cut = lo + (255 - lo) * 0.55, on = new Uint8Array(W * H); for (let i = 0; i < Y.length; i++) on[i] = Y[i] < cut ? 1 : 0;
    const seen = new Int32Array(W * H), comps = []; let id = 0;
    for (const [x0, x1] of [[0, pad + h * 1.1], [W - pad - h * 1.1, W]]) for (let y = 0; y < H; y++) for (let x = Math.max(0, x0 | 0); x < Math.min(W, x1); x++) { const i0 = y * W + x; if (!on[i0] || seen[i0]) continue; const st = [i0], P = []; seen[i0] = ++id; let a = x, b = x, t = y, u = y; while (st.length) { const i = st.pop(); P.push(i); const px = i % W, py = (i / W) | 0; if (px < a) a = px; if (px > b) b = px; if (py < t) t = py; if (py > u) u = py; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = px + dx, Z = py + dy; if (X < 0 || Z < 0 || X >= W || Z >= H) continue; const j = Z * W + X; if (on[j] && !seen[j]) { seen[j] = id; st.push(j); } } } comps.push({ id, P, a, b, t, u, w: b - a + 1, h: u - t + 1 }); }
    const holes = (o) => { const w = o.w + 2, hh = o.h + 2, f = new Uint8Array(w * hh); for (const i of o.P) f[((i / W | 0) - o.t + 1) * w + i % W - o.a + 1] = 1; let n = -1; for (let i = 0; i < f.length; i++) { if (f[i]) continue; n++; let z = 0; const st = [i]; f[i] = 1; while (st.length) { const j = st.pop(); z++; const x = j % w, y = j / w | 0; for (const [X, Q] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) if (X >= 0 && Q >= 0 && X < w && Q < hh && !f[Q * w + X]) { f[Q * w + X] = 1; st.push(Q * w + X); } } if (n > 0 && z < o.w * o.h * 0.06) n--; } return Math.max(0, n); };
    const mid = H / 2, bow = (o) => { let e = 0, en = 0, c0 = 0, cn = 0; for (const i of o.P) { const y = ((i / W | 0) - o.t) / o.h, x = i % W; if (y < 0.18 || y > 0.82) { e += x; en++; } else if (y > 0.38 && y < 0.62) { c0 += x; cn++; } } return en && cn ? c0 / cn - e / en : 0; };
    const out = {}; for (const o of comps) {
      if (Math.abs((o.t + o.u) / 2 - mid) > h * 0.7) continue;
      if (o.h > h * 0.6 && o.h < h * 1.9 && o.w > o.h * 0.72 && o.w < o.h * 1.35 && o.b < pad + h * 1.15 && holes(o) === 2) out.dia = true;
      if (o.h > h * 0.95 && o.h < H * 0.97 && o.w < o.h * 0.42 && o.w > 1 && !holes(o)) { const b = bow(o); if (o.b < pad + h * 0.35 && b < -o.h * 0.05) out.open = true; if (o.a > W - pad - h * 0.35 && b > o.h * 0.05) out.close = true; }
    }
    // a leader line: a short level stroke at half height beside the text, and a long way on from there
    const stub = (o) => { const E = o.a < pad + h * 1.1 && (o.a + o.b) / 2 < W / 2 ? pad : W - pad, x0 = Math.round(E === pad ? E - h * 1.5 : E - h * 0.9), x1 = Math.round(E === pad ? E + h * 0.9 : E + h * 1.5), lo = new Map(), hi = new Map(); for (const i of o.P) { const x = i % W, y = i / W | 0; if (x < x0 || x > x1) continue; lo.set(x, Math.min(lo.get(x) ?? y, y)); hi.set(x, Math.max(hi.get(x) ?? y, y)); } let n = 0, best = 0; for (let x = x0; x <= x1; x++) { if (lo.has(x) && hi.get(x) - lo.get(x) < h * 0.3 && Math.abs((hi.get(x) + lo.get(x)) / 2 - mid) < h * 0.42) best = Math.max(best, ++n); else n = 0; } return best >= h * 0.38; };
    out.lead = comps.some(o => Math.max(o.w, o.h) > h * 1.5 && stub(o));
    // a box round the text (a basic dimension), or a cell of a tolerance frame: the narrow cell of its symbol stands right before it
    { const at = (x, y) => x >= 0 && y >= 0 && x < W && y < H && on[y * W + x], row = (y, a, b) => { let n = 0; for (let x = a; x < b; x++) if (at(x, y) || at(x, y - 1) || at(x, y + 1)) n++; return n / Math.max(1, b - a) > 0.92; }, col = (x, a, b) => { let n = 0; for (let y = a; y <= b; y++) if (at(x, y) || at(x - 1, y) || at(x + 1, y)) n++; return n / (b - a + 1) > 0.92; };
      const find = (a, b, f) => { const s = a < b ? 1 : -1; for (let v = Math.round(a); s > 0 ? v <= b : v >= b; v += s) if (f(v)) return v; return -1; }, x0 = pad, x1 = W - pad, top = find(mid - h * 0.45, Math.max(0, mid - h * 1.7), y => row(y, x0, x1)), bot = top < 0 ? -1 : find(mid + h * 0.45, Math.min(H - 1, mid + h * 1.7), y => row(y, x0, x1));
      if (bot > 0) { const l = find(x0 + 1, Math.max(1, x0 - h * 2.2), x => col(x, top, bot)), r = l < 0 ? -1 : find(x1 - 1, Math.min(W - 2, x1 + h * 2.2), x => col(x, top, bot)); if (r > 0) { const s = find(l - h * 0.7, Math.max(1, l - h * 2.5), x => col(x, top, bot)); if (s > 0 && row(top, s, l) && row(bot, s, l)) out.frame = true; else out.box = true; } } }
    return out;
  };
}
// a scan's lines as the stronger reader has them, in the page's own units like a typed page's (1.19.0): kept from Suggest, or read once at the first tap.
// null when that reader is not on this device
const STRONG = new Map();
const keepStrong = (e, p) => { STRONG.set(`${e.key}|${e.rot || 0}`, p); while (STRONG.size > 4) STRONG.delete(STRONG.keys().next().value); return p; };
export async function strongLines(e) {
  const k = `${e.key}|${e.rot || 0}`; if (STRONG.has(k)) return STRONG.get(k); if (Reader.state() !== 'on') return null;
  return keepStrong(e, linesOf(e, () => { }).then(g => { Reader.stop(); return g.scan ? unplaced(g.lines, g.R.vp) : null; }).catch((err) => { STRONG.delete(k); Reader.stop(); throw err; }));
}
function unplaced(lines, vp) {
  return lines.filter(l => l.w > 0).map(l => {
    const r = l.a * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), at = (u, v) => vp.convertToPdfPoint(l.cx + u * c - v * s, l.cy + u * s + v * c), p = at(-l.w / 2, l.h * 0.35), q = at(l.w / 2, l.h * 0.35), a = Math.atan2(q[1] - p[1], q[0] - p[0]) * 180 / Math.PI, near = Math.round(a / 90) * 90, k = Math.hypot(q[0] - p[0], q[1] - p[1]) / l.w, B = [at(-l.w / 2, -l.h / 2), at(l.w / 2, -l.h / 2), at(l.w / 2, l.h / 2), at(-l.w / 2, l.h / 2)];
    return { str: l.t, x: p[0], y: p[1], w: l.w * k, size: l.h * k, angle: ((Math.abs(a - near) < 5 ? near : a) + 360) % 360, items: l.words?.length ? l.words.map(w => ({ str: w.t, x: p[0] + w.x0 * k, w: (w.x1 - w.x0) * k })) : null, rect: [Math.min(...B.map(v => v[0])), Math.min(...B.map(v => v[1])), Math.max(...B.map(v => v[0])), Math.max(...B.map(v => v[1]))] };
  });
}
// where a balloon goes: beside its text, where the drawing is empty and no other balloon or text is → its middle, in dots of the picture
export function placer(canvas, boxes, taken, r) {
  const k = Math.min(1, 900 / Math.max(canvas.width, canvas.height)), W = Math.ceil(canvas.width * k), H = Math.ceil(canvas.height * k), c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(canvas, 0, 0, W, H); const d = g.getImageData(0, 0, W, H).data; freeCanvas(c);
  const I = new Float64Array((W + 1) * (H + 1)); for (let y = 0; y < H; y++) { let s = 0; for (let x = 0; x < W; x++) { const i = 4 * (y * W + x); s += 255 - (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29 >> 8); I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + s; } }
  const ink = (x0, y0, x1, y1) => { const q = [x0, y0, x1, y1].map((v, i) => Math.max(0, Math.min(i % 2 ? H : W, Math.round(v * k)))), n = (q[2] - q[0]) * (q[3] - q[1]); return n ? (I[q[3] * (W + 1) + q[2]] - I[q[1] * (W + 1) + q[2]] - I[q[3] * (W + 1) + q[0]] + I[q[1] * (W + 1) + q[0]]) / n / 255 : 1; };
  return (o) => {
    const [x0, y0, x1, y1] = o.box, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, a = ((o.a % 360) + 360) % 360, flat = a % 180 === 0, hw = (x1 - x0) / 2, hh = (y1 - y0) / 2; let best = null;
    for (const gap of [0.25, 0.7, 1.4, 2.4]) { const g0 = r * (1 + gap), side = [], ends = flat ? [[-hw - g0, 0], [hw + g0, 0]] : [[0, -hh - g0], [0, hh + g0]]; if (a === 180 || a === 270) ends.reverse(); side.push([...ends[0], 0], [...ends[1], 0.03]);
      for (const f of [-1, 0, 1]) side.push(...(flat ? [[f * (hw - r * 0.5), -hh - g0, 0.05], [f * (hw - r * 0.5), hh + g0, 0.07]] : [[hw + g0, f * (hh - r * 0.5), 0.05], [-hw - g0, f * (hh - r * 0.5), 0.07]])); for (const s of [-1, 1]) for (const z of [-1, 1]) side.push([s * (hw + g0 * 0.75), z * (hh + g0 * 0.75), 0.06]);
      for (const [dx, dy, pref] of side) { const x = cx + dx, y = cy + dy; if (x < r * 1.1 || y < r * 1.1 || x > canvas.width - r * 1.1 || y > canvas.height - r * 1.1) continue; if (taken.some(t => Math.hypot(t[0] - x, t[1] - y) < r * 2.05)) continue; const over = boxes.some(b => b[0] < x + r * 0.9 && b[2] > x - r * 0.9 && b[1] < y + r * 0.9 && b[3] > y - r * 0.9); const cost = ink(x - r, y - r, x + r, y + r) * 6 + pref + gap * 0.16 + (over ? 1.2 : 0); if (!best || cost < best.cost) best = { cost, x, y }; }
    }
    best ||= { x: cx, y: cy }; taken.push([best.x, best.y]); return best;
  };
}

// a typed drawing's stacked tolerances (+0.025 over 0) stand on lines of their own: each dimension is read once more the way a tap on it is read, which
// knows them; what turns out to be a part of a dimension found already is dropped
function stacked(list, vp, lines) {
  const out = [], got = [];
  for (const o of list) {
    if (o.kind !== 'dim' || o.a % 90) { out.push(o); continue; }
    const c = vp.convertToPdfPoint((o.box[0] + o.box[2]) / 2, (o.box[1] + o.box[3]) / 2), d = dimAt(lines, c[0], c[1]), t = d?.text.replace(/\s+/g, ' ') || '';
    if (!d?.spec || !/ \/ |^[ØR]?[\d.]+\/[\d.]+$/.test(t) && !/[-+][^/]*\/\s*[-+0]/.test(t)) { out.push(o); continue; }
    const at = d.box.map(Math.round).join(); if (got.includes(at)) continue; got.push(at);
    const p = vp.convertToViewportPoint(d.box[0], d.box[1]), q = vp.convertToViewportPoint(d.box[2], d.box[3]), kind = d.spec.kind === 'ref' ? 'ref' : 'dim';
    out.push({ ...o, t, kind, spec: { ...d.spec, desc: d.spec.desc || t }, box: [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])] });
  }
  return out;
}

// ---------- the sheet ----------
export function openSuggest(start = V.current) {
  const st = { e: S.pages[Math.max(0, Math.min(S.pages.length - 1, start))], on: kept(), run: 0 };
  if (!st.e) return;
  const alive = (n) => st.run === n && !!document.querySelector('#sheet[data-kind="suggest"]:not([hidden])');
  openSheet('Suggest balloons', (b) => {
    const body = el('div', { class: 'sug' }); b.append(body);
    const pageNo = () => S.pages.indexOf(st.e) + 1;
    const pages = () => S.pages.length < 2 ? '' : el('div', { class: 'isir-lrow sug-page' }, el('button', { type: 'button', class: 'btn small', 'data-act': 'sug-prev', 'aria-label': 'Page before', text: '‹', disabled: pageNo() < 2 || null, onclick: () => go(-1) }), el('span', { text: `Page ${pageNo()} of ${S.pages.length}` }), el('button', { type: 'button', class: 'btn small', 'data-act': 'sug-next', 'aria-label': 'Next page', text: '›', disabled: pageNo() >= S.pages.length || null, onclick: () => go(1) }));
    const go = (d) => { const e = S.pages[S.pages.indexOf(st.e) + d]; if (!e) return; st.e = e; scrollToPage?.(S.pages.indexOf(e)); begin(); };
    const begin = async () => {
      const n = ++st.run, own = await typed(st.e).catch(() => null); if (!alive(n)) return;
      if (own || Reader.state() === 'on' || Reader.state() === 'none' || st.usual) return find(n);
      // a scanned drawing, and the stronger reader is not here yet: asked first
      body.replaceChildren(pages(), el('p', { class: 'hint', text: `This drawing is a scan. Its small figures need the stronger reader: ${Reader.SIZE} MB, downloaded once and kept on this device. The drawing itself stays here.` }),
        el('div', { class: 'save-actions pm-acts' },
          el('button', { type: 'button', class: 'btn primary big', 'data-act': 'sug-get', html: icon('save') + `<span>Get it and find (${Reader.SIZE} MB, once)</span>`, onclick: () => fetchReader() }),
          el('button', { type: 'button', class: 'btn', 'data-act': 'sug-usual', text: 'Use the usual reader (finds far less)', onclick: () => { st.usual = true; begin(); } })));
    };
    const wait = (text) => { const bar = el('div', { class: 'ocr-bar' }, el('span')), say = el('p', { class: 'hint', role: 'status', 'aria-live': 'polite', text }); body.replaceChildren(pages(), say, bar, el('div', { class: 'save-actions' }, el('button', { type: 'button', class: 'btn big wide', 'data-act': 'sug-stop', text: 'Stop', onclick: () => { st.run++; st.ab?.abort(); Reader.stop(); Ocr.stop?.(); body.replaceChildren(pages(), el('p', { class: 'hint', text: 'Stopped. Nothing was added.' }), el('button', { type: 'button', class: 'btn', 'data-act': 'sug-again', text: 'Find again', onclick: begin })); } }))); return (f, t) => { bar.firstChild.style.width = (f * 100).toFixed(1) + '%'; if (t) say.textContent = t; }; };
    const fetchReader = async () => { const n = ++st.run, show = wait('Getting the stronger reader…'); st.ab = new AbortController(); try { await Reader.turnOn((f) => show(f, `Getting the stronger reader (${Reader.SIZE} MB, only this once)… ${Math.round(f * 100)}%`), st.ab.signal); } catch (err) { if (!alive(n)) return; toast(`The stronger reader could not be fetched (${navigator.onLine === false ? 'no connection' : err.message || err}).`); begin(); return; } if (alive(n)) find(n); };
    const find = (n) => look(n).catch((err) => { if (!alive(n)) return; console.warn(err); body.replaceChildren(pages(), el('p', { class: 'hint', text: 'The page could not be read: ' + (err.message || err) }), el('button', { type: 'button', class: 'btn', 'data-act': 'sug-again', text: 'Try again', onclick: begin })); });
    const look = async (n) => {
      const show = wait('Finding the dimensions…'); let got;
      try {
        got = await linesOf(st.e, (f) => alive(n) && show(f, `Reading the drawing on this device… ${Math.round(f * 100)}%`), () => alive(n)); if (!alive(n)) return;
        st.R = got.R; st.scan = got.scan; st.tol = { ...generalTol(got.lines), ...generalTol(got.fine || []), ...S.isir?.gen }; st.list = pick(got.lines, looker(got.R.canvas)); st.theirs = await foreign(st.e); if (!alive(n)) return;
        const own = got.scan ? unplaced(got.lines, got.R.vp) : await textLines(st.e); if (!alive(n)) return; if (got.scan && Reader.state() === 'on') keepStrong(st.e, Promise.resolve(own));
        st.list = stacked(st.list, got.R.vp, own); st.unit = await drawingUnit(st.e, own);
      } finally { if (st.run === n || !document.querySelector('#sheet[data-kind="suggest"]:not([hidden])')) Reader.stop(); }
      // those that have a balloon already are left out
      const vp = st.R.vp, rect = (o) => { const [p, q] = [vp.convertToPdfPoint(o.box[0], o.box[1]), vp.convertToPdfPoint(o.box[2], o.box[3])]; return [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])]; };
      const there = st.e.objs.filter(x => x.balloon).map(x => ({ c: [(x.rect[0] + x.rect[2]) / 2, (x.rect[1] + x.rect[3]) / 2], at: x.readAt }));
      for (const o of st.list) { o.rect = rect(o); const [x0, y0, x1, y1] = o.rect; o.has = there.some(t => t.at ? t.at[0] < x1 && t.at[2] > x0 && t.at[1] < y1 && t.at[3] > y0 && Math.min(t.at[2], x1) - Math.max(t.at[0], x0) > 0.4 * Math.min(x1 - x0, t.at[2] - t.at[0]) && Math.min(t.at[3], y1) - Math.max(t.at[1], y0) > 0.4 * Math.min(y1 - y0, t.at[3] - t.at[1]) : t.c[0] > x0 - 4 && t.c[0] < x1 + 4 && t.c[1] > y0 - 4 && t.c[1] < y1 + 4); o.tick = st.on[o.kind]; o.check = o.doubt || st.scan && o.kind === 'plain' || o.other || st.scan && o.p < 0.9; }
      st.had = st.list.filter(o => o.has).length; st.list = st.list.filter(o => !o.has);
      // each of another program's balloons belongs to the find it stands nearest to
      match(st.theirs, st.list.map(o => ({ o, ...along(o, vp) }))); paint();
    };
    const crop = (o) => { const m = o.h * 0.5, flat = o.a % 180 === 0, w = (flat ? o.box[2] - o.box[0] : o.box[3] - o.box[1]) + 2 * m, h = (flat ? o.box[3] - o.box[1] : o.box[2] - o.box[0]) + 2 * m, k = Math.min(2, 230 * devicePixelRatio / w, (o.n > 1 ? 58 : 34) * devicePixelRatio / h), c = el('canvas', { class: 'sug-cut', 'aria-hidden': 'true' }); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); c.style.width = c.width / devicePixelRatio + 'px'; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.translate(c.width / 2, c.height / 2); g.scale(k, k); g.rotate(-o.a * Math.PI / 180); g.drawImage(st.R.canvas, -(o.box[0] + o.box[2]) / 2, -(o.box[1] + o.box[3]) / 2); return c; };
    const paint = () => {
      const L = st.list.filter(o => !o.f), take = st.theirs.length ? el('div', { class: 'sug-take', 'data-sug': 'theirs' }, el('p', { text: `This page has ${st.theirs.length} balloons made in another program. Take them over: numbers and places stay, and each is filled in with the dimension or name beside it, ready for the ISIR table.` }), el('button', { type: 'button', class: 'btn primary', 'data-act': 'sug-take', html: icon('check') + `<span>Take over ${st.theirs.length} balloons</span>`, onclick: () => takeOver() })) : ''; const next = Math.max(0, ...S.pages.flatMap(e => e.objs.filter(o => o.balloon && !o.free).map(o => o.n))) + 1;
      if (!L.length) { body.replaceChildren(pages(), take, el('p', { class: 'hint', 'data-sug': 'none', text: st.had ? 'Everything found on this page has a balloon already.' : 'No dimensions were found on this page.' })); return; }
      const addB = el('button', { type: 'button', class: 'btn primary big', 'data-act': 'sug-add', onclick: () => place() }), sum = el('div', { class: 'isir-sum', 'data-sug': 'sum', role: 'status' });
      const count = () => { const n = L.filter(o => o.tick).length; let k = next; for (const o of L) if (o.num) { o.num.textContent = o.tick ? k++ : '–'; o.row.classList.toggle('off', !o.tick); } addB.disabled = !n; addB.innerHTML = icon('check') + `<span>Add ${n} balloon${n === 1 ? '' : 's'}</span>`; sum.textContent = `${L.length} found${take ? ' without a balloon' : ''}, ${n} ticked${st.had ? `, ${st.had} with a balloon already` : ''}`; for (const c of chips.children) { const of = L.filter(o => o.kind === c.dataset.kind), t = of.filter(o => o.tick).length; c.setAttribute('aria-pressed', String(t > 0)); c.lastChild.textContent = `${KINDS.find(k => k[0] === c.dataset.kind)[1]} ${t}/${of.length}`; } };
      const chips = el('div', { class: 'sug-kinds', role: 'group', 'aria-label': 'What gets a balloon' }, ...KINDS.filter(([k]) => L.some(o => o.kind === k)).map(([k]) => el('button', { type: 'button', class: 'tg', 'data-kind': k, onclick: () => { const of = L.filter(o => o.kind === k), v = !of.some(o => o.tick); for (const o of of) { o.tick = v; o.box0.checked = v; } st.on[k] = v; keep(st.on); count(); } }, el('span'))));
      const list = el('div', { class: 'sug-list' }, ...L.map((o, i) => { o.num = el('span', { class: 'isir-n' }); o.box0 = el('input', { type: 'checkbox', 'data-sug-i': i, 'aria-label': `Balloon for ${o.t}` }); o.box0.checked = o.tick; o.box0.onchange = () => { o.tick = o.box0.checked; count(); }; const s = specText({ ...o.spec, unit: o.spec.unit || (o.spec.kind === 'attr' ? '' : st.unit) }); return o.row = el('label', { class: 'sug-row' + (o.check ? ' check' : '') }, o.box0, o.num, el('span', { class: 'sug-what' }, crop(o), el('b', { text: o.t }), el('small', { text: [o.spec.kind === 'attr' ? 'pass / fail' : s, o.check ? (o.doubt ? 'the two units do not agree: check it' : o.other ? `or is it ${o.other.trim()}? Check it` : 'read unsurely: check it') : ''].filter(Boolean).join(' · ') }))); }));
      // the title block's general tolerances, for dimensions that carry none
      const T = st.tol, plain = L.some(o => o.kind === 'dim' && o.spec.kind === 'tol' && !o.spec.plus); let tolBox = '';
      if (plain) { const f = (k, l) => { const i = el('input', { class: 'field', inputmode: 'decimal', 'data-gtol': k, value: T[k] || '', 'aria-label': `General tolerance ${l}`, autocomplete: 'off' }); i.oninput = () => { T[k] = i.value.trim(); st.tolTyped = true; }; return el('label', { class: 'pm-f' }, el('span', { text: l + '  ±' }), i); };
        tolBox = el('details', { class: 'sug-tol', open: Object.keys(T).length ? '' : null }, el('summary', { text: Object.keys(T).length ? 'General tolerances, read from the title block: check them' : 'General tolerances (for dimensions with none of their own)' }), el('div', { class: 'pm-bates' }, ...GEN.map(([k, l]) => f(k, l))), el('p', { class: 'hint', text: 'Filled in by the number of decimals. Leave one empty to fill in nothing.' })); }
      body.replaceChildren(pages(), take, sum, chips, el('p', { class: 'hint', text: st.scan ? 'Compare each cut-out with what was read. A scan can be misread; tap a balloon later to correct it.' : 'Untick what needs no balloon.' }), list, tolBox, el('div', { class: 'save-actions pm-acts sug-acts' }, addB)); count();
    };
    // the balloons read the way most of the drawing does (a drawing printed sideways: turned with it)
    const turnOf = () => { const vp = st.R.vp; const way = [0, 90, 180, 270].map(a => [a, st.list.filter(o => o.a === a).length]).sort((p, q) => q[1] - p[1])[0][0], p0 = vp.convertToPdfPoint(0, 0), r0 = way * Math.PI / 180, p1 = vp.convertToPdfPoint(100 * Math.cos(r0), 100 * Math.sin(r0)), q0 = ((Math.round(Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) * 2 / Math.PI) * 90) % 360 + 360) % 360; return q0; };
    const put = (o, q, d, rot, look, as) => {
      const b = { id: uid(), type: 'marker', balloon: true, ...as, rect: [q[0] - d / 2, q[1] - d / 2, q[0] + d / 2, q[1] + d / 2], rot, ...look, spec: { desc: '', kind: 'tol', nom: '', plus: '', minus: '', unit: st.unit || 'mm' }, actual: [] };
      if (o) { const { general, ...sp } = o.spec, gen = sp.kind === 'tol' && !sp.plus && !sp.minus && !sp.fit && (o.kind === 'dim' || o.kind === 'plain'); fill(b, { text: o.t, spec: gen ? { ...sp, general: true } : sp, scan: st.scan, box: o.rect, unit0: st.unit }); if (b.spec.kind === 'attr') b.spec.unit = ''; }
      st.e.objs.push(b); return b;
    };
    // the title block's tolerances as they stand in the panel stay with the drawing, for the balloons placed later too
    const keepTol = () => { if (Object.values(st.tol).some(v => String(v || '').trim()) || S.isir?.gen) { S.isir = { ...S.isir, gen: { ...S.isir?.gen, ...st.tol }, genRead: !st.tolTyped }; for (const e of S.pages) for (const o of e.objs) if (o.balloon) applyGeneral(o); } };
    const takeOver = () => {
      const { size: _s, ...look } = balloonLook(), rot = turnOf(), T = st.theirs, own = S.pages.flatMap(e => e.objs.filter(o => o.balloon && !o.free)), n0 = own.some(o => T.some(f => f.n === o.n && f.sub === (o.sub || ''))) ? Math.max(...own.map(o => o.n)) : 0, bare = [];
      checkpoint(); keepTol(); S.isir = { ...S.isir, keep: true };
      for (const f of [...T].sort((p, q) => p.n - q.n || p.sub.localeCompare(q.sub))) { const b = put(f.o, f.c, f.d, rot, look, { n: f.n + n0, ...(f.sub ? { sub: f.sub } : {}) }); if (!f.o) bare.push(b); for (const id of f.ids) S.delAnnots[delKey(st.e, id)] = true; }
      st.had += T.filter(f => f.o).length; st.list = st.list.filter(o => !o.f); st.theirs = []; S.dirty = true; emit('annots', st.e.key); emit('objs', st.e.key); redrawAll(); paint();
      toast(`${T.length} balloons taken over${bare.length ? `; ${bare.length} of them stand beside nothing that was read: tap them to fill them in` : ', each with what stands beside it'}. Check them in the ISIR table.`);
    };
    const place = () => {
      const L = st.list.filter(o => o.tick && !o.f); if (!L.length) return; const vp = st.R.vp, lk = balloonLook(), d = lk.size || 22, { size: _s, ...look } = lk, k = vp.scale || 1;
      const taken = [...st.e.objs.filter(x => x.balloon).map(x => [(x.rect[0] + x.rect[2]) / 2, (x.rect[1] + x.rect[3]) / 2]), ...st.theirs.map(f => f.c)].map(c => vp.convertToViewportPoint(...c)), at = placer(st.R.canvas, st.list.map(o => o.box), taken, d * k / 2);
      let n = Math.max(0, ...S.pages.flatMap(e => e.objs.filter(o => o.balloon && !o.free).map(o => o.n)));
      const rot = turnOf();
      checkpoint(); keepTol();
      for (const o of L) { const c = at(o); put(o, vp.convertToPdfPoint(c.x, c.y), d, rot, look, { n: ++n }); }
      S.dirty = true; emit('objs', st.e.key); redrawAll(); closeSheet();
      toast(`${L.length} balloon${L.length === 1 ? '' : 's'} added (${n - L.length + 1}–${n}). Drag one to move it, tap it for its spec; Undo takes them all away.`);
    };
    begin();
  }, { kind: 'suggest', onClose: () => { st.run++; st.ab?.abort(); Reader.stop(); } });
}
