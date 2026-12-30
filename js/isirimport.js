// Measured values into the balloons (1.19.0, out of isir.js): a CMM report or spreadsheet (.csv, .xlsx) is read, what would go where is shown – which column
// is the balloon, which hold values, every balloon with its values and its verdict – and only then filled in. Nothing is left out without a word.
import { el } from './lib.js?v=1.19.0';
import { S, checkpoint, emit, bLabel } from './state.js?v=1.19.0';
import { openSheet, closeSheet, toast } from './ui.js?v=1.19.0';
import { icon } from './icons.js?v=1.19.0';
import { balloons } from './isir.js?v=1.19.0';
import { num, result, RES, why } from './isirspec.js?v=1.19.0';

const IS_BALLOON = /^(balloon|bubble)\s*(no|#|number)?\.?$/i, IS_LABEL = /^(no\.?|#|item(\s*no\.?)?|char(acteristic)?\s*(no|#|number)\.?|feature\s*(no|#)?\.?|label|id|ref)$/i;
const IS_VALUE = /^(actual|meas(ured)?|readings?|results?|values?|sample|part|piece)\s*(values?|results?)?\s*[#no. ]*\d*$|^(actual|meas\w*|reading)\b|^[smx#]\s*\d+$|^\d+$/i;
const NOT_VALUE = /(nom|tol|min|max|dev|upper|lower|usl|lsl|limit|spec|unit|desc|name|char|feature|page|small|large|mean|p?pk\b|\bno\b|number|size|\bby\b|date|time|temp|equip|gau?ge|method|remark|out of)/i, IS_VERDICT = /^(results?|status|verdict|pass|ok|judg)/i;
const OK = /^(ok|pass|passed|go|yes|y|1|true|✓|conform(s|ing)?)$/i, NG = /^(ng|fail|failed|no.?go|no|n|0|false|✗|x|nonconform(s|ing)?)$/i, NONE = /^(-+|–|—|n\/?a|nil|none)?$/i;

// a cell as a measured value: 25,01 → 25.01 · 1,250.5 → 1250.5 · 25.01 mm → 25.01 · −0.03 → -0.03; what is no number stays as it is written
export function cellValue(v, sp) {
  if (typeof v === 'number') return sp.kind === 'attr' ? (v === 1 ? 'OK' : v === 0 ? 'NG' : String(v)) : String(+v.toPrecision(12));
  const s = String(v ?? '').trim(); if (NONE.test(s)) return ''; if (sp.kind === 'attr') return OK.test(s) ? 'OK' : NG.test(s) ? 'NG' : s;
  let t = s.replace(/^[−–‑]/, '-').replace(/\s*(mm|in|inch|µm|um|°|"|″|deg)\.?$/i, ''); if (/^[-+]?\d{1,3}(,\d{3})+\.\d+$/.test(t)) t = t.replace(/,/g, ''); t = t.replace(/^\+/, '').replace(',', '.');
  return num(t) == null ? s : t;
}
// the rows without the lines above the table: the sign between the cells is the one most lines have (a title above it has none)
export function csvBody(text) {
  const L = text.replace(/^﻿/, '').split(/\r?\n/), head = L.slice(0, 15).filter(l => l.trim()), by = [';', '\t', ','].map(d => [d, head.filter(l => l.includes(d)).length]).sort((p, q) => q[1] - p[1])[0]; if (!by[1]) return text;
  let i = L.findIndex(l => l.split(by[0]).length > 1); while (i + 1 < L.length && L[i + 1].split(by[0]).length > L[i].split(by[0]).length && L[i].split(by[0]).filter(c => c.trim()).length < 2) i++; return L.slice(Math.max(0, i)).join('\n');
}
// which row is the heading, which column the balloon, which the values → { hi, label, values: [col], heads: [text] }
export function columns(rows) {
  const is = (r, re) => r.findIndex(v => re.test(String(v ?? '').trim())), top = rows.slice(0, 15);
  let hi = top.findIndex(r => is(r, IS_BALLOON) >= 0); if (hi < 0) hi = top.findIndex(r => is(r, IS_LABEL) >= 0 && r.filter(v => String(v ?? '').trim()).length > 1);
  const n = Math.max(0, ...rows.map(r => r.length)); if (hi < 0) { const c = [...Array(n).keys()].slice(1).filter(c => rows.some(r => String(r[c] ?? '').trim() !== '')); return { hi, label: 0, values: c, heads: Array.from({ length: n }, (_, c) => 'Column ' + String.fromCharCode(65 + c % 26)) }; }
  const h = Array.from({ length: n }, (_, c) => String(rows[hi][c] ?? '').trim()), label = is(h, IS_BALLOON) >= 0 ? is(h, IS_BALLOON) : is(h, IS_LABEL);
  let values = h.map((v, c) => c !== label && IS_VALUE.test(v) && !NOT_VALUE.test(v) && !IS_VERDICT.test(v) ? c : -1).filter(c => c >= 0), numbered = values.filter(c => /\d$/.test(h[c]));
  if (numbered.length && numbered.length < values.length) values = values.filter(c => numbered.includes(c) || /^(actual|meas|reading)/i.test(h[c])); // (“Piece” beside “Actual 1 …”: which part it is, not a value)
  if (values.some(c => /^(actual|meas|reading|value)/i.test(h[c]))) values = values.filter(c => !/^(part|piece|sample)$/i.test(h[c]));
  if (!values.length) values = h.map((v, c) => c !== label && IS_VERDICT.test(v) ? c : -1).filter(c => c >= 0);
  return { hi, label, values, heads: h.map((v, c) => v || 'Column ' + String.fromCharCode(65 + c % 26)) };
}
// → { fill: [{ o, label, vals, odd: [cells that are no value] }], unknown: [labels], twice: [labels], missing: [labels] }
export function plan(rows, C) {
  const by = new Map(), twice = new Set(); for (const { o } of balloons()) { const l = bLabel(o).toLowerCase(); if (by.has(l)) twice.add(l); else by.set(l, o); }
  const got = new Map(), unknown = [], both = new Set(), verdict = C.heads.findIndex((h, c) => c !== C.label && !C.values.includes(c) && IS_VERDICT.test(h));
  for (const r of rows.slice(C.hi + 1)) {
    const lab = String(r[C.label] ?? '').trim().replace(/^(balloon|bubble)\s*/i, '').replace(/\.0+$/, ''), key = lab.toLowerCase(); if (!lab) continue; const o = by.get(key);
    let cells = C.values.map(c => r[c] ?? ''); while (cells.length && NONE.test(String(cells[cells.length - 1]).trim())) cells.pop(); // (an empty place in the middle keeps its place)
    if (!o) { if (cells.length && /^\w{1,6}$/.test(lab) && !unknown.includes(lab)) unknown.push(lab); continue; } if (twice.has(key)) { both.add(bLabel(o)); continue; } if (o.spec.kind === 'ref') continue;
    if (!cells.length && o.spec.kind === 'attr' && verdict >= 0) cells = [r[verdict] ?? '']; if (!cells.length) continue;
    const g = got.get(o) || { o, label: bLabel(o), vals: [] }; g.vals.push(...cells.map(v => cellValue(v, o.spec))); got.set(o, g); // (a row for every part: one after the other)
  }
  const order = balloons().map(x => x.o), fill = [...got.values()].filter(g => g.vals.some(v => v !== '')).sort((p, q) => order.indexOf(p.o) - order.indexOf(q.o)); for (const g of fill) g.odd = g.vals.filter(v => v !== '' && (g.o.spec.kind === 'attr' ? !/^(OK|NG)$/.test(v) : num(v, g.o.spec.unit) == null));
  return { fill, unknown, twice: [...both], missing: balloons().filter(({ o }) => o.spec.kind !== 'ref' && !fill.some(g => g.o === o)).map(({ o }) => bLabel(o)) };
}
const names = (L, n = 8) => L.slice(0, n).join(', ') + (L.length > n ? '…' : '');
export function pickImport(back) {
  const inp = el('input', { type: 'file', accept: '.csv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', hidden: true });
  inp.addEventListener('change', async () => { const f = inp.files[0]; inp.remove(); if (f) await openImport(f, back); });
  document.body.append(inp); inp.click();
}
export async function openImport(file, back) {
  let rows;
  try {
    const X = await import('./xlsx.js?v=1.19.0'), u8 = new Uint8Array(await file.arrayBuffer()); if (u8[0] === 0xD0 && u8[1] === 0xCF) throw new Error('it is an old .xls file – save it as .xlsx or .csv first');
    rows = u8[0] === 0x50 && u8[1] === 0x4B ? await X.readXlsx(u8) : X.readCsv(csvBody(X.csvText ? X.csvText(u8) : new TextDecoder().decode(u8)), { raw: true }); // (values as written: 25.00 stays 25.00)
  } catch (e) { toast(`“${file.name}” could not be read: ${e.message || e}`, true); return; }
  rows = rows.filter(r => r && r.some(v => v !== '' && v != null)); if (!rows.length) { toast(`“${file.name}” is empty.`, true); return; }
  const C = columns(rows), used = C.heads.map((h, c) => ({ h, c })).filter(({ c }) => rows.some(r => String(r[c] ?? '').trim() !== ''));
  openSheet('Import measured values', (b) => {
    const list = el('div', { class: 'isir-list', 'data-imp': 'list' }), say = el('div', { 'data-imp': 'say' }), go = el('button', { type: 'button', class: 'btn primary', 'data-act': 'imp-fill' }); let P;
    const sel = el('select', { class: 'field', 'data-imp': 'label', 'aria-label': 'Column with the balloon number' }, ...used.map(({ h, c }) => el('option', { value: c, text: h }))); sel.value = String(C.label); sel.onchange = () => { C.label = +sel.value; C.values = C.values.filter(c => c !== C.label); paint(); };
    const chips = el('div', { class: 'sug-kinds', role: 'group', 'aria-label': 'Columns with measured values' }, ...used.map(({ h, c }) => el('button', { type: 'button', class: 'tg', 'data-col': c, text: h, onclick: () => { C.values = C.values.includes(c) ? C.values.filter(x => x !== c) : [...C.values, c].sort((p, q) => p - q); paint(); } })));
    const paint = () => {
      P = plan(rows, C); for (const x of chips.children) { x.hidden = +x.dataset.col === C.label; x.setAttribute('aria-pressed', String(C.values.includes(+x.dataset.col))); }
      list.replaceChildren(...P.fill.map(g => { const as = { ...g.o, actual: g.vals }, r = result(as), n = g.o.actual?.some(v => String(v ?? '').trim()), w = [r === 'check' ? why(as) : '', n ? 'replaces what is there now' : ''].filter(Boolean).join(' · '); return el('div', { class: 'isir-row ' + r, 'data-imp-row': g.label }, el('span', { class: 'isir-n', text: g.label }), el('span', { class: 'isir-d wrap' }, g.vals.map(v => v === '' ? '–' : v).join(' · '), el('small', { text: [g.o.spec.desc, w].filter(Boolean).join(' – ') })), el('b', { class: 'isir-r', text: RES[r] })); }));
      const T = [!C.values.length ? 'Tap the columns that hold the measured values.' : !P.fill.length ? 'No row matches a balloon: choose the column with the balloon numbers.' : '', P.unknown.length ? `Not on this drawing: ${names(P.unknown)}.` : '', P.twice.length ? `On the drawing twice, so not filled in: ${names(P.twice)}.` : '', P.fill.length && P.missing.length ? `No values for: ${names(P.missing)}.` : '', P.fill.some(g => g.odd.length) ? `Not a value: ${names([...new Set(P.fill.flatMap(g => g.odd.map(v => `“${v}” (${g.label})`)))], 4)}. It is filled in as written and marked to check.` : ''].filter(Boolean);
      say.replaceChildren(...T.map(t => el('p', { class: 'hint', text: t }))); go.disabled = !P.fill.length; go.innerHTML = icon('check') + `<span>Fill in ${P.fill.length} balloon${P.fill.length === 1 ? '' : 's'}</span>`;
    };
    go.onclick = () => {
      checkpoint(); for (const g of P.fill) g.o.actual = g.vals.slice(); S.dirty = true; emit('objs'); closeSheet(true); back?.();
      toast(`Measured values filled for ${P.fill.length} balloon${P.fill.length > 1 ? 's' : ''} (${names(P.fill.map(g => g.label), 12)}).${P.unknown.length ? ` Not on this drawing: ${names(P.unknown)}.` : ''}${P.missing.length ? ` No values for: ${names(P.missing)}.` : ''}`);
    };
    b.append(el('p', { class: 'hint', text: `“${file.name}”: check what goes where, then fill it in.` }), el('label', { class: 'pm-f' }, el('span', { text: 'Balloon number from' }), sel), el('div', { class: 'lbl', text: 'Measured values from' }), chips, say, list,
      el('div', { class: 'save-actions stick two' }, el('button', { type: 'button', class: 'btn', 'data-act': 'imp-cancel', text: 'Cancel', onclick: () => { closeSheet(true); back?.(); } }), go)); paint();
  }, { kind: 'isir-import' });
}
