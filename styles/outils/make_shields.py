"""Génère le sprite des cartouches de routes.

Cartouches étirables (stretchX / stretchY / content) pour icon-text-fit :
la boîte s'adapte à la longueur du numéro (A 13, D 225A…).

Usage : python3 outils/make_shields.py  -> shields.json/.png et @2x
"""
import json
from PIL import Image, ImageDraw

SHIELDS = {
    # nom : (fond, bordure)
    "shield-red": ("#f13b3b", "#ffffff"),     # A, N
    "shield-yellow": ("#fce466", "#5c5420"),  # D
    "shield-green": ("#2e8b57", "#ffffff"),   # E
}
W, H, R = 20, 18, 3  # taille 1x et rayon des coins


def build(ratio):
    w, h, r = W * ratio, H * ratio, R * ratio
    sheet = Image.new("RGBA", (w * len(SHIELDS), h), (0, 0, 0, 0))
    index = {}
    for i, (name, (fill, border)) in enumerate(SHIELDS.items()):
        img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        d = ImageDraw.Draw(img)
        d.rounded_rectangle([0, 0, w - 1, h - 1], radius=r, fill=border)
        b = ratio  # bordure de 1 px (2 px en @2x)
        d.rounded_rectangle([b, b, w - 1 - b, h - 1 - b], radius=max(r - b, 1), fill=fill)
        sheet.paste(img, (i * w, 0))
        index[name] = {
            "x": i * w, "y": 0, "width": w, "height": h, "pixelRatio": ratio,
            "stretchX": [[5 * ratio, 15 * ratio]],
            "stretchY": [[5 * ratio, 13 * ratio]],
            "content": [3 * ratio, 2 * ratio, 17 * ratio, 16 * ratio],
        }
    suffix = "@2x" if ratio == 2 else ""
    sheet.save(f"shields{suffix}.png")
    with open(f"shields{suffix}.json", "w") as f:
        json.dump(index, f, indent=1)


if __name__ == "__main__":
    build(1)
    build(2)
    print("ok")
