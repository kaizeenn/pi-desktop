"""Menggambar pemandangan piksel untuk layar awal: malam dan siang. Jalankan: python3 art/pemandangan.py [folder]
Butuh numpy dan Pillow. Hasilnya ditulis ke src/pemandangan (besar, dan -kecil untuk pratinjau)."""
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

W, H, SCALE = 543, 181, 4
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).parent.parent / 'src/pemandangan')
Y, X = np.mgrid[0:H, 0:W]
BAYER = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]])[Y % 4, X % 4] / 16


def rgb(c):
    return np.array([int(c[i:i + 2], 16) for i in (1, 3, 5)], float)


def mix(a, b, t):
    c = rgb(a) + (rgb(b) - rgb(a)) * t
    return '#%02x%02x%02x' % tuple(int(round(v)) for v in c)


def noise(seed, sx, sy, octaves=4):
    """Derau halus 0..1; sx dan sy ukuran gumpalannya."""
    rng, out, total = np.random.default_rng(seed), np.zeros((H, W)), 0
    for o in range(octaves):
        cx, cy, amp = max(2, int(W / sx * 2 ** o)), max(2, int(H / sy * 2 ** o)), 0.5 ** o
        grid = (rng.random((cy + 2, cx + 2)) * 255).astype('uint8')
        out += amp * np.asarray(Image.fromarray(grid).resize((W, H), Image.BICUBIC), float) / 255
        total += amp
    return out / total


