// What a balloon asks for and what was measured (1.19.0, out of isir.js): the limits, the judging, the words for both, and a dimension's text read into
// a spec. Plain data in and out, no page and no screen: tests/audit-isir.mjs goes through it value by value.
// The rule here: what cannot be read or judged is never a pass – it is “check”, with the reason.
import { fitLimits } from './fits.js?v=1.20.0';
export { fitLimits };

// a number as it was typed: 25.05 · 25,05 · −0.03 (the drawing's minus) · for angles also 30°15'
export function num(v, unit) {
  let s = String(v ?? '').trim().replace(/^[−–‑]/, '-'); if (!s) return null;
  const m = unit === '°' && /^([-+]?)(\d+(?:[.,]\d+)?)\s*°\s*(?:(\d+(?:[.,]\d+)?)\s*['′’]\s*)?(?:(\d+(?:[.,]\d+)?)\s*["″”]\s*)?$/.exec(s);
  if (m) { const d = (x) => +String(x || 0).replace(',', '.'); return (m[1] === '-' ? -1 : 1) * (d(m[2]) + d(m[3]) / 60 + d(m[4]) / 3600); }
  s = s.replace(',', '.'); return /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(s) ? +s : null;
}
const typed = (v) => String(v ?? '').trim();
// a letter of a drawing font the PDF does not name (a frame's symbol): no text
export const NAMELESS = /[\u0000-\u001f\ue000-\uf8ff\ufffd]+/g;
// the lower deviation: 0.05 and -0.05 are both 0.05 below; only a written + (+0.02) is above the nominal
const lower = (s, m) => /^\+/.test(typed(s)) ? m : -Math.abs(m);
// decimals written in a value ("4.500" → 3): limits keep them, so 4.500 is not shown as 4.5
const decs = (...v) => Math.min(6, Math.max(0, ...v.map(x => (/[.,](\d+)$/.exec(typed(x))?.[1] || '').length)));
// what is wrong with a spec, in words ('' when nothing is): with one of these no value is judged
export function problem(sp) {
  const bad = (k, name) => typed(sp[k]) && num(sp[k], sp.unit) == null ? `${name} “${typed(sp[k])}” is not a number.` : '';
  if (sp.kind === 'minmax') { const e = bad('min', 'The minimum') || bad('max', 'The maximum'), lo = num(sp.min, sp.unit), hi = num(sp.max, sp.unit); return e || (lo != null && hi != null && lo > hi ? 'The minimum is larger than the maximum.' : ''); }
  if (sp.kind !== 'tol') return '';
  const e = bad('nom', 'The nominal') || bad('plus', 'The + tolerance') || bad('minus', 'The − tolerance'); if (e) return e;
  const p = num(sp.plus), m = num(sp.minus);
  if (p != null && p < 0 && m == null) return 'The + tolerance is below the nominal: type the − tolerance too.';
  if (p == null && m != null && lower(sp.minus, m) > 0) return 'The − tolerance is above the nominal: type the + tolerance too.';
  return p != null && m != null && lower(sp.minus, m) > p ? 'The tolerances are the wrong way round: the lower limit is above the upper one.' : '';
}
// the limits a value must fall in → { lo, hi, d: decimals to show }; null when the spec has none to judge by
export function limits(sp) {
  if (problem(sp)) return null;
  if (sp.kind === 'minmax') { const lo = num(sp.min, sp.unit), hi = num(sp.max, sp.unit); return lo == null && hi == null ? null : { lo, hi, d: decs(sp.min, sp.max) }; }
  if (sp.kind !== 'tol') return null;
  const n = num(sp.nom, sp.unit), p = num(sp.plus), m = num(sp.minus);
  if (n == null || p == null && m == null) return null; // (no tolerance typed: nothing to judge against yet – never "exactly the nominal")
  return { lo: m == null ? n - p : n + lower(sp.minus, m), hi: p == null ? n : n + p, d: decs(sp.nom, sp.plus, sp.minus) };
}
const fmt = (v) => (v == null ? '' : String(+(+v).toFixed(6)));
export { fmt };
export const fmtL = (v, L) => v == null ? '' : L?.d ? (+v).toFixed(L.d) : fmt(v);
// one measured value → 'pass' | 'fail' | null (not entered / cannot be judged)
export function judge(sp, v) {
  if (sp.kind === 'attr') return v === 'OK' ? 'pass' : v === 'NG' ? 'fail' : null;
  const L = limits(sp), x = num(v, sp.unit); if (!L || x == null) return null;
  const e = 1e-9; return (L.lo == null || x >= L.lo - e) && (L.hi == null || x <= L.hi + e) ? 'pass' : 'fail';
}
export const filled = (o) => (o.actual || []).filter(v => typed(v) !== '');
// a balloon → 'pass' | 'fail' | 'open' (nothing measured) | 'check' (measured, but something cannot be judged) | 'ref'
export function result(o) {
  if (o.spec.kind === 'ref') return 'ref';
  const r = filled(o).map(v => judge(o.spec, v)); return r.includes('fail') ? 'fail' : !r.length ? 'open' : r.includes(null) ? 'check' : 'pass';
}
export const RES = { pass: 'PASS', fail: 'FAIL', open: '—', check: 'CHECK', ref: 'REF' };
// why there is no verdict, in words ('' when there is nothing to say)
export function why(o) {
  const sp = o.spec, e = problem(sp); if (e) return e;
  if (sp.kind === 'ref' || !filled(o).length) return '';
  if (sp.kind !== 'attr' && !limits(sp)) return 'No tolerance yet: the values cannot be judged.';
  const v = filled(o).find(v => judge(sp, v) == null); return v == null ? '' : sp.kind === 'attr' ? `“${typed(v)}” is neither OK nor NG.` : `“${typed(v)}” is not a number.`;
}
// several parts measured: smallest, largest, mean, and Ppk (5 values or more, both limits): the distance from the mean to the nearer limit over 3 s,
// s the sample standard deviation of all the values – the overall index; Cpk would need the spread within subgroups, which is not known here
export function stats(o) {
  if (o.spec.kind === 'attr' || o.spec.kind === 'ref') return null; const x = filled(o).map(v => num(v, o.spec.unit)); if (x.length < 2 || x.includes(null)) return null;
  const n = x.length, mean = x.reduce((a, b) => a + b, 0) / n, s = Math.sqrt(x.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)), L = limits(o.spec), d = Math.max(L?.d || 0, decs(...filled(o)));
  return { n, min: Math.min(...x), max: Math.max(...x), mean, s, d, ppk: n >= 5 && L?.lo != null && L.hi != null && s > 1e-12 ? Math.min(L.hi - mean, mean - L.lo) / (3 * s) : null };
}
export function specText(sp) {
  const u = sp.unit || '', bare = (v) => typed(v).replace(',', '.').replace(/^[-+−–‑]\s*/, ''); // (the decimals as they were typed: ± 0.10 stays ± 0.10)
  if (sp.kind === 'ref') return `${sp.nom || ''} ${u} (basic / ref.)`.trim();
  if (sp.kind === 'attr') return 'Pass / fail check';
  if (sp.kind === 'minmax') return !typed(sp.max) && typed(sp.min) ? `min ${sp.min} ${u}`.trim() : !typed(sp.min) && typed(sp.max) ? `max ${sp.max} ${u}`.trim() : `${sp.min || '–'} … ${sp.max || '–'} ${u}`.trim();
  if (!typed(sp.nom)) return '';
  const p = num(sp.plus), m = num(sp.minus), head = typed(sp.nom) + (sp.fit ? ' ' + sp.fit : '');
  if (problem(sp)) return `${head} ${[typed(sp.plus), typed(sp.minus)].filter(Boolean).join(' / ')} ${u}`.replace(/\s+/g, ' ').trim();
  const tol = p == null && m == null ? '' : p != null && p >= 0 && (m == null || lower(sp.minus, m) === -p) ? ` ± ${bare(sp.plus)}` : ` ${p ? (p < 0 ? '−' : '+') : ''}${bare(sp.plus) || 0} / ${m ? (lower(sp.minus, m) > 0 ? '+' : '−') : ''}${bare(sp.minus) || 0}`;
  return `${head}${tol} ${u}`.trim();
}

// ---------- a dimension's text → a spec ----------
const NUM = '[-+]?(?:\\d+(?:[.,]\\d*)?|[.,]\\d+)', ZONE = '[A-Za-z]{1,2}\\d{1,2}';
const n2 = (v) => v == null ? null : +String(v).replace(/\s/g, '').replace(',', '.');
const clean = (v) => String(v).replace(',', '.').replace(/^\+/, '');
const side = (v) => String(v).replace(/\s/g, '').replace(',', '.').replace(/^[-+]/, ''); // (a tolerance without its sign, its decimals kept)
// the frame of a geometric tolerance: its symbol (or none, when that is drawn), the zone, a modifier, the datums → { val, datums }
const SYM = '⏤⏥○⌭⌒⌓∠⟂⊥∥⌖◎⌯↗⌰', DAT = '[A-HJ-NPR-Z]', MOD = '(?:[ⓂⓁⓅⓈ]|\\([MLPS]\\)|M(?=\\s))?';
export function frame(t) {
  t = String(t).replace(NAMELESS, ' ').replace(/\|/g, ' ').replace(/\s+/g, ' ').trim(); let m;
  if ((m = new RegExp(`^[${SYM}]\\s*((?:S?[Ø⌀])?\\s*(?:\\d+(?:[.,]\\d+)?|[.,]\\d+))\\s*${MOD}\\s*((?:${DAT}(?![a-z])[\\s-]*${MOD}\\s*)*)$`).exec(t))) return { val: m[1].trim(), datums: m[2].trim() };
  // no symbol: only with a datum behind it, one letter each (0.02 A · Ø.010 M A B); MIN, TYP, OD, IN are words, R, X, F, S mean something else
  if ((m = new RegExp(`^((?:[Ø⌀])?\\s*(?:0?[.,]\\d+|\\d[.,]\\d+))\\s*${MOD}\\s+((?![RXFS]$)${DAT}(?:(?:\\s*-\\s*|\\s+)${DAT}){0,2})$`).exec(t)) && (/^[Ø⌀]?\s*0?[.,]/.test(m[1]) ? !/^[VWLN]$/.test(m[2]) || /[Ø⌀]/.test(m[1]) : /^[A-H]/.test(m[2]))) return { val: m[1].trim(), datums: m[2] }; // (5.0 V, 0.5 L: volts and litres)
  return null;
}
const WORDS = /\s+\(?(?:TYP|THRU|THROUGH|O\.?D|I\.?D|DIA|BORE|THK|LG|LONG|DEEP|DP|AF|SQ|HEX|CRS|CL|NOM|(?:\d+\s*)?(?:PLCS?|PLACES)|\d+\s*X)\.?\)?$/i;
// "Ø25.00 ±0.05", "25 +0.1/-0.05", "50 f7 -0.025/-0.050", "24.95-25.05", "(40)", "M12x1.5-6H", "45° ±1°", "2X R3", "2 x 45°", "⏥ 0.05" → a spec (or null)
export function parseDim(raw) {
  const t = String(raw || '').replace(NAMELESS, ' ').replace(/[−–—‐‑]/g, '-').replace(/\+\s*\/\s*-|\+-(?=\s*\d)/g, '±').replace(/\s+/g, ' ').trim();
  if (!t || !/\d/.test(t)) return null;
  const own = t.replace(/\s*\[[^\]]*\]?$/, '').trim() || t; // (without its second unit: 50.8 ±0.15 [2.000 ±.006])
  if (!/\d/.test(own)) return null;
  const inch = /(^|[\s±+\-/ØR⌀(])\.\d/.test(own), unit = /°/.test(own) ? '°' : /\b(in|inch|IN|INCH)\b|["″”]/.test(own) ? 'in' : /\b(mm|MM)\b/.test(own) ? 'mm' : inch ? 'in' : null; // .500, ±.005: inch drawings
  const desc = t.replace(/\s*\b(mm|in|inch)\b/g, '').trim(); // (whole words: the "in" of "min" stays)
  { const f = frame(own); if (f) return { desc, kind: 'minmax', min: '', max: f.val.replace(/[^\d.,]/g, '').replace(',', '.'), unit: inch ? 'in' : null }; }
  // threads: a pass / fail check
  if (/\bM\d+(?:[.,]\d+)?(?:\s*[xX×]\s*\d+(?:[.,]\d+)?)?|\d+\/\d+-\d+\s*UN|\bUN[CFEFS]\b|\bNPT\b|\bG\s?\d\/\d|\bTr\s?\d+\s*[xX×]|\bSAE-?\s?\d+\b|\bORB\b/.test(t)) return { desc, kind: 'attr' };
  let m;
  // reference: (40) or 40 REF; basic: 40 BSC
  if ((m = new RegExp('^\\(\\s*[ØR⌀]?\\s*(' + NUM + ')\\s*\\)$').exec(own.replace(/^\d+\s*[xX]\s*/, ''))) || (m = new RegExp('(' + NUM + ')\\s*°?\\s*(?:REF|BSC|BASIC)\\b', 'i').exec(own))) return { desc, kind: 'ref', nom: clean(m[1]), unit };
  // a chamfer: 2 x 45°, 0.5±0.1 x 45°, 4X 1 x 45° – its length is the dimension; "2X 45°" is two angles of 45°
  if ((m = new RegExp('^(?:\\d+\\s?[X×]\\s+)?(' + NUM + ')\\s*(?:±\\s*(' + NUM + ')\\s*)?(?:mm|in)?["″”]?\\s*[xX×]\\s*\\d+(?:[.,]\\d+)?\\s*°').exec(own)) && !/^\d+[xX×]\s+\d+(?:[.,]\d+)?\s*°/.test(own) || (m = new RegExp('^\\d+\\s*°\\s*[xX×]\\s*(' + NUM + ')(?:\\s*±\\s*(' + NUM + '))?$').exec(own)))
    return { desc, kind: 'tol', nom: clean(m[1]), plus: m[2] ? clean(m[2]) : '', minus: '', unit: inch ? 'in' : null, ...(m[2] ? {} : { general: true }) };
  const body = own.replace(/^\d+\s*[xX×]\s*/, '').replace(/^(?:(?:S?[Ø⌀]|DIA\.?|SR|CR|R|□|[⌴⌵↧])\s*)+/i, '').replace(/["″”]/g, (c, i, s) => /°/.test(s) ? c : ''), bare = body.replace(WORDS, '').replace(WORDS, '').replace(/(\d)\s*(?:mm|MM|in|IN)$/, '$1').trim();
  // degrees and minutes: 30° ±0°30', 45°15' ±30'
  if ((m = /^(\d+(?:[.,]\d+)?)\s*°\s*(?:(\d+)\s*['′’]\s*)?±\s*(?:(\d+(?:[.,]\d+)?)\s*°\s*)?(?:(\d+)\s*(?:['′’]|$))?/.exec(body)) && (m[2] || m[4])) { const d = (a, b) => String(+(+(a || '0').replace(',', '.') + (b || 0) / 60).toFixed(4)); return { desc, kind: 'tol', nom: d(m[1], m[2]), plus: d(m[3], m[4]), minus: '', unit: '°' }; }
  // nominal ± tol (1,250 ±5: a thousand and its comma, not 1.25)
  if ((m = new RegExp('^(' + NUM + ')\\s*°?\\s*(?:(' + ZONE + ')\\s*)?\\(?\\s*±\\s*(' + NUM + ')(?:\\s*(PSI|psi|bar|kPa|MPa|N·?m|Nm|lbf?·?ft|ft·?lbf?|in·?lbf?|kN|rpm|RPM|°C|°F|kg|lbs?|µm|um|kW|Hz)(?![A-Za-z]))?').exec(body))) return { desc, kind: 'tol', nom: /^\d{1,3},\d{3}$/.test(m[1]) && !/,/.test(m[3]) ? m[1].replace(',', '') : clean(m[1]), plus: clean(m[3]), minus: '', unit: m[4] || unit, ...(m[2] ? { fit: m[2] } : {}) };
  // nominal +a / -b (stacked or in a row; a zero side written 0, standing on its own – "25 +0.1/0" – never the last digits of the number before it)
  if ((m = new RegExp('^(' + NUM + ')\\s*°?\\s*(?:(' + ZONE + ')\\s*)?\\(?(?:\\s*(\\+\\s*' + NUM + ')|\\s+(0(?:[.,]0*)?)(?![\\d.,]))(?:\\s*/?\\s*(-\\s*' + NUM + ')|(?:\\s*/\\s*|\\s+)(0(?:[.,]0*)?)(?![\\d.,]))').exec(body)))
    return { desc, kind: 'tol', nom: clean(m[1]), plus: side(m[3] ?? m[4]), minus: side(m[5] ?? m[6]), unit, ...(m[2] ? { fit: m[2] } : {}) };
  if ((m = new RegExp('^(' + NUM + ')\\s*°?\\s*(-\\s*' + NUM + ')\\s*/?\\s*(\\+\\s*' + NUM + ')').exec(body))) return { desc, kind: 'tol', nom: clean(m[1]), plus: side(m[3]), minus: side(m[2]), unit };
  // both on one side of the nominal: 50 -0.025/-0.050, 25 +0.05/+0.02 (a fit written out), the fit's own letters before it left in
  if ((m = new RegExp('^(' + NUM + ')\\s*(?:(' + ZONE + ')\\s*)?\\(?\\s*([-+]\\s*' + NUM + ')\\s*/?\\s*([-+]\\s*' + NUM + ')').exec(body)) && m[3][0] === m[4][0]) {
    const [hi, lo] = n2(m[3]) >= n2(m[4]) ? [m[3], m[4]] : [m[4], m[3]];
    return { desc, kind: 'tol', nom: clean(m[1]), plus: (n2(hi) < 0 ? '-' : '') + side(hi), minus: (n2(lo) > 0 ? '+' : '') + side(lo), unit, ...(m[2] ? { fit: m[2] } : {}) };
  }
  // one-sided: 0.025 MIN, MAX 3.2 (a plating thickness, a roughness)
  const rough = /^(Ra|Rz)\s*\d/.test(own), b1 = own.replace(/^(Ra|Rz)\s*/, ''); // (before "R" for a radius is taken off)
  if (rough && (m = new RegExp('^(' + NUM + ')\\s*(µm|um|µin)?\\s*(MAX)?\\.?$', 'i').exec(b1))) return { desc, kind: 'minmax', min: '', max: clean(m[1]), unit: m[2] || 'µm' }; // Ra 0.8: at most 0.8
  for (const b of [body, bare]) if ((m = new RegExp('^(' + NUM + ')\\s*(mm|in|µm|um)?\\s*(MIN|MAX)\\.?$', 'i').exec(b)) || (m = new RegExp('^(MIN|MAX)\\.?\\s*(' + NUM + ')\\s*(mm|in|µm|um)?$', 'i').exec(b))) {
    const [v, u, end] = /^(min|max)/i.test(m[1]) ? [m[2], m[3], m[1]] : [m[1], m[2], m[3]];
    return /min/i.test(end) ? { desc, kind: 'minmax', min: clean(v), max: '', unit: u || unit } : { desc, kind: 'minmax', min: '', max: clean(v), unit: u || unit };
  }
  // a value in a unit that is not a length (test pressure, torque, hardness, speed): the nominal, its unit kept
  const UNITS = 'PSI|psi|bar|kPa|MPa|Pa|N·?m|Nm|lbf?·?ft|ft·?lbf?|in·?lbf?|kN|N|rpm|RPM|°C|°F|kg|g|lb|lbs|µm|um|V|W|kW|Hz|s|min|h|l|L|ml|cc|%';
  if ((m = new RegExp('^(' + NUM + ')\\s*[-–]\\s*(' + NUM + ')\\s*(' + UNITS + '|HRC|HRB|HB|HV)\\b').exec(body)) && n2(m[2]) > n2(m[1])) return { desc, kind: 'minmax', min: clean(m[1]), max: clean(m[2]), unit: m[3] };
  if ((m = new RegExp('^(HRC|HRB|HB|HV)\\s*(' + NUM + ')\\s*[-–/]\\s*(' + NUM + ')').exec(body)) && n2(m[3]) > n2(m[2])) return { desc, kind: 'minmax', min: clean(m[2]), max: clean(m[3]), unit: m[1] };
  if ((m = new RegExp('^(' + NUM + ')\\s*(' + UNITS + ')(?![A-Za-z])\\s*$').exec(body))) return { desc, kind: 'tol', nom: clean(m[1]), plus: '', minus: '', unit: m[2], general: true };
  // limits: 24.95-25.05, 12.50/12.45, 12.5 TO 12.7 (close together; two whole numbers over a line are a fraction: 15/16)
  if ((m = new RegExp('^(' + NUM + ')\\s*([-/]|to)\\s*(?:[ØR⌀]\\s*)?(' + NUM + ')$', 'i').exec(bare)) && (m[2] !== '/' || /[.,]/.test(m[1] + m[3]))) {
    const [lo, hi] = n2(m[1]) <= n2(m[3]) ? [m[1], m[3]] : [m[3], m[1]], a = n2(lo), b = n2(hi), turned = lo !== m[1];
    if (b > a && b - a < (turned && m[2] === '-' ? Math.abs(a) * 0.03 : Math.max(1, Math.abs(a) * 0.2))) return { desc, kind: 'minmax', min: clean(lo), max: clean(hi), unit };
  }
  // an ISO fit (Ø8 H7): its limits come from the fit tables (withFit)
  if ((m = new RegExp('^(' + NUM + ')\\s*(' + ZONE + ')$').exec(bare))) return { desc, kind: 'tol', nom: clean(m[1]), plus: '', minus: '', unit, fit: m[2] };
  // a nominal alone (the title block's general tolerance applies)
  if ((m = new RegExp('^(' + NUM + ')\\s*°?$').exec(bare))) return { desc, kind: 'tol', nom: clean(m[1]), plus: '', minus: '', unit, general: true };
  return null;
}
// a pressure as a scan reads it (2.43.10): psi misread (osi, ps1, p5i, psl), and a thousands comma read as a point
// (4.500 psi – a pressure is not written to three decimals: 4500 psi)
export function psiFix(t) {
  t = t.replace(/(\d)\s*[oOpP0][sS5][iIl1!|]\b/g, '$1 psi').replace(/\b[oO0][sS5][iIl1!|]\b/g, 'psi');
  return t.replace(/\b(\d{1,3})[.,](\d{3})(?=\s*(?:psi|kpsi|lbf|lb|N|kN|kPa|bar)\b)/g, (m, a, b) => a + b);
}
// a line of text → { text, spec } (a dimension, words with a value, a part number, a name)
export function textSpec(t) {
  t = t.replace(/[–—](?=\s*\.?\d)/g, '-').replace(/[|_—–]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\b(\d{1,3})((?:,\d{3})+)(?=\s*(?:psi|[lI]bf|lb|kN|N\b|in²|in2|ft|\[|$)|,\d)/gi, (m, a, b) => a + b.replace(/,/g, ''));
  const plain = psiFix(t.replace(/\s*\[[^\]]*\]?/g, '').replace(/\b(inches|inch)\b\.?/gi, 'in').trim());
  // a part, drawing or order number: a marking, checked pass / fail (2.43.2)
  if (/\b[A-Za-z]{2,}[-_/]\d|\b(part|dwg|drawing|order)\s*(no\.?|number|#)|\bP\/N\b/i.test(plain) && !/[±Ø⌀]|\d\.\d/.test(plain.replace(/\b[A-Za-z]{2,}[-_/][\d.-]+/g, ''))) return { text: t, spec: { desc: plain, kind: 'attr' } };
  let spec = parseDim(t) || parseDim(plain);
  if (!spec) { const lab = /^([A-Za-z][A-Za-z .\/-]{3,}):\s*(.+)$/.exec(plain); if (lab) { spec = parseDim(lab[2]); if (spec) spec.desc = plain; } }
  // words before it (Bore diameter 4.500 in, Surface finish Ra 1.6, a cut word – sh Ra 1.6): read from the dimension on;
  // the words name it (2.43.2: before, "no dimension in it")
  if (!spec) { const k = plain.search(/\b(?:Ra|Rz)\s*\d|\b(?:MIN|MAX)\.?\s*\d|[Ø⌀]\s*\d|(?:^|\s)[-+]?\.?\d/); if (k > 0) { const rest = plain.slice(k).trim(), um = /\s*\b(in|mm)\.?$/.exec(rest); spec = parseDim(rest) || (um && parseDim(rest.slice(0, um.index))); if (spec && um && !spec.unit) spec.unit = um[1]; if (spec) spec.desc = /^[a-z]{1,3}\s/.test(plain) ? plain.replace(/^\S+\s+/, '') : plain; } }
  if (spec && !spec.unit && spec.kind !== 'attr') { const v = String(spec.nom || spec.max || spec.min || ''); const u = v && new RegExp(v.replace('.', '\\.') + '\\s*(psi|[lI]bf|kN|MPa|bar|N·?m|Nm|in²|in2|°F|°C|mm|in)\\b', 'i').exec(plain); if (u) spec.unit = u[1].replace(/^Ibf$/i, 'lbf').replace('in2', 'in²'); }
  // a rating in another unit (CONTACT AREA: 4.18 in^2, LOAD: 9850 lbf) and a range of temperature (-30/+212 °F)
  if (!spec) { let m; const nc = plain.replace(/(\d),(?=\d{3}\b)/g, '$1');
    if ((m = /:\s*([-+]?\d*\.?\d+)\s*(in\^?2|in²|mm\^?2|mm²|cm²|lbf|lbs?|kN|N|gpm|GPM|l\/min|in\^?3|in³)(?![A-Za-z])/.exec(nc))) spec = { desc: nc, kind: 'tol', nom: m[1].replace('+', ''), plus: '', minus: '', unit: m[2].replace(/\^?2$/, '²').replace(/\^?3$/, '³') };
    else if ((m = /(-\d+)\s*(?:\/|to|TO|\.\.+)\s*\+?(\d+)\s*(?:°\s*([FC])|([FC])\s*°)/.exec(nc))) spec = { desc: nc, kind: 'minmax', min: m[1], max: m[2], unit: '°' + (m[3] || m[4]) }; }
  if (!spec && /[A-Za-z]{3}/.test(plain) && !/\d/.test(plain)) spec = { desc: plain, kind: 'attr' };
  return { text: t, spec };
}
// a fit's limits from ISO 286-2, in mm, where they are known and the drawing itself gives none → the spec with them, or as it was. A letter's case is
// the difference between a hole and a shaft (H7, h7), so a scan's reading is never trusted with it: there the limits are only offered (scan)
export function withFit(sp, scan) {
  if (!sp?.fit || scan || sp.kind !== 'tol' || sp.unit === 'in' || typed(sp.plus) || typed(sp.minus)) return sp;
  const f = fitLimits(num(sp.nom), sp.fit); return f ? { ...sp, plus: f.plus, minus: f.minus, iso: true } : sp;
}
// the unit a drawing is in, from its own words (DIMENSIONS ARE IN INCHES), else from the way its dimensions are written (.750); '' when neither tells
export function unitOf(lines) {
  for (const t of lines) if (/DIMENSION|\bUNITS?\b|UNLESS OTHERWISE/i.test(t)) { const m = /\b(INCH(?:ES)?|MM|MILLIMET(?:ER|RE)S?)\b/i.exec(t); if (m) return /^I/i.test(m[1]) ? 'in' : 'mm'; }
  const all = lines.filter(t => /\d[.,]\d|(^|[^\d])\.\d/.test(t)).length, inch = lines.filter(t => /(^|[\s±+\-/ØR⌀(])\.\d{2,}/.test(t)).length; return inch >= 2 && inch >= all * 0.25 ? 'in' : '';
}
