// Balloons: limits, judging and reading (1.19.0). node tests/audit-isir.mjs [base]   (a second script: audit-isir-flow.mjs)
// The rule under test: what cannot be read or judged is never a pass.
//  1. limits and verdicts, value by value (f7 below the nominal, the drawing's minus, text that is no number, min above max …)
//  2. a dimension's text → its spec (85 ways of writing one)
//  3. ISO 286 limits: every zone offered against the published table the owner's SPC Tools was checked with
//  4. an invented drawing in mm and one in inches: a tap on each dimension, then Suggest: every spec right, nothing doubled, no tolerance frame and no
//     basic dimension with the title block's tolerance, units from the drawing
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || 'playwright').catch(() => import('/home/claude/deps/node_modules/playwright/index.mjs'));
const BASE = process.argv[2] || 'http://localhost:8080/', OUT = '/tmp/audit-isir'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); if (!c || process.env.V) console.log((c ? 'PASS ' : 'FAIL ') + m); }; const part = (name, from) => console.log(`${results.slice(from).every(Boolean) ? 'PASS' : 'FAIL'} ${name}: ${results.slice(from).filter(Boolean).length}/${results.length - from}`);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const open = async (file) => { const c = await b.newContext({ bypassCSP: true, viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' }), p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); await p.goto(BASE); await p.waitForFunction(() => window.__pdfstudio?.S); if (file) { await p.setInputFiles('#fileOpen', file); await p.waitForFunction(() => window.__pdfstudio.S.pages.length); await p.waitForTimeout(600); } return p; };
let p = await open(), from = 0;
const V = await p.evaluate(async () => (await (await fetch('version.json')).json()).version);
const lib = (fn, arg) => p.evaluate(async ([src, arg, v]) => { const I = await import(`./js/isir.js?v=${v}`), Sp = await import(`./js/isirspec.js?v=${v}`).catch(() => ({})), F = await import(`./js/fits.js?v=${v}`).catch(() => ({})), Su = await import(`./js/suggest.js?v=${v}`); return (0, eval)('(' + src + ')')({ ...I, ...Sp, ...F, ...Su }, arg); }, [fn.toString(), arg, V]);

// 1. limits and verdicts: [spec, [lo, hi], { value: verdict }, the balloon's verdict]
const T = (nom, plus, minus, unit = 'mm') => ({ kind: 'tol', nom, plus, minus, unit }), M = (min, max) => ({ kind: 'minmax', min, max, unit: 'mm' });
const J = [
  [T('50', '-0.025', '-0.050'), [49.95, 49.975], { '49.95': 'pass', '49.975': 'pass', '49.96': 'pass', '49.976': 'fail', '50.01': 'fail', '50': 'fail', '49.949': 'fail' }],
  [T('50', '-0.025', '0.050'), [49.95, 49.975], { '50.01': 'fail', '49.96': 'pass' }], [T('32', '+0.05', '+0.02'), [32.02, 32.05], { '32.03': 'pass', '32': 'fail', '32.01': 'fail', '31.99': 'fail' }],
  [T('25.4', '0.1', ''), [25.3, 25.5], { '25.3': 'pass', '25.5': 'pass', '25.501': 'fail', '25,45': 'pass', '25..4': null, '25.4 mm': null, '1,250.5': null, 'see note': null }], [T('0.1', '0.2', ''), [-0.1, 0.3], { '0.3': 'pass', '−0.1': 'pass', '0.3001': 'fail' }],
  [T('40', '0.1', '−0.05'), [39.95, 40.1], { '39.92': 'fail', '39.95': 'pass' }], [T('40', '0.1', '0.05mm'), null, { '39.92': null, '40': null }], [T('40', '0.1 mm', ''), null, { '40': null }], [T('40 mm', '0.1', ''), null, { '40': null }],
  [T('12.7', '', '0.05'), [12.65, 12.7], { '12.71': 'fail', '12.7': 'pass' }], [T('12.7', '0.1', '0'), [12.7, 12.8], { '12.69': 'fail' }], [T('25', '', ''), null, { '25': null }], [T('50', '-0.025', ''), null, { '49.97': null }], [T('50', '0.02', '+0.05'), null, { '50.03': null }],
  [M('12.50', '12.45'), null, { '12.47': null }], [M('3.0', ''), [3, null], { '2.999': 'fail', '3': 'pass', '99': 'pass' }], [M('', '0.8'), [null, 0.8], { '0.81': 'fail', '0.8': 'pass' }],
  [{ ...T('30', '0.5', ''), unit: '°' }, [29.5, 30.5], { "30°15'": 'pass', "30°31'": 'fail', '30.25°': 'pass' }], [{ kind: 'attr' }, null, { OK: 'pass', NG: 'fail', '25.05': null, ok: null }] ];
for (const [sp, L, vals] of J) {
  const got = await lib((A, [sp, vals]) => ({ L: A.limits(sp), v: vals.map(v => A.judge(sp, v)), each: vals.map(v => A.result({ spec: sp, actual: ['', v] })) }), [sp, Object.keys(vals)]), near = (a, c) => a == null ? c == null : c != null && Math.abs(a - c) < 1e-9, name = JSON.stringify([sp.nom ?? sp.min, sp.plus ?? sp.max, sp.minus]);
  ok(L ? got.L && near(L[0], got.L.lo) && near(L[1], got.L.hi) : !got.L, `limits ${name}: ${JSON.stringify(got.L)}, wanted ${JSON.stringify(L)}`);
  Object.entries(vals).forEach(([v, w], i) => { ok(got.v[i] === w, `${name} with ${v}: ${got.v[i]}, wanted ${w}`); ok(w ? got.each[i] === w : got.each[i] !== 'pass', `${name}, the balloon with ${v}: ${got.each[i]}`); });
}
{ const r = await lib((A) => [A.result({ spec: { kind: 'tol', nom: '25', plus: '0.1', minus: '' }, actual: ['25.05', '50..9'] }), A.result({ spec: { kind: 'tol', nom: '25', plus: '0.1', minus: '' }, actual: ['25.05', '', '25.0', '25', '25', '25.01', '25.02', '25.9'] }), A.specText({ kind: 'tol', nom: '50', plus: '-0.025', minus: '0.050', unit: 'mm' }), A.specText({ kind: 'tol', nom: '25.40', plus: '0.10', minus: '', unit: 'mm' }), A.stats?.({ spec: { kind: 'tol', nom: '10', plus: '0.3', minus: '' }, actual: ['10.1', '9.9', '10.0', '10.2', '9.8'] })]);
  ok(r[0] !== 'pass', `one value that cannot be read: not a pass (${r[0]})`); ok(r[1] === 'fail', 'the eighth value counts too'); ok(r[2] === '50 −0.025 / −0.050 mm', `f7 in words: ${r[2]}`); ok(r[3] === '25.40 ± 0.10 mm', `decimals as typed: ${r[3]}`);
  ok(r[4] && Math.abs(r[4].mean - 10) < 1e-9 && Math.abs(r[4].s - Math.sqrt(0.025)) < 1e-9 && Math.abs(r[4].ppk - 0.3 / (3 * Math.sqrt(0.025))) < 1e-9, `mean, s and Ppk of five values: ${JSON.stringify(r[4])}`); }
part('limits and verdicts', from); from = results.length;

// 2. text → spec: kind, then nominal/plus/minus or min/max, and the unit where the text shows it
const tol = (nom, plus = '', minus = '', unit) => ({ kind: 'tol', nom, plus, minus, unit }), mm = (min, max, unit) => ({ kind: 'minmax', min, max, unit }), ref = (nom) => ({ kind: 'ref', nom }), attr = { kind: 'attr' }, none = null;
const R = [['25.4 ±0.1', tol('25.4', '0.1')], ['25.40 ± 0.10', tol('25.40', '0.10')], ['25.4 +/-0.1', tol('25.4', '0.1')], ['25,4 ±0,1', tol('25.4', '0.1')], ['1.250 +.002/-.000', tol('1.250', '.002', '.000', 'in')], ['1.250 -.000/+.002', tol('1.250', '.002', '.000', 'in')], ['25 +0.1/0', tol('25', '0.1', '0')], ['25.4 0/-0.1', tol('25.4', '0', '0.1')], ['25.4 +0.1/−0.05', tol('25.4', '0.1', '0.05')],
  ['50 -0.025/-0.050', tol('50', '-0.025', '0.050')], ['25 +0.05/+0.02', tol('25', '0.05', '+0.02')], ['Ø45 f7 (-0.025/-0.050)', tol('45', '-0.025', '0.050')], ['Ø12 H7 +0.018/0', tol('12', '0.018', '0')], ['Ø63 H9 (+0.074 / 0)', tol('63', '0.074', '0')], ['50 f7', { ...tol('50'), fit: 'f7' }], ['Ø12H7', { ...tol('12'), fit: 'H7' }], ['Ø8 H7 THRU', { ...tol('8'), fit: 'H7' }],
  ['1.7500 +.0000', none], ['25.4 +0.10', none], ['40 -0.050', none], ['12.50/12.45', mm('12.45', '12.50')], ['12.45-12.50', mm('12.45', '12.50')], ['.7510-.7500', mm('.7500', '.7510', 'in')], ['12.5 TO 12.7', mm('12.5', '12.7')], ['Ø.7510 / Ø.7500', mm('.7500', '.7510', 'in')], ['15/16', none], ['1/2', none], ['1 1/2', none],
  ['3.0 MIN', mm('3.0', '')], ['.500 MIN', mm('.500', '', 'in')], ['MAX 3.2', mm('', '3.2')], ['.125 MIN THK', mm('.125', '', 'in')], ['R0.5 MAX', mm('', '0.5')], ['Ra 0.8', mm('', '0.8', 'µm')], ['1.250 TYP', tol('1.250')], ['Ø5.00 OD', tol('5.00')], ['4X Ø.281 THRU', tol('.281', '', '', 'in')], ['2X 8.5 (3 PLCS)', tol('8.5')], ['R.06', tol('.06', '', '', 'in')], ['SR10 ±0.2', tol('10', '0.2')],
  ['(25.4)', ref('25.4')], ['25.4 REF', ref('25.4')], ['2.500 BSC', ref('2.500')], ['2.500 BASIC', ref('2.500')], ['2 x 45°', tol('2')], ['0.5 x 45°', tol('0.5')], ['.030 X 45°', tol('.030', '', '', 'in')], ['2.0±0.2 x 45°', tol('2.0', '0.2')], ['4X 1 x 45°', tol('1')], ['2X 45°', tol('45', '', '', '°')], ['45° X .06', tol('.06', '', '', 'in')], ['30° ±0.5°', tol('30', '0.5', '', '°')], ["30° ± 0° 30'", tol('30', '0.5', '', '°')], ["45° 30' ±15'", tol('45.5', '0.25', '', '°')],
  ['⏥ 0.05', mm('', '0.05')], ['⟂ 0.02 A', mm('', '0.02')], ['⌖ Ø0.1 Ⓜ A B C', mm('', '0.1')], ['0.02 A', mm('', '0.02')], ['Ø.010 M A B', mm('', '.010', 'in')], ['\u0000 0.05', tol('0.05')], ['M12x1.75-6H', attr], ['1/4-20 UNC-2B', attr], ['G 1/4', attr], ['Tr 40x7', attr], ['50.8 ±0.15 [2.000 ±.006]', { ...tol('50.8', '0.15'), unit: null }], ['1.000 [25.4]', tol('1.000')], ['1.000" ±.005"', tol('1.000', '.005', '', 'in')], ['1,250 ±5', tol('1250', '5')],
  ['3000 PSI', tol('3000', '', '', 'PSI')], ['25 ±2 N·m', tol('25', '2', '', 'N·m')], ['58-62 HRC', mm('58', '62', 'HRC')], ['HC-2041', none], ['1.5:1', none]];
{ const got = await lib((A, L) => L.map(t => { const d = A.parseDim(t), m = A.textSpec(t)?.spec; return [d, m?.unit]; }), R.map(r => r[0]));
  R.forEach(([t, w], i) => { const [d] = got[i], g = d && { kind: d.kind, nom: d.nom ?? '', plus: d.plus ?? '', minus: d.minus ?? '', min: d.min ?? '', max: d.max ?? '', unit: d.unit ?? null, fit: d.fit }; ok(w === null ? !d : g && Object.entries(w).every(([k, v]) => v === undefined || k === 'unit' ? v === undefined || g.unit === v : g[k] === v), `“${t}” → ${JSON.stringify(g)}, wanted ${JSON.stringify(w)}`); });
  ok(got[R.findIndex(r => r[0] === '3.0 MIN')][1] == null, 'the IN of MIN is no unit');
  const u = await lib((A, L) => A.unitOf ? L.map(A.unitOf) : [], [['UNLESS OTHERWISE SPECIFIED', 'DIMENSIONS ARE IN INCHES'], ['ALL DIMENSIONS IN MM'], ['.750', '1.250 ±.005', '.125'], ['25.4', '30.0']]); ok(u.join() === 'in,mm,in,', `the drawing's unit: ${u.join()}`);
  const G = [[['.XX ±.01', '.XXX ±.005', 'ANGLES ±0.5°'], { 2: '.01', 3: '.005', a: '0.5' }], [["ANGULAR ±30'"], { a: '0.5' }], [["ANGULAR: ±0°30'"], { a: '0.5' }], [['.XX ±.01 .XXX ±.005 ANGLES ±1°'], { 2: '.01', 3: '.005', a: '1' }], [['2 PLACE DECIMALS ±.01', 'THREE PLACE DECIMAL ±.005'], { 2: '.01', 3: '.005' }], [['.XX +/- .01'], { 2: '.01' }], [['0.0 ±0.2', '0.00 ±0.05'], { 1: '0.2', 2: '0.05' }], [['X.X ±0.2', 'X.XX ±0.05'], { 1: '0.2', 2: '0.05' }]];
  const g = await lib((A, G) => G.map(L => A.generalTol(L.map((t, i) => ({ t, cx: 100, cy: 100 + 12 * i, w: 80, h: 8, a: 0 })))), G.map(x => x[0])), key = (o) => JSON.stringify(Object.entries(o).sort()); G.forEach(([L, w], i) => ok(key(g[i]) === key(w), `title block ${L.join(' | ')} → ${JSON.stringify(g[i])}`)); }
part('reading a dimension', from); from = results.length;

// 3. ISO 286-2 as published (µm, ranges 3–6 … 315–400 mm), as in the owner's SPC Tools; three values are typos of that table (the band is not the grade's)
const PUB = fs.readFileSync(new URL('./files/iso286.txt', import.meta.url), 'utf8').trim().split('\n'), TYPO = ['f6 7', 'E7 10', 'K6 1'], RANGES = [[3, 6], [6, 10], [10, 18], [18, 30], [30, 50], [50, 80], [80, 120], [120, 180], [180, 250], [250, 315], [315, 400]];
{ const Q = PUB.flatMap(l => { const [z, rest] = l.split(':'); return rest.split(',').map((v, i) => { const [up, lo] = v.trim().split('/').map(Number); return { z: z.trim(), i, D: (RANGES[i][0] + RANGES[i][1]) / 2, up, lo }; }); }).filter(q => !TYPO.includes(`${q.z} ${q.i}`));
  const g = await lib((A, Q) => Q.map(q => A.fitLimits?.(String(q.D), q.z)), Q); let bad = 0; Q.forEach((q, i) => { const f = g[i]; if (!(f && Math.abs(f.up * 1000 - q.up) < 1e-6 && Math.abs(f.lo * 1000 - q.lo) < 1e-6)) { bad++; if (bad < 4) console.log('  ', q, f); } }); ok(!bad && Q.length > 580, `${Q.length - bad} of ${Q.length} ISO 286 limits as published`);
  const x = await lib((A) => A.fitLimits ? [A.fitLimits('50', 'f7'), A.fitLimits('20', 'k6'), A.fitLimits('8', 'js6'), A.fitLimits('2', 'H7'), A.fitLimits('450', 'H7'), A.fitLimits('50', 'zz9'), A.fitLimits('60', 'r6')] : [], 0);
  ok(x[0]?.plus === '-0.025' && x[0]?.minus === '0.050' && x[1]?.plus === '0.015' && x[1]?.minus === '+0.002' && x[2]?.plus === '0.0045' && x[3] === null && x[4] === null && x[5] === null && x[6]?.plus === '0.060', `f7, k6 as the fields hold them; a size or zone not checked: none (${JSON.stringify(x.slice(3, 6))})`); }
part('ISO 286 limits', from); from = results.length;

// 4. drawings
const py = spawnSync('python3', ['-c', `
import math, json
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
pdfmetrics.registerFont(TTFont('D','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'))
def sheet(name, dims, frames, title, S=10):
    W,H=1190,842; c=canvas.Canvas('${OUT}/'+name+'.pdf',pagesize=(W,H)); c.setLineWidth(.7); c.rect(20,20,W-40,H-40); c.rect(150,480,300,150); c.rect(640,500,260,160); T=[]
    def t(x,y,s,sz,a=0):
        c.saveState(); c.translate(x,y); c.rotate(a); c.setFont('D',sz); c.drawString(0,0,s); c.restoreState(); return pdfmetrics.stringWidth(s,'D',sz)
    for x,y,s,a,up,lo in dims:
        r=math.radians(a); P=lambda u,v:(x+u*math.cos(r)-v*math.sin(r), y+u*math.sin(r)+v*math.cos(r))
        if '|' in s: hi,lw=s.split('|'); w=max(t(*P(0,S*.6),hi,S,a),t(*P(0,-S*.6),lw,S,a)); m=P(w/2,S*.95)
        else:
            w=t(x,y,s,S,a); m=P(w/2,S*.35)
            if up: t(*P(w+2,S*.42),up,S*.7,a); t(*P(w+2,-S*.38),lo,S*.7,a); w+=2+S*2.4
        c.line(*P(-26,S*.35),*P(-3,S*.35)); c.line(*P(w+3,S*.35),*P(w+26,S*.35)); T.append(m)
    for x,y,cells in frames: # the first cell of a frame holds a drawn symbol; a single cell is a basic dimension
        cx=x
        if len(cells)>1 or cells[0].startswith('!'): c.rect(cx,y-4,18,16); c.line(cx+4,y+1,cx+14,y+1); c.line(cx+9,y+1,cx+9,y+10); cx+=18
        for i,q in enumerate(cells):
            q=q.lstrip('!'); w=pdfmetrics.stringWidth(q,'D',9)+8; c.rect(cx,y-4,w,16); t(cx+4,y,q,9)
            if i==0: T.append((cx+w/2,y+3))
            cx+=w
    for i,l in enumerate(title): t(830,130-i*11,l,7)
    for i,l in enumerate(['TITLE: INVENTED PART','DWG NO. ZZ-1001','SCALE 1:1','SHEET 1 OF 1','DRAWN BY: NN','DATE 2026-01-01']): t(1040,130-i*11,l,7)
    c.save(); return T
A=sheet('mm',[(260,655,'25.4 ±0.1',0,'',''),(250,700,'120.00',0,'',''),(80,500,'Ø50',90,'+0.025','0'),(480,560,'40',0,'-0.025','-0.050'),(300,440,'32',0,'+0.05','+0.02'),(490,610,'12.50|12.45',0,'',''),(700,700,'Ø45 f7',0,'',''),(930,560,'2.0 x 45°',0,'',''),(930,610,'45°',0,'',''),(480,300,'3.0 MIN',0,'',''),(480,250,'1.250 TYP',0,'',''),(560,350,'18.50 ±0.02',30,'',''),(840,380,'50.8 ±0.15 [2.000 ±.006]',0,'',''),(200,350,'2.500 BSC',0,'','')],
  [(200,260,['!0.05']),(640,260,['0.02','A']),(840,260,['62.00'])],['UNLESS OTHERWISE SPECIFIED DIMENSIONS ARE IN MM','TOLERANCES','X.X ±0.2','X.XX ±0.05','X.XXX ±0.010',"ANGULAR ±30'"])
B=sheet('in',[(260,655,'14.500 ±0.030',0,'',''),(250,700,'2.500',0,'+.002','-.000'),(80,500,'Ø1.7500',90,'+.0000','-.0010'),(480,560,'.7510|.7500',0,'',''),(480,300,'2.125 MIN',0,'',''),(700,700,'5.00',0,'',''),(930,560,'.030 X 45°',0,'',''),(700,440,'4X Ø.281 THRU',0,'',''),(300,440,'1.000 [25.4]',0,'','')],[],['UNLESS OTHERWISE SPECIFIED','DIMENSIONS ARE IN INCHES','TOLERANCES .XX ±.01 .XXX ±.005','ANGLES ±1°'])
print(json.dumps([A,B]))`], { encoding: 'utf8' }); if (py.status) { console.log(py.stderr); process.exit(1); }
const at = JSON.parse(py.stdout), u = (o, unit) => ({ ...o, unit });
const WANT = { mm: [tol('25.4', '0.1'), tol('120.00', '0.05'), tol('50', '0.025', '0'), tol('40', '-0.025', '0.050'), tol('32', '0.05', '+0.02'), mm('12.45', '12.50'), tol('45', '-0.025', '0.050'), tol('2.0', '0.2'), u(tol('45', '0.5'), '°'), mm('3.0', ''), tol('1.250', '0.010'), tol('18.50', '0.02'), tol('50.8', '0.15'), ref('2.500'), mm('', '0.05'), mm('', '0.02'), ref('62.00')].map(w => w.unit ? w : u(w, 'mm')),
  in: [tol('14.500', '0.030'), tol('2.500', '.002', '.000'), tol('1.7500', '.0000', '.0010'), mm('.7500', '.7510'), mm('2.125', ''), tol('5.00', '.01'), tol('.030', '.005'), tol('.281', '.005'), tol('1.000', '.005')].map(w => u(w, 'in')) };
const same = (s, w) => s && s.kind === w.kind && ['nom', 'plus', 'minus', 'min', 'max'].every(k => w[k] === undefined || (s[k] ?? '') === w[k]) && s.unit === w.unit, say = (s) => s && JSON.stringify([s.kind, s.nom, s.plus, s.minus, s.min, s.max, s.unit]);
for (const [n, name] of ['mm', 'in'].entries()) {
  await p.context().close(); p = await open(`${OUT}/${name}.pdf`); await p.evaluate(() => window.__pdfstudio.setTool('balloon')); await p.click('#propbar [data-bask="false"]');
  const spot = ([x, y]) => p.evaluate(async ([x, y]) => { const { S, V } = window.__pdfstudio, pv = V.views.get(S.pages[0].key), at = () => { const [a, b] = pv.vp.convertToViewportPoint(x, y), r = pv.el.getBoundingClientRect(); return [r.left + a, r.top + b]; }, s = V.scroller.getBoundingClientRect(), q = at(); if (q[1] < s.top + 90 || q[1] > s.bottom - 160) V.scroller.scrollTop += q[1] - s.top - s.height * 0.4; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return at(); }, [x, y]);
  const last = () => p.evaluate(() => { const L = window.__pdfstudio.S.pages[0].objs.filter(o => o.balloon), o = L[L.length - 1]; return o && { spec: o.spec, n: L.length, read: o.fromDrawing || o.spec.desc }; });
  for (const [i, q] of at[n].entries()) { await spot(q); await p.waitForTimeout(60); await p.mouse.click(...await spot(q)); await p.waitForFunction((n) => { const L = window.__pdfstudio.S.pages[0].objs.filter(o => o.balloon), o = L[L.length - 1]; return L.length === n && (o.fromDrawing || o.spec.desc); }, i + 1, { timeout: 2500 }).catch(() => { }); const g = await last(); ok(g?.n === i + 1 && same(g.spec, WANT[name][i]), `${name}, tap ${i + 1}: ${say(g?.spec)}, wanted ${say(WANT[name][i])}`); }
  if (name === 'mm') ok(!!(await p.$('#propbar [data-bmode="sub"]:visible')), 'after a balloon placed with “Later” the bar still offers Sub, Custom and Suggest');
  await p.evaluate(() => { const { S, state } = window.__pdfstudio; S.pages[0].objs = []; S.isir = null; state.emit('objs', S.pages[0].key); });
  await p.click('#propbar [data-act="balloon-suggest"]'); await p.waitForSelector('#sheet [data-sug="sum"]', { timeout: 60000 }); const boxes = await p.$$eval('#sheet .sug-row input', L => L.map(x => x.checked)); for (const [i, on] of boxes.entries()) if (!on) await p.check(`#sheet [data-sug-i="${i}"]`); await p.click('#sheet [data-act="sug-add"]'); await p.waitForTimeout(400);
  const L = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.filter(o => o.balloon).map(o => ({ spec: o.spec, at: o.readAt }))), left = new Set(L);
  for (const [i, [x, y]] of at[n].entries()) { const g = L.filter(o => o.at && x > o.at[0] - 4 && x < o.at[2] + 4 && y > o.at[1] - 4 && y < o.at[3] + 4); g.forEach(o => left.delete(o)); ok(g.length === 1 && same(g[0].spec, WANT[name][i]), `${name}, Suggest ${i + 1}: ${g.map(o => say(o.spec)).join(' and ') || 'not found'}, wanted ${say(WANT[name][i])}`); }
  ok(!left.size, `${name}, Suggest: nothing that is no dimension (${[...left].map(o => say(o.spec)).join(' ')})`); ok(!p.errs.length, `${name}: no page errors ${p.errs.join(' | ')}`);
}
part('two drawings, tapped and suggested', from);
await b.close(); const bad = results.filter(r => !r).length; console.log(`audit-isir: ${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