class Art:
    def __init__(self, stops):
        """`stops`: [(tinggi 0..1, warna)], dipecah jadi pita dengan titik-titik seperti gambar piksel."""
        self.a = np.zeros((H, W, 3))
        t = (Y / H)
        level = np.zeros((H, W, 3))
        steps = 22
        q = np.clip(np.floor(t * steps + BAYER * 0.9) / steps, 0, 1)
        xs = [s[0] for s in stops]
        for ch in range(3):
            level[..., ch] = np.interp(q, xs, [rgb(s[1])[ch] for s in stops])
        self.a = level

    def paint(self, mask, color, alpha=1.0):
        self.a[mask] = self.a[mask] * (1 - alpha) + rgb(color) * alpha

    def shape(self, draw, color, alpha=1.0):
        img = Image.new('1', (W, H))
        draw(ImageDraw.Draw(img))
        mask = np.asarray(img)
        self.paint(mask, color, alpha)
        return mask

    def disc(self, x, y, r, color, alpha=1.0):
        mask = (X - x) ** 2 + (Y - y) ** 2 < r * r
        self.paint(mask, color, alpha)
        return mask

    def glow(self, x, y, r, color, strength=0.5):
        d = np.sqrt((X - x) ** 2 + (Y - y) ** 2) / r
        t = np.clip(np.floor((1 - d) * 7 + BAYER) / 7, 0, 1) * strength
        self.a = self.a * (1 - t[..., None]) + rgb(color) * t[..., None]

    def stars(self, seed, count, bottom, color='#fff6e0'):
        rng = np.random.default_rng(seed)
        for i in range(count):
            x, y, b = int(rng.integers(3, W - 3)), int(rng.integers(2, bottom)), rng.random()
            self.paint((X == x) & (Y == y), color, 0.35 + 0.6 * b)
            if i % 26 == 0:
                self.paint(((X == x) & (abs(Y - y) < 3)) | ((Y == y) & (abs(X - x) < 3)), color, 0.9)

    def clouds(self, seed, top, bottom, colors, cut=0.6, sx=70, sy=12):
        n = noise(seed, sx, sy)
        n = n[(Y // 2) * 2, (X // 2) * 2]
        fade = np.clip(np.minimum(Y - top, bottom - Y) / ((bottom - top) * 0.35), 0, 1)
        n = n * (0.75 + 0.25 * fade) * (fade > 0)
        n = n / max(n.max(), 0.01)
        for i, color in enumerate(colors):
            self.paint(n > cut + i * 0.075, color, 0.88)

    def ridge(self, seed, base, amp, color, rough=1.0, light=None, snow=None, wide=1.0, peaks=()):
        """`peaks`: [(x, tinggi, lebar)] puncak gunung yang disengaja, di luar bukit acak."""
        rng = np.random.default_rng(seed)
        y = np.zeros(W)
        for o in range(6):
            n = max(2, int(W / (150 * wide) * 2 ** o)) + 1
            y += np.interp(np.arange(W), np.linspace(0, W - 1, n), rng.random(n) - 0.35) * amp * (0.5 ** (o * rough))
        for px, ph, pw in peaks:
            y = np.maximum(y, ph * np.clip(1 - abs(np.arange(W) - px) / pw, 0, 1) ** 0.85 + y * 0.35)
        top = np.round(base - y).astype(int)
        mask = Y >= top[None, :]
        self.paint(mask, color)
        n = noise(seed + 9, 14, 9, 3)
        slope = np.gradient(np.convolve(y, np.ones(9) / 9, 'same'))[None, :]
        depth = Y - top[None, :]
        if light:
            self.paint(mask & (slope + (n - 0.5) * 1.3 > 0.12) & (depth < amp * 1.1), light)
        if snow:
            line = amp * 0.42 + (n - 0.5) * amp * 0.9
            self.paint(mask & (depth < line) & (top[None, :] < base - amp * 0.32), snow[0])
            self.paint(mask & (depth < line) & (top[None, :] < base - amp * 0.32) & (slope + (n - 0.5) * 1.2 < 0), snow[1])
        return top

    def mist(self, seed, y, h, color, alpha=0.4):
        n = noise(seed, 90, 10)
        band = np.clip(1 - abs(Y - y) / h, 0, 1)
        self.paint(n[(Y // 2) * 2, (X // 2) * 2] * band > 0.36, color, alpha)

    def pine(self, x, y, h, color, light=None, seed=0, snow=None):
        rng = np.random.default_rng(seed + x)
        mask, lit, caps = (np.zeros((H, W), bool) for _ in range(3))
        mask |= (abs(X - x) <= max(0, h // 40)) & (Y <= y) & (Y > y - h)
        yy, w = y - h, 0.0
        tier = max(4, h // 9)
        for r in range(int(h * 0.92)):
            k = r % tier
            w = (r / h) * h * 0.2 + k * 0.62
            l, rr = int(w + rng.integers(0, 2)), int(w + rng.integers(0, 2))
            if 0 <= yy + r < H:
                a, b = max(0, x - l), min(W, x + rr + 1)
                mask[yy + r, a:b] = True
                if k >= tier - 2:
                    lit[yy + r, max(0, x - l):max(0, x - l // 3)] = True
                if k <= 1:
                    caps[yy + r, a:b] = True
                if k == 2:
                    caps[yy + r, a:max(a, x - l // 3)] = True
        self.paint(mask, color)
        if light:
            self.paint(lit & mask, light)
        if snow:
            self.paint(caps & mask, snow)

    def grass(self, seed, base, color, tall=5):
        rng = np.random.default_rng(seed)
        n = np.round(noise(seed, 60, 60)[0] * 14 - 7 + rng.integers(0, tall, W) * (rng.random(W) > 0.55)).astype(int)
        self.paint(Y >= (base - n)[None, :], color)
        return base - n

    def save(self, name):
        OUT.mkdir(parents=True, exist_ok=True)
        img = Image.fromarray(np.clip(self.a, 0, 255).astype('uint8')).quantize(256, dither=0).convert('RGB')
        img.save(OUT / f'{name}-kecil.webp', lossless=True, method=6)
        img.resize((W * SCALE, H * SCALE), Image.NEAREST).save(OUT / f'{name}.webp', lossless=True, method=6)


# ---------- Pantai ----------
def palm(art, x, y, h, lean, trunk, leaf, light, seed):
    rng = np.random.default_rng(seed)
    pts = [(x + lean * (t ** 1.8), y - h * t) for t in np.linspace(0, 1, 40)]
    for i, (px, py) in enumerate(pts):
        w = 2.6 - 1.4 * i / 40
        art.paint((abs(X - px) <= w) & (abs(Y - py) <= 1.5), trunk if i % 4 else mix(trunk, light, 0.35))
    cx, cy = pts[-1]
    for a, length in [(-2.95, 34), (-2.5, 36), (-2.0, 30), (-1.45, 26), (-0.95, 31), (-0.45, 37), (0.0, 34), (0.45, 22), (2.75, 22)]:
        length *= h / 78 * (0.92 + rng.random() * 0.16)
        for t in np.linspace(0, 1, 70):
            fx, fy = cx + np.cos(a) * length * t, cy + np.sin(a) * length * 0.62 * t + 19 * h / 78 * t * t
            drop = int((np.sin(np.pi * min(1, t * 1.05)) * 7 + 1) * h / 78)
            col = (np.round(fx) == X) & (Y >= round(fy)) & (Y <= round(fy) + drop - (int(fx) % 3))
            art.paint(col, leaf)
            art.paint((np.round(fx) == X) & (Y == round(fy)), light)
    for dx in (-3, 1, 4):
        art.disc(cx + dx, cy + 4, 2.2, mix(trunk, '#000000', 0.25))


def beach(day):
    if day:
        a = Art([(0, '#3f9be4'), (0.3, '#7cc6f3'), (0.52, '#d4effa'), (1, '#d4effa')])
        a.glow(395, 34, 60, '#fff7d0', 0.75); a.disc(395, 34, 12, '#fff3b8'); a.disc(395, 34, 9, '#fffbe2')
        a.clouds(5, 8, 84, ['#e6f5fd', '#f6fbff', '#ffffff'], 0.63, 80, 13)
        far, far2, sea = '#7fb6c9', '#93c6d2', ['#1c8fc0', '#27a5c9', '#45c1d0', '#83dfd6']
        glint, sand, sand2, wet, foam = '#d9fbf6', '#f6dfae', '#ffedc6', '#dcbd86', '#ffffff'
        trunk, leaf, light, hut, roof, lamp, dark = '#8a6242', '#2c8a4e', '#6cc25c', '#b98452', '#d9a860', '#fdf3cf', '#2f7d49'
        sx, refl = 395, '#fff6cf'
    else:
        a = Art([(0, '#12103a'), (0.2, '#2b1d63'), (0.36, '#653089'), (0.47, '#b5528f'), (0.54, '#f58f7c'), (1, '#f58f7c')])
        a.stars(4, 150, 62)
        a.clouds(8, 26, 92, ['#5b2c80', '#91438f', '#d86f92'], 0.62, 90, 9)
        a.glow(330, 95, 85, '#ffbd80', 0.75); a.disc(330, 93, 17, '#ffdf9c'); a.disc(330, 93, 14, '#fff1c4')
        far, far2, sea = '#51316f', '#6b3c7d', ['#3c2872', '#352368', '#2b1d5a', '#241a4e']
        glint, sand, sand2, wet, foam = '#ffb48c', '#33234f', '#46305f', '#281b45', '#b79ad4'
        trunk, leaf, light, hut, roof, lamp, dark = '#1b1233', '#150f2d', '#33285a', '#3b2546', '#2a1b3a', '#ffcf6e', '#120c26'
        sx, refl = 330, '#ffd99a'
    top = 98
    a.ridge(31, 98, 15, far2, wide=1.3); a.ridge(12, 100, 9, far)
    n = noise(3, 40, 3)
    for i, c in enumerate(sea):
        a.paint(Y >= top + [0, 7, 17, 31][i] + (BAYER * 5).astype(int), c)
    rows = (Y >= top) & (Y < 164)
    a.paint(rows & (n > 0.665) & (Y % 3 == 0), glint, 0.45)
    wide = 5 + (Y - top) * 0.62
    streak = noise(77, 11, 2.2)
    a.paint(rows & (abs(X - sx) < wide * (0.5 + streak)) & (streak > 0.46) & (Y % 2 == 0), refl, 0.85)
    # Pasir melengkung ke dua sisi
    curve = 158 - 34 * np.clip((X - 330) / 210, 0, 1) ** 1.3 - 30 * np.clip((150 - X) / 150, 0, 1) ** 1.2 + (np.sin(X / 13) * 1.6)
    a.paint(Y > curve - 5, foam, 0.9 if day else 0.5); a.paint(Y > curve - 3, wet); a.paint(Y > curve + 1, sand)
    a.paint((Y > curve + 5) & (noise(6, 20, 6) > 0.55), sand2)
    palm(a, 60, 150, 92, 26, trunk, leaf, light, 1); palm(a, 26, 160, 118, -7, trunk, leaf, light, 2); palm(a, 528, 146, 100, -24, trunk, leaf, light, 5)
    # Pondok
    hx, hy = 430, 146
    for px in (hx + 3, hx + 24, hx + 46, hx + 60):
        a.shape(lambda d: d.rectangle([px, hy - 8, px + 1, hy + 4], fill=1), dark if not day else '#7a5236')
    a.shape(lambda d: d.rectangle([hx + 3, hy - 31, hx + 60, hy - 6], fill=1), hut)
    for r in range(hy - 30, hy - 6, 4):
        a.shape(lambda d: d.line([hx + 3, r, hx + 60, r], fill=1), mix(hut, '#000000', 0.18))
    a.shape(lambda d: d.polygon([(hx - 7, hy - 28), (hx + 13, hy - 52), (hx + 50, hy - 52), (hx + 70, hy - 28)], fill=1), roof)
    for i, r in enumerate(range(hy - 50, hy - 27, 4)):
        a.paint((Y == r) & (X > hx - 6 + (hy - 28 - r) * 0.85) & (X < hx + 69 - (hy - 28 - r) * 0.85) & ((X + i * 3) % 7 != 0), mix(roof, '#ffffff', 0.13))
    if not day:
        a.glow(hx + 30, hy - 17, 34, lamp, 0.35)
    for wx in (hx + 11, hx + 41):
        a.shape(lambda d: d.rectangle([wx, hy - 23, wx + 11, hy - 14], fill=1), lamp)
        a.shape(lambda d: (d.line([wx + 5, hy - 23, wx + 5, hy - 14], fill=1), d.line([wx, hy - 19, wx + 11, hy - 19], fill=1)), mix(hut, '#000000', 0.3))
    a.shape(lambda d: d.rectangle([hx + 27, hy - 24, hx + 35, hy - 6], fill=1), mix(hut, '#000000', 0.38))
    a.shape(lambda d: d.rectangle([hx - 1, hy - 7, hx + 64, hy - 5], fill=1), mix(roof, '#000000', 0.2))
    rng = np.random.default_rng(40)
    side = 14 * np.clip(1 - np.arange(W) / 125, 0, 1) ** 0.7 + 14 * np.clip((np.arange(W) - 440) / 103, 0, 1) ** 0.7
    blade = side + (side > 0) * rng.integers(0, 8, W) * (rng.random(W) > 0.5)
    a.paint(Y >= (H - np.round(blade))[None, :], dark)
    a.save(f"pantai-{'siang' if day else 'malam'}")


# ---------- Kota ----------
def city(day):
    if day:
        a = Art([(0, '#5aa9ea'), (0.35, '#a2d4f5'), (0.6, '#ffe3cf'), (1, '#ffe3cf')])
        a.glow(120, 40, 52, '#fffadc', 0.7); a.disc(120, 40, 11, '#fff8d2')
        a.clouds(17, 4, 80, ['#dcf0fb', '#f3faff', '#ffffff'], 0.62, 75, 13)
        a.disc(120, 40, 11, '#fff8d2')
        layers = [('#b9cbe6', '#cfdcf0', 0), ('#92a9d2', '#e2ecfa', 0.4), ('#6e84b8', '#dcecff', 0.55)]
        front, face, lit, dim, rim, water, wl = '#4e5f94', '#5d70a8', '#e6f3ff', '#8398ca', '#8fa3d6', '#8fc3dd', '#e4f6fb'
        road = '#46548a'
    else:
        a = Art([(0, '#0d0c2b'), (0.3, '#221a56'), (0.52, '#54297c'), (0.7, '#a8447f'), (1, '#a8447f')])
        a.stars(21, 110, 70)
        a.clouds(16, 16, 96, ['#2f2263', '#4a2b78', '#713689'], 0.62, 85, 10)
        a.glow(118, 40, 46, '#c9b5ff', 0.4); a.disc(118, 40, 14, '#efe4ff'); a.disc(113, 36, 3.2, '#cfbdf0'); a.disc(122, 44, 2.4, '#cfbdf0'); a.disc(121, 34, 1.7, '#cfbdf0')
        layers = [('#3a266b', '#a765ad', 0.1), ('#291d55', '#e08bb0', 0.25), ('#1b1541', '#ffc878', 0.36)]
        front, face, lit, dim, rim, water, wl = '#100d2b', '#17133a', '#ffcf7a', '#2a2355', '#3a2d6b', '#231b52', '#ff9fb0'
        road = '#0b0920'
    base = 146
    for layer, (c, win, share) in enumerate(layers):
        rng, x = np.random.default_rng(60 + layer), -6
        while x < W:
            w = int(rng.integers(13, 30)); far = abs(x + w / 2 - W / 2) / (W / 2)
            h = int((22 + rng.random() * 34 + far * 38) * (0.95 + layer * 0.03)) - layer * 5
            y = base - h
            a.shape(lambda d: d.rectangle([x, y, x + w, base], fill=1), c)
            a.shape(lambda d: d.line([x, y, x, base], fill=1), mix(c, '#ffffff', 0.12))
            kind = rng.integers(0, 5)
            if kind == 0:
                a.shape(lambda d: d.line([x + w // 2, y - 12, x + w // 2, y], fill=1), c)
            if kind == 1:
                a.shape(lambda d: d.rectangle([x + 4, y - 5, x + w - 4, y], fill=1), c)
            if kind == 2:
                a.shape(lambda d: d.polygon([(x, y), (x + w // 2, y - 10), (x + w, y)], fill=1), c)
            if share:
                for wy in range(y + 4, base - 3, 5):
                    for wx in range(x + 3, x + w - 2, 4):
                        if rng.random() < share:
                            a.paint((X >= wx) & (X < wx + 2) & (Y >= wy) & (Y < wy + 2), win, 0.9 if layer else 0.6)
            x += w + int(rng.integers(0, 4))
        a.mist(70 + layer, base - 6, 20, '#ffffff' if day else '#a04f93', 0.18)
    # Sungai dengan pantulan
    a.paint(Y >= base, water)
    flip = np.clip(2 * base - Y, 0, H - 1)
    ripple = (X + np.round(np.sin(Y * 1.7) * 1.6).astype(int)) % W
    r = Y >= base
    a.a[r] = a.a[r] * 0.45 + a.a[flip[r], ripple[r]] * 0.55
    a.paint(r & (noise(33, 26, 2) > 0.63) & (Y % 2 == 0), wl, 0.4)
    # Gedung depan di kiri dan kanan, supaya tengahnya lapang
    for x, w, h, neon in ((-4, 46, 132, '#ff6fae'), (45, 34, 92, ''), (80, 26, 58, '#6fe3ff'), (430, 30, 66, '#ffcf5e'), (462, 38, 104, ''), (502, 46, 140, '#7f9bff')):
        rng = np.random.default_rng(500 + abs(x)); y = 172 - h
        a.shape(lambda d: d.rectangle([x, y, x + w, H], fill=1), front); a.shape(lambda d: d.rectangle([x + 2, y + 3, x + w - 3, H], fill=1), face)
        a.shape(lambda d: d.rectangle([x - 1, y, x + w + 1, y + 2], fill=1), rim)
        for wy in range(y + 9, 168, 9):
            for wx in range(x + 6, x + w - 7, 8):
                on = rng.random() < (0.5 if not day else 0.8)
                a.shape(lambda d: d.rectangle([wx, wy, wx + 4, wy + 4], fill=1), lit if on else dim)
                if on:
                    a.shape(lambda d: d.line([wx + 2, wy, wx + 2, wy + 4], fill=1), mix(lit, face, 0.45))
        if neon:
            nx, ny = (x + w - 9 if x < 200 else x + 3), y + 16
            c = neon if not day else mix(neon, '#ffffff', 0.15)
            if not day:
                a.glow(nx + 3, ny + 13, 24, neon, 0.4)
            a.shape(lambda d: d.rectangle([nx - 1, ny - 2, nx + 7, ny + 28], fill=1), front)
            for k in range(4):
                g = [[(0, 0, 5, 0), (3, 0, 3, 5)], [(0, 0, 5, 0), (0, 0, 0, 5), (5, 0, 5, 5), (0, 5, 5, 5)], [(0, 0, 0, 5), (0, 3, 5, 3), (5, 0, 5, 5)], [(0, 1, 5, 1), (2, 0, 2, 5), (0, 5, 5, 5)]][(k + abs(x)) % 4]
                a.shape(lambda d: [d.line([nx + p[0] + 0, ny + k * 7 + p[1], nx + p[2] + 0, ny + k * 7 + p[3]], fill=1) for p in g], c)
    # Tangki air dan antena
    for tx, ty in ((58, 80), (475, 68)):
        a.shape(lambda d: (d.rectangle([tx, ty - 13, tx + 11, ty - 4], fill=1), d.polygon([(tx - 1, ty - 13), (tx + 5, ty - 18), (tx + 12, ty - 13)], fill=1), d.line([tx + 1, ty - 4, tx + 1, ty], fill=1), d.line([tx + 10, ty - 4, tx + 10, ty], fill=1)), front)
    a.shape(lambda d: (d.line([520, 10, 520, 32], fill=1), d.line([515, 17, 525, 17], fill=1), d.line([517, 22, 523, 22], fill=1)), front)
    # Pagar tepi sungai dan lampu jalan
    a.shape(lambda d: d.rectangle([0, 170, W, H], fill=1), road)
    a.shape(lambda d: d.line([0, 163, W, 163], fill=1), road)
    a.paint((Y > 163) & (Y < 170) & (X % 9 == 0), road)
    for lx in (134, 404):
        a.shape(lambda d: (d.rectangle([lx, 128, lx + 1, 170], fill=1), d.line([lx - 5, 128, lx + 6, 128], fill=1)), road)
        for s in (-5, 4):
            if not day:
                a.glow(lx + s + 1, 132, 20, '#ffd587', 0.45)
            a.shape(lambda d: d.rectangle([lx + s, 129, lx + s + 2, 132], fill=1), '#ffe9b0' if not day else '#fffdf0')
    a.save(f"kota-{'siang' if day else 'malam'}")


# ---------- Salju ----------
def snow(day):
    if day:
        a = Art([(0, '#6fb4ea'), (0.3, '#a8d6f4'), (0.55, '#e8f5fc'), (1, '#e8f5fc')])
        a.glow(140, 32, 58, '#fffbe6', 0.7); a.disc(140, 32, 10, '#fffdf0')
        a.clouds(29, 4, 74, ['#dbeefa', '#f0f8fe', '#ffffff'], 0.62, 85, 12)
        a.disc(140, 32, 10, '#fffdf0')
        r1, r2 = ('#9dbfde', '#b0cfe7', ('#ffffff', '#d3e5f5')), ('#7ba4c9', '#93b9d8', ('#ffffff', '#c4dbef'))
        ground, shade, ice, pine, pl, cap = '#f7fbff', '#d8e7f5', '#b7dcf0', '#2f6a68', '#3f827a', '#ffffff'
        wood, wl, roof, lamp, smoke = '#8a5a3c', '#a8714c', '#ffffff', '#fff0bd', '#ffffff'
    else:
        a = Art([(0, '#070d2c'), (0.3, '#0f2150'), (0.52, '#1f3f78'), (0.66, '#4d6fa6'), (1, '#4d6fa6')])
        a.stars(33, 170, 84)
        # Aurora: tirai bercahaya
        for i, (c, y0, h, ph) in enumerate((('#35e0a4', 40, 46, 0), ('#4fc7e8', 30, 40, 1.7), ('#a274f0', 22, 34, 3.1))):
            edge = y0 + 13 * np.sin(X / 58 + ph) + 6 * np.sin(X / 21 + ph * 2) + 10
            ray = 0.45 + 0.55 * noise(90 + i, 6, 400, 3)
            up = (edge - Y) / h
            t = np.where((up > 0) & (up < 1), (1 - np.clip(up, 0, 1)) ** 1.5 * ray, 0) * (0.35 + 0.65 * noise(95 + i, 130, 400, 2))
            t = np.floor(t * 9 + BAYER) / 9 * 0.95
            a.a = a.a * (1 - t[..., None]) + rgb(c) * t[..., None]
        r1, r2 = ('#31548a', '#3c629a', ('#8fb0dc', '#5a80b5')), ('#243f72', '#2d4c84', ('#87a7d6', '#4b6fa6'))
        ground, shade, ice, pine, pl, cap = '#8ba9d8', '#5f80b8', '#31578f', '#0d1b38', '#152a50', '#90aee0'
        wood, wl, roof, lamp, smoke = '#2d2036', '#402c44', '#a5bfea', '#ffd070', '#7d95c4'
    a.ridge(103, 118, 34, r1[0], 1.25, r1[1], r1[2], peaks=((205, 44, 80), (330, 36, 70), (120, 28, 70))); a.mist(7, 112, 16, ground, 0.35)
    a.ridge(144, 126, 26, r2[0], 1.25, r2[1], r2[2], 0.8, peaks=((272, 40, 66), (400, 34, 80), (60, 32, 80))); a.mist(8, 122, 16, ground, 0.35)
    rng = np.random.default_rng(3)
    top = a.ridge(52, 137, 13, shade, 1.3, wide=1.4)
    for x in range(2, W, 6):
        if abs(x - 270) > 50 or rng.random() < 0.35:
            a.pine(x + int(rng.integers(-2, 3)), int(top[min(W - 1, x)]) + 5, int(rng.integers(12, 23)), mix(pine, shade, 0.35), None, x, mix(cap, shade, 0.3))
    # Danau beku
    lake = ((X - 270) / 135) ** 2 + ((Y - 152) / 11) ** 2 < 1 + (noise(4, 30, 8) - 0.5) * 0.3
    a.ridge(53, 145, 7, ground, 1.3, wide=2)
    a.paint(lake, ice)
    a.paint(lake & (noise(11, 24, 2.5) > 0.6) & (Y % 2 == 0), cap, 0.55)
    a.paint((Y > 146) & ~lake & (noise(5, 60, 6) > 0.56), shade, 0.8)
    for x, y, h in ((12, 172, 128), (44, 170, 84), (74, 168, 58), (99, 164, 38), (416, 160, 48), (518, 172, 120), (490, 162, 66), (540, 176, 92), (130, 170, 26), (394, 166, 30)):
        a.pine(x, y, h, pine, pl, 7, cap)
    # Kabin
    x, y = 434, 158
    a.shape(lambda d: d.rectangle([x, y - 24, x + 44, y], fill=1), wood)
    for r in range(y - 22, y, 4):
        a.shape(lambda d: d.line([x, r, x + 44, r], fill=1), wl)
    a.shape(lambda d: d.rectangle([x + 31, y - 48, x + 37, y - 30], fill=1), wl); a.shape(lambda d: d.rectangle([x + 30, y - 50, x + 38, y - 47], fill=1), roof)
    a.shape(lambda d: d.polygon([(x - 8, y - 22), (x + 10, y - 43), (x + 35, y - 43), (x + 52, y - 22)], fill=1), roof)
    a.shape(lambda d: d.polygon([(x - 8, y - 22), (x + 52, y - 22), (x + 49, y - 25), (x - 5, y - 25)], fill=1), mix(roof, shade, 0.7))
    if not day:
        a.glow(x + 22, y - 10, 38, lamp, 0.4)
    for wx in (x + 5, x + 29):
        a.shape(lambda d: d.rectangle([wx, y - 17, wx + 9, y - 8], fill=1), lamp)
        a.shape(lambda d: (d.line([wx + 4, y - 17, wx + 4, y - 8], fill=1), d.line([wx, y - 13, wx + 9, y - 13], fill=1)), wood)
    a.shape(lambda d: d.rectangle([x + 18, y - 17, x + 25, y], fill=1), mix(wood, '#000000', 0.35))
    for i in range(9):
        a.disc(x + 35 + np.sin(i) * 3 + i * 1.8, y - 53 - i * 5, 2 + i * 0.35, smoke, 0.34 - i * 0.03)
    a.grass(77, 170, ground, 1)
    a.paint((Y > 166) & (noise(6, 50, 6) > 0.58), shade, 0.7)
    a.save(f"salju-{'siang' if day else 'malam'}")


# ---------- Angkasa ----------
def ringed(a, x, y, r, colors, ring, tilt=0.33):
    u, v = (X - x) * np.cos(tilt) + (Y - y) * np.sin(tilt), -(X - x) * np.sin(tilt) + (Y - y) * np.cos(tilt)
    d = np.sqrt((u / (r * 2.05)) ** 2 + (v / (r * 0.5)) ** 2)
    band = (d < 1) & (d > 0.68)
    a.paint(band & (v < 0), ring[0]); a.paint(band & (v < 0) & (d > 0.87), ring[1])
    ball = (X - x) ** 2 + (Y - y) ** 2 < r * r
    wave = v + (noise(int(x), 30, 7) - 0.5) * r * 0.5
    a.paint(ball, colors[0])
    for i, c in enumerate(colors[1:4]):
        a.paint(ball & (np.floor((wave + r) / (r * 0.27)).astype(int) % 4 == i), c)
    shade = ((X - x + r * 0.5) ** 2 + (Y - y + r * 0.45) ** 2) > (r * 1.12 + BAYER * 5) ** 2
    a.paint(ball & shade, colors[4], 0.55)
    a.paint(band & (v >= 0), ring[0]); a.paint(band & (v >= 0) & (d > 0.87), ring[1])


def space(day):
    if day:
        a = Art([(0, '#8fa8f0'), (0.3, '#c3b6f5'), (0.55, '#f7cfe6'), (0.72, '#ffe9dc'), (1, '#ffe9dc')])
        a.stars(41, 60, 90, '#ffffff')
        n1, n2, na = '#ffffff', '#ffd9ee', 0.45
        pl, ring = ['#ffc9a3', '#ffb58f', '#ffd9b8', '#f79f86', '#c26f8e'], ('#fff0d8', '#f7b9b0')
        moon, moon2, crater, rim = '#f3ecfb', '#e1d5f3', '#cbbbe6', '#ffffff'
        far, body, body2, fin, glass, small = '#cdbdeb', '#ffffff', '#dcd8f0', '#ff8a7a', '#7cc8f2', ['#a9e2d6', '#8ed3c6', '#bdeee3', '#7cc4bb', '#6b8fbf']
    else:
        a = Art([(0, '#07061d'), (0.35, '#150f3d'), (0.62, '#2c1a60'), (1, '#43246f')])
        n1, n2, na = '#5a2c8c', '#a43f8e', 0.5
        pl, ring = ['#f0a35e', '#d9824e', '#ffc27c', '#c2643f', '#3a1743'], ('#ffd9a0', '#b9779a')
        moon, moon2, crater, rim = '#6d5b9c', '#594987', '#453770', '#9583c4'
        far, body, body2, fin, glass, small = '#3a2c69', '#e9e4fb', '#b3a8d6', '#ff7a8a', '#79dcff', ['#4fbfb4', '#3c9da0', '#79dccb', '#2f8290', '#1d1b4e']
    # Nebula melintang
    lane = np.clip(1 - abs((Y - 62) - (X - 270) * -0.13) / 48, 0, 1)
    for i, (c, cut) in enumerate(((n1, 0.3), (n2, 0.43), (mix(n2, '#ffffff', 0.35), 0.54))):
        n = noise(120, 95, 36, 5) * lane
        a.paint(n + (BAYER - 0.5) * 0.07 > cut, c, na * (0.8 - i * 0.15))
    if not day:
        a.stars(43, 330, 150)
    ringed(a, 118, 52, 25, pl, ring)
    ringed_ball = a.disc(392, 30, 9, small[0]); wave = Y + (noise(9, 12, 4) - 0.5) * 6
    for i in range(3):
        a.paint(ringed_ball & (np.floor(wave / 3).astype(int) % 3 == i), small[i + 1])
    a.paint(ringed_ball & ((X - 388) ** 2 + (Y - 26) ** 2 > 95), small[4], 0.6)
    # Permukaan bulan
    a.ridge(203, 136, 20, far, 1.3, mix(far, rim, 0.2), wide=1.2)
    top = a.ridge(207, 150, 10, moon, 1.6, wide=2.4)
    a.paint((Y == top[None, :]) | (Y == top[None, :] + 1), rim)
    a.paint((Y > top[None, :] + 3) & (noise(8, 40, 7) > 0.55), moon2)
    for x, y, r in ((60, 166, 15), (150, 160, 8), (212, 171, 11), (330, 167, 13), (395, 160, 7), (508, 168, 14), (285, 160, 5)):
        e = ((X - x) / r) ** 2 + ((Y - y) / (r * 0.3)) ** 2
        a.paint(e < 1.35, rim); a.paint(e < 1, crater); a.paint((e < 1) & (Y > y + r * 0.08), moon2)
    # Roket
    x, y = 455, 152
    if not day:
        a.glow(x, y - 32, 48, '#8f7bff', 0.28)
    a.shape(lambda d: d.polygon([(x - 9, y - 22), (x - 19, y - 6), (x - 19, y + 2), (x - 8, y - 6)], fill=1), fin); a.shape(lambda d: d.polygon([(x + 9, y - 22), (x + 19, y - 6), (x + 19, y + 2), (x + 8, y - 6)], fill=1), mix(fin, '#000000', 0.22))
    hull = (abs(X - x) < 10.5 * np.clip(np.sin(np.pi * np.clip((Y - (y - 72)) / 92, 0, 1)) ** 0.62, 0, 1)) & (Y > y - 72) & (Y < y - 4)
    a.paint(hull, body); a.paint(hull & (X > x + 3), body2); a.paint(hull & (Y < y - 55), fin); a.paint(hull & (Y < y - 55) & (X > x + 2), mix(fin, '#000000', 0.2)); a.paint(hull & (Y > y - 14) & (Y < y - 10), fin)
    a.disc(x, y - 40, 5.6, body2 if day else '#7d70ad'); a.disc(x, y - 40, 4.2, glass); a.disc(x - 1.3, y - 41.5, 1.3, '#ffffff')
    a.shape(lambda d: d.polygon([(x - 6, y - 4), (x + 6, y - 4), (x + 8, y + 1), (x - 8, y + 1)], fill=1), mix(body2, '#000000', 0.4))
    # Bendera, jejak, dan kubah kecil
    a.shape(lambda d: d.line([84, 128, 84, 153], fill=1), body2); a.shape(lambda d: d.polygon([(85, 128), (100, 131), (98, 134), (100, 138), (85, 137)], fill=1), fin)
    dx, dy = 26, 152
    dome = ((X - dx) / 19) ** 2 + ((Y - dy) / 17) ** 2 < 1
    a.paint(dome & (Y <= dy), glass, 0.55); a.paint(dome & (Y <= dy) & (((X - dx) / 16) ** 2 + ((Y - dy) / 14) ** 2 > 1), body)
    a.shape(lambda d: d.rectangle([dx - 21, dy, dx + 21, dy + 3], fill=1), body2)
    a.pine(dx - 5, dy, 11, '#3f9a68', '#6bc987', 3); a.pine(dx + 7, dy, 8, '#3f9a68', '#6bc987', 4)
    a.save(f"angkasa-{'siang' if day else 'malam'}")


# ---------- Benda yang bergerak sendiri ----------
def sprite(name, w, h, draw):
    img = Image.new('RGBA', (w, h))
    draw(ImageDraw.Draw(img))
    OUT.mkdir(parents=True, exist_ok=True)
    img.resize((w * SCALE, h * SCALE), Image.NEAREST).save(OUT / f'{name}.webp', lossless=True, method=6)


def boat(hull, sail, jib):
    def draw(d):
        d.polygon([(1, 25), (24, 25), (20, 30), (4, 30)], fill=hull)
        d.polygon([(12, 0), (12, 23), (24, 23)], fill=sail)
        d.polygon([(10, 5), (10, 23), (3, 23)], fill=jib)
        d.line([11, 0, 11, 25], fill=hull)
    return draw


def balloon(d):
    d.ellipse([0, 0, 22, 22], fill='#ff7f73'); d.polygon([(2, 16), (20, 16), (13, 27), (9, 27)], fill='#ff7f73')
    d.ellipse([4, 0, 18, 22], fill='#ffe2a6'); d.polygon([(5, 17), (17, 17), (13, 27), (9, 27)], fill='#ffe2a6')
    d.ellipse([8, 0, 14, 22], fill='#ff7f73'); d.polygon([(8, 17), (14, 17), (12, 27), (10, 27)], fill='#ff7f73')
    d.line([9, 27, 9, 30], fill='#7a5236'); d.line([13, 27, 13, 30], fill='#7a5236'); d.rectangle([8, 30, 14, 34], fill='#a8714c'); d.line([8, 30, 14, 30], fill='#7a5236')


def astronaut(d):
    d.rectangle([3, 9, 16, 19], fill='#8d86b5')
    d.rounded_rectangle([5, 10, 14, 21], 2, fill='#f4f2ff'); d.rectangle([12, 11, 14, 20], fill='#cfcae6')
    d.line([4, 13, 1, 10], fill='#f4f2ff', width=3); d.line([15, 13, 18, 16], fill='#cfcae6', width=3)
    d.rectangle([5, 21, 8, 25], fill='#f4f2ff'); d.rectangle([11, 21, 14, 24], fill='#cfcae6')
    d.rounded_rectangle([3, 0, 16, 11], 4, fill='#ffffff'); d.rounded_rectangle([5, 3, 14, 9], 2, fill='#2b2f63'); d.line([6, 4, 8, 4], fill='#9fe8ff'); d.point([6, 5], fill='#9fe8ff')
    d.rectangle([7, 14, 10, 16], fill='#ff7a8a'); d.point([12, 14], fill='#6df0ff')


sprite('perahu-siang', 26, 31, boat('#a4513f', '#fff8ec', '#ff9d76'))
sprite('perahu-malam', 26, 31, boat('#120c26', '#c98bb0', '#8a5796'))
sprite('balon', 23, 35, balloon)
sprite('astronaut', 20, 26, astronaut)
# Pemandangan bawaan digambar terpisah; di sini hanya dikecilkan untuk pratinjau.
for source, name in (('senja.png', 'malam'), ('siang.webp', 'siang')):
    Image.open(Path(__file__).parent.parent / 'src' / source).convert('RGB').resize((W, H), Image.LANCZOS).save(OUT / f'pegunungan-{name}-kecil.webp', quality=82, method=6)
for scene in (beach, city, snow, space):
    for day in (False, True):
        scene(day)
