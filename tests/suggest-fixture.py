# 1.13.0: an invented drawing (a hinge arm nobody makes) for the suggested balloons: files/arm.pdf (typed), files/arm-scan.pdf (the same as a scan printed
# sideways on its page, with eleven balloons of another program on it as comments). Run in tests/: python3 suggest-fixture.py
import io, math, random, subprocess, json
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
import cv2, numpy as np, pikepdf
pdfmetrics.registerFont(TTFont('A', '../fonts/Arimo-Regular.ttf')) if __import__('os').path.exists('../fonts/Arimo-Regular.ttf') else pdfmetrics.registerFont(TTFont('A', '../fonts/LiberationSans-Regular.ttf'))
W, H = 1224, 792
c = canvas.Canvas('files/arm.pdf', pagesize=(W, H)); P = {}
def t(s, x, y, z=11, key=None, rot=0, mid=True):
    c.saveState(); c.translate(x, y); c.rotate(rot); c.setFont('A', z); w = c.stringWidth(s, 'A', z); (c.drawCentredString if mid else c.drawString)(0, -z * .35, s); c.restoreState()
    if key: P[key] = [x - (w / 2 if mid else 0), y, w]
def arrow(x0, y0, x1, y1):
    c.line(x0, y0, x1, y1); a = math.atan2(y1 - y0, x1 - x0); p = c.beginPath(); p.moveTo(x1, y1)
    for s in (-.3, .3): p.lineTo(x1 - 8 * math.cos(a + s), y1 - 8 * math.sin(a + s))
    p.close(); c.drawPath(p, fill=1)
def dim(x0, x1, y, s, key, z=11):
    w = pdfmetrics.stringWidth(s, 'A', z) / 2 + 5; m = (x0 + x1) / 2; arrow(m - w, y, x0, y); arrow(m + w, y, x1, y); t(s, m, y, z, key); c.line(x0, y - 40, x0, y + 6); c.line(x1, y - 40, x1, y + 6)
c.setLineWidth(.8); c.rect(24, 24, W - 48, H - 48); c.rect(40, 40, W - 80, H - 80)
# the part
c.setLineWidth(1.4); c.rect(250, 430, 420, 80); c.circle(300, 470, 22); c.circle(610, 470, 16); c.rect(430, 430, 60, 80); c.setLineWidth(.8)
for i in range(16): c.line(432 + i * 3.5, 432, 432 + i * 3.5, 440 + i * 4)
dim(250, 670, 620, '18.40±.03[467.36±0.76] OVERALL', 'len'); dim(300, 610, 585, '13.56[344.42]', 'pitch'); dim(400, 540, 552, '(2.62[66.55])', 'ref')
t('Ø1.250[31.75] THRU', 200, 560, 11, 'bore'); arrow(215, 553, 285, 487); t('(Ø.875[22.23])', 760, 560, 11, 'refd'); arrow(735, 552, 622, 482)
c.saveState(); c.restoreState(); arrow(210, 455, 210, 430); arrow(210, 485, 210, 510); t('3.50[88.90]', 210, 470, 11, 'height')
# part names on leaders, two close under each other
for s, x, y, tx, ty, k in (('BUSHING', 330, 372, 302, 452, 'bush'), ('WEAR PAD', 520, 372, 468, 440, 'pad'), ('ARM PLATE', 545, 346, 560, 434, 'plate')):
    t(s, x, y, 11, k); w = pdfmetrics.stringWidth(s, 'A', 11) / 2; side = -1 if tx < x else 1; e = x + side * (w + 3); c.line(e, y, e + side * 10, y); arrow(e + side * 10, y, tx, ty)
t('GREASE FITTING PORT', 800, 470, 11, 'port'); t('FACING FRONT', 785, 455, 11); arrow(732, 470, 628, 470)
t('SECTION C-C', 460, 300, 13); t('SCALE 1:2', 460, 284, 10)
# a ratings list
t('ARM RATINGS.', 70, 238, 13, mid=False)
for i, (s, k) in enumerate((('COLOUR: GREEN', 'r1'), ('MAX PULL: 12,400 lbf [55.2 kN]', 'r2'), ('CONTACT AREA: 4.18 in^2 [2,697 mm^2]', 'r3'), ('HOLDING LOAD: 9,850 lbf [43.8 kN]', 'r4'), ('OPERATING TEMP: -20/+180 °F', 'r5'))):
    c.circle(62, 214 - i * 20, 1.6, fill=1); t(s, 74, 214 - i * 20, 12, k, mid=False)
# a table, not to be ballooned
for i, r in enumerate((('SIZE CODE', 'WIDTH', 'PULL'), ('A1', '2.25', '8200'), ('A2', '2.75', '9100'), ('A3', '3.25', '9850'))):
    for j, s in enumerate(r): t(s, 440 + j * 90, 214 - i * 18, 10)
    c.rect(395, 205 - i * 18, 270, 18)
