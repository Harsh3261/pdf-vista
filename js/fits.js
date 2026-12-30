// ISO 286 limits for a fit written on a drawing (Ø50 f7), in mm. The base tables and the method are the ones of the owner's SPC Tools (FT_286, FT_RS,
// ftDev), where 591 of 594 limits agree with a published ISO 286-2 table (the other three are typos of that table) and r6 / s6 with two tables.
// Offered here: only the zones and sizes checked there. Everything else: null – the limits are typed.
const R = [[0, 3], [3, 6], [6, 10], [10, 18], [18, 30], [30, 50], [50, 80], [80, 120], [120, 180], [180, 250], [250, 315], [315, 400], [400, 500]];
const IT = {
  4: [3, 4, 4, 5, 6, 7, 8, 10, 12, 14, 16, 18, 20],
  5: [4, 5, 6, 8, 9, 11, 13, 15, 18, 20, 23, 25, 27],
  6: [6, 8, 9, 11, 13, 16, 19, 22, 25, 29, 32, 36, 40],
  7: [10, 12, 15, 18, 21, 25, 30, 35, 40, 46, 52, 57, 63],
  8: [14, 18, 22, 27, 33, 39, 46, 54, 63, 72, 81, 89, 97],
  9: [25, 30, 36, 43, 52, 62, 74, 87, 100, 115, 130, 140, 155],
  10: [40, 48, 58, 70, 84, 100, 120, 140, 160, 185, 210, 230, 250],
  11: [60, 75, 90, 110, 130, 160, 190, 220, 250, 290, 320, 360, 400] };
const ES = { d: [-20, -30, -40, -50, -65, -80, -100, -120, -145, -170, -190, -210, -230], e: [-14, -20, -25, -32, -40, -50, -60, -72, -85, -100, -110, -125, -135],
  f: [-6, -10, -13, -16, -20, -25, -30, -36, -43, -50, -56, -62, -68], g: [-2, -4, -5, -6, -7, -9, -10, -12, -14, -15, -17, -18, -20], h: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
const EI = { k: [0, 1, 1, 1, 2, 2, 2, 3, 3, 4, 4, 4, 5], m: [2, 4, 6, 7, 8, 9, 11, 13, 15, 17, 20, 21, 23], n: [4, 8, 10, 12, 15, 17, 20, 23, 27, 31, 34, 37, 40], p: [6, 12, 15, 18, 22, 26, 32, 37, 43, 50, 56, 62, 68] };
// lower deviation of shafts r and s, which change inside the size ranges above 50 mm: [up to and including mm, r, s]
const RS = [[3, 10, 14], [6, 15, 19], [10, 19, 23], [18, 23, 28], [30, 28, 35], [50, 34, 43], [65, 41, 53], [80, 43, 59], [100, 51, 71], [120, 54, 79], [140, 63, 92], [160, 65, 100], [180, 68, 108],
  [200, 77, 122], [225, 80, 130], [250, 84, 140], [280, 94, 158], [315, 98, 170], [355, 108, 190], [400, 114, 208], [450, 126, 232], [500, 132, 252]];
const range = (D) => R.findIndex(([a, b]) => D > a && D <= b);
// → { up, lo } in µm
export function deviations(letter, grade, D) {
  const r = range(D); if (r < 0 || !IT[grade]) return null;
  const it = IT[grade][r], low = letter.toLowerCase(), hole = letter !== low;
  if (!hole) {
    if (ES[low]) return { up: ES[low][r], lo: ES[low][r] - it };
    if (low === 'js') return { up: it / 2, lo: -it / 2 };
    if (low === 'r' || low === 's') { const q = RS.find(x => D <= x[0]), e = q && q[low === 'r' ? 1 : 2]; return q ? { up: e + it, lo: e } : null; }
    if (EI[low]) { const ei = low === 'k' && grade > 7 ? 0 : EI[low][r]; return { up: ei + it, lo: ei }; }
    return null;
  }
  if (ES[low]) { const ei = -ES[low][r]; return { up: ei + it, lo: ei }; }
  if (low === 'js') return { up: it / 2, lo: -it / 2 };
  if (EI[low]) {
    if ((low === 'k' || low === 'm' || low === 'n') && grade > 8) return null;
    const delta = r > 0 && (low !== 'p' || grade <= 7) && IT[grade - 1] ? it - IT[grade - 1][r] : 0;
    let es = -EI[low][r] + delta; if (low === 'm' && grade === 6 && r === 10) es = -9; // (ISO 286-1 special case: M6, 250–315 mm)
    return { up: es, lo: es - it };
  }
  return null;
}
const CHECKED = new Set('d6 e6 f5 f6 f7 g5 g6 g7 h5 h6 h7 h8 h9 h10 h11 js6 k5 k6 k7 m5 m6 m7 n5 n6 n7 p5 p6 E6 E7 F6 F7 F8 G6 G7 G8 H6 H7 H8 H9 H10 H11 JS7 K6 K7 K8 M6 M7 M8 N6 N7 N8 P6 P7 P8'.split(' ')); // over 3 up to 400 mm
const CHECKED_RS = new Set(['r6', 's6']); // up to 500 mm
const mm = (um) => (Math.abs(um) / 1000).toFixed(um % 1 ? 4 : 3);
// Ø50 f7 → { plus: '-0.025', minus: '0.050' } as the balloon's tolerance fields hold them (the − side counts below the nominal unless a + is written)
export function fitLimits(nominal, zone) {
  const D = +nominal, z = String(zone || '').trim(), m = /^([A-Za-z]{1,2})(\d{1,2})$/.exec(z); if (!m || !(D > 0)) return null;
  if (!(CHECKED.has(z) && D > 3 && D <= 400) && !(CHECKED_RS.has(z) && D <= 500)) return null;
  const d = deviations(m[1], +m[2], D); if (!d) return null;
  return { plus: d.up ? (d.up < 0 ? '-' : '') + mm(d.up) : '0', minus: d.lo ? (d.lo > 0 ? '+' : '') + mm(d.lo) : '0', up: d.up / 1000, lo: d.lo / 1000 };
}
