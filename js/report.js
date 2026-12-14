// Photo Report: its own section. Flow: title → add photo → mark it → description under it → add page → make PDF.
import { $, el, uid, rectFromAnchor, baseName, isTouch } from './lib.js?v=1.6.6';
import * as Live from './livescan.js?v=1.6.6';
// Camera: the live camera, with a check after each photo (Retake / Keep & take another / Done)
const camera = () => { if (Live.liveSupported()) Live.openLive({ photo: true }); else $('#fileReport').click(); };
import { S, emit, checkpoint, textBoxSize } from './state.js?v=1.6.6';
import { V, viewFor, scrollToPage } from './viewer.js?v=1.6.6';
import { reflowPage } from './objects.js?v=1.6.6';
import { P, saveProps } from './tools.js?v=1.6.6';
import { icon } from './icons.js?v=1.6.6';
import { openSheet, closeSheet, toast, busy } from './ui.js?v=1.6.6';
import { fileToAsset, startDoc, showEmpty, setTool, updateChrome } from './app.js?v=1.6.6';
import { openSave, commitInline, descFollow } from './panels.js?v=1.6.6';

const PAGE = [612, 792]; // Letter
const M = 36;
export const MARKUP_COLOURS = ['#ffd400', '#ffffff', '#ff3b30', '#00e5ff', '#39ff14', '#111111'];
export const EDGE = '#1a1a1a';
export const reportColour = () => P.report?.color || '#ffd400';
export function setReportColour(c) { P.report = { ...(P.report || {}), color: c }; saveProps(); }
export const inkFor = (hex) => { const n = parseInt(hex.slice(1), 16); const l = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; return l > 0.55 ? '#111111' : '#ffffff'; };

function textObj(x, y, opts) {
  const o = { id: uid(), type: 'text', rect: [x, y, x + 1, y + 1], rot: 0, text: '', family: 'sans', size: 11, color: '#111111', bold: false, italic: false, ...opts };
  const { W, H } = textBoxSize(o); o.rect = rectFromAnchor(x, y, W, H, 0);
  return o;
}
function titlePage(title, summary) {
  const [pw, ph] = PAGE, w = pw - 2 * M;
  const t = textObj(M, ph / 2 + 24, { size: 24, bold: true, align: 'center', wrapW: w, keepEmpty: true, placeholder: 'Report title', text: title || '' });
  // optional report description under the title; blank prints nothing and takes no space in the PDF
  const sum = { ...textObj(M, 0, { size: 13, align: 'center', wrapW: w, keepEmpty: true, placeholder: 'Tap to add a description (optional)', description: true, summary: true, text: summary || '' }), below: t.id, gap: 14 };
  const e = { key: uid('p'), src: null, idx: 0, rot: 0, crop: null, blank: { w: pw, h: ph }, report: 'title', objs: [t, sum] };
  reflowPage(e);
  return e;
}
function stampNow() {
  const d = new Date(), m = d.toLocaleString('en-US', { month: 'short' });
  let h = d.getHours(); const ap = h < 12 ? 'a.m.' : 'p.m.'; h = h % 12 || 12;
  return `${m}${m === 'May' ? '' : '.'} ${d.getDate()}, ${d.getFullYear()} · ${h}:${String(d.getMinutes()).padStart(2, '0')} ${ap}`;
}
let perPagePref = (() => { try { return localStorage.getItem('pdfvista.reportPerPage') === '2' ? 2 : 1; } catch { return 1; } })();
let footerPref = (() => { try { return localStorage.getItem('pdfvista.reportFooter') === '1'; } catch { return false; } })();
const setPerPage = (n) => { perPagePref = n === 2 ? 2 : 1; try { localStorage.setItem('pdfvista.reportPerPage', String(perPagePref)); } catch { } };
const setFooterPref = (v) => { footerPref = !!v; try { localStorage.setItem('pdfvista.reportFooter', footerPref ? '1' : '0'); } catch { } };

