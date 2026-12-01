"""Draws alternative backgrounds (tools/code-drawn/*.jpg) procedurally: gradients, angular slashes, HUD grid, glows, grain.
No generated imagery. Run:  python3 tools/make-backgrounds.py   (needs Pillow + numpy)"""
import math, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

W, H = 1920, 1080
OUT = 'tools/code-drawn/'  # copy a file into server/public/art/ to use it as an overlay backdrop

def hexrgb(h): h = h.lstrip('#'); return tuple(int(h[i:i+2], 16) for i in (0, 2, 4))

def base(top, bottom):
    y = np.linspace(0, 1, H)[:, None, None]; t = np.array(hexrgb(top))[None, None, :]; b = np.array(hexrgb(bottom))[None, None, :]
    return Image.fromarray((t * (1 - y) + b * y).repeat(W, axis=1).astype('uint8'), 'RGB').convert('RGBA')

def layer(): return Image.new('RGBA', (W, H), (0, 0, 0, 0))

def glow(img, cx, cy, r, color, alpha):
    l = layer(); d = ImageDraw.Draw(l); d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=hexrgb(color) + (alpha,))
    return Image.alpha_composite(img, l.filter(ImageFilter.GaussianBlur(r * .45)))

def slash(img, pts, color, alpha, blur=0, line=None):
    l = layer(); d = ImageDraw.Draw(l); d.polygon(pts, fill=hexrgb(color) + (alpha,))
    if line: d.line(pts + [pts[0]], fill=hexrgb(line) + (min(255, alpha * 3),), width=2)
    if blur: l = l.filter(ImageFilter.GaussianBlur(blur))
    return Image.alpha_composite(img, l)

def grid(img, color, alpha, step=48, box=None):
    l = layer(); d = ImageDraw.Draw(l); x0, y0, x1, y1 = box or (0, 0, W, H); c = hexrgb(color) + (alpha,)
    for x in range(x0, x1, step): d.line((x, y0, x, y1), fill=c)
    for y in range(y0, y1, step): d.line((x0, y, x1, y), fill=c)
    mask = Image.new('L', (W, H), 0); ImageDraw.Draw(mask).rectangle(box or (0, 0, W, H), fill=255); mask = mask.filter(ImageFilter.GaussianBlur(60))
    l.putalpha(Image.fromarray((np.array(l.split()[3]) * (np.array(mask) / 255)).astype('uint8'))); return Image.alpha_composite(img, l)

def diagonals(img, color, alpha, spacing=34):
    l = layer(); d = ImageDraw.Draw(l); c = hexrgb(color) + (alpha,)
    for k in range(-H, W, spacing): d.line((k, H, k + H, 0), fill=c, width=1)
    return Image.alpha_composite(img, l)

def finish(img, vignette=.55, grain=7, name='x'):
    a = np.array(img.convert('RGB')).astype('float32')
    yy, xx = np.mgrid[0:H, 0:W]; r = np.sqrt(((xx - W / 2) / (W / 2)) ** 2 + ((yy - H / 2) / (H / 2)) ** 2)
    a *= (1 - vignette * np.clip(r - .45, 0, 1) ** 1.6)[:, :, None]
    rng = np.random.default_rng(7); a += rng.normal(0, grain, (H, W, 1))
    Image.fromarray(np.clip(a, 0, 255).astype('uint8')).save(OUT + name + '.jpg', quality=88, optimize=True, progressive=True); print(name)

def chevron(img, x, y, s, color, alpha):
    for k in range(4):
        o = k * s * .55; pts = [(x + o, y), (x + o + s * .5, y), (x + o + s, y + s * .5), (x + o + s * .5, y + s), (x + o, y + s), (x + o + s * .5, y + s * .5)]
        img = slash(img, pts, color, int(alpha * (1 - k * .22)), blur=1, line=color)
    return img

# ---------- main: navy + red slashes ----------
img = base('#0c1622', '#04070b')
img = glow(img, 160, 880, 420, '#ff4655', 90); img = glow(img, 1780, 1000, 380, '#ff4655', 110)
for pts, a, ln in [([(0, 760), (260, 340), (330, 340), (70, 760)], 140, '#ff4655'), ([(0, 1000), (420, 480), (500, 480), (80, 1000)], 40, None), ([(1920, 560), (1500, 1080), (1920, 1080)], 55, '#ff4655'),
                   ([(1920, 150), (1700, 150), (1500, 560), (1920, 560)], 28, None), ([(300, 0), (700, 0), (380, 600), (0, 600)], 22, None)]:
    img = slash(img, pts, '#ff4655' if ln else '#1b2a3b', a, line=ln)
