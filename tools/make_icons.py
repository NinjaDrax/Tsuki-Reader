"""Generates the Tsuki Reader app icons into ./icons from tools/logo.png."""
from PIL import Image, ImageDraw
import os

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(SCRIPT_DIR), 'icons')
os.makedirs(OUT, exist_ok=True)
BG = (255, 255, 255, 255)  # the mascot is black, so it needs a light background

logo = Image.open(os.path.join(SCRIPT_DIR, 'logo.png')).convert('RGBA')
logo = logo.crop(logo.getchannel('A').getbbox())
side = max(logo.size)
square = Image.new('RGBA', (side, side), (0, 0, 0, 0))
square.paste(logo, ((side - logo.width) // 2, (side - logo.height) // 2), logo)


def make(size, maskable=False):
    im = Image.new('RGBA', (size, size), BG if maskable else (0, 0, 0, 0))
    if not maskable:
        ImageDraw.Draw(im).rounded_rectangle(
            [0, 0, size - 1, size - 1], radius=int(size * .22), fill=BG)
    # Android crops maskable icons, so they need more padding
    pad = int(size * (.18 if maskable else .08))
    inner = size - pad * 2
    im.alpha_composite(square.resize((inner, inner), Image.LANCZOS), (pad, pad))
    return im


make(192).save(os.path.join(OUT, 'icon-192.png'))
make(512).save(os.path.join(OUT, 'icon-512.png'))
make(512, True).save(os.path.join(OUT, 'maskable-512.png'))
make(180, True).convert('RGB').save(os.path.join(OUT, 'apple-touch-icon.png'))
print('icons generated')