function photoPage(a) {
  const [pw, ph] = PAGE, w = pw - 2 * M, maxH = Math.round(ph * 0.62);
  const k = Math.min(w / a.w, maxH / a.h);
  const iw = a.w * k, ih = a.h * k, x = (pw - iw) / 2, top = ph - M;
  const img = { id: uid(), type: 'image', asset: a.id, rot: 0, rect: [x, top - ih, x + iw, top], base: true };
  const desc = textObj(M, top - ih - 12, { size: 12, align: 'center', wrapW: w, keepEmpty: true, placeholder: 'Tap to write the description', description: true });
  return { key: uid('p'), src: null, idx: 0, rot: 0, crop: null, blank: { w: pw, h: ph }, report: 'photo', objs: [img, desc] };
}
function twoPhotoPage(a, b) {
  const [pw, ph] = PAGE, w = pw - 2 * M, slotH = Math.round((ph - 2 * M - 36) / 2), maxImgH = slotH - 64;
  const objs = [];
  [a, b].filter(Boolean).forEach((as, idx) => {
    const slotTop = ph - M - idx * (slotH + 18);
    const k = Math.min(w / as.w, maxImgH / as.h);
    const iw = as.w * k, ih = as.h * k, x = (pw - iw) / 2;
    objs.push({ id: uid(), type: 'image', asset: as.id, rot: 0, rect: [x, slotTop - ih, x + iw, slotTop], base: true });
    objs.push(textObj(M, slotTop - ih - 10, { size: 11, align: 'center', wrapW: w, keepEmpty: true, placeholder: `Tap to describe photo ${idx + 1}`, description: true }));
  });
  return { key: uid('p'), src: null, idx: 0, rot: 0, crop: null, blank: { w: pw, h: ph }, report: 'photo', objs };
}
function makePhotoPages(assets) {
  if (perPagePref !== 2) return assets.map(photoPage);
  const out = [];
  for (let i = 0; i < assets.length; i += 2) out.push(twoPhotoPage(assets[i], assets[i + 1]));
  return out;
}
export function syncReportFooters() {
  if (!S.report) return;
  const [pw] = PAGE, w = pw - 2 * M, n = S.pages.length, stamp = stampNow();
  S.pages.forEach((e, i) => {
    e.objs = e.objs.filter(o => !o.reportFooter);
    if (footerPref && e.report === 'photo') {
      e.objs.push({
        ...textObj(M, 26, { size: 8.5, italic: true, align: 'center', wrapW: w, color: '#555555', text: `${stamp}  ·  Page ${i + 1} of ${n}` }),
        reportFooter: true,
      });
    }
  });
  emit('pages');
}
async function rotateReportPhoto() {
  const e = S.pages[V.current];
  if (!e || e.report !== 'photo') return;
  const imgs = e.objs.filter(o => o.type === 'image' && o.base);
  if (!imgs.length) return;
  checkpoint();
  for (const bo of imgs) {
    const a = S.assets.get(bo.asset); if (!a) continue;
    const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = a.url; }).catch(() => null);
    if (!im) continue;
    const c = document.createElement('canvas'); c.width = im.naturalHeight; c.height = im.naturalWidth;
    const g = c.getContext('2d'); g.translate(c.width / 2, c.height / 2); g.rotate(Math.PI / 2); g.drawImage(im, -im.naturalWidth / 2, -im.naturalHeight / 2);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
    c.width = c.height = 0;
    if (!blob) continue;
    const na = await fileToAsset(new File([blob], 'photo.jpg', { type: 'image/jpeg' }), 3000);
    bo.asset = na.id;
    const [x0, y0, x1, y1] = bo.rect, cx = (x0 + x1) / 2, top = y1, maxW = PAGE[0] - 2 * M, maxH = Math.max(y1 - y0, imgs.length > 1 ? 260 : Math.round(PAGE[1] * 0.62));
    const k = Math.min(maxW / na.w, maxH / na.h), iw = na.w * k, ih = na.h * k;
    bo.rect = [Math.max(M, Math.min(PAGE[0] - M - iw, cx - iw / 2)), top - ih, Math.max(M, Math.min(PAGE[0] - M - iw, cx - iw / 2)) + iw, top];
  }
  emit('objs', e.key); S.dirty = true; updateChrome();
  toast('Rotated photo 90°.');
}
async function readPhotos(files) {
  const out = [];
  busy('Reading photos…');
  try {
    for (const f of files) {
      try { out.push(await fileToAsset(f, 3000)); }
      catch { toast(`“${f.name}” could not be read as a photo${/heic|heif/i.test(f.name) ? ' – pick it from Photos so the phone converts it' : ''}.`, true); }
    }
  } finally { busy(null); }
  return out;
}