img = slash(img, [(520, 0), (640, 0), (200, 700), (80, 700)], '#ff4655', 24, line='#ff4655'); img = slash(img, [(1300, 0), (1380, 0), (1060, 420), (980, 420)], '#ff4655', 30, line='#ff4655'); img = glow(img, 1700, 120, 360, '#ff4655', 45)
img = chevron(img, 1560, 780, 150, '#ff4655', 120); img = grid(img, '#ff4655', 26, box=(1480, 280, 1920, 700)); img = grid(img, '#ff4655', 22, box=(0, 640, 520, 1080))
img = diagonals(img, '#ffffff', 5); finish(img, name='bg-main')

# ---------- versus: blue left / red right ----------
img = base('#0a1220', '#04060b')
img = glow(img, 260, 520, 520, '#2f7dff', 120); img = glow(img, 1660, 520, 520, '#ff3b4d', 120)
for sgn, col in [(1, '#4aa8ff'), (-1, '#ff4655')]:
    f = (lambda p: p) if sgn == 1 else (lambda p: (W - p[0], p[1]))
    for pts, a in [([(0, 40), (460, 740), (150, 560), (0, 300)], 120), ([(0, 360), (520, 1080), (0, 1080)], 55), ([(300, 0), (520, 0), (160, 330)], 40)]:
        img = slash(img, [f(p) for p in pts], col, a, line=col)
    img = slash(img, [f(p) for p in [(0, 150), (330, 560), (60, 380)]], '#ffffff', 55, blur=2)
    img = grid(img, col, 24, box=((0, 700, 460, 1080) if sgn == 1 else (W - 460, 700, W, 1080)))
img = diagonals(img, '#ffffff', 4); finish(img, vignette=.6, name='bg-versus')

# ---------- brb: teal + violet ----------
img = base('#0a1424', '#05060d')
img = glow(img, 220, 260, 460, '#2fd0c8', 90); img = glow(img, 1700, 820, 520, '#8a5cff', 110)
for k in range(6):
    o = k * 90; img = slash(img, [(0 + o, 0), (160 + o, 0), (-60 + o, 760), (-220 + o, 760)], '#2fd0c8', 26 - k * 3, line='#2fd0c8')
    img = slash(img, [(W - o, H), (W - 160 - o, H), (W + 60 - o, 320), (W + 220 - o, 320)], '#8a5cff', 30 - k * 3, line='#8a5cff')
img = grid(img, '#2fd0c8', 18, step=64); img = diagonals(img, '#ffffff', 4); finish(img, vignette=.6, name='bg-brb')

# ---------- gold: rays from the top ----------
img = base('#140f08', '#050403')
img = glow(img, W // 2, -80, 640, '#ffb52e', 150)
l = layer(); d = ImageDraw.Draw(l)
for k in range(-9, 10):
    a = math.radians(90 + k * 7.2); L = 1500; spread = math.radians(1.6)
    d.polygon([(W / 2, -40), (W / 2 + math.cos(a - spread) * L, -40 + math.sin(a - spread) * L), (W / 2 + math.cos(a + spread) * L, -40 + math.sin(a + spread) * L)], fill=(255, 200, 90, 26 if k % 2 else 14))
img = Image.alpha_composite(img, l.filter(ImageFilter.GaussianBlur(3)))
for pts, a in [([(0, 300), (360, 0), (480, 0), (0, 520)], 70), ([(W, 300), (W - 360, 0), (W - 480, 0), (W, 520)], 70), ([(0, 1080), (520, 720), (560, 760), (120, 1080)], 60), ([(W, 1080), (W - 520, 720), (W - 560, 760), (W - 120, 1080)], 60)]:
    img = slash(img, pts, '#ffd75a', a, line='#ffd75a')
img = glow(img, 120, 1000, 420, '#ff4655', 80); img = glow(img, 1800, 1000, 420, '#ff4655', 80)
ln = layer(); d = ImageDraw.Draw(ln)
for y, a in [(1004, 90), (1018, 45)]: d.line((260, y, W - 260, y), fill=(255, 215, 90, a), width=2)
img = Image.alpha_composite(img, ln); img = diagonals(img, '#ffd75a', 5); finish(img, vignette=.65, name='bg-gold')
