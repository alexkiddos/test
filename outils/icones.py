#!/usr/bin/env python3
# Icônes PWA à partir du logo fourni (JPEG 1024, carré arrondi sur fond blanc).
# Le contour suit la forme réelle du logo (pixels non blancs), rogné de 4 px pour ôter le liseré clair du JPEG.
import sys
import numpy as np
from PIL import Image, ImageFilter
# Usage : python3 outils/icones.py outils/logo-source.jpg assets
src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGB')
sq = im.crop((41, 42, 983, 984))                     # carré arrondi mesuré dans l'image (51…973), plus 10 px de fond blanc autour
S = sq.size[0]
NAVY = (1, 32, 88)
a = np.array(sq).astype(int)
inside = Image.fromarray(((a.sum(2) < 690) * 255).astype('uint8'))
# on remplit les trous (le pin blanc est à l'intérieur) : composante extérieure = blanc relié aux bords
from PIL import ImageDraw
outside = inside.copy(); ImageDraw.floodfill(outside, (0, 0), 128); ImageDraw.floodfill(outside, (S - 1, 0), 128)
ImageDraw.floodfill(outside, (0, S - 1), 128); ImageDraw.floodfill(outside, (S - 1, S - 1), 128)
mask = Image.fromarray(((np.array(outside) != 128) * 255).astype('uint8'))
mask = mask.filter(ImageFilter.MinFilter(9)).filter(ImageFilter.GaussianBlur(1.2))
any_ = sq.convert('RGBA'); any_.putalpha(mask); any_ = any_.crop((6, 6, S - 6, S - 6))
full = Image.new('RGB', (S, S), NAVY); full.paste(sq, (0, 0), mask); full = full.crop((10, 10, S - 10, S - 10))   # pleine page, sans marge
# Pleine page : la route verte, coupée par l'arrondi du logo, est prolongée jusqu'au coin bas gauche.
# Son bord haut est prolongé en ligne droite (pente mesurée juste avant l'arrondi) ; dessous, tout est vert.
F = np.array(full).astype(float)
# masque du logo rogné de 6 px de plus : le vert recouvre aussi le liseré sombre de l'ancien arrondi
M = np.array(mask.filter(ImageFilter.MinFilter(13)).filter(ImageFilter.GaussianBlur(1)).crop((10, 10, S - 10, S - 10))).astype(float) / 255
n = F.shape[0]; c = F[n // 2:, :n // 2]
green_px = (c[:, :, 1] - c[:, :, 0] > 120) & (c[:, :, 1] > 170)
pts = [(x, n // 2 + np.where(green_px[:, x])[0].min()) for x in range(45, 76, 3) if green_px[:, x].any()]
k, b = np.polyfit([p[0] for p in pts], [p[1] for p in pts], 1)          # bord haut de la route : y = k·x + b
GREEN = np.median(c[green_px], axis=0)
yy, xx = np.mgrid[0:n, 0:n].astype(float)
cover = np.clip(yy - (k * xx + b) + .5, 0, 1)                            # 1 sous le bord (anticrénelé sur 1 px)
# seulement hors du logo : dans le coin bas gauche, et le long du bord bas jusqu'au bord droit de la route (x ≈ 388)
zone = np.maximum((xx < 205) & (yy > n - 205), (yy > n - 16) * np.clip(388.5 - xx, 0, 1))
w = (1 - M) * cover * zone
F = F * (1 - w[..., None]) + GREEN * w[..., None]
full = Image.fromarray(F.round().astype('uint8'))
def save(img, size, name):
    img.resize((size, size), Image.LANCZOS).save(f'{out}/{name}', optimize=True)
for size, name in [(192, 'icon-192.png'), (512, 'icon-512.png'), (32, 'logo-compact-32.png'), (64, 'logo-compact-64.png'), (192, 'logo-compact-192.png')]:
    save(any_, size, name)
save(full, 512, 'icon-maskable-512.png')
save(full, 180, 'apple-touch-icon.png')
