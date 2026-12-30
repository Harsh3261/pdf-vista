// 1.13.0: suggested balloons – the dimensions, part names and ratings of a drawing found, ticked or not, and placed; balloons of another program taken over;
// the title block's general tolerances; and ballooning by hand just as before. node tests/suggest.mjs http://localhost:8080/  (files/arm*.pdf: suggest-fixture.py)
import fs from 'node:fs'; import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PW || 'playwright').catch(() => import('/home/claude/deps/node_modules/playwright/index.mjs'));
const URL0 = process.argv[2] || 'http://localhost:8080/', F = (n) => fileURLToPath(new URL('./files/' + n, import.meta.url)), slow = +(process.env.WKSLOW || 1);
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] }), errs = [];
const open = async (file, phone, ctx0) => { const ctx = ctx0 || await b.newContext({ serviceWorkers: 'block', ...(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1300, height: 900 } }) }), p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); p.reqs = []; p.on('request', r => p.reqs.push(r.url())); await p.goto(URL0); await p.waitForFunction(() => window.__pdfstudio); await p.setInputFiles('#fileOpen', F(file)); await p.waitForFunction(() => window.__pdfstudio.S.pages.length); await p.waitForTimeout(600 * slow); return p; };
const suggest = (p) => p.evaluate(() => { const v = window.__pdfstudio.ver || new URL(document.querySelector('script[type=module]').src).search; return import(new URL('js/autoballoon.js' + v, document.baseURI).href).then(m => m.openSuggest()); });
const rows = (p) => p.evaluate(() => [...document.querySelectorAll('.sug-row')].map(r => ({ t: r.querySelector('b').textContent, s: r.querySelector('small').textContent, on: r.querySelector('input').checked })));
const bals = (p, i = 0) => p.evaluate((i) => window.__pdfstudio.S.pages[i].objs.filter(o => o.balloon).map(o => ({ l: o.label || o.n + (o.sub || ''), r: o.rect, rot: o.rot || 0, at: o.readAt, ...o.spec })), i);
const WANT = ['18.40±.03 OVERALL', '13.56', 'Ø1.250 THRU', '3.50', 'BUSHING', 'WEAR PAD', 'ARM PLATE', 'GREASE FITTING PORT FACING FRONT', 'COLOUR: GREEN', 'MAX PULL', 'CONTACT AREA', 'HOLDING LOAD', 'OPERATING TEMP'];
const same = (t, w) => t.replace(/\s/g, '').toUpperCase().startsWith(w.replace(/\s/g, ''));

