// Photo Report cover: the description typed on the start screen prints centred under the title on page 1; left blank, only
// the title prints. Desktop + phone touch.
import { execFileSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const PH1 = process.env.PHOTO1 || 'icons/icon-512.png';
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const SUMMARY = 'Summary line one for this inspection report.\nSecond paragraph of the summary, long enough that it wraps across the width of the Letter page at eleven point.';
// words of page 1 with their boxes (top-down y)
function words(pdf) {
  const html = execFileSync('pdftotext', ['-f', '1', '-l', '1', '-bbox', pdf, '-']).toString();
  return [...html.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)].map(m => ({ x: +m[1], y: +m[2], x2: +m[3], y2: +m[4], t: m[5] }));
}
async function run(mobile, summary, out) {
  const tag = `[${mobile ? 'phone touch' : 'desktop'} · ${summary ? 'with summary' : 'blank summary'}]`;
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile[data-tile="report"]');
  const click = async (sel) => { if (mobile) await p.tap(sel); else await p.click(sel); await p.waitForTimeout(150); };
  await click('.tile[data-tile="report"]');
  const box = '#sheet textarea[aria-label="Description (optional)"]';
  const order = await p.evaluate(() => { const t = document.querySelector('#sheet input[aria-label="Report title"]'), s = document.querySelector('#sheet textarea[aria-label="Description (optional)"]'); return !!(t && s && (t.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING)); });
  const label = await p.evaluate(() => [...document.querySelectorAll('#sheet label')].map(l => l.textContent).join(' | '));
  ok(order && await p.isVisible(box) && /Description — optional/.test(label), `${tag} start screen: summary box under the title field (${label})`);
  if (mobile) ok(await p.$eval(box, el => parseFloat(getComputedStyle(el).fontSize)) >= 16, `${tag} summary box types at 16px (no iPhone zoom-in)`);
  await p.fill('#sheet input[aria-label="Report title"]', 'Summary test report');
  if (summary) { await click(box); await p.keyboard.type(summary.split('\n')[0]); await p.keyboard.press('Enter'); await p.keyboard.type(summary.split('\n')[1]); }
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), click('#sheet [data-act="first-photo"]')]);
  await fc.setFiles([PH1]);
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2, null, { timeout: 15000 }); await p.waitForTimeout(600);
  const geo = await p.evaluate(() => { const e = window.__pdfstudio.S.pages[0]; const [t, s] = e.objs; return { types: e.objs.map(o => o.type + (o.summary ? ':summary' : '')).join(), text: s.text, tBottom: t.rect[1], sTop: s.rect[3], align: [t.align, s.align].join() }; });
  ok(geo.types === 'text,text:summary' && geo.align === 'center,center', `${tag} page 1: the title and the description under it, centred (${geo.types})`);
  ok(geo.text === (summary || ''), `${tag} summary text carried over exactly${summary ? ' (both lines)' : ' (empty)'}`);
  ok(Math.abs(geo.tBottom - 14 - geo.sTop) < 0.05, `${tag} on screen the description sits just under the title (gap ${(geo.tBottom - geo.sTop).toFixed(1)} pt)`);
  if (!summary) {
    // later: tap the placeholder on page 1 and write one
    const pt = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const e = S.pages[0], s = e.objs[1], pv = V.views.get(e.key); V.scroller.scrollTop = 0; const [vx, vy] = pv.vp.convertToViewportPoint((s.rect[0] + s.rect[2]) / 2, (s.rect[1] + s.rect[3]) / 2); const r = pv.el.getBoundingClientRect(); return [r.left + vx, r.top + vy]; });
    if (mobile) await p.touchscreen.tap(...pt); else await p.mouse.click(...pt);
    await p.waitForTimeout(300);
    ok(await p.evaluate(() => document.activeElement?.classList.contains('rich')), `${tag} tapping "Tap to add a summary" on page 1 opens the editor`);
    await p.keyboard.press('Escape'); await p.waitForTimeout(250); // leave it blank again
    ok(await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.length === 2 && window.__pdfstudio.S.pages[0].objs[1].summary), `${tag} closing it empty keeps the optional box (still blank)`);
  } else {
    // edit on the page: add a third line → rule + date move down with it
    const before = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs[1].rect[1]);
    const pt = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const e = S.pages[0], s = e.objs[1], pv = V.views.get(e.key); V.scroller.scrollTop = 0; const [vx, vy] = pv.vp.convertToViewportPoint((s.rect[0] + s.rect[2]) / 2, s.rect[1] + 4); const r = pv.el.getBoundingClientRect(); return [r.left + vx, r.top + vy]; });
    // an existing text: tap selects, a second tap edits (touch); double-click on desktop
    if (mobile) { await p.touchscreen.tap(...pt); await p.waitForTimeout(350); await p.touchscreen.tap(...pt); } else await p.mouse.dblclick(...pt);
    await p.waitForTimeout(300);
    const rich = await p.evaluate(() => document.activeElement?.classList.contains('rich'));
    if (rich) { await p.evaluate(() => { const ed = document.activeElement, r = document.createRange(); r.selectNodeContents(ed); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }); await p.keyboard.press('Enter'); await p.keyboard.type('Third line added on the page.'); await p.keyboard.press('Escape'); await p.waitForTimeout(300); }
    const after = await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs; return { bottom: o[1].rect[1], text: o[1].text }; });
    ok(rich && /Third line added/.test(after.text) && after.bottom < before - 5, `${tag} editing the description on the page: the box grows with it (${(before - after.bottom).toFixed(1)} pt)`);
  }
  // make the PDF
  await click('#reportbar .rb[data-t="@pdf"]');
  await p.waitForSelector('.save-status.ok', { timeout: 30000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]);
  await dl.saveAs(out);
  const w = words(out), txt = w.map(x => x.t).join(' ');
  const title = w.find(x => x.t === 'Summary');
  if (summary) {
    const s1 = w.find(x => x.t === 'one'), s2 = w.find(x => x.t === 'Second'), s3 = w.find(x => x.t === 'Third');
    ok(/Summary line one for this inspection report\./.test(txt) && /Second paragraph of the summary/.test(txt) && s3, `${tag} PDF page 1 has every summary line (${w.length} words)`);
    ok(title && s1 && s2 && title.y < s1.y && s1.y < s2.y && s2.y < s3.y, `${tag} PDF order: title, then the description's lines (y ${[title, s1, s2, s3].map(x => x?.y.toFixed(0)).join(' < ')})`);
    const sz = s1 ? s1.y2 - s1.y : 0;
    ok(sz > 10 && sz < 17, `${tag} summary prints at a caption/body size (glyph box ${sz.toFixed(1)} pt for 13 pt)`);
  } else {
    ok(!/Tap to add|summary|optional/i.test(txt.replace(/Summary test report/, '')), `${tag} PDF page 1 prints nothing for the blank summary ("${txt}")`);
    ok(w.every(x => title.y - 2 < x.y && x.y < title.y + 2), `${tag} a blank description leaves nothing behind: only the title is on the page`);
  }
  const q = execFileSync('qpdf', ['--check', out]).toString();
  ok(/No syntax or stream encoding errors/.test(q), `${tag} qpdf --check clean`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false, SUMMARY, '/tmp/sum-desk.pdf');
await run(true, SUMMARY, '/tmp/sum-touch.pdf');
await run(false, '', '/tmp/sum-blank-desk.pdf');
await run(true, '', '/tmp/sum-blank-touch.pdf');
console.log(`\nsummary: ${results.filter(Boolean).length}/${results.length} passed`);
