// Photo Report: its own section. Flow: title → add photo → mark it → description under it → add page → make PDF.
import { $, el, uid, rectFromAnchor, baseName, isTouch } from './lib.js?v=1.19.0';
import * as Live from './livescan.js?v=1.19.0';
// Camera: the live camera, with a check after each photo (Retake / Keep & take another / Done)
const camera = () => { if (Live.liveSupported()) Live.openLive({ photo: true }); else $('#fileReport').click(); };
import { S, emit, checkpoint, textBoxSize } from './state.js?v=1.19.0';
import { V, viewFor, scrollToPage } from './viewer.js?v=1.19.0';
import { reflowPage } from './objects.js?v=1.19.0';
import { P, saveProps } from './tools.js?v=1.19.0';
import { icon } from './icons.js?v=1.19.0';
import { openSheet, closeSheet, toast, busy, modal } from './ui.js?v=1.19.0';
import { fileToAsset, startDoc, showEmpty, setTool, updateChrome } from './app.js?v=1.19.0';
import { openSave, commitInline, descFollow } from './panels.js?v=1.19.0';
import * as Remote from './remote.js?v=1.19.0';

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
function photoSlot(as, idx) { // one half of a two-photo page: the photo and its description
  const [pw, ph] = PAGE, w = pw - 2 * M, slotH = Math.round((ph - 2 * M - 36) / 2), maxImgH = slotH - 64, objs = [];
  {
    const slotTop = ph - M - idx * (slotH + 18);
    const k = Math.min(w / as.w, maxImgH / as.h);
    const iw = as.w * k, ih = as.h * k, x = (pw - iw) / 2;
    objs.push({ id: uid(), type: 'image', asset: as.id, rot: 0, rect: [x, slotTop - ih, x + iw, slotTop], base: true });
    objs.push(textObj(M, slotTop - ih - 10, { size: 11, align: 'center', wrapW: w, keepEmpty: true, placeholder: `Tap to describe photo ${idx + 1}`, description: true }));
  }
  return objs;
}
const twoPhotoPage = (a, b) => ({ key: uid('p'), src: null, idx: 0, rot: 0, crop: null, blank: { w: PAGE[0], h: PAGE[1] }, report: 'photo', two: true, objs: [a, b].filter(Boolean).flatMap(photoSlot) });
// 2 photos / page, added one at a time (1.7.7): the last page's empty lower half takes the next photo
function halfFull() {
  const e = S.pages.at(-1); if (perPagePref !== 2 || !e?.two || e.report !== 'photo') return null;
  const im = e.objs.filter(o => o.type === 'image' && o.base), low = PAGE[1] / 2 - 9;
  return im.length === 1 && im[0].rect[1] >= low && !e.rot && e.objs.every(o => o.reportFooter || !o.rect || o.description || o.rect[1] >= low) ? e : null; // (nothing of theirs drawn there)
}
const SBS_PAGE = [792, 612]; // Landscape Letter (11 x 8.5 in) for spacious side-by-side comparisons
const SBS_GAP = 24;
const SBS_MAX_H = 380;
function sideBySidePage(a, b, prevDesc) {
  const [pw, ph] = SBS_PAGE, colW = (pw - 2 * M - SBS_GAP) / 2, top = ph - M;
  const objs = [];
  // subtle vertical center divider (non-selectable base line)
  objs.push({ id: uid(), type: 'line', pts: [pw / 2, 46, pw / 2, top], color: '#d8dce6', width: 1, base: true, sbsDivider: true });
  [a, b].forEach((as, idx) => {
    if (!as) return;
    const colX = M + idx * (colW + SBS_GAP);
    const k = Math.min(colW / as.w, SBS_MAX_H / as.h);
    const iw = as.w * k, ih = as.h * k;
    const ix = colX + (colW - iw) / 2;
    const iy = top - SBS_MAX_H + (SBS_MAX_H - ih) / 2;
    objs.push({ id: uid(), type: 'image', asset: as.id, rot: 0, rect: [ix, iy, ix + iw, iy + ih], base: true, sbsSlot: idx });
    const dOpts = { size: 11.5, align: 'center', wrapW: colW, keepEmpty: true, placeholder: idx === 0 ? 'Tap to describe left photo (e.g. Good / Pass)' : 'Tap to describe right photo (e.g. Bad / Fail)', description: true };
    if (idx === 0 && prevDesc?.text) { dOpts.text = prevDesc.text; if (prevDesc.spans?.length) dOpts.spans = prevDesc.spans; }
    objs.push(textObj(colX, top - SBS_MAX_H - 14, dOpts));
  });
  return { key: uid('p'), src: null, idx: 0, rot: 0, crop: null, blank: { w: pw, h: ph }, report: 'photo', sideBySide: true, objs };
}
function remapMarkup(o, oldR, newR) {
  const [ox0, oy0, ox1, oy1] = oldR, [nx0, ny0, nx1, ny1] = newR;
  const ow = ox1 - ox0 || 1, oh = oy1 - oy0 || 1, sx = (nx1 - nx0) / ow, sy = (ny1 - ny0) / oh;
  const mx = (x) => nx0 + (x - ox0) * sx, my = (y) => ny0 + (y - oy0) * sy;
  const c = structuredClone(o);
  if (c.rect) c.rect = [mx(c.rect[0]), my(c.rect[1]), mx(c.rect[2]), my(c.rect[3])];
  if (c.pts) c.pts = c.pts.map((v, i) => (i % 2 ? my(v) : mx(v)));
  if (c.paths) c.paths = c.paths.map(p => p.map((v, i) => (i % 2 ? my(v) : mx(v))));
  if (typeof c.size === 'number') c.size = Math.max(8, +(c.size * sx).toFixed(1));
  return c;
}
// the photos of a two-photo page with their descriptions, top to bottom; and the page laid out again from them
const slotsOf = (e) => { const im = e.objs.filter(o => o.type === 'image' && o.base), ds = e.objs.filter(o => o.description), up = (p, q) => q.rect[3] - p.rect[3]; im.sort(up); ds.sort(up); return im.map((o, i) => ({ asset: o.asset, text: ds[i]?.text || '', spans: ds[i]?.spans })); };
function layTwo(e, slots) {
  const rest = e.objs.filter(o => !(o.type === 'image' && o.base) && !o.description);
  e.objs = [...slots.flatMap((s, i) => photoSlot(S.assets.get(s.asset), i).map(o => o.description ? { ...o, text: s.text, ...(s.spans ? { spans: s.spans } : {}) } : o)), ...rest]; emit('objs', e.key);
}
export function dropPhoto(key, asset) { // one of the two photos on a page → true (a page with one photo: left to the caller)
  const e = S.pages.find(x => x.key === key); if (!e?.two) return false; const all = slotsOf(e), left = all.filter(x => x.asset !== asset); if (!left.length || left.length === all.length) return false;
  layTwo(e, left); return true;
}
export function swapPhotos(a, b) { // { key, pic } each, where a page holds two → true (and the two entries say where their photo is now)
  const ea = S.pages.find(x => x.key === a.key), eb = S.pages.find(x => x.key === b.key); if (!ea?.two || !eb?.two) return false;
  const A = slotsOf(ea), B = ea === eb ? A : slotsOf(eb), i = A.findIndex(x => x.asset === a.pic), j = B.findIndex(x => x.asset === b.pic); if (i < 0 || j < 0) return false;
  [A[i], B[j]] = [B[j], A[i]]; layTwo(ea, A); if (eb !== ea) layTwo(eb, B); [a.key, b.key] = [b.key, a.key]; return true;
}
function makePhotoPages(assets) {
  if (perPagePref !== 2) return assets.map(photoPage);
  const out = [];
  for (let i = 0; i < assets.length; i += 2) out.push(twoPhotoPage(assets[i], assets[i + 1]));
  return out;
}
function makeSideBySidePages(assets) {
  const out = [];
  for (let i = 0; i < assets.length; i += 2) out.push(sideBySidePage(assets[i], assets[i + 1] || null));
  return out;
}
export function syncReportFooters() {
  if (!S.report) return;
  const n = S.pages.length, stamp = stampNow();
  S.pages.forEach((e, i) => {
    e.objs = e.objs.filter(o => !o.reportFooter);
    if (footerPref && e.report === 'photo') {
      const pw = e.blank?.w || PAGE[0], w = pw - 2 * M;
      e.objs.push({
        ...textObj(M, 24, { size: 8.5, italic: true, align: 'center', wrapW: w, color: '#555555', text: `${stamp}  ·  Page ${i + 1} of ${n}` }),
        reportFooter: true,
      });
    }
  });
  emit('pages');
}
// a mark on a photo that is turned a quarter clockwise turns with it, from the photo's old place a to its new place b (1.19.0: it stayed where it was and
// pointed at something else). Words, numbers and stamps stay upright and keep their size
function turnMark(o, a, b) {
  const k = (b[2] - b[0]) / (a[3] - a[1]), at = (x, y) => [b[0] + (y - a[1]) * k, b[3] - (x - a[0]) * k], all = (p) => p.flatMap((_, i) => i % 2 ? [] : at(p[i], p[i + 1]));
  if (o.pts) o.pts = all(o.pts); if (o.paths) o.paths = o.paths.map(all); if (!o.rect || o.pts) return;
  if (o.type === 'shape' || o.type === 'whiteout' || o.type === 'redact') { const p = at(o.rect[0], o.rect[1]), q = at(o.rect[2], o.rect[3]); o.rect = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])]; }
  else { const w = (o.rect[2] - o.rect[0]) / 2, h = (o.rect[3] - o.rect[1]) / 2, [x, y] = at(o.rect[0] + w, o.rect[1] + h); o.rect = [x - w, y - h, x + w, y + h]; }
}
async function rotateReportPhoto() {
  const e = S.pages[V.current];
  if (!e || e.report !== 'photo') return;
  let imgs = e.objs.filter(o => o.type === 'image' && o.base).sort((p, q) => e.sideBySide ? p.rect[0] - q.rect[0] : q.rect[3] - p.rect[3]);
  if (!imgs.length) return;
  const several = imgs.length > 1;
  if (several) { const L = e.sideBySide ? ['Left', 'Right'] : ['Upper', 'Lower'], w = await modal('Turn a photo', 'Which photo on this page?', [...imgs.slice(0, 2).map((_, i) => ({ label: L[i], value: i, act: `turn-${i}`, primary: true })), { label: 'Cancel', value: null }]); if (w == null) return; imgs = [imgs[w]]; }
  checkpoint();
  const pw = e.blank?.w || PAGE[0], ph = e.blank?.h || PAGE[1], colW = (pw - 2 * M - SBS_GAP) / 2;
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
    const from = bo.rect.slice(), [x0, y0, x1, y1] = bo.rect, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, top = y1;
    if (e.sideBySide) {
      const k = Math.min(colW / na.w, SBS_MAX_H / na.h), iw = na.w * k, ih = na.h * k;
      const slot = bo.sbsSlot ?? (cx < pw / 2 ? 0 : 1);
      const colX = M + slot * (colW + SBS_GAP);
      const ix = colX + (colW - iw) / 2, iy = (ph - M - SBS_MAX_H) + (SBS_MAX_H - ih) / 2;
      bo.rect = [ix, iy, ix + iw, iy + ih];
    } else {
      const maxW = pw - 2 * M, maxH = Math.max(y1 - y0, several ? 260 : Math.round(ph * 0.62));
      const k = Math.min(maxW / na.w, maxH / na.h), iw = na.w * k, ih = na.h * k;
      const nx = Math.max(M, Math.min(pw - M - iw, cx - iw / 2));
      bo.rect = [nx, top - ih, nx + iw, top];
      const d = e.objs.filter(o => o.description && o.rect[3] <= y0 + 2).sort((p, q) => q.rect[3] - p.rect[3])[0], dy = bo.rect[1] - y0; if (d) d.rect = [d.rect[0], d.rect[1] + dy, d.rect[2], d.rect[3] + dy]; // (its description stays right under it)
    }
    const on = (o) => { const p = o.pts || o.paths?.[0], x = o.rect && !o.pts ? (o.rect[0] + o.rect[2]) / 2 : (p[0] + p[p.length - 2]) / 2, y = o.rect && !o.pts ? (o.rect[1] + o.rect[3]) / 2 : (p[1] + p[p.length - 1]) / 2; return x > from[0] - 3 && x < from[2] + 3 && y > from[1] - 3 && y < from[3] + 3; };
    for (const o of e.objs) if (!o.base && !o.description && !o.reportFooter && (o.rect || o.pts || o.paths?.length) && on(o)) turnMark(o, from, bo.rect);
  }
  emit('objs', e.key); S.dirty = true; updateChrome();
  toast('Photo turned a quarter turn.');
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
let pendingPickMode = 'normal'; // 'normal' | 'sidebyside' | 'pair'
let pendingPairIdx = -1;
let reopenOverviewAfterPick = false;
function triggerPhotoPick(mode = 'normal', pairIdx = -1, fromOverview = false) {
  pendingPickMode = mode;
  pendingPairIdx = pairIdx;
  reopenOverviewAfterPick = fromOverview;
  $('#fileReport').click();
}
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
    b.append(el('div', { class: 'col' }, el('label', { text: 'Description – optional' }), sm, el('p', { class: 'hint', text: 'Centered under the title on page 1. Leave it blank and nothing prints.' })));
    const laySeg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Photos per page' },
      ...[1, 2].map(n => el('button', { type: 'button', 'data-pp': String(n), 'aria-pressed': String(perPagePref === n), text: n === 1 ? '1 photo / page' : '2 photos / page', onclick: () => { setPerPage(n); laySeg.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(+x.dataset.pp === n))); } })));
    const fCb = el('input', { type: 'checkbox', 'data-act': 'report-footer-opt' }); fCb.checked = footerPref;
    fCb.onchange = () => setFooterPref(fCb.checked);
    b.append(
      el('div', { class: 'col' }, el('label', { text: 'Layout' }), laySeg),
      el('label', { class: 'check-row' }, fCb, el('span', { text: 'Add date, time & page number footer on photo pages' })),
      el('div', { class: 'save-actions' }, el('button', { type: 'button', class: 'btn primary big wide', 'data-act': 'first-photo', html: icon('image') + '<span>Add first photo</span>', onclick: () => { pendingTitle = t.value; pendingSummary = sm.value; triggerPhotoPick('normal'); } }),
        el('button', { type: 'button', class: 'btn big wide', 'data-act': 'first-camera', html: icon('scan') + '<span>Take photos with the camera</span>', onclick: () => { pendingTitle = t.value; pendingSummary = sm.value; closeSheet(true); camera(); } }),
        el('button', { type: 'button', class: 'btn big wide', 'data-act': 'first-link', html: icon('link') + '<span>Add photos from a link or Drive</span>', onclick: () => { pendingTitle = t.value; pendingSummary = sm.value; Remote.openRemoteSheet({ title: 'Add photos from a link or Google Drive', accept: 'images', multiple: true, onFiles: (fs) => photosChosen(fs) }); } })),
      el('p', { class: 'hint', text: 'On a phone you can take the photo now or pick it from your library.' }));
    setTimeout(() => t.focus({ preventScroll: true }), 0);
  }, { kind: 'report-start' });
}
export async function photosChosen(files) {
  const mode = pendingPickMode, pairIdx = pendingPairIdx, reopenOv = reopenOverviewAfterPick;
  pendingPickMode = 'normal'; pendingPairIdx = -1; reopenOverviewAfterPick = false;
  if (!files.length) return;
  const assets = await readPhotos(files);
  if (!assets.length) return;
  if (S.report && S.pages.length) {
    if (mode === 'pair' && pairIdx >= 0 && pairIdx < S.pages.length) {
      pairExistingPage(pairIdx, assets[0], assets.slice(1));
    } else {
      appendPhotos(assets, mode === 'sidebyside');
    }
    if (reopenOv) openPageList();
    return;
  }
  const title = pendingTitle.trim(), summary = pendingSummary.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/^\n+|\s+$/g, ''); pendingTitle = ''; pendingSummary = '';
  startDoc((title ? title.replace(/[\\/:*?"<>|]+/g, '-') : 'Photo report') + '.pdf');
  S.report = true;
  S.pages.push(titlePage(title, summary), ...(mode === 'sidebyside' ? makeSideBySidePages(assets) : makePhotoPages(assets)));
  closeSheet(true);
  enterReportMode();
  showEmpty(false);
  syncReportFooters();
  S.dirty = true; updateChrome();
  setTimeout(() => scrollToPage(1), 60);
  toast('Mark the photo with Callout, Circle, Arrow, Point or Text – then tap under it to write the description.');
}
function pairExistingPage(idx, secondAsset, extraAssets = []) {
  const orig = S.pages[idx];
  if (!orig || orig.report !== 'photo') return;
  const baseImg = orig.objs.find(o => o.type === 'image' && o.base);
  const firstAsset = baseImg && S.assets.get(baseImg.asset);
  if (!firstAsset) return;
  const prevDesc = orig.objs.find(o => o.description);
  const markups = orig.objs.filter(o => !o.base && !o.description && !o.reportFooter);
  checkpoint();
  const sbs = sideBySidePage(firstAsset, secondAsset, prevDesc);
  const newLeftImg = sbs.objs.find(o => o.type === 'image' && o.base && o.sbsSlot === 0);
  if (newLeftImg && markups.length) {
    for (const m of markups) sbs.objs.push(remapMarkup(m, baseImg.rect, newLeftImg.rect));
  }
  S.pages.splice(idx, 1, sbs);
  if (extraAssets.length) S.pages.splice(idx + 1, 0, ...makePhotoPages(extraAssets));
  syncReportFooters();
  S.dirty = true; updateChrome();
  setTimeout(() => scrollToPage(idx), 60);
  toast('Split this page side-by-side (landscape Letter): each photo has its own description.');
}
function appendPhotos(assets, asSideBySide = false) {
  checkpoint();
  const half = asSideBySide ? null : halfFull();
  if (half) {
    half.objs.push(...photoSlot(assets[0], 1)); assets = assets.slice(1); emit('objs', half.key);
    if (!assets.length) { const i = S.pages.length - 1; syncReportFooters(); S.dirty = true; updateChrome(); setTimeout(() => scrollToPage(i), 60); toast(`Photo added under the one on page ${i + 1}.`); return; }
  }
  const at = S.pages.length;
  const added = asSideBySide ? makeSideBySidePages(assets) : makePhotoPages(assets);
  S.pages.push(...added);
  syncReportFooters();
  S.dirty = true; updateChrome();
  setTimeout(() => scrollToPage(at), 60);
  if (asSideBySide && assets.length === 1) {
    toast('Left photo added – tap Side-by-side again to add the right photo.');
  } else {
    toast(asSideBySide ? `${added.length} landscape side-by-side page${added.length > 1 ? 's' : ''} added.` : `${added.length} page${added.length > 1 ? 's' : ''} added.`);
  }
}

// ---------- the section's single bottom bar ----------
const BAR = [['@camera', 'Camera', 'scan'], ['@photo', 'Add photo', 'image'], ['@sbs', 'Side-by-side', 'split'], ['@overview', 'Overview', 'grid'], ['callout', 'Callout', 'comment'], ['ellipse', 'Circle', 'ellipse'], ['rect', 'Box', 'rect'], ['arrow', 'Arrow', 'arrow'], ['marker', 'Point', 'marker'], ['text', 'Text', 'text'], ['measure', 'Measure', 'ruler'], ['@pdf', 'Make PDF', 'save']];
export function buildReportBar() {
  const bar = $('#reportbar'); bar.innerHTML = '';
  for (const [t, label, ic] of BAR) {
    const b = el('button', { type: 'button', class: 'rb' + (t === '@pdf' ? ' primary' : ''), 'data-t': t, html: icon(ic) + `<span>${label}</span>` });
    if (!t.startsWith('@')) b.setAttribute('aria-pressed', 'false');
    b.onclick = () => {
      if (t === '@photo') { commitInline(); triggerPhotoPick('normal'); return; }
      if (t === '@sbs') {
        commitInline();
        const cur = S.pages[V.current];
        const canSplitCur = cur?.report === 'photo' && cur.objs.filter(o => o.type === 'image' && o.base).length === 1;
        triggerPhotoPick(canSplitCur ? 'pair' : 'sidebyside', canSplitCur ? V.current : -1, false);
        return;
      }
      if (t === '@overview') { commitInline(); openPageList(); return; }
      if (t === '@camera') { commitInline(); camera(); return; }
      if (t === '@pdf') { commitInline(); openSave(); return; }
      setTool(V.tool === t ? 'select' : t);
    };
    bar.append(b);
  }
}
// ---------- page navigation: ‹  Page X of N  › + Rotate 90° on photo pages ----------
const kindOf = (i) => {
  const e = S.pages[i]; if (!e) return '';
  if (e.report === 'title') return 'Title';
  if (e.report === 'photo') {
    const num = S.pages.slice(0, i + 1).filter(x => x.report === 'photo').length;
    return e.sideBySide ? `Side-by-side ${num}` : `Photo ${num}`;
  }
  return '';
};
export function buildReportNav() {
  const nav = $('#reportnav'); nav.innerHTML = '';
  const go = (d) => { commitInline(); const i = Math.max(0, Math.min(S.pages.length - 1, V.current + d)); scrollToPage(i); updateReportNav(); descFollow(S.pages[i]); };
  nav.append(
    el('button', { type: 'button', class: 'rn', 'data-act': 'prev', 'aria-label': 'Previous page', html: icon('left'), onclick: () => go(-1) }),
    el('button', { type: 'button', class: 'rn-lab', 'data-act': 'pages', 'aria-label': 'Report overview', onclick: () => openPageList() }),
    el('button', { type: 'button', class: 'rn', 'data-act': 'next', 'aria-label': 'Next page', html: icon('right'), onclick: () => go(1) }),
    el('button', { type: 'button', class: 'rn', 'data-act': 'rot-photo', title: 'Rotate photo 90°', 'aria-label': 'Rotate photo 90 degrees', html: icon('rotr'), hidden: '', onclick: () => rotateReportPhoto() }));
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
function removeReportPage(i) {
  const e = S.pages[i];
  if (!e || e.report === 'title') return;
  checkpoint();
  S.pages.splice(i, 1);
  if (V.current >= S.pages.length) V.current = Math.max(0, S.pages.length - 1);
  syncReportFooters();
  S.dirty = true; updateChrome(); updateReportNav();
  toast('Page removed (Undo to restore).');
  openPageList();
}
function moveReportPage(i, dir) {
  const j = i + dir;
  if (i < 1 || j < 1 || j >= S.pages.length) return;
  checkpoint();
  const [pg] = S.pages.splice(i, 1);
  S.pages.splice(j, 0, pg);
  V.current = j;
  syncReportFooters();
  S.dirty = true; updateChrome(); updateReportNav();
  openPageList();
}
export function openPageList() {
  commitInline();
  openSheet('Report overview', (b) => {
    // Quick add toolbar right at top so you can see all previous photos while adding or removing
    const quickBar = el('div', { class: 'rpages-bar' },
      el('button', { type: 'button', class: 'btn primary small', 'data-act': 'ov-add', html: icon('image') + '<span>+ Add photo</span>', onclick: () => triggerPhotoPick('normal', -1, true) }),
      el('button', { type: 'button', class: 'btn small', 'data-act': 'ov-sbs', html: icon('split') + '<span>+ Side-by-side</span>', onclick: () => triggerPhotoPick('sidebyside', -1, true) }),
      el('button', { type: 'button', class: 'btn small', 'data-act': 'ov-link', html: icon('link') + '<span>Link or Drive</span>', onclick: () => Remote.openRemoteSheet({ title: 'Add photos from a link or Google Drive', accept: 'images', multiple: true, onFiles: async (fs) => { await photosChosen(fs); openPageList(); } }) }),
      el('button', { type: 'button', class: 'btn small', 'data-act': 'ov-cam', html: icon('scan') + '<span>Camera</span>', onclick: () => { closeSheet(true); camera(); } }));
    b.append(quickBar, el('p', { class: 'hint', text: `${S.pages.length} page${S.pages.length > 1 ? 's' : ''} – tap a page to jump, "+2nd" to compare side-by-side, or × to remove.` }));
    const grid = el('div', { class: 'rpages' });
    S.pages.forEach((e, i) => {
      const th = el('div', { class: 'th', 'aria-hidden': 'true' });
      const baseImgs = e.objs.filter(o => o.type === 'image' && o.base);
      const desc = e.objs.find(o => o.description);
      if (e.report === 'title') {
        th.append(el('div', { class: 'tt', text: e.objs[0]?.text || 'Report title' }));
        if (desc?.text) th.append(el('div', { class: 'dd', text: desc.text }));
      } else if (baseImgs.length >= 2) {
        const pair = el('div', { class: 'th-pair' + (e.sideBySide ? ' sbs' : '') });
        for (const bi of baseImgs.slice(0, 2)) {
          const a = S.assets.get(bi.asset);
          if (a) pair.append(el('img', { src: a.url, alt: '' }));
        }
        th.append(pair);
        if (desc?.text) th.append(el('div', { class: 'dd', text: desc.text }));
      } else {
        const a = baseImgs[0] && S.assets.get(baseImgs[0].asset);
        if (a) th.append(el('img', { src: a.url, alt: '' }));
        if (desc?.text) th.append(el('div', { class: 'dd', text: desc.text }));
      }
      const sub = e.report === 'title' ? (desc?.text ? 'With description' : 'Title page') : (desc?.text ? desc.text : (e.sideBySide && baseImgs.length === 1 ? 'Tap +2nd for right photo' : 'No description yet'));
      const card = el('button', { type: 'button', class: 'rpage', 'data-page': String(i), 'aria-label': `Page ${i + 1}${kindOf(i) ? ', ' + kindOf(i) : ''}`, onclick: () => { closeSheet(); scrollToPage(i); updateReportNav(); } },
        th, el('span', { class: 'pl', text: `${i + 1} · ${kindOf(i) || 'Page'}` }), el('span', { class: 'ps', text: sub }));
      if (i === V.current) card.setAttribute('aria-current', 'page');
      const wrap = el('div', { class: 'rpage-wrap' }, card);
      if (e.report === 'photo') {
        const acts = el('div', { class: 'rpage-acts' });
        if (baseImgs.length === 1) {
          acts.append(el('button', { type: 'button', class: 'rp-act', 'data-act': 'pair-sbs', title: 'Add 2nd photo side-by-side on this page', text: '+2nd', onclick: (ev) => { ev.stopPropagation(); triggerPhotoPick('pair', i, true); } }));
        }
        if (i > 1) acts.append(el('button', { type: 'button', class: 'rp-act', 'data-act': 'move-prev', title: 'Move earlier', 'aria-label': 'Move page earlier', text: '←', onclick: (ev) => { ev.stopPropagation(); moveReportPage(i, -1); } }));
        if (i < S.pages.length - 1) acts.append(el('button', { type: 'button', class: 'rp-act', 'data-act': 'move-next', title: 'Move later', 'aria-label': 'Move page later', text: '→', onclick: (ev) => { ev.stopPropagation(); moveReportPage(i, 1); } }));
        acts.append(el('button', { type: 'button', class: 'rp-act danger', 'data-act': 'del-page', title: 'Remove this page', 'aria-label': 'Remove page', text: '×', onclick: (ev) => { ev.stopPropagation(); removeReportPage(i); } }));
        wrap.append(acts);
      }
      grid.append(wrap);
    });
    const fCb = el('input', { type: 'checkbox', 'data-act': 'report-footer-live' }); fCb.checked = footerPref;
    fCb.onchange = () => { setFooterPref(fCb.checked); syncReportFooters(); S.dirty = true; updateChrome(); toast(footerPref ? 'Date, time & page footer added.' : 'Date & time footer removed.'); };
    const laySeg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Default layout for new photos' },
      ...[1, 2].map(n => el('button', { type: 'button', 'data-pp': String(n), 'aria-pressed': String(perPagePref === n), text: n === 1 ? '1 / page' : '2 / page', onclick: () => { setPerPage(n); laySeg.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(+x.dataset.pp === n))); toast(`Default layout: ${n} photo${n > 1 ? 's' : ''} per page.`); } })));
    b.append(
      grid,
      el('div', { class: 'rpages-opts' },
        el('label', { class: 'check-row' }, fCb, el('span', { text: 'Show date, time & page footer on photo pages' })),
        el('div', { class: 'row', style: 'align-items:center;justify-content:space-between;margin-top:6px' }, el('span', { class: 'hint', text: 'Default for + Add photo:' }), laySeg)));
    setTimeout(() => grid.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }), 0);
  }, { kind: 'rpages' });
}
export function markReportBar() { for (const b of document.querySelectorAll('#reportbar .rb[aria-pressed]')) b.setAttribute('aria-pressed', String(b.dataset.t === V.tool)); }
export function enterReportMode() { document.body.classList.add('report-mode'); setTool('select'); markReportBar(); buildReportNav(); }
export function leaveReportMode() { document.body.classList.remove('report-mode'); }
export { viewFor, baseName };
