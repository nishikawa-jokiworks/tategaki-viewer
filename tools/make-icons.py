#!/usr/bin/env python3
"""WEB版（PWA）用アイコンを www/icons/ に生成する（要 Pillow）。

生成り色の地に縦の柱を並べ、1本だけ朱色にした図案。
"""
import os

from PIL import Image, ImageDraw

KINARI = (247, 241, 225)
SUMI = (43, 43, 43)
SHU = (196, 90, 60)


def make(size, path, pad_ratio=0.0):
    img = Image.new("RGB", (size, size), KINARI)
    d = ImageDraw.Draw(img)
    pad = size * pad_ratio
    area = size - pad * 2
    cols = 5
    col_w = area / (cols * 2 - 1)
    top = pad + area * 0.16
    bottom = pad + area * 0.84
    for i in range(cols):
        x = pad + area - col_w * (i * 2 + 1)
        color = SHU if i == 0 else SUMI
        d.rectangle([x, top, x + col_w, bottom], fill=color)
    img.save(path)
    print(path)


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    out = os.path.join(here, "..", "www", "icons")
    os.makedirs(out, exist_ok=True)
    make(192, os.path.join(out, "icon-192.png"))
    make(512, os.path.join(out, "icon-512.png"))
    make(512, os.path.join(out, "icon-maskable-512.png"), pad_ratio=0.12)
    make(180, os.path.join(out, "apple-touch-icon.png"))


if __name__ == "__main__":
    main()