# the title block
c.rect(800, 40, 384, 170); c.line(800, 150, 1184, 150); c.line(800, 100, 1184, 100); c.line(950, 40, 950, 210)
for i, s in enumerate(('STANDARD TOLERANCES', 'UNLESS OTHERWISE NOTED', '.X ......... ± .030', '.XX ....... ± .010', '.XXX ..... ± .005', 'ALL ANGLES ± 1°')): t(s, 806, 202 - i * 9.5, 7, mid=False)
t('MATERIAL: SEE NOTES', 806, 125, 8, mid=False); t('FINISH: PAINT', 806, 112, 8, mid=False); t('SAMPLE WORKS INC.', 1060, 185, 18); t('HINGE ARM, 18 INCH', 1060, 128, 13); t('DWG NO.', 960, 90, 8, mid=False); t('SW-4471-02', 1000, 72, 12); t('SCALE: 1:4', 960, 50, 8, mid=False); t('DRAWN BY: A.B.', 1030, 50, 8, mid=False); t('SHEET: 1 OF 1', 1120, 50, 8, mid=False); t('DATE:', 1100, 90, 8, mid=False); t('2031-02-03', 1130, 72, 10)
c.save()
# the scan: 200 dpi, a little grain, sideways on an upright page, balloons as comments
subprocess.run(['pdftoppm', '-r', '200', '-singlefile', '-png', 'files/arm.pdf', '/tmp/arm']); im = cv2.imread('/tmp/arm.png', 0); rnd = np.random.default_rng(5); im = cv2.GaussianBlur(im, (0, 0), .7); im = np.clip(im.astype(np.float32) * .94 + 8 + rnd.normal(0, 4, im.shape), 0, 255).astype(np.uint8); im = cv2.rotate(im, cv2.ROTATE_90_CLOCKWISE)
ok, j = cv2.imencode('.jpg', im, [1, 82]); c = canvas.Canvas('files/arm-scan.pdf', pagesize=(H, W)); c.drawImage(ImageReader(io.BytesIO(j.tobytes())), 0, 0, H, W); c.save()
B = [('1', 'len', 0), ('2', 'pitch', 1), ('3', 'bore', 0), ('4', 'height', 1), ('5', 'bush', 1), ('5a', 'pad', 1), ('6', 'port', 1), ('7', 'r1', 1), ('8', 'r2', 1), ('9', 'r3', 1), ('10', 'r4', 1), ('11', 'r5', 1)]
pdf = pikepdf.open('files/arm-scan.pdf', allow_overwriting_input=True); pg = pdf.pages[0]; A = []; R = 9
for n, k, end in B:
    x, y, w = P[k]; bx, by = (x + w + 14 if end else x - 14), y + 2; X, Y = by, W - bx  # turned a quarter clockwise
    def form(box, body): s = pdf.make_stream(body.encode()); s.Type = pikepdf.Name.XObject; s.Subtype = pikepdf.Name.Form; s.BBox = box; s.Resources = pikepdf.Dictionary(Font=pikepdf.Dictionary(F=pdf.make_indirect(pikepdf.Dictionary(Type=pikepdf.Name.Font, Subtype=pikepdf.Name.Type1, BaseFont=pikepdf.Name.Helvetica)))); return s
    r = [X - R, Y - R, X + R, Y + R]; k1 = R * .5523; q = R - .8; k2 = q * .5523
    circ = f'1 0 0 RG 1.2 w {X+q} {Y} m {X+q} {Y+k2} {X+k2} {Y+q} {X} {Y+q} c {X-k2} {Y+q} {X-q} {Y+k2} {X-q} {Y} c {X-q} {Y-k2} {X-k2} {Y-q} {X} {Y-q} c {X+k2} {Y-q} {X+q} {Y-k2} {X+q} {Y} c S'
    A.append(pdf.make_indirect(pikepdf.Dictionary(Type=pikepdf.Name.Annot, Subtype=pikepdf.Name.Circle, Rect=r, C=[1, 0, 0], F=4, AP=pikepdf.Dictionary(N=form(r, circ)))))
    r2 = [X - 9, Y - 30, X + 9, Y + 7]; A.append(pdf.make_indirect(pikepdf.Dictionary(Type=pikepdf.Name.Annot, Subtype=pikepdf.Name.FreeText, Rect=r2, Contents=pikepdf.String(n), DA=pikepdf.String('1 0 0 rg /F 10 Tf'), F=4, AP=pikepdf.Dictionary(N=form(r2, f'BT 1 0 0 rg /F 10 Tf 0 -1 1 0 {X-3.5} {Y+3*len(n)} Tm ({n}) Tj ET')))))
pg.Annots = pdf.make_indirect(pikepdf.Array(A)); pdf.save('files/arm-scan.pdf')
