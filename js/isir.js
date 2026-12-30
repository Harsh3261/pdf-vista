// Balloon / ISIR (PPAP dimensional results), on the device. Tap a dimension → a balloon numbered 1, 2, 3… across the
// whole drawing (deleting one renumbers the rest); each balloon has a spec – typed once: characteristic, nominal and
// ± tolerance (or min / max), basic / reference, or a pass / fail check – and its measured values, one per part, judged
// against it as they are typed. Export = the ballooned drawing pages followed by ISIR table pages, one PDF.
import { el, $, PL, fontkit, baseName, svgEl } from './lib.js?v=1.19.0';
import { S, checkpoint, emit, onChange, offChange, balloonLook, setBalloonLook, balloonSizeOf, resizeBalloon, resizeAllBalloons, bLabel, textLines, ocrLines, pageMeta, effRot } from './state.js?v=1.19.0';
import { redrawAll, V, scrollToPage } from './viewer.js?v=1.19.0';
import { select } from './tools.js?v=1.19.0';
import { openSheet, closeSheet, toast, swatches } from './ui.js?v=1.19.0';
import { icon } from './icons.js?v=1.19.0';
import * as Symbols from './symbols.js?v=1.19.0';
import { num, problem, limits, fmtL, judge, filled, result, RES, why, stats, specText, frame, parseDim, psiFix, textSpec, unitOf, withFit, fitLimits, NAMELESS } from './isirspec.js?v=1.19.0';
export { limits, fmtL, judge, result, specText, parseDim, psiFix, textSpec };

export const SAMPLES = 5; // (measured values shown at first; a balloon keeps as many as there are)
const order = (a, b) => (a.free && !/^\d/.test(a.label) ? 1 : 0) - (b.free && !/^\d/.test(b.label) ? 1 : 0) || a.n - b.n || (a.free ? 1 : 0) - (b.free ? 1 : 0) || String(a.sub || a.label || '').localeCompare(String(b.sub || b.label || ''), undefined, { numeric: true });
export const balloons = () => S.pages.flatMap((e, pi) => e.objs.filter(o => o.balloon).map(o => ({ o, pi }))).sort((a, b) => order(a.o, b.o));
// keep the numbers 1…N without gaps (after a balloon is deleted or undone)
export function renumber() {
  // numbers close up (1 2 4 → 1 2 3); sub-balloons follow their number (4a → 3a); Custom balloons stay as typed
  // (a label typed in a numbered balloon's sheet only changes what it shows; it keeps its place in the numbering)
  // A balloon whose number + letter is already taken (a page was duplicated) goes to the end, after the originals.
  const seen = new Set(), keep = [], dup = [];
  S.pages.forEach((e, pi) => e.objs.forEach(o => { if (!o.balloon || o.free) return; const k = o.n + '|' + (o.sub || ''); (seen.has(k) ? dup : keep).push(o); seen.add(k); }));
  const ns = [...new Set(keep.map(o => o.n))].sort((a, b) => a - b), map = new Map(ns.map((n, i) => [n, S.isir?.keep ? n : i + 1])); // (numbers taken over from another program's drawing are its numbers: gaps stay)
  let changed = false, next = S.isir?.keep ? Math.max(0, ...ns) : ns.length;
  for (const o of keep) { const v = map.get(o.n); if (o.n !== v) { o.n = v; changed = true; } }
  const dmap = new Map(); for (const o of dup) { if (!dmap.has(o.n)) dmap.set(o.n, ++next); const v = dmap.get(o.n); if (o.n !== v) { o.n = v; changed = true; } }
  return changed;
}
// a balloon gets another number (1.19.0): with its sub-balloons it takes that place, the ones between make room
export function moveNumber(o, to) {
  const all = balloons().map(x => x.o).filter(x => !x.free), a = o.n, b = Math.min(S.isir?.keep ? 9999 : Math.max(...all.map(x => x.n)), Math.max(1, Math.round(to))); if (o.free || !(b > 0) || a === b) return false;
  const G = all.filter(x => x.n === a);
  if (!S.isir?.keep || all.some(x => x.n === b)) for (const x of all) if (!G.includes(x)) { if (x.n >= b && x.n < a) x.n++; else if (x.n > a && x.n <= b) x.n--; }
  for (const x of G) x.n = b; return true;
}
// 1, 2, 3 … the way a page is read: page by page, in bands from the top, each from the left, as the page stands on the screen
export async function numberInOrder() {
  const G = new Map(); let k = 0;
  for (const e of S.pages) {
    const rot = effRot(e, await pageMeta(e)), at = (o) => { const x = (o.rect[0] + o.rect[2]) / 2, y = (o.rect[1] + o.rect[3]) / 2; return rot === 90 ? [y, x] : rot === 180 ? [-x, y] : rot === 270 ? [-y, -x] : [x, -y]; };
    const L = e.objs.filter(o => o.balloon && !o.free).sort((p, q) => String(p.sub || '').localeCompare(String(q.sub || ''))).filter(o => { if (G.has(o.n)) return false; G.set(o.n, 0); return true; }).map(o => ({ n: o.n, d: balloonSizeOf(o), p: at(o) })).sort((p, q) => p.p[1] - q.p[1]), bands = [];
    for (const x of L) { const b = bands[bands.length - 1]; b && x.p[1] - b[0].p[1] < x.d * 2.2 ? b.push(x) : bands.push([x]); }
    for (const b of bands) for (const x of b.sort((p, q) => p.p[0] - q.p[0])) G.set(x.n, ++k);
  }
  if (!k) return 0;
  checkpoint(); if (S.isir) S.isir.keep = false; for (const { o } of balloons()) if (!o.free) o.n = G.get(o.n); S.dirty = true; emit('objs'); redrawAll(); return k;
}
export const twice = (o) => { const l = bLabel(o).toLowerCase(); return balloons().filter(x => bLabel(x.o).toLowerCase() === l).length > 1; };
// a deleted / undone balloon closes the gap in the numbering; the open table follows at once
let fixing = false, lastBuild = null;
export { bLabel };
onChange((kind) => {
  if (fixing || !['objs', 'all', 'pages'].includes(kind)) return;
  fixing = true;
  try {
    if (renumber()) redrawAll();
    const sh = document.querySelector('#sheet[data-kind="isir"]');
    if (sh && !sh.hidden && !sh.contains(document.activeElement?.closest?.('input') || null)) openIsir(lastBuild);
  } finally { fixing = false; }
});
// ---------- the title block's general tolerances, kept with the drawing (S.isir.gen, 1.19.0): by the decimals of the nominal, angles apart ----------
export const GEN = [['0', 'X'], ['1', '0.X'], ['2', '0.XX'], ['3', '0.XXX'], ['4', '0.XXXX'], ['a', 'Angles °']];
export function generalFor(sp) {
  if (sp.kind !== 'tol' || !['mm', 'in', '°', ''].includes(sp.unit || '')) return ''; const t = String(S.isir?.gen?.[sp.unit === '°' ? 'a' : (/[.,](\d+)$/.exec(String(sp.nom).trim())?.[1] || '').length] ?? '').trim().replace(',', '.'), v = num(t), n = num(sp.nom, sp.unit);
  return v > 0 && n != null && v < Math.abs(n) ? t : ''; // (never one as large as the dimension itself: 0.05 ± 0.05 is a tolerance zone, not a length)
}
export function applyGeneral(o) { if (o.generalTol && o.spec.kind === 'tol' && !o.spec.fit) { o.spec.plus = generalFor(o.spec); o.spec.minus = ''; } }
export function setGeneral(k, v) { S.isir = { ...S.isir, gen: { ...S.isir?.gen, [k]: v }, genRead: false }; for (const { o } of balloons()) applyGeneral(o); S.dirty = true; }
// the unit of a drawing whose dimensions do not say theirs: from its own words, else the one last typed on it, else mm
export async function drawingUnit(e, lines) { lines ||= e.src ? await textLines(e).catch(() => []) : []; return unitOf(lines.map(l => l.str ?? l.t)) || S.isir?.unit || 'mm'; }