console.log('A typed drawing');
let p = await open('arm.pdf'); await suggest(p); await p.waitForSelector('[data-act=sug-add]', { timeout: 30000 * slow }); let R = await rows(p);
ok(!p.reqs.some(u => /vendor\/reader\//.test(u)), 'read from its own text: nothing downloaded');
for (const w of WANT) ok(R.some(r => r.on && same(r.t, w)), `ticked: ${w}`);
ok(R.filter(r => r.on).length === WANT.length, `nothing else is ticked (${R.filter(r => r.on).length})`);
ok(['2.62', 'Ø.875'].every(w => R.some(r => !r.on && same(r.t, w))), 'reference dimensions ( ) are listed, not ticked');
ok(!R.some(r => /SAMPLE|HINGE|4471|SCALE|8200|2\.25|SECTION|DRAWN|2031/.test(r.t)), 'title block, table and section names are left out');
ok(await p.evaluate(() => [...document.querySelectorAll('[data-gtol]')].map(i => i.value).filter(Boolean).join()) === '.030,.010,.005,1', 'general tolerances read from the title block');
await p.click('.sug-row:has(b:text-is("BUSHING")) input'); ok(/Add 12 /.test(await p.textContent('[data-act=sug-add]')), 'unticked one: 12 to add');
await p.click('[data-act=sug-add]'); await p.waitForTimeout(300); let B = await bals(p);
ok(B.length === 12 && B.map(o => o.l).join() === '1,2,3,4,5,6,7,8,9,10,11,12', 'twelve balloons, 1 to 12');
const by = (d) => B.find(o => same(o.desc, d)) || {};
ok(by('18.40').plus === '.03' && by('18.40').nom === '18.40' && by('18.40').unit === 'in', 'its own tolerance is kept, inches known from the two units');
ok(by('13.56').plus === '.010' && by('Ø1.250').plus === '.005', 'general tolerance by the number of decimals');
ok(by('MAX PULL').nom === '12400' && by('MAX PULL').unit === 'lbf' && by('OPERATING').kind === 'minmax' && by('OPERATING').min === '-20' && by('OPERATING').max === '180', 'ratings: value and unit, a range as min and max');
const mid = (r) => [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2]; ok(B.every((o, i) => B.every((q, j) => j <= i || Math.hypot(mid(o.r)[0] - mid(q.r)[0], mid(o.r)[1] - mid(q.r)[1]) >= 21)), 'no balloon on another');
ok(B.every(o => B.every(q => { const c = mid(o.r); return !(q.at && c[0] > q.at[0] && c[0] < q.at[2] && c[1] > q.at[1] && c[1] < q.at[3]); })), 'no balloon on a dimension');
await suggest(p); await p.waitForSelector('[data-act=sug-add]', { timeout: 30000 * slow }); R = await rows(p); ok(R.filter(r => r.on).map(r => r.t).join() === 'BUSHING' && /12 with a balloon already/.test(await p.textContent('[data-sug=sum]')), 'asked again: only the one without a balloon is offered');
await p.click('#sheetClose').catch(() => p.keyboard.press('Escape')); await p.waitForTimeout(200);
await p.evaluate(() => window.__pdfstudio.undo ? window.__pdfstudio.undo() : document.querySelector('[data-act=undo],#btnUndo,[aria-label^="Undo"]').click()); await p.waitForTimeout(300); ok((await bals(p)).length === 0, 'one Undo takes all twelve away');
// by hand, as before
await p.evaluate(() => window.__pdfstudio.Panels?.action ? 0 : 0); await p.evaluate(() => (window.__pdfstudio.setTool || window.__pdfstudio.Tools?.setTool)('balloon')); await p.waitForTimeout(200);
ok(await p.locator('[data-act=balloon-suggest]').count() === 1, 'Suggest stands beside the balloon options');
{ const q = await p.evaluate(() => { const V = window.__pdfstudio.V, v = [...V.views.values()][0], r = v.el.getBoundingClientRect(), c = v.vp.convertToViewportPoint(330, 372), k = r.width / v.vp.width; return [r.left + c[0] * k, r.top + c[1] * k]; }); await p.mouse.click(q[0], q[1] - 12); await p.waitForTimeout(900 * slow); B = await bals(p); ok(B.length === 1 && B[0].l === '1', 'a tap still puts down a balloon by hand'); }
await p.close();

console.log('The same drawing scanned, sideways, with another program\'s balloons');
for (const phone of [false, true]) {
  p = await open('arm-scan.pdf', phone); await suggest(p); await p.waitForSelector('[data-act=sug-get]', { timeout: 20000 * slow }); ok(!p.reqs.some(u => /vendor\/reader\/.*gz/.test(u)), (phone ? 'phone: ' : '') + 'nothing is downloaded before it is asked for');
  await p.click('[data-act=sug-get]'); await p.waitForSelector('[data-act=sug-take]', { timeout: 150000 * slow }); ok(/12 balloons/.test(await p.textContent('[data-sug=theirs]')), 'the twelve balloons of the other program are found');
  await p.click('[data-act=sug-take]'); await p.waitForTimeout(700 * slow); B = await bals(p); const at = (l) => B.find(o => o.l === l)?.desc || '';
  const truth = { 1: '18.40±.03', 2: '13.56', 3: 'Ø1.250', 4: '3.50', 5: 'BUSHING', '5a': 'WEAR PAD', 6: 'GREASE FITTING PORT', 7: 'COLOUR', 8: 'MAX PULL', 9: 'CONTACT', 10: 'HOLDING', 11: 'OPERATING' };
  for (const k in truth) ok(same(at(k), truth[k]), `balloon ${k}: ${truth[k]} (${at(k)})`);
  ok(B.every(o => o.rot === 270), 'they read the way the drawing does');
  R = await rows(p); ok(R.filter(r => r.on).map(r => r.t).join() === 'ARM PLATE', `left without a balloon: ARM PLATE (${R.filter(r => r.on).map(r => r.t).join()})`);
  if (!phone) {
    ok(await p.evaluate(() => Object.keys(window.__pdfstudio.S.delAnnots).length) === 24, 'the old numbers and circles are put away');
    await p.click('[data-act=sug-add]'); await p.waitForTimeout(300); B = await bals(p); ok(B.length === 13 && B.some(o => o.l === '12' && o.desc === 'ARM PLATE'), 'the missing one added as 12');
  }
  await p.close();
}

console.log('Stop, and the usual reader');
p = await open('arm-scan.pdf'); await suggest(p); await p.click('[data-act=sug-get]'); await p.waitForTimeout(2500); await p.click('[data-act=sug-stop]'); ok(/Stopped/.test(await p.textContent('.sug')), 'Stop stops'); ok((await bals(p)).length === 0, 'nothing was added');
await p.click('[data-act=sug-again]'); await p.waitForSelector('[data-act=sug-get],[data-act=sug-take],[data-act=sug-add]', { timeout: 150000 * slow }); ok(true, 'and it can be started again'); await p.close();
p = await open('arm-scan.pdf'); await suggest(p); await p.click('[data-act=sug-usual]'); await p.waitForSelector('[data-act=sug-add],[data-sug=none]', { timeout: 150000 * slow }); R = await rows(p); ok(R.length >= 1 && !p.reqs.some(u => /vendor\/reader\/.*gz/.test(u)), `the usual reader finds some (${R.length}), nothing downloaded`); await p.close();
// (1.14.0) a drawing's own title – with its drawing number – is no part name; a balloon deleted while its sheet is open takes the sheet with it
p = await open('drawing.pdf'); await suggest(p); await p.waitForSelector('[data-act=sug-add]', { timeout: 60000 * slow }); R = await rows(p); ok(R.length === 10 && !R.some(r => /BRACKET|DWG/.test(r.t)), `drawing.pdf: its 10 dimensions, not its title (${R.length}${R.filter(r => /BRACKET|DWG/.test(r.t)).map(r => ' ' + r.t)})`);
await p.click('[data-act=sug-add]'); await p.waitForTimeout(900); await p.evaluate(async () => { const A = window.__pdfstudio, e = A.S.pages[0], o = e.objs.find(x => x.balloon), v = new URL(document.querySelector('script[type=module]').src).search; (await import(new URL('js/isir.js' + v, document.baseURI).href)).openBalloon(o); window.bid = o.id; }); await p.waitForSelector('#sheet[data-kind="balloon"]:not([hidden])');
await p.evaluate(async () => { const A = window.__pdfstudio, v = new URL(document.querySelector('script[type=module]').src).search, T = await import(new URL('js/tools.js' + v, document.baseURI).href); T.select(A.S.pages[0].key, window.bid); T.deleteSelected(); }); await p.waitForTimeout(700); ok(await p.evaluate(() => { const q = document.querySelector('#sheet[data-kind="balloon"]'); return !q || q.hidden; }) && (await bals(p)).length === 9, 'a deleted balloon closes its sheet'); await p.close();
ok(!errs.length, 'no errors ' + errs.slice(0, 3).join(' | '));
console.log(`\n${pass} passed, ${fail} failed`); await b.close(); process.exit(fail ? 1 : 0);