// ---------- start screen: report title + "Add first photo" ----------
let pendingTitle = '', pendingSummary = '';
export function openReportStart() {
  openSheet('Photo Report', (b) => {
    b.append(el('p', { class: 'hint', text: 'Mark up photos, describe them, get one PDF.' }));
    const t = el('input', { class: 'field big-in', placeholder: 'Report title', 'aria-label': 'Report title', autocapitalize: 'sentences', enterkeyhint: 'done' });
    t.value = pendingTitle;
    t.addEventListener('input', () => { pendingTitle = t.value; });
    t.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); t.blur(); } });
    b.append(el('div', { class: 'col' }, el('label', { text: 'Report title' }), t));
    const sm = el('textarea', { class: 'field', rows: 3, placeholder: 'A few lines about this report', 'aria-label': 'Description (optional)', autocapitalize: 'sentences', spellcheck: 'true' });
    sm.value = pendingSummary;
    sm.addEventListener('input', () => { pendingSummary = sm.value; });
    b.append(el('div', { class: 'col' }, el('label', { text: 'Description — optional' }), sm, el('p', { class: 'hint', text: 'Centered under the title on page 1. Leave it blank and nothing prints.' })));
    const laySeg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Photos per page' },
      ...[1, 2].map(n => el('button', { type: 'button', 'data-pp': String(n), 'aria-pressed': String(perPagePref === n), text: n === 1 ? '1 photo / page' : '2 photos / page', onclick: () => { setPerPage(n); laySeg.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(+x.dataset.pp === n))); } })));
    const fCb = el('input', { type: 'checkbox', 'data-act': 'report-footer-opt' }); fCb.checked = footerPref;
    fCb.onchange = () => setFooterPref(fCb.checked);
    b.append(
      el('div', { class: 'col' }, el('label', { text: 'Layout' }), laySeg),
      el('label', { class: 'check-row' }, fCb, el('span', { text: 'Add date, time & page number footer on photo pages' })),
      el('div', { class: 'save-actions' }, el('button', { type: 'button', class: 'btn primary big wide', 'data-act': 'first-photo', html: icon('image') + '<span>Add first photo</span>', onclick: () => { pendingTitle = t.value; pendingSummary = sm.value; $('#fileReport').click(); } }),
        el('button', { type: 'button', class: 'btn big wide', 'data-act': 'first-camera', html: icon('scan') + '<span>Take photos with the camera</span>', onclick: () => { pendingTitle = t.value; pendingSummary = sm.value; closeSheet(true); camera(); } })),
      el('p', { class: 'hint', text: 'On a phone you can take the photo now or pick it from your library.' }));
    setTimeout(() => t.focus({ preventScroll: true }), 0);
  }, { kind: 'report-start' });
}
export async function photosChosen(files) {
  if (!files.length) return;
  const assets = await readPhotos(files);
  if (!assets.length) return;
  if (S.report && S.pages.length) return appendPhotos(assets);
  const title = pendingTitle.trim(), summary = pendingSummary.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/^\n+|\s+$/g, ''); pendingTitle = ''; pendingSummary = '';
  startDoc((title ? title.replace(/[\\/:*?"<>|]+/g, '-') : 'Photo report') + '.pdf');
  S.report = true;
  S.pages.push(titlePage(title, summary), ...makePhotoPages(assets));
  closeSheet(true);
  enterReportMode();
  showEmpty(false);
  syncReportFooters();
  S.dirty = true; updateChrome();
  setTimeout(() => scrollToPage(1), 60);
  toast('Mark the photo with Callout, Circle, Arrow, Point or Text – then tap under it to write the description.');
}
function appendPhotos(assets) {
  checkpoint();
  const at = S.pages.length;
  const added = makePhotoPages(assets);
  S.pages.push(...added);
  syncReportFooters();
  setTimeout(() => scrollToPage(at), 60);
  toast(`${added.length} page${added.length > 1 ? 's' : ''} added.`);
}

// ---------- the section's single bottom bar ----------
const BAR = [['@camera', 'Camera', 'scan'], ['@photo', 'Add photo', 'image'], ['callout', 'Callout', 'comment'], ['ellipse', 'Circle', 'ellipse'], ['rect', 'Box', 'rect'], ['arrow', 'Arrow', 'arrow'], ['marker', 'Point', 'marker'], ['text', 'Text', 'text'], ['measure', 'Measure', 'ruler'], ['@pdf', 'Make PDF', 'save']];
export function buildReportBar() {
  const bar = $('#reportbar'); bar.innerHTML = '';
  for (const [t, label, ic] of BAR) {
    const b = el('button', { type: 'button', class: 'rb' + (t === '@pdf' ? ' primary' : ''), 'data-t': t, html: icon(ic) + `<span>${label}</span>` });
    if (!t.startsWith('@')) b.setAttribute('aria-pressed', 'false');
    b.onclick = () => {
      if (t === '@photo') { commitInline(); $('#fileReport').click(); return; }
      if (t === '@camera') { commitInline(); camera(); return; }
      if (t === '@pdf') { commitInline(); openSave(); return; }
      setTool(V.tool === t ? 'select' : t);
    };
    bar.append(b);
  }
}
// ---------- page navigation: ‹  Page X of N  › + Rotate 90° on photo pages ----------
const kindOf = (i) => { const e = S.pages[i]; if (!e) return ''; if (e.report === 'title') return 'Title'; if (e.report === 'photo') return 'Photo ' + S.pages.slice(0, i + 1).filter(x => x.report === 'photo').length; return ''; };
export function buildReportNav() {
  const nav = $('#reportnav'); nav.innerHTML = '';
  const go = (d) => { commitInline(); const i = Math.max(0, Math.min(S.pages.length - 1, V.current + d)); scrollToPage(i); updateReportNav(); descFollow(S.pages[i]); };
  nav.append(
    el('button', { type: 'button', class: 'rn', 'data-act': 'prev', 'aria-label': 'Previous page', html: icon('left'), onclick: () => go(-1) }),
    el('button', { type: 'button', class: 'rn-lab', 'data-act': 'pages', 'aria-label': 'All pages', onclick: () => openPageList() }),
    el('button', { type: 'button', class: 'rn', 'data-act': 'next', 'aria-label': 'Next page', html: icon('right'), onclick: () => go(1) }),
    el('button', { type: 'button', class: 'rn', 'data-act': 'rot-photo', title: 'Rotate photo 90°', 'aria-label': 'Rotate photo 90 degrees', html: icon('rotR'), hidden: '', onclick: () => rotateReportPhoto() }));
  updateReportNav();
}
export function updateReportNav() {
  const nav = $('#reportnav'); if (!nav || !S.report) return;
  const n = S.pages.length, i = Math.min(V.current, n - 1), lab = nav.querySelector('.rn-lab'); if (!lab) return;
  const k = kindOf(i);
  lab.innerHTML = ''; lab.append(document.createTextNode(`Page ${i + 1} of ${n}`));
  if (k) lab.append(el('span', { class: 'sub', text: '· ' + k }));
  lab.insertAdjacentHTML('beforeend', icon('grid'));
  nav.querySelector('[data-act="prev"]').disabled = i <= 0;
  nav.querySelector('[data-act="next"]').disabled = i >= n - 1;
  const rotBtn = nav.querySelector('[data-act="rot-photo"]');
  if (rotBtn) rotBtn.hidden = S.pages[i]?.report !== 'photo';
}
export function openPageList() {
  commitInline();
  openSheet('Pages & Report Options', (b) => {
    const fCb = el('input', { type: 'checkbox', 'data-act': 'report-footer-live' }); fCb.checked = footerPref;
    fCb.onchange = () => { setFooterPref(fCb.checked); syncReportFooters(); S.dirty = true; updateChrome(); toast(footerPref ? 'Date, time & page footer added.' : 'Date & time footer removed.'); };
    const laySeg = el('div', { class: 'seg', role: 'group', 'aria-label': 'New photos per page' },
      ...[1, 2].map(n => el('button', { type: 'button', 'data-pp': String(n), 'aria-pressed': String(perPagePref === n), text: n === 1 ? '1 / page' : '2 / page', onclick: () => { setPerPage(n); laySeg.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(+x.dataset.pp === n))); toast(`New photos will be added ${n} per page.`); } })));
    b.append(
      el('label', { class: 'check-row' }, fCb, el('span', { text: 'Show date, time & page footer on photo pages' })),
      el('div', { class: 'row', style: 'align-items:center;justify-content:space-between;margin:6px 0 10px' }, el('span', { class: 'hint', text: 'New photos:' }), laySeg));
    const grid = el('div', { class: 'rpages' });
    S.pages.forEach((e, i) => {
      const th = el('div', { class: 'th', 'aria-hidden': 'true' });
      const img = e.objs.find(o => o.type === 'image' && o.base), desc = e.objs.find(o => o.description);
      if (e.report === 'title') {
        th.append(el('div', { class: 'tt', text: e.objs[0]?.text || 'Report title' }));
        if (desc?.text) th.append(el('div', { class: 'dd', text: desc.text }));
      } else {
        const a = img && S.assets.get(img.asset); if (a) th.append(el('img', { src: a.url, alt: '' }));
        if (desc?.text) th.append(el('div', { class: 'dd', text: desc.text }));
      }
      const sub = e.report === 'title' ? (desc?.text ? 'With description' : 'Title page') : (desc?.text ? desc.text : 'No description yet');
      const card = el('button', { type: 'button', class: 'rpage', 'data-page': String(i), 'aria-label': `Page ${i + 1}${kindOf(i) ? ', ' + kindOf(i) : ''}`, onclick: () => { closeSheet(); scrollToPage(i); updateReportNav(); } },
        th, el('span', { class: 'pl', text: `${i + 1} · ${kindOf(i) || 'Page'}` }), el('span', { class: 'ps', text: sub }));
      if (i === V.current) card.setAttribute('aria-current', 'page');
      grid.append(card);
    });
    b.append(el('p', { class: 'hint', text: `${S.pages.length} pages – tap one to go there.` }), grid);
    setTimeout(() => grid.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }), 0);
  }, { kind: 'rpages' });
}
export function markReportBar() { for (const b of document.querySelectorAll('#reportbar .rb[aria-pressed]')) b.setAttribute('aria-pressed', String(b.dataset.t === V.tool)); }
export function enterReportMode() { document.body.classList.add('report-mode'); setTool('select'); markReportBar(); buildReportNav(); }
export function leaveReportMode() { document.body.classList.remove('report-mode'); }
export { viewFor, baseName };