// ---------- the dimension under a balloon, read from the drawing's text ----------
// the text nearest a point on the page (its line, and a tolerance stacked just beside it) → { text, spec }
// A scanned drawing has no text to read: the patch around the balloon is read on this device (OCR), upright and turned a
// quarter either way; the line nearest the balloon with a dimension in it wins. → { text, spec, scan: true } | null
async function scanDimension(entry, cx, cy) {
  const Ocr = await import('./ocr.js?v=1.19.0');
  const R = await Ocr.pageRaster(entry); const [px, py] = R.vp.convertToViewportPoint(cx, cy);
  let best = null;
  // (what stands further from the tap than a typed line may, is another dimension: not taken for the one that could not be read, 1.19.0)
  const far = (L) => { if (!L.box) return false; const X = L.box.map(q => q[0]), Y = L.box.map(q => q[1]); return Math.hypot(Math.max(0, Math.min(...X) - px, px - Math.max(...X)), Math.max(0, Math.min(...Y) - py, py - Math.max(...Y))) > Math.max(36 * R.vp.scale, 2 * Math.min(Math.max(...X) - Math.min(...X), Math.max(...Y) - Math.min(...Y))); };
  let cutNow = false, boxNow = null; const consider = (score, text, spec) => { if (!best || score > best.score) best = { score, text, spec, cut: cutNow, box: boxNow }; };
  // close around the balloon first; wider only when nothing clear was found there (a long note line, a far leader)
  // (only close around it: on a crowded drawing a wider read picks up the wrong text – "Pick the text" reads any box exactly)
  // (last: a balloon at the start of a long line – MAX SUPPLY PRESSURE: … – the line read on along to the right, 2.43.2)
  // (first a low strip along the reading direction, 1.11.1: the part's outline and the dimension line in a square patch kept a lone 45° from being read at all)
  for (const [turn, r, ry, ox] of [[0, 80, 26], [90, 80, 26], [-90, 80, 26], [0, 70, 70], [90, 70, 70], [-90, 70, 70], [0, 125, 125], [90, 125, 125], [-90, 125, 125], [0, 250, 40, 0.8]].map(([t, k, j, o]) => [t, Math.round(k * R.vp.scale), Math.round(j * R.vp.scale), o || 0])) {
    if (best && !best.cut && best.score > (r > 100 * R.vp.scale ? 45 : 78)) break; // (a line cut at the edge: read wider first)
    for (const L of await Ocr.readPatch(R.canvas, px + ox * r, py, r, turn, ry)) {
      if (ox) { if (L.d > ry) continue; L.cutStart = false; } // (read on along: only the line the balloon is on; its start is left of the balloon, not cut)
      if (far(L)) continue;
      let t = L.text.replace(/[–—](?=\s*\.?\d)/g, '-').replace(/[|_—–]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (/^[^\[]*\]/.test(t)) t = t.replace(/^[^\[]*\]\s*/, ''); // (the end of a bracket cut at the edge: not the dimension)
      // thousands: 4,500 psi · 318,400 lbf (a comma before three digits and a unit of force, pressure, area or a further group)
      t = t.replace(/\b(\d{1,3})((?:,\d{3})+)(?=\s*(?:psi|[lI]bf|lb|kN|N\b|in²|in2|ft|\[|$)|,\d)/gi, (m, a, b) => a + b.replace(/,/g, ''));
      if (!t) continue;
      cutNow = !!L.cut; boxNow = L.box || null;
      const near = ox ? 12 : L.d / r * 70;
      // read badly (stray letters, letters and digits run together) or cut at the patch's edge (its start missing: 42.150 read as 50)
      const junk = t.split(' ').filter(w => /^[a-z]{1,2}$/.test(w) || /^(?=.*\d)(?=.*[a-z])[0-9a-z]{2,3}$/.test(w)).length * 15 + (L.cutStart ? 30 : L.cut ? (/\d\s*[A-Za-z]{0,2}$/.test(L.text.trim()) ? 22 : 8) : 0); // (its end cut just after a number: the unit may be cut off – read wider)
      if (/\d/.test(t)) {
        // the dimension: the line as read, else without its second unit in brackets ([1070.61 MIN]), else the number part
        const plain = psiFix(t.replace(/\s*\[[^\]]*\]?/g, '').replace(/\b(inches|inch|inc)\b\.?/gi, 'in').trim()); // (inch, or its end cut off: inc)
        // a part, drawing or order number (KB-3307, P/N 1234): not a dimension – the line is a marking checked pass / fail (2.43.2)
        if (!/\d/.test(plain)) continue; // (only a number in brackets – the other unit – read: the dimension itself is further on)
        if (/\b[A-Za-z]{2,}[-_/]\d|\b(part|dwg|drawing|order)\s*(no\.?|number|#)|\bP\/N\b/i.test(plain) && !/[±Ø⌀]|\d\.\d/.test(plain.replace(/\b[A-Za-z]{2,}[-_/][\d.-]+/g, ''))) {
          if (L.conf >= 55) consider(L.conf - near - 5 - junk, plain, { desc: plain, kind: 'attr' });
          continue;
        }
        // the number with its sign before it (Ø, R for a radius – a capital R just before the digits, not the r of "diameter")
        const num = (t.match(/(?:[Ø⌀∅]|\bR(?=\s?\d))?\s*\d[\d.,]*\s*(?:(?:\+\/-|±|\+\/−)\s*[\d.,]+|\+\s*[\d.,]+(?:\s*\/?\s*-\s*[\d.,]+)?)?(?:\s*(?:MIN|MAX|[Mm]in|[Mm]ax)\b)?/) || [''])[0].trim();
        // a roughness (Ra 0.8, Rz 6.3) or a limit (MAX 3.2) further along the line: read from there (2.43.2)
        const fromKey = (() => { const k = plain.search(/\b(?:Ra|Rz)\s*\d|\b(?:MIN|MAX)\.?\s*\d/); return k > 0 ? plain.slice(k) : ''; })();
        const spec = [fromKey, t, plain, num].map(x => x && parseDim(x)).find(x => x && !x.general) || parseDim(plain) || parseDim(num);
        if (spec) {
          const q = (/\d\.\d|\.\d/.test(t) ? 10 : 0) + (/[\[±Ø⌀]|MIN|MAX|\+|psi|[lI]bf|kN/.test(t) ? 6 : 0) + (plain.length >= 5 ? 5 : 0) - (/^\D{0,2}\d{1,2}\D{0,2}$/.test(t) || /^\D{0,3}\d\D*$/.test(plain) ? 35 : 0); // (a lone 1–2 digit number is a balloon or a note number)
          // a rating written as a label and its value (MAX SUPPLY PRESSURE: 4500 psi): the label is the characteristic
          const named = L.cutStart ? plain.replace(/^\S+\s+/, '') : plain; // (a first word cut at the patch's edge is left off: urface finish)
          const lbl = /^([A-Za-z][A-Za-z .\/-]{3,}):\s*\d/.exec(plain); if (lbl) spec.desc = named;
          else if (/^[A-Za-z]{3,}(?: [A-Za-z]+)* \S*\d/.test(plain) && plain.length <= 60) spec.desc = named; // (Rod diameter 2.250 in: its words name it)
          const v = String(spec.nom || spec.max || spec.min || ''); if (/^\d$/.test(v) && !/[xX×]\s*\d+\s*°|^R/.test(plain)) continue; // (a lone digit: noise, a note number)
          // the unit written after the number (4500 psi, 318400 lbf, 4.18 in²): kept, not taken for a length
          if (!spec.unit && spec.kind !== 'attr') { const u = new RegExp(v.replace('.', '\\.') + '\\s*(psi|[lI]bf|kN|MPa|bar|N·?m|Nm|in²|in2|°F|°C|mm|in)\\b', 'i').exec(plain.replace(/,/g, '')); if (u) spec.unit = u[1].replace(/^Ibf$/i, 'lbf').replace('in2', 'in²'); }
          consider(L.conf - near + q - junk, t, spec);
        }
      }
      // a callout label (FRONT BUSHING, BARREL, SNAP RING): the characteristic, checked pass / fail
      const lab = t.replace(/[^A-Za-z ."'/-]/g, ' ').replace(/\s+/g, ' ').trim();
      if (lab.replace(/[^A-Za-z]/g, '').length >= 3 && /^[A-Z0-9 ."'/-]+$/.test(lab) && L.conf >= 60) consider(L.conf - near - 12 - junk, lab, { desc: lab, kind: 'attr' });
      // a note in ordinary letters with no number (Visual check PASS), right where the balloon is: checked pass / fail –
      // not the dimension of the line above (2.43.2)
      else if (!/\d/.test(t) && /[A-Za-z]{4,}/.test(t) && /^[A-Za-z][A-Za-z ."'/-]+$/.test(lab) && lab.split(' ').length >= 2 && L.conf >= 65 && near < 22) consider(L.conf - near - 4 - junk, lab, { desc: lab, kind: 'attr' });
    }
  }
  if (best?.cut && best.spec.kind === 'attr') return null; // (a label cut at the edge would be wrong: left for “Pick the text”)
  const pdfBox = (q) => { if (!q) return null; const ps = q.map(([x, y]) => R.vp.convertToPdfPoint(x, y)); return [Math.min(...ps.map(p => p[0])), Math.min(...ps.map(p => p[1])), Math.max(...ps.map(p => p[0])), Math.max(...ps.map(p => p[1]))]; };
  return best && best.score > 40 ? { text: best.text, spec: best.spec, scan: true, weak: true, box: pdfBox(best.box) } : null;
}
export async function readDimension(entry, cx, cy) {
  let lines = entry.src ? await textLines(entry) : (entry.ocr?.words?.length ? ocrLines(entry) : []), d = null;
  if (lines.length) d = dimAt(lines, cx, cy);
  else { // a scan: with the stronger reader's lines of the whole page when it is on this device (1.19.0), else the patch around the tap
    lines = await import('./autoballoon.js?v=1.19.0').then(A => A.strongLines(entry)).catch(() => null) || []; d = lines.length ? dimAt(lines, cx, cy) : null; if (d) d.scan = true;
    if (!d?.spec) d = await scanDimension(entry, cx, cy).catch(() => null);
  }
  return settle(entry, d, lines);
}
// what the text alone does not say: the drawing's unit; whether a lone number stands in a box (a basic dimension) or in a tolerance frame; the title
// block's general tolerances, the first time they are needed
async function settle(entry, d, lines) {
  if (!d?.spec) return d; const sp = d.spec; d.unit0 = await drawingUnit(entry, lines);
  if (d.weak && sp.general) { delete sp.general; d.note = 'a scan: look whether a tolerance stands beside it, and type it'; } // (a tolerance the usual reader missed must not be replaced by the general one)
  if (!sp.general || sp.unit && !['mm', 'in', '°'].includes(sp.unit)) return d;
  try {
    const A = await import('./autoballoon.js?v=1.19.0'), R = await (await import('./ocr.js?v=1.19.0')).pageRaster(entry), l = d.run && A.placed([d.run], R.vp)[0], e = l ? A.looker(R.canvas)(l) : {};
    if (e.box) { d.spec = { desc: sp.desc, kind: 'ref', nom: sp.nom, unit: sp.unit }; d.note = 'in a box: a basic dimension'; }
    else if (e.frame) { d.spec = { desc: sp.desc, kind: 'minmax', min: '', max: sp.nom, unit: sp.unit }; d.note = 'in a tolerance frame: at most this'; }
    else if (!S.isir?.gen) d.gen = (await import('./suggest.js?v=1.19.0')).generalTol(A.placed(lines, R.vp));
  } catch (err) { console.warn(err); }
  return d;
}
// the dimension nearest a point (or the main one inside a box) among a page's lines → { text, spec, box, run }
export function dimAt(lines, cx, cy, within) {
  // words with their boxes, in their own line's direction (dimensions are often written turned 90°, some slanted)
  const words = [];
  for (const L of lines) {
    const r = L.angle * Math.PI / 180, sq = L.angle % 90 === 0, c = sq ? Math.round(Math.cos(r)) : Math.cos(r), sn = sq ? Math.round(Math.sin(r)) : Math.sin(r);
    for (const it of L.items || [{ str: L.str, x: L.x, w: L.w }]) {
      // items run along the line from its start; for a turned line their x is measured along it
      const parts = it.str.split(/(\s+)/); let u = it.x - L.x; const per = it.w / Math.max(1, it.str.length);
      for (const p of parts) { const mid = u + p.length * per / 2, X = L.x + mid * c - L.size * 0.35 * sn, Y = L.y + mid * sn + L.size * 0.35 * c; if (p.replace(NAMELESS, '').trim() && (!within || X > within[0] && X < within[2] && Y > within[1] && Y < within[3])) words.push({ t: p, u0: u, u1: u + p.length * per, L, c, sn, size: L.size, ang: L.angle }); u += p.length * per; }
    }
  }
  // a point in a line's own frame: u along the text from its start, v up from its baseline
  const local = (L, c, sn, px, py) => { const dx = px - L.x, dy = py - L.y; return [dx * c + dy * sn, -dx * sn + dy * c]; };
  const dist = (w) => { const [u, v] = local(w.L, w.c, w.sn, cx, cy); const du = u < w.u0 ? w.u0 - u : u > w.u1 ? u - w.u1 : 0; return Math.hypot(du, v - w.size * 0.35); };
  // a part, drawing or order number (HC-2041, PN1234) is not a dimension (one letter before digits is: R5, M12, Ø4)
  const isPartNo = (t) => /^[A-Za-z]{2,}[-_/]?\d/.test(t) || /^\d+-\d+(-\d+)*$/.test(t) && !/^\d+(\.\d+)?-\d+(\.\d+)?$/.test(t.replace(/(\d)-(\d+\.)/, '$1-$2'));
  const sign = (w) => /^[+\-−±]/.test(w.t) ? 1 : 0, near = words.filter(w => /\d/.test(w.t) && !isPartNo(w.t) && (within || dist(w) < Math.max(36, w.size * 3))).sort((a, b) => within ? sign(a) - sign(b) || b.size - a.size || dist(a) - dist(b) : dist(a) - dist(b)); // (in a box: the number written largest, not its tolerance)
  // the balloon is on a line with no dimension (a note, a callout): that line is the characteristic, checked pass / fail
  // – not the nearest number of another line (2.41.5: it took the next balloon's dimension)
  const any = words.filter(w => dist(w) < Math.max(36, w.size * 3)).sort((a, b) => dist(a) - dist(b))[0];
  // (the line the balloon is on has a dimension, a little further along it: that is the one – Bore diameter 4.500 inch)
  const onLine = any && words.filter(w => w.L === any.L && /\d/.test(w.t) && !isPartNo(w.t)).sort((a, b) => dist(a) - dist(b))[0];
  if (onLine && !near.some(w => w.L === any.L) && (!near.length || dist(near[0]) > dist(any) + any.size * 0.8) && dist(onLine) < any.size * 12) near.unshift(onLine);
  // (2.46.9) tapped just after “25.00 min”: the nearest word is “min”, on the dimension's own line – that line's number,
  // not a closer-looking number on the line under it
  else if (onLine && near.length && near[0].L !== any.L && dist(any) < dist(near[0]) - any.size * 0.3 && dist(onLine) < any.size * 12) near.unshift(onLine);
  if (any && !within && (!near.length || (any.L !== near[0].L && dist(near[0]) > dist(any) + any.size * 0.8)) && !near.some(w => w.L === any.L)) {
    const t = any.L.str.replace(/\s+/g, ' ').trim();
    if (/[A-Za-z]{2}/.test(t)) return { text: t, spec: { desc: t.length > 60 ? t.slice(0, 60) + '…' : t, kind: 'attr' }, box: any.L.rect ? any.L.rect.slice() : null };
  }
  if (!near.length) return null;
  let w0 = near[0];
  // where a word sits in w0's frame
  const inW0 = (w) => { const [u, v] = local(w0.L, w0.c, w0.sn, w.L.x + w.u0 * w.c, w.L.y + w.u0 * w.sn); return { u0: u, u1: u + (w.u1 - w.u0), v }; };
  // dual dimensions (2.46.9): a value in brackets right under another – 40.00 min over (1.575) – is the same dimension
  // in the other unit; the one above is the dimension, the bracketed one goes with it as a note (it was read as the
  // dimension, in mm)
  let alt = null;
  {
    const under = (top, low) => { const [, vT] = local(low.L, low.c, low.sn, top.L.x + top.u0 * top.c, top.L.y + top.u0 * top.sn); const [uT] = local(low.L, low.c, low.sn, top.L.x + top.u0 * top.c, top.L.y + top.u0 * top.sn); return vT > low.size * 0.6 && vT < low.size * 2 && uT < low.u1 + low.size * 1.5 && uT + (top.u1 - top.u0) > low.u0 - low.size * 1.5; };
    const br = (w) => /^\(\s*[ØR⌀]?\s*\d[\d.,]*\s*\)$/.test(w.t);
    if (br(w0)) { const top = words.filter(w => w.L !== w0.L && w.ang === w0.ang && /\d/.test(w.t) && !br(w) && !isPartNo(w.t) && under(w, w0)).sort((x, y) => dist(x) - dist(y))[0]; if (top) { alt = w0; w0 = top; } }
    else { const low = words.find(w => w.L !== w0.L && w.ang === w0.ang && br(w) && under(w0, w)); if (low) alt = low; }
  }
  // landed on a stacked tolerance (+0.05 over -0.02 in small type)? the dimension is the number before it
  if (/^[+\-−±]/.test(w0.t)) {
    const nom = words.filter(w => w !== w0 && w.ang === w0.ang && /\d/.test(w.t) && !/^[+\-−±]/.test(w.t)).map(w => ({ w, p: inW0(w) }))
      .filter(({ w, p }) => p.u1 <= w0.u0 + 2 && w0.u0 - p.u1 < w0.size * 2.5 && Math.abs(p.v) < Math.max(w.size, w0.size) * 1.1).sort((a, b) => b.p.u1 - a.p.u1)[0];
    if (nom) w0 = nom.w;
  }
  // the run of words on its line around it (gaps under 1.2 × size), then a stacked tolerance just after it
  const row = words.filter(w => w.ang === w0.ang).map(w => ({ w, p: inW0(w) })).filter(({ p }) => Math.abs(p.v) < w0.size * 0.3).sort((a, b) => a.p.u0 - b.p.u0);
  let i = row.findIndex(x => x.w === w0), a = i, b = i;
  const UNITW = /^(inch|inches|in\.?|mm|cm|psi|[lI]bf|lbs?|kN|MPa|bar|deg|degrees?|°)$/i; // (the unit after the number stays: 4.500 inch)
  while (a > 0 && row[a].p.u0 - row[a - 1].p.u1 < w0.size * 1.2 && !/^[A-Za-z]{4,}$/.test(row[a - 1].w.t)) a--;
  while (b < row.length - 1 && row[b + 1].p.u0 - row[b].p.u1 < w0.size * 1.2 && (!/^[A-Za-z]{4,}$/.test(row[b + 1].w.t) || UNITW.test(row[b + 1].w.t))) b++;
  let text = row.slice(a, b + 1).map(x => x.w.t).join(' ').replace(/\b(inches|inch)\b/gi, 'in');
  // where it was read on the page (shown on the drawing while the balloon is chosen, 2.43.6)
  const wbox = (ws) => { const ps = ws.flatMap(w => [[w.u0, 0], [w.u1, 0], [w.u0, w.size], [w.u1, w.size]].map(([u, v]) => [w.L.x + u * w.c - v * w.sn, w.L.y + u * w.sn + v * w.c - w.size * 0.2 * (w.c ? 1 : 0)])); return [Math.min(...ps.map(p => p[0])), Math.min(...ps.map(p => p[1])), Math.max(...ps.map(p => p[0])), Math.max(...ps.map(p => p[1]))]; };
  const readAt = wbox(row.slice(a, b + 1).map(x => x.w));
  const up1 = b > a && /^[+\-−]\s*\.?\d/.test(row[b].w.t) ? row[b] : null, right = up1 ? up1.p.u0 : row[b].p.u1; // (the upper tolerance is often on the number's own line already: 40 -0.025, with -0.050 under it)
  const stack = words.filter(w => w.L !== w0.L && w.ang === w0.ang && /^[+\-−±]?\s*\.?\d/.test(w.t)).map(w => ({ w, p: inW0(w) }))
    .filter(({ p }) => p.u0 >= right - 2 && p.u0 - right < w0.size * 1.5 && Math.abs(p.v) < w0.size * 1.1)
    .sort((x, y) => y.p.v - x.p.v); // upper first (+), then lower (−)
  let part = false; // (one half of a stacked tolerance was found, not the other)
  if (up1 && stack.length && !/±/.test(text)) text += ' / ' + stack[0].w.t;
  else if (stack.length >= 2 && !/±|\+\s*\d/.test(text)) text += ' ' + stack.slice(0, 2).map(x => x.w.t).join(' / ');
  else if (stack.length === 1 && !up1 && sign(stack[0].w) && !/±|\+\s*\.?\d/.test(text)) part = true;
  // limits stacked one over the other (4.505 over 4.500), same size, same column: read as min / max
  else if (/^[ØR⌀]?\s*\.?\d/.test(w0.t) && !/[±+\-/]/.test(text.replace(/^[^\d]*/, ''))) {
    const val = (t) => +t.replace(/^[ØR⌀]/, '').replace(',', '.');
    const v0 = val(w0.t);
    const other = words.filter(w => w.L !== w0.L && w.ang === w0.ang && /^[ØR⌀]?\.?\d/.test(w.t) && Math.abs(w.size - w0.size) < w0.size * 0.2).map(w => ({ w, p: inW0(w), v: val(w.t) }))
      .filter(({ p, v }) => Math.abs(p.u0 - 0) < w0.size * 1.5 + (w0.u1 - w0.u0) && Math.abs(p.u0 - inW0(w0).u0) < w0.size * 1.2 && Math.abs(p.v) > w0.size * 0.6 && Math.abs(p.v) < w0.size * 1.6 && isFinite(v) && v !== v0 && Math.abs(v - v0) < Math.max(1, Math.abs(v0) * 0.2))
      .sort((x, y) => Math.abs(x.p.v) - Math.abs(y.p.v))[0];
    if (other && isFinite(v0)) { const lo = Math.min(v0, other.v) === v0 ? w0.t : other.w.t, hi = lo === w0.t ? other.w.t : w0.t; const pre = /^[ØR⌀]/.exec(text)?.[0] || ''; text = pre + lo.replace(/^[ØR⌀]/, '') + '/' + hi.replace(/^[ØR⌀]/, ''); }
  }
  // a length unit written after it (4.500 in, 12 mm): read without it, then kept as the unit
  const lu = /\s(in|mm|cm)\.?$/i.exec(text), spec = parseDim(text) || (lu && parseDim(text.slice(0, lu.index)));
  if (spec && lu && !spec.unit && spec.kind !== 'attr') spec.unit = lu[1].toLowerCase();
  if (spec && alt) { spec.desc = (spec.desc || text) + ' ' + alt.t; text += ' ' + alt.t; }
  const L = row[a].w.L, w1 = row[a].w; let note = '';
  if (spec?.general && part) { delete spec.general; note = 'the tolerance beside it could not be read whole: type it'; }
  return { text, spec, box: readAt, note, run: { str: text, x: L.x + w1.u0 * w1.c, y: L.y + w1.u0 * w1.sn, w: row[b].p.u1 - row[a].p.u0, size: w0.size, angle: w0.ang } };
}
// what was read goes into the balloon
export function fill(o, d) {
  const { general, iso, ...sp } = withFit(d.spec, d.scan); for (const k in sp) if (sp[k] == null) delete sp[k];
  if (!sp.unit && sp.kind !== 'attr') sp.unit = d.unit0 || 'mm';
  delete o.spec.fit; Object.assign(o.spec, sp); o.fromDrawing = d.text; o.fromScan = !!d.scan; if (d.box) o.readAt = d.box.map(v => +v.toFixed(1)); else delete o.readAt; o.generalTol = !!general; o.fitNote = sp.fit || ''; o.readNote = d.note || '';
  if (d.gen && !S.isir?.gen && Object.keys(d.gen).length) S.isir = { ...S.isir, gen: d.gen, genRead: true };
  applyGeneral(o);
}

// placed without its sheet ("Spec sheet: Later"): the dimension it was put on is read and filled in all the same
export function prefill(o) {
  if (o.spec.desc || o.spec.nom) return Promise.resolve(false);
  const e = S.pages.find(p => p.objs.includes(o)), c = [(o.rect[0] + o.rect[2]) / 2, (o.rect[1] + o.rect[3]) / 2];
  return readDimension(e, c[0], c[1]).then((d) => {
    if (!d?.spec || o.spec.desc || o.spec.nom) return false;
    fill(o, d); return true;
  }).catch(() => false);
}
// ---------- "Pick the text on the drawing" (2.41.4): a box dragged over the drawing is read exactly ----------
// The sheet steps aside; a drag over the page draws the box; what is in it is read (a typed PDF: its own text; a scan:
// on this device, upright and turned a quarter either way) and fills the balloon's spec; the sheet comes back.
export function pickText(o) {
  const e = S.pages.find(p => p.objs.includes(o)); if (!e) return;
  closeSheet(true);
  const sc = V.scroller, cover = el('div', { class: 'pick-cover', role: 'application', 'aria-label': 'Drag a box around the text to read' });
  const band = el('div', { class: 'pick-band' }); cover.append(band); document.body.append(cover);
  toast('Tap the dimension, or drag a box around it – exactly that is read. (Escape, or a tap off the page, cancels.)');
  let a = null;
  const viewAt = (x, y) => [...V.views.values()].find(v => { const r = v.el.getBoundingClientRect(); return v.entry === e && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; });
  const end = (reopen = true) => { cover.remove(); document.removeEventListener('keydown', key, true); if (reopen) openBalloon(o); };
  const key = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); end(); } };
  document.addEventListener('keydown', key, true);
  cover.addEventListener('pointerdown', (ev) => { ev.preventDefault(); if (!viewAt(ev.clientX, ev.clientY)) { end(); return; } a = [ev.clientX, ev.clientY]; try { cover.setPointerCapture(ev.pointerId); } catch { } Object.assign(band.style, { left: a[0] + 'px', top: a[1] + 'px', width: '0px', height: '0px', display: 'block' }); });
  cover.addEventListener('pointermove', (ev) => { if (!a) return; Object.assign(band.style, { left: Math.min(a[0], ev.clientX) + 'px', top: Math.min(a[1], ev.clientY) + 'px', width: Math.abs(ev.clientX - a[0]) + 'px', height: Math.abs(ev.clientY - a[1]) + 'px' }); });
  cover.addEventListener('wheel', (ev) => { sc.scrollTop += ev.deltaY; sc.scrollLeft += ev.deltaX; }, { passive: true });
  cover.addEventListener('pointerup', async (ev) => {
    if (!a) return; const b0 = a; a = null;
    const pv = viewAt(b0[0], b0[1]); let ey = ev.clientY, sy = b0[1]; if (Math.abs(ev.clientX - b0[0]) >= 20 && Math.abs(ey - sy) < 6) { const m = (ey + sy) / 2; sy = m - 10; ey = m + 10; } // (a flat drag along a line: a line's height around it, 2.43.2)
    if (!pv) return; const r = pv.el.getBoundingClientRect(), tap = Math.abs(ev.clientX - b0[0]) < 6 || Math.abs(ey - sy) < 6;
    if (tap) { // a tap on the text itself (1.10.1): that line is read; beside any: the dimension nearest to it
      const [x, y] = pv.vp.convertToPdfPoint(b0[0] - r.left, b0[1] - r.top); band.style.display = 'none'; let d = null; cover.classList.add('busy'); toast('Reading the text there…');
      try { const L = e.src && (await textLines(e)).find(l => l.rect && x > l.rect[0] - 3 && x < l.rect[2] + 3 && y > l.rect[1] - 3 && y < l.rect[3] + 3); d = L ? await readBox(e, L.rect.slice()) : null; const q = await readDimension(e, x, y); if (q?.spec && (!d?.spec || /[\/±]|\+\s*\.?\d/.test(q.text) && !/[\/±]|\+\s*\.?\d/.test(d.text))) d = q; } // (its other limit, its stacked tolerance: on lines of their own)
      catch { }
      cover.classList.remove('busy'); if (!cover.isConnected) return; if (!d?.spec) { toast('No dimension there – tap right on its text, or drag a box around it.', true); return; } end(false); use(d); return;
    }
    const p1 = pv.vp.convertToPdfPoint(b0[0] - r.left, sy - r.top), p2 = pv.vp.convertToPdfPoint(ev.clientX - r.left, ey - r.top);
    const box = [Math.min(p1[0], p2[0]), Math.min(p1[1], p2[1]), Math.max(p1[0], p2[0]), Math.max(p1[1], p2[1])];
    cover.classList.add('busy'); toast('Reading the box…');
    let d = null; try { d = await readBox(e, box); } catch { }
    end(false);
    if (d?.spec) use(d);
    else { toast(d?.text ? `Read “${d.text}” – no dimension in it; type the spec.` : 'Nothing could be read in that box – try a slightly bigger box, or type the spec.', true); openBalloon(o); }
  });
  function use(d) {
    { checkpoint(); fill(o, d); S.dirty = true; emit('objs', e.key); toast(`Read: “${d.text}”. Check it.`); }
    openBalloon(o, false, { spec: true });
  }
}
// the text inside a box of the page → { text, spec, scan } (spec: a dimension, else a label as a pass / fail check)
export async function readBox(entry, box) {
  const inside = (x, y) => x >= box[0] - 1 && x <= box[2] + 1 && y >= box[1] - 1 && y <= box[3] + 1;
  const lines = entry.src ? await textLines(entry) : (entry.ocr?.words?.length ? ocrLines(entry) : []);
  const PAIR = /^([ØR⌀]?\s*\d*[.,]?\d+)\s+[ØR⌀]?\s*(\d*[.,]?\d+)$/, toSpec = (t, scan) => { let d = textSpec(t); if (!d.spec && PAIR.test(t)) d = textSpec(t.replace(PAIR, '$1/$2')); return { ...d, scan, box: box.slice() }; }; // (two limits, one over the other)
  const own = lines.filter(L => { const r = L.rect || [L.x, L.y, L.x + L.w, L.y + L.size]; return inside((r[0] + r[2]) / 2, (r[1] + r[3]) / 2); });
  if (own.length) {
    const one = toSpec(own.sort((p, q) => q.y - p.y || p.x - q.x).map(L => L.str.trim()).join(' '), false), d = own.length > 1 || !one.spec ? dimAt(lines, (box[0] + box[2]) / 2, (box[1] + box[3]) / 2, box) : null;
    return settle(entry, d?.spec && (!one.spec || own.length > 1) ? { ...d, box: box.slice() } : { ...one, ...(own.length === 1 ? { run: own[0] } : {}) }, lines);
  }
  const Ocr = await import('./ocr.js?v=1.19.0');
  const R = await Ocr.pageRaster(entry).catch(() => null); if (!R) return null;
  const q1 = R.vp.convertToViewportPoint(box[0], box[1]), q2 = R.vp.convertToViewportPoint(box[2], box[3]);
  const x0 = Math.min(q1[0], q2[0]), y0 = Math.min(q1[1], q2[1]), x1 = Math.max(q1[0], q2[0]), y1 = Math.max(q1[1], q2[1]);
  let best = null;
  for (const turn of [0, 90, -90]) {
    const ls = await Ocr.readBox(R.canvas, x0, y0, x1, y1, turn); if (!ls.length) continue;
    const t = ls.map(l => l.text).join(' '), conf = ls.reduce((s0, l) => s0 + l.conf, 0) / ls.length, got = toSpec(t, true);
    const score = conf + (got.spec ? 25 : 0) - (t.split(' ').filter(w => /^[a-z]{1,2}$/.test(w)).length * 10);
    if (!best || score > best.score) best = { score, ...got };
    if (best.spec && best.score > 85) break;
  }
  return settle(entry, best && { text: best.text, spec: best.spec, scan: true, box: box.slice() }, []);
}
// ---------- one balloon's sheet ----------
// fromDrawing: just placed, its dimension is read. opt.spec: the spec first, also when there is one; opt.measure: the cursor in the first empty result
export function openBalloon(o, fromDrawing, opt = {}) {
  let saved = false; const page = () => S.pages.find(p => p.objs.includes(o));
  // a new balloon: read the dimension it was put on, and fill its spec (if nothing was typed yet)
  if (fromDrawing && !o.spec.desc && !o.spec.nom) {
    const e = page(), c = [(o.rect[0] + o.rect[2]) / 2, (o.rect[1] + o.rect[3]) / 2];
    let done = false; setTimeout(() => { if (!done && !saved && $('#sheet[data-kind="balloon"]') && !$('#sheet').hidden) toast('Reading the dimension under the balloon… (a scanned drawing takes a few seconds)'); }, 800);
    const here = () => !saved && !o.spec.desc && !o.spec.nom && $('#sheet[data-kind="balloon"]') && !$('#sheet').hidden && S.balloonShown === o.id;
    readDimension(e, c[0], c[1]).finally(() => { done = true; }).then(async (d) => {
      if (d?.spec && here()) { fill(o, d); openBalloon(o, false, { spec: true }); redrawAll(); return; } // (its read place outlined)
      const u = await drawingUnit(e); if (here() && u !== o.spec.unit) { o.spec.unit = u; document.querySelectorAll('#sheet [data-spec="unit"]').forEach(i => { i.value = u; }); }
    }).catch(() => { });
  }
  const touch = () => { if (!saved) { checkpoint(); saved = true; } S.dirty = true; };
  const gone = () => { if (S.pages.some(e => e.objs.some(x => x.id === o.id))) return; offChange(gone); if ($('#sheet[data-kind="balloon"]') && !$('#sheet').hidden && S.balloonShown === o.id) closeSheet(); }; // (the balloon deleted while its sheet is open: the sheet goes too, 1.14.0)
  onChange(gone);
  if (S.balloonShown !== o.id) { S.balloonShown = o.id; if (o.readAt) setTimeout(redrawAll, 0); } // (its read place outlined while its sheet is open)
  const sp = o.spec, results = !fromDrawing && !opt.spec && (limits(sp) || sp.kind === 'attr' && sp.desc || filled(o).length); // (there is something to measure against: the results come first, 1.19.0)
  openSheet(`Balloon ${bLabel(o)}`, (b) => {
    const F = []; // every field of the spec, so that what one changes shows in the others
    const f = (label, key, attrs = {}, sign) => {
      const i = el('input', { class: 'field', value: sp[key] ?? '', 'aria-label': label, 'data-spec': key, autocomplete: 'off', ...attrs }); F.push(i);
      const typedIn = () => {
        touch(); sp[key] = i.value; if (key === 'fit') { const x = fitLimits(num(sp.nom), sp.fit); if (!sp.fit.trim()) delete sp.fit; if (x && sp.unit !== 'in') { o.iso = true; o.generalTol = false; sp.plus = x.plus; sp.minus = x.minus; } else if (o.iso) { o.iso = false; sp.plus = sp.minus = ''; } }
        else if (key === 'plus' || key === 'minus') { o.generalTol = false; o.iso = false; o.readNote = ''; }
        else if (key === 'nom' || key === 'unit') { if (o.iso) { const x = sp.unit !== 'in' && fitLimits(num(sp.nom), sp.fit); sp.plus = x ? x.plus : ''; sp.minus = x ? x.minus : ''; } else applyGeneral(o); if (key === 'unit' && i.value.trim()) S.isir = { ...S.isir, unit: i.value.trim() }; }
        for (const x of F) if (x !== i && x.value !== (sp[x.dataset.spec] ?? '')) x.value = sp[x.dataset.spec] ?? ''; upd(); };
      i.addEventListener('input', typedIn);
      if (!sign) return el('label', { class: 'pm-f' }, el('span', { text: label }), i);
      // the iPhone's number keys have no minus: above or below the nominal with a key of its own
      const flip = el('button', { type: 'button', class: 'isir-sign', 'data-sign': key, 'aria-label': `${label}: change the sign`, title: key === 'minus' ? 'Above the nominal (+) or below it' : 'Change the sign', text: '±', onclick: (e) => { e.preventDefault(); const v = i.value.trim(); i.value = key === 'minus' ? (/^\+/.test(v) ? v.slice(1) : '+' + v.replace(/^[-−]/, '')) : /^[-−]/.test(v) ? v.slice(1) : '-' + v.replace(/^\+/, ''); typedIn(); } });
      return el('label', { class: 'pm-f' }, el('span', { text: label }), el('span', { class: 'isir-signed' }, i, flip));
    };
    const numA = { inputmode: 'decimal' };
    const desc = el('textarea', { class: 'field', rows: 2, 'aria-label': 'Characteristic', 'data-spec': 'desc', placeholder: 'e.g. Bore diameter, thread M12x1.5, flatness…' }); desc.value = sp.desc || '';
    desc.addEventListener('input', () => { touch(); sp.desc = desc.value; });
    const symB = Symbols.button({});
    const kinds = el('div', { class: 'seg', role: 'group', 'aria-label': 'Kind' }, ...[['tol', 'Nominal ± tol'], ['minmax', 'Min / max'], ['ref', 'Basic / ref'], ['attr', 'Pass / fail']].map(([k, l]) =>
      el('button', { type: 'button', 'data-kind': k, 'aria-pressed': String(sp.kind === k), text: l, onclick: () => {
        touch(); sp.kind = k; o.actual = (o.actual || []).map(v => (k === 'attr') === /^(OK|NG)$/.test(v) || k === 'ref' ? v : ''); // (what the new kind cannot hold would stay behind an empty field)
        for (const x of kinds.children) x.setAttribute('aria-pressed', String(x.dataset.kind === k)); show(); upd(); } })));
    const tolBox = el('div', { class: 'pm-bates' }, f('Nominal', 'nom', numA), f('Unit', 'unit'), f('+ tolerance', 'plus', numA, true), f('− tolerance', 'minus', { ...numA, placeholder: 'same as +' }, true), f('ISO fit', 'fit', { placeholder: 'e.g. f7', autocapitalize: 'off', maxlength: 5 }));
    const genB = el('button', { type: 'button', class: 'btn small', 'data-act': 'isir-general', onclick: () => { touch(); o.generalTol = true; applyGeneral(o); for (const x of F) x.value = sp[x.dataset.spec] ?? ''; upd(); } }), fitB = el('button', { type: 'button', class: 'btn small', 'data-act': 'isir-fit', onclick: () => { touch(); const x = fitLimits(num(sp.nom), sp.fit); o.iso = true; o.generalTol = false; sp.plus = x.plus; sp.minus = x.minus; for (const y of F) y.value = sp[y.dataset.spec] ?? ''; upd(); } });
    const offers = el('div', { class: 'row', hidden: '' }, genB, fitB);
    const mmBox = el('div', { class: 'pm-bates' }, f('Minimum', 'min', numA, true), f('Maximum', 'max', numA, true), f('Unit', 'unit'));
    const refBox = el('div', { class: 'pm-bates' }, f('Value', 'nom'), f('Unit', 'unit'));
    const lim = el('p', { class: 'hint', 'data-isir': 'limits' });
    const acts = el('div', { class: 'isir-acts' });
    const show = () => { tolBox.hidden = sp.kind !== 'tol'; mmBox.hidden = sp.kind !== 'minmax'; refBox.hidden = sp.kind !== 'ref'; acts.hidden = sp.kind === 'ref'; buildActs(); };
    let nS = SAMPLES;
    const buildActs = () => {
      acts.replaceChildren(el('div', { class: 'lbl', text: 'Measured' })); o.actual ||= [];
      nS = Math.max(nS, Math.ceil(o.actual.reduce((n, v, i) => String(v ?? '').trim() ? i + 1 : n, 0) / SAMPLES) * SAMPLES);
      for (let k = 0; k < nS; k++) {
        let ctl;
        if (sp.kind === 'attr') {
          ctl = el('select', { class: 'field', 'aria-label': `Sample ${k + 1}`, 'data-sample': k }, ...['', 'OK', 'NG'].map(v => el('option', { value: v, text: v || '–' })));
          ctl.value = o.actual[k] || '';
          ctl.addEventListener('change', () => { touch(); o.actual[k] = ctl.value; upd(); });
        } else {
          const L = limits(sp); ctl = el('input', { class: 'field', inputmode: L && L.lo != null && L.lo < 0 || num(sp.nom, sp.unit) < 0 || sp.unit === '°' ? 'text' : 'decimal', enterkeyhint: 'next', 'aria-label': `Sample ${k + 1}`, 'data-sample': k, value: o.actual[k] ?? '', autocomplete: 'off' }); // (a minus, minutes: not on the number keys)
          ctl.addEventListener('input', () => { touch(); o.actual[k] = ctl.value; upd(); });
          ctl.addEventListener('keydown', (e) => { if (e.key !== 'Enter' || e.isComposing) return; e.preventDefault(); const n = ctl.value.trim() && acts.querySelector(`[data-sample="${k + 1}"]`); n ? n.focus() : step(1); }); // (Enter: the next part; in an empty field: the next balloon)
        }
        acts.append(el('label', { class: 'isir-s' }, el('span', { text: String(k + 1) }), ctl, el('b', { class: 'isir-j', 'data-j': k })));
      }
      acts.append(el('button', { type: 'button', class: 'btn small isir-more', 'data-act': 'isir-more', text: `+ ${SAMPLES} more parts`, onclick: () => { nS += SAMPLES; buildActs(); upd(); acts.querySelector(`[data-sample="${nS - SAMPLES}"]`)?.focus(); } }));
    };
    const verdict = el('div', { class: 'isir-verdict', 'data-isir': 'verdict', role: 'status' }), sum = el('p', { class: 'hint isir-stats', 'data-isir': 'stats' });
    const upd = () => {
      const L = limits(sp), bad = problem(sp), g = !bad && !L && sp.kind === 'tol' ? generalFor(sp) : '', x = !bad && !L && sp.kind === 'tol' && sp.fit && sp.unit !== 'in' ? fitLimits(num(sp.nom), sp.fit) : null;
      lim.textContent = bad ? bad + ' Nothing is judged until this is right.' : sp.kind === 'ref' ? 'Basic / reference: not measured.' : sp.kind === 'attr' ? 'Each sample: OK or NG.' : L ? `Accept ${L.lo == null ? '…' : fmtL(L.lo, L)} to ${L.hi == null ? '…' : fmtL(L.hi, L)} ${sp.unit || ''}` : sp.kind === 'tol' && num(sp.nom, sp.unit) != null ? (sp.fit && !x ? `The limits of ${sp.fit} are not kept here: type them from the fit table.` : 'No tolerance on this dimension yet (a general tolerance applies?): type it to judge the values.') : 'Type the nominal and tolerance (or min / max) to judge the values.';
      lim.classList.toggle('warn', !!bad); genB.hidden = !g; genB.textContent = `Use the general tolerance ± ${g}`; fitB.hidden = !x; offers.hidden = !g && !x; if (x) fitB.textContent = `Use ${sp.fit} from ISO 286-2: ${signed(x.up)} / ${signed(x.lo)} mm`;
      acts.querySelectorAll('[data-j]').forEach(j => { const v = o.actual[+j.dataset.j], r = judge(sp, v), q = r || (String(v ?? '').trim() && (sp.kind === 'attr' || L) ? 'check' : ''); j.textContent = r ? RES[r] : q ? '?' : ''; j.className = 'isir-j ' + q; });
      const r = result(o), w = r === 'check' || bad ? why(o) : ''; verdict.textContent = `Balloon ${bLabel(o)}: ${r === 'open' ? 'not measured yet' : RES[r]}${w ? ' – ' + w : ''}`; verdict.className = 'isir-verdict ' + r;
      const t = stats(o); sum.hidden = !t; if (t) sum.textContent = statsText(t);
    };
    // the balloon's look: filled disc or see-through ring, outline and number colours; kept for the next balloons
    const PRESETS = [['Red disc', { color: '#d62828', edge: '#ffffff', ink: '#ffffff' }], ['Red ring', { color: null, edge: '#d62828', ink: '#d62828' }], ['Blue ring', { color: null, edge: '#1d4ed8', ink: '#1d4ed8' }], ['Black ring', { color: null, edge: '#111111', ink: '#111111' }], ['See-through', { color: '#d62828', edge: '#d62828', ink: '#7f1010', alpha: 0.25 }]]; // (2.43.9: a fill you see the drawing through)
    const COLS = ['#d62828', '#1d4ed8', '#15803d', '#111111', '#ffffff', '#f59e0b'];
    const look = el('details', { class: 'isir-look' });
    const preview = svgEl('svg', { viewBox: '0 0 30 30', width: 30, height: 30, 'aria-hidden': 'true' });
    const pc = svgEl('circle', { cx: 15, cy: 15, r: 13, 'stroke-width': 2 }, preview), pt = svgEl('text', { x: 15, y: 20, 'text-anchor': 'middle', 'font-size': 14, 'font-weight': 700, 'font-family': 'Arimo' }, preview);
    const all = el('label', { class: 'chk' }, el('input', { type: 'checkbox', 'data-look': 'all' }), el('span', { text: 'Use for all balloons' }));
    const setLook = (patch) => {
      touch();
      if (patch.size != null) { resizeBalloon(o, patch.size); delete patch.size; }
      Object.assign(o, patch);
      const curSz = balloonSizeOf(o);
      setBalloonLook({ ...o, size: curSz });
      if (all.firstChild.checked) {
        const keys = new Set();
        for (const e of S.pages) for (const x of e.objs) if (x.balloon) {
          Object.assign(x, { color: o.color, edge: o.edge, ink: o.ink, alpha: o.alpha ?? 1 });
          resizeBalloon(x, curSz);
          keys.add(e.key);
        }
        for (const k of keys) emit('objs', k);
      } else {
        emit('objs', S.pages.find(e => e.objs.includes(o))?.key);
      }
      paintLook();
    };
    const paintLook = () => { pc.setAttribute('fill', o.color || 'none'); pc.setAttribute('fill-opacity', String(o.alpha ?? 1)); if (opRow) { opR.value = Math.round((o.alpha ?? 1) * 100); opOut.textContent = opR.value + '%'; opRow.hidden = !o.color; } if (szRow) { const d = balloonSizeOf(o); szR.value = String(d); szOut.textContent = d + ' pt'; } pc.setAttribute('stroke', o.edge); pt.setAttribute('fill', o.ink); pt.textContent = bLabel(o); pt.setAttribute('font-size', bLabel(o).length > 2 ? 10 : 14); };
    // how solid the fill is: 100 % hides the drawing under it; lower lets the text behind show through (2.43.9)
    const opOut = el('output', { class: 'look-val' }), opR = el('input', { type: 'range', min: 10, max: 100, step: 5, value: Math.round((o.alpha ?? 1) * 100), 'aria-label': 'Fill strength', 'data-look': 'alpha' });
    let opRow = null, szRow = null;
    opR.addEventListener('input', () => { opOut.textContent = opR.value + '%'; setLook({ alpha: +opR.value / 100 }); });
    opRow = el('div', { class: 'isir-lrow', 'data-look-row': 'alpha' }, el('span', { text: 'Strength' }), opR, opOut);
    const szOut = el('output', { class: 'look-val' }), szR = el('input', { type: 'range', min: 8, max: 64, step: 1, value: String(balloonSizeOf(o)), 'aria-label': 'Balloon size', 'data-look': 'size' });
    szR.addEventListener('input', () => { szOut.textContent = szR.value + ' pt'; setLook({ size: +szR.value }); });
    szRow = el('div', { class: 'isir-lrow', 'data-look-row': 'size' }, el('span', { text: 'Size' }), szR, szOut);
    const row = (label, key, none) => el('div', { class: 'isir-lrow' }, el('span', { text: label }), swatches(COLS, o[key] ?? null, (c) => setLook({ [key]: c }), none));
    look.append(el('summary', {}, preview, el('span', { text: 'Balloon look' })),
      el('div', { class: 'isir-presets' }, ...PRESETS.map(([l, v]) => el('button', { type: 'button', class: 'cam-chip isir-preset', 'data-preset': l, text: l, onclick: () => { setLook({ alpha: 1, ...v }); look.querySelectorAll('.isir-lrow').forEach(r => r.remove()); look.append(row('Fill', 'color', true), row('Outline', 'edge'), opRow, row('Number', 'ink'), szRow, all); } }))),
      row('Fill', 'color', true), row('Outline', 'edge'), row('Number', 'ink'), opRow, szRow, all);
    all.firstChild.addEventListener('change', () => { if (all.firstChild.checked) setLook({}); });
    paintLook();
    // its number (1.19.0: another one, and the ones between make room), and its label: anything you type (A1, 12-2 …); empty = the number
    const auto = () => String(o.n) + (o.sub || '');
    const lab = el('input', { class: 'field isir-label', value: o.label || '', placeholder: auto(), 'aria-label': 'Balloon label', 'data-spec': 'label', autocomplete: 'off', autocapitalize: 'off', maxlength: 8 }), two = el('p', { class: 'hint warn', 'data-isir': 'twice', role: 'status' });
    const named = () => { const t = $('#sheetTitle'); if (t) t.textContent = `Balloon ${bLabel(o)}`; two.hidden = !twice(o); two.textContent = `Balloon ${bLabel(o)} is on the drawing twice: give one of them another number or label.`; paintLook(); upd(); };
    lab.addEventListener('input', () => { touch(); const v = lab.value.trim(); if (v && v !== auto()) o.label = v; else delete o.label; named(); emit('objs', page()?.key); });
    const no = o.free || o.sub ? null : el('input', { class: 'field', inputmode: 'numeric', value: String(o.n), 'aria-label': 'Balloon number', 'data-spec': 'number', autocomplete: 'off', maxlength: 4 });
    no?.addEventListener('change', () => { const v = parseInt(no.value, 10); if (v > 0 && v !== o.n) { touch(); const from = o.n; if (moveNumber(o, v)) { emit('objs', page()?.key); redrawAll(); toast(`Balloon ${from} is now ${o.n}; the others moved up to make room.`); } } no.value = String(o.n); lab.placeholder = auto(); named(); });
    const labRow = el('div', { class: 'pm-bates' }, no ? el('label', { class: 'pm-f' }, el('span', { text: 'Number' }), no) : '', el('label', { class: 'pm-f' }, el('span', { text: 'Label, if not the number' }), lab));
    const old = o.fitNote && !sp.fit ? o.fitNote : '', iso = sp.fit && !o.iso && sp.unit !== 'in' && fitLimits(num(sp.nom), sp.fit), L0 = limits(sp), off = iso && L0 && Math.abs(L0.hi - num(sp.nom) - iso.up) + Math.abs(L0.lo - num(sp.nom) - iso.lo) > 2e-4;
    const fromD = o.fromDrawing ? el('p', { class: 'hint isir-from', 'data-isir': 'from-drawing', text: `${o.fromScan ? 'Read from the scan (on this device – scans can be misread)' : 'Read from the drawing'}: “${o.fromDrawing}”${o.readAt ? ' (outlined in blue on the drawing)' : ''}${o.readNote ? ` – ${o.readNote}` : o.generalTol ? (sp.plus ? ` – general tolerance ± ${sp.plus}, ${S.isir?.genRead ? 'read from the title block' : 'as set in the ISIR table'}` : ' – no tolerance on it: type the title block’s general tolerance') : ''}${o.iso ? ` – ${sp.fit}: limits from ISO 286-2` : off ? ` – ISO 286-2 gives ${signed(iso.up)} / ${signed(iso.lo)} for ${sp.fit}; the drawing’s own limits are used` : old ? ` – fit ${old}: type its limits from the fit table` : ''}. Check it.` }) : null;
    const pick = el('button', { type: 'button', class: 'btn', 'data-act': 'balloon-pick', title: 'Drag a box around the dimension or note on the drawing: exactly that is read', html: icon('select') + '<span>Pick the text on the drawing</span>', onclick: () => pickText(o) });
    // how it was measured, and a remark: in the table and both exports (1.19.0)
    const note = (label, key, ph) => { const i = el('input', { class: 'field', value: o[key] || '', placeholder: ph, 'aria-label': label, 'data-isir-note': key, autocomplete: 'off', ...(key === 'method' ? { list: 'isirMethods' } : {}) }); i.addEventListener('input', () => { touch(); if (i.value.trim()) o[key] = i.value; else delete o[key]; }); return el('label', { class: 'pm-f' }, el('span', { text: label }), i); };
    const notes = el('div', { class: 'pm-bates' }, note('Method / gauge', 'method', 'e.g. CMM, micrometer'), note('Remarks', 'remark', ''), el('datalist', { id: 'isirMethods' }, ...[...new Set(balloons().map(x => x.o.method).filter(Boolean))].map(v => el('option', { value: v }))));
    // the balloon before and after this one
    const seq = balloons().map(x => x.o), at = seq.findIndex(x => x.id === o.id), step = (d) => { const n = seq[at + d]; if (n) toBalloon(n); else openIsir(); };
    const nav = el('div', { class: 'save-actions stick isir-nav' },
      el('button', { type: 'button', class: 'btn', 'data-act': 'balloon-prev', disabled: at < 1 || null, 'aria-label': 'Balloon before', text: '‹', onclick: () => step(-1) }),
      el('button', { type: 'button', class: 'btn' + (results ? ' primary' : ''), 'data-act': 'balloon-next', disabled: at === seq.length - 1 || null, text: at === seq.length - 1 ? 'Last one' : `Next: ${bLabel(seq[at + 1])} ›`, onclick: () => step(1) }),
      el('button', { type: 'button', class: 'btn', 'data-act': 'isir-open', 'aria-label': 'All balloons', title: 'All balloons', html: icon('list') + '<span>All</span>', onclick: () => openIsir() }),
      el('button', { type: 'button', class: 'btn' + (results ? '' : ' primary'), 'data-act': 'balloon-done', html: icon('check') + '<span>Done</span>', onclick: () => { closeSheet(); } }));
    const specRows = [labRow, two, el('div', { class: 'lbl', text: 'Characteristic' }), desc, el('div', { class: 'row' }, symB), fromD || '', pick, kinds, tolBox, mmBox, refBox], judged = [lim, offers, acts, sum, verdict];
    if (results) b.append(el('p', { class: 'isir-spec', 'data-isir': 'spec' }, el('b', { text: sp.desc || 'Characteristic' }), el('span', { text: specText(sp) })), ...judged, notes, el('div', { class: 'lbl', text: 'Specification' }), ...specRows, look, nav);
    else b.append(...specRows, ...judged, notes, look, nav);
    show(); named();
    if (!sp.desc && !opt.measure) setTimeout(() => desc.focus({ preventScroll: true }), 50);
  }, { kind: 'balloon', onClose: () => {
    offChange(gone);
    setTimeout(() => { if (S.balloonShown === o.id && (!$('#sheet[data-kind="balloon"]') || $('#sheet').hidden)) { S.balloonShown = null; redrawAll(); } }, 0); // (not when it opens again at once)
    emit('objs', page()?.key);
    // still ballooning: nothing stays selected, so the options show what the next tap puts down (Next / Sub / Custom)
    if (V.tool === 'balloon' && V.selected === o.id) select(null, null);
  } });
  if (opt.measure) { const c = [...document.querySelectorAll('#sheet [data-sample]')], i = c.find(x => !x.value) || c[0]; i?.focus({ preventScroll: true }); i?.scrollIntoView({ block: 'nearest' }); } // (in the tap itself: the iPhone opens its keys only then)
}
const signed = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + String(+Math.abs(v).toFixed(4));
const statsText = (t) => `${t.n} values · min ${t.min.toFixed(t.d)} · max ${t.max.toFixed(t.d)} · mean ${t.mean.toFixed(t.d + 1)}${t.ppk == null ? '' : ` · Ppk ${t.ppk.toFixed(2)} (overall, sample standard deviation${t.n < 30 ? '; few values: a rough guide' : ''})`}`;
// another balloon's sheet, its place on the drawing in view behind it
function toBalloon(o) { const i = S.pages.findIndex(p => p.objs.includes(o)); openBalloon(o, false, { measure: o.spec.kind !== 'ref' }); if (i >= 0) showOn(i, o); }
function showOn(i, o) { try { if (V.current !== i) scrollToPage(i); const pv = V.views.get(S.pages[i].key), sc = V.scroller; if (!pv) return; const [x, y] = pv.vp.convertToViewportPoint((o.rect[0] + o.rect[2]) / 2, (o.rect[1] + o.rect[3]) / 2), r = pv.el.getBoundingClientRect(), q = sc.getBoundingClientRect(), sh = $('#sheet').getBoundingClientRect(), low = sh.width > innerWidth * 0.9 ? Math.min(q.bottom, sh.top) : q.bottom, right = sh.width > innerWidth * 0.9 ? q.right : Math.min(q.right, sh.left);
  if (r.top + y < q.top + 20 || r.top + y > low - 20) sc.scrollTop += r.top + y - (q.top + low) / 2; if (r.left + x < q.left + 20 || r.left + x > right - 20) sc.scrollLeft += r.left + x - (q.left + right) / 2; } catch { } }

// ---------- the table ----------
const HEAD = [['part', 'Part no.'], ['rev', 'Revision'], ['drawing', 'Drawing no.'], ['supplier', 'Supplier'], ['lot', 'PO / lot'], ['inspector', 'Inspector'], ['equipment', 'Equipment'], ['date', 'Date']];
const count = (all) => { const c = { pass: 0, fail: 0, open: 0, check: 0, ref: 0 }; for (const { o } of all) c[result(o)]++; return c; };
const countText = (n, what, c) => `${n} ${what}${n === 1 ? '' : 's'} · ${c.pass} pass · ${c.fail} fail · ${c.open} not measured${c.check ? ` · ${c.check} to check` : ''}${c.ref ? ` · ${c.ref} reference` : ''}`;
export function openIsir(build) {
  if (build) lastBuild = build; build ||= lastBuild;
  renumber();
  if (!S.isir || !('part' in S.isir)) S.isir = { ...S.isir, part: '', rev: '', drawing: '', supplier: '', lot: '', inspector: '', equipment: '', date: (() => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; })() }; // (this place's day, not Greenwich's)
  let saved = false; const touch = () => { if (!saved) { checkpoint(); saved = true; } S.dirty = true; }; // (the header is a step of its own: Undo of a balloon does not empty it, 1.19.0)
  openSheet('ISIR – balloons', (b) => {
    const all = balloons(), H = S.isir, counts = count(all);
    const head = el('div', { class: 'pm-bates' }, ...HEAD.map(([k, l]) => { const i = el('input', { class: 'field', value: H[k] || '', 'aria-label': l, 'data-isir-h': k, autocomplete: 'off' }); i.addEventListener('input', () => { touch(); S.isir[k] = i.value; }); return el('label', { class: 'pm-f' }, el('span', { text: l }), i); }));
    const list = el('div', { class: 'isir-list' }), double = new Set(all.filter(({ o }) => twice(o)).map(({ o }) => bLabel(o)));
    if (!all.length) list.append(el('p', { class: 'hint', text: 'No balloons yet. Choose Balloon, then tap each dimension on the drawing – or let the app suggest them.' }));
    for (const { o, pi } of all) {
      const r = result(o), w = double.has(bLabel(o)) ? 'this number is there twice' : r === 'check' || problem(o.spec) ? why(o) : '';
      list.append(el('button', { type: 'button', class: 'isir-row ' + r, 'data-balloon': bLabel(o), onclick: () => openBalloon(o) },
        el('span', { class: 'isir-n', text: bLabel(o) }), el('span', { class: 'isir-d' }, `${o.spec.desc || 'Characteristic'} · ${specText(o.spec) || 'no spec yet'} · p.${pi + 1}`, w ? el('small', { text: w }) : ''), el('b', { class: 'isir-r', text: RES[r] })));
    }
    const initSz = all.length ? balloonSizeOf(all[0].o) : (balloonLook().size || 22);
    let szSnapped = false;
    const allSzOut = el('output', { class: 'look-val', text: initSz + ' pt' });
    const allSzIn = el('input', { type: 'range', min: 8, max: 64, step: 1, value: String(initSz), 'aria-label': 'Size for all balloons', 'data-isir': 'all-size' });
    allSzIn.addEventListener('input', () => {
      const v = +allSzIn.value;
      allSzOut.textContent = v + ' pt';
      if (!szSnapped) { checkpoint(); szSnapped = true; }
      resizeAllBalloons(v);
    });
    allSzIn.addEventListener('change', () => { szSnapped = false; });
    const allSzRow = el('div', { class: 'isir-lrow', style: 'margin:8px 0 4px' }, el('span', { text: 'Balloon size (all)' }), allSzIn, allSzOut);
    // the general tolerances: one place for the whole drawing
    const G = H.gen || {}, any = Object.values(G).some(v => String(v || '').trim()), redo = () => { for (const x of list.querySelectorAll('.isir-row')) { const { o, pi } = all.find(q => bLabel(q.o) === x.dataset.balloon) || {}; if (!o) continue; const r = result(o); x.className = 'isir-row ' + r; x.querySelector('.isir-d').textContent = `${o.spec.desc || 'Characteristic'} · ${specText(o.spec) || 'no spec yet'} · p.${pi + 1}`; x.querySelector('.isir-r').textContent = RES[r]; } sumLine.textContent = countText(all.length, 'balloon', count(all)); };
    const gen = el('details', { class: 'sug-tol', 'data-isir': 'general', open: any && H.genRead ? '' : null }, el('summary', { text: any && H.genRead ? 'General tolerances, read from the title block: check them' : 'General tolerances (for dimensions with none of their own)' }),
      el('div', { class: 'pm-bates' }, ...GEN.map(([k, l]) => { const i = el('input', { class: 'field', inputmode: 'decimal', value: G[k] || '', 'aria-label': `General tolerance ${l}`, 'data-gen': k, autocomplete: 'off' }); i.addEventListener('input', () => { touch(); setGeneral(k, i.value.trim()); redo(); }); return el('label', { class: 'pm-f' }, el('span', { text: `${l}  ±` }), i); })),
      el('p', { class: 'hint', text: 'By the number of decimals of the dimension. A change goes to every balloon that has no tolerance of its own.' }));
    const sumLine = el('div', { class: 'isir-sum', 'data-isir': 'summary', text: countText(all.length, 'balloon', counts) }), first = all.find(({ o }) => result(o) === 'open');
    b.append(el('button', { type: 'button', class: 'btn', 'data-act': 'isir-suggest', html: icon('search') + '<span>Suggest balloons for this page</span>', onclick: () => import('./autoballoon.js?v=1.19.0').then(m => m.openSuggest()) }), sumLine,
      all.length ? el('div', { class: 'row isir-tools' }, el('button', { type: 'button', class: 'btn small', 'data-act': 'isir-enter', disabled: first ? null : '', html: icon('edit') + '<span>Enter results</span>', onclick: () => first && toBalloon(first.o) }),
        el('button', { type: 'button', class: 'btn small', 'data-act': 'isir-order', text: 'Number in reading order', onclick: async () => { const n = await numberInOrder(); if (n) { openIsir(build); toast(`Numbered 1 to ${n} in reading order. Undo puts the old numbers back.`); } } })) : '',
      allSzRow, list, gen, el('div', { class: 'lbl', text: 'Report header' }), head,
      el('div', { class: 'save-actions pm-acts' },
        el('button', { type: 'button', class: 'btn primary big', 'data-act': 'isir-export', html: icon('save') + '<span>Export ISIR PDF</span>', onclick: () => exportIsir(build) }),
        el('button', { type: 'button', class: 'btn', 'data-act': 'isir-xlsx', html: icon('list') + '<span>Export Excel</span>', onclick: () => exportIsirXlsx() }),
        el('button', { type: 'button', class: 'btn', 'data-act': 'isir-import', html: icon('open') + '<span>Import measured values</span>', onclick: () => import('./isirimport.js?v=1.19.0').then(m => m.pickImport(() => openIsir(build))) })),
      el('p', { class: 'hint', text: 'Import: a CMM report or spreadsheet saved as .csv or .xlsx. What goes to which balloon is shown first.' }));
  }, { kind: 'isir' });
}

// ---------- export: the ballooned drawing + table pages ----------
const TABLE = 'PSIsirTable'; // marks the pages of the table in the file: exported again, the new table takes their place
export async function tableBytes(drawingBytes) {
  const doc = await PL.PDFDocument.load(drawingBytes, { updateMetadata: false }), mark = PL.PDFName.of(TABLE);
  for (let i = doc.getPageCount() - 1; i >= 0; i--) if (doc.getPageCount() > 1 && doc.getPage(i).node.get(mark)) doc.removePage(i);
  doc.registerFontkit(await fontkit());
  const ttf = async (n) => new Uint8Array(await (await fetch(`fonts/${n}.ttf`)).arrayBuffer());
  const F = await doc.embedFont(await ttf('LiberationSans-Regular'), { subset: true }), FB = await doc.embedFont(await ttf('LiberationSans-Bold'), { subset: true });
  const PW = 792, PH = 612, M = 30, ink = PL.rgb(0.1, 0.1, 0.12), grey = PL.rgb(0.45, 0.45, 0.5), line = PL.rgb(0.7, 0.7, 0.74);
  const col = { pass: PL.rgb(0.1, 0.55, 0.3), fail: PL.rgb(0.78, 0.12, 0.12), check: PL.rgb(0.7, 0.35, 0), open: grey, ref: grey };
  // letters this font lacks (⏥ ⟂ ↧, other scripts) from the fonts Save uses – a “?” in a report is a lost word (1.19.0)
  const has = new Set(F.getCharacterSet()), cache = new Map(), made = new Map(); let runsFor = null;
  const runs = async (t, f) => {
    t = String(t ?? '').replace(/[\u0000-\u001f]+/g, ' '); const k = (f === FB ? 'b' : 'r') + t; if (made.has(k)) return made.get(k); const out = [];
    for (const ch of t) { const own = has.has(ch.codePointAt(0)), q = out[out.length - 1]; if (q && q.own === own) q.t += ch; else out.push({ own, t: ch }); }
    const L = []; for (const q of out) { if (q.own) L.push({ text: q.t, font: f }); else { runsFor ||= (await import('./save.js?v=1.19.0')).textRunsFor; try { L.push(...await runsFor(doc, cache, { family: 'sans', bold: f === FB, italic: false }, q.t)); } catch { L.push({ text: '?'.repeat([...q.t].length), font: f }); } } }
    made.set(k, L); return L;
  };
  const wide = async (t, f, size) => (await runs(t, f)).reduce((w, r) => w + r.font.widthOfTextAtSize(r.text, size), 0);
  const put = async (p, t, x, y, size, f, color) => { for (const r of await runs(t, f)) { if (r.text) p.drawText(r.text, { x, y, size, font: r.font, color }); x += r.font.widthOfTextAtSize(r.text, size); } };
  const lines = async (t, f, size, w) => { // broken between words, a long word anywhere
    const out = []; let cur = ''; for (let word of String(t ?? '').trim().split(/\s+/)) { if (cur && await wide(cur + ' ' + word, f, size) <= w) { cur += ' ' + word; continue; } if (cur) out.push(cur); cur = ''; while (await wide(word, f, size) > w && [...word].length > 1) { let n = [...word]; while (n.length > 1 && await wide(n.join(''), f, size) > w) n = n.slice(0, -1); out.push(n.join('')); word = [...word].slice(n.length).join(''); } cur = word; }
    if (cur || !out.length) out.push(cur); return out; };
  const fitSize = async (t, f, size, w) => { const k = await wide(t, f, size); return k > w ? Math.max(4, size * w / k) : size; }; // (a number is never cut: set smaller)
  const all = balloons(), H = S.isir || {}, counts = count(all);
  const cols = [['No.', 28], ['Characteristic', 172], ['Specification', 118], ['Min', 47], ['Max', 47], ...Array.from({ length: SAMPLES }, (_, k) => [`#${k + 1}`, 47]), ['Result', 55], ['Page', 30]], LH = 11;
  const rows = [];
  for (const { o, pi } of all) {
    const L = limits(o.spec), r = result(o), vals = o.spec.kind === 'ref' ? [] : [...(o.actual || [])]; while (vals.length && String(vals[vals.length - 1] ?? '').trim() === '') vals.pop();
    const t = stats(o), extra = [r === 'check' || problem(o.spec) ? why(o) : '', o.method ? 'Method: ' + o.method : '', o.remark ? 'Remarks: ' + o.remark : '', t && t.n > SAMPLES || t?.ppk != null ? statsText(t) : ''].filter(Boolean);
    const d = await lines(o.spec.desc || '', F, 9, 166), sp = await lines(specText(o.spec), F, 9, 112), v = Math.ceil(vals.length / SAMPLES), ex = []; for (const x of extra) ex.push(...await lines(x, F, 7.5, 680));
    rows.push({ o, pi, L, r, vals, d, sp, ex, h: Math.max(d.length, sp.length, v, 1) * LH + 7 + ex.length * 9 });
  }
  const top = async () => { // the head of a page → where its rows start
    const p = doc.addPage([PW, PH]); p.node.set(mark, PL.PDFBool.True); let y = PH - M; sheets.push(p);
    p.drawText('Dimensional results (ISIR)', { x: M, y: y - 16, size: 16, font: FB, color: ink }); y -= 30;
    const W = (PW - 2 * M) / 4, hf = []; for (const [k, l] of HEAD) hf.push([l, await lines(H[k] || '—', FB, 9, W - 62)]);
    for (let i = 0; i < hf.length; i += 4) { const n = Math.max(...hf.slice(i, i + 4).map(q => q[1].length)); for (let j = i; j < i + 4; j++) { const x = M + (j - i) * W; p.drawText(hf[j][0] + ':', { x, y: y - 10, size: 8.5, font: F, color: grey }); for (const [q, t] of hf[j][1].entries()) await put(p, t, x + 56, y - 10 - q * LH, 9, FB, ink); } y -= n * LH + 5; }
    y -= 4; await put(p, countText(all.length, 'characteristic', counts), M, y - 10, 10, FB, counts.fail ? col.fail : counts.check ? col.check : ink); y -= 24;
    let x = M; for (const [h, w] of cols) { p.drawText(h, { x: x + 3, y: y - 12, size: 8.5, font: FB, color: ink }); x += w; }
    p.drawLine({ start: { x: M, y: y - 16 }, end: { x: PW - M, y: y - 16 }, thickness: 0.8, color: ink }); return [p, y - 16];
  };
  const sheets = []; let [p, y] = await top(), fresh = true;
  for (const { o, pi, L, r, vals, d, sp, ex, h } of rows) {
    if (y - h < M && !fresh) { [p, y] = await top(); } fresh = false;
    const X = (k) => M + 3 + cols.slice(0, k).reduce((q, c) => q + c[1], 0), cell = async (k, t, f, color, yy = y - 12.5) => { if (t !== '') await put(p, t, X(k), yy, await fitSize(t, f, 9, cols[k][1] - 5), f, color); };
    await cell(0, bLabel(o), FB, ink); for (const [i, t] of d.entries()) await put(p, t, X(1), y - 12.5 - i * LH, 9, F, ink); for (const [i, t] of sp.entries()) await put(p, t, X(2), y - 12.5 - i * LH, 9, F, ink);
    await cell(3, L?.lo == null ? '' : fmtL(L.lo, L), F, ink); await cell(4, L?.hi == null ? '' : fmtL(L.hi, L), F, ink);
    for (const [i, v] of vals.entries()) { const t = String(v ?? '').trim(), j = judge(o.spec, v), q = i % SAMPLES, yy = y - 12.5 - Math.floor(i / SAMPLES) * LH; if (!t) continue; if (vals.length > SAMPLES && i >= SAMPLES) { const n = String(i + 1); p.drawText(n, { x: X(5 + q) - 2, y: yy + 3, size: 5, font: F, color: grey }); await put(p, t, X(5 + q) + 5, yy, await fitSize(t, F, 9, cols[5 + q][1] - 11), F, j === 'fail' ? col.fail : j ? ink : col.check); } else await cell(5 + q, t, F, j === 'fail' ? col.fail : j ? ink : col.check, yy); } // (from the sixth on: its number small before it)
    await cell(5 + SAMPLES, RES[r], FB, col[r]); await cell(6 + SAMPLES, String(pi + 1), F, ink);
    let yy = y - 12.5 - (Math.max(d.length, sp.length, Math.ceil(vals.length / SAMPLES), 1) - 1) * LH; for (const t of ex) { yy -= 9; await put(p, t, X(1), yy, 7.5, F, grey); }
    y -= h; p.drawLine({ start: { x: M, y }, end: { x: PW - M, y }, thickness: 0.4, color: line });
  }
  sheets.forEach((p, i) => { const t = `Page ${i + 1} of ${sheets.length}`; p.drawText(t, { x: PW - M - F.widthOfTextAtSize(t, 9), y: PH - M - 14, size: 9, font: F, color: grey }); });
  doc.setTitle(`ISIR ${H.part || ''}`.trim()); doc.setProducer('PDF Vista');
  return doc.save();
}
// ---------- Excel: the table out ----------
function isirRows(XL) {
  const H = S.isir || {}, all = balloons(), counts = count(all), X = { S_HEAD: 1, S_BOLD: 4 };
  const rows = [[{ v: 'Dimensional results (ISIR)', s: X.S_BOLD }], []];
  for (let i = 0; i < HEAD.length; i += 2) rows.push([{ v: HEAD[i][1], s: X.S_BOLD }, H[HEAD[i][0]] || '', '', { v: HEAD[i + 1][1], s: X.S_BOLD }, '', H[HEAD[i + 1][0]] || '']);
  rows.push([], [{ v: countText(all.length, 'characteristic', counts), s: X.S_BOLD }], []);
  const parts = Math.max(SAMPLES, ...all.map(({ o }) => o.spec.kind === 'ref' ? 0 : (o.actual || []).reduce((n, v, i) => String(v ?? '').trim() ? i + 1 : n, 0))), many = all.some(({ o }) => stats(o)?.ppk != null) || parts > SAMPLES;
  const head = ['No.', 'Characteristic', 'Specification', 'Nominal', '+ tol', '− tol', 'Min', 'Max', 'Unit', ...Array.from({ length: parts }, (_, k) => `#${k + 1}`), ...(many ? ['Smallest', 'Largest', 'Mean', 'Ppk'] : []), 'Result', 'Page', 'Method', 'Remarks'];
  rows.push(head.map(v => ({ v, s: X.S_HEAD })));
  const nv = (v, unit) => { const x = num(v, unit), d = XL.decStyle(String(v ?? '')); return x == null ? (v ?? '') : d ? { v: x, s: d } : x; }, at = (v, d) => ({ v: +(+v).toFixed(8), s: d >= 1 && d <= 4 ? 5 + d : 0 });
  for (const { o, pi } of all) {
    const L = limits(o.spec), r = result(o), sp = o.spec, t = stats(o), m = num(sp.minus), tol = sp.kind === 'tol', red = (n) => { const q = typeof n === 'object' ? n : { v: n }; return { v: q.v, s: XL.failStyle(q.s) }; };
    const lowS = !tol || sp.minus === '' && sp.plus === '' ? '' : m == null ? (String(sp.minus ?? '').trim() || nv(sp.plus)) : /^\s*\+/.test(sp.minus) && m ? { ...at(-m, 0), s: XL.decStyle(sp.minus) } : nv(String(sp.minus).trim().replace(/^[-−]/, '')); // (− tol: how far below the nominal; above it: negative)
    rows.push([
      bLabel(o), { v: sp.desc || '', s: XL.S_WRAP }, { v: specText(sp), s: XL.S_WRAP }, tol || sp.kind === 'ref' ? nv(sp.nom, sp.unit) : '', tol ? nv(sp.plus) : '', lowS,
      L?.lo == null ? '' : at(L.lo, L.d), L?.hi == null ? '' : at(L.hi, L.d), sp.kind === 'attr' ? '' : sp.unit || '',
      ...Array.from({ length: parts }, (_, k) => { const v = sp.kind === 'ref' ? '' : (o.actual?.[k] ?? ''); const n = nv(v, sp.unit); return judge(sp, v) === 'fail' ? red(n) : n; }),
      ...(many ? [t ? at(t.min, t.d) : '', t ? at(t.max, t.d) : '', t ? at(t.mean, Math.min(4, t.d + 1)) : '', t?.ppk != null ? at(t.ppk, 2) : ''] : []),
      { v: RES[r], s: r === 'fail' ? 3 : r === 'pass' ? 2 : 0 }, pi + 1, o.method || '', { v: [r === 'check' || problem(sp) ? why(o) : '', o.remark || ''].filter(Boolean).join(' '), s: XL.S_WRAP }]);
  }
  if (many) rows.push([], ['Ppk: distance from the mean to the nearer limit, divided by 3 s (s = sample standard deviation of all values of the row). From 5 values and two limits on; a rough guide below 30 values.']);
  return { rows, widths: [12, 34, 24, 10, 9, 9, 10, 10, 6, ...Array(parts).fill(9), ...(many ? [9, 9, 9, 7] : []), 9, 6, 16, 28], freeze: 0 };
}
async function exportIsirXlsx() {
  if (!balloons().length) { toast('Place at least one balloon first.', true); return; }
  try {
    const XL = await import('./xlsx.js?v=1.19.0'), sh = isirRows(XL), blob = XL.makeXlsx([{ name: 'ISIR', ...sh, landscape: true }]);
    (await import('./panels.js?v=1.19.0')).offerFile(new Uint8Array(await blob.arrayBuffer()), `${reportName()}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '', 'Save the ISIR workbook');
  } catch (e) { console.error(e); toast('The Excel file could not be made: ' + (e.message || e), true); }
}
const reportName = () => `${baseName(S.fileName || 'drawing').replace(/( - ISIR)+$/, '')} - ISIR`;
async function exportIsir(build) {
  if (!balloons().length) { toast('Place at least one balloon first.', true); return; }
  closeSheet();
  const r = await build({ skipRedactConfirm: false, compress: null }); if (!r) return;
  try {
    const bytes = await tableBytes(r.bytes);
    (await import('./panels.js?v=1.19.0')).offerFile(bytes, `${reportName()}.pdf`, 'application/pdf', '', 'Save the ISIR report');
  } catch (e) { console.error(e); toast('The ISIR PDF could not be made: ' + (e.message || e), true); }
}
