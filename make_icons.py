"""Genera logo.svg e le icone PNG dell'app dal logo (anello + foglia + spunta, "logo 07").

Uso:  python make_icons.py        (richiede Pillow e Microsoft Edge; Edge rasterizza l'SVG)
Output: logo.svg · icon-192.png · icon-512.png (any) · icon-maskable-512.png (con margine di sicurezza)

La geometria è definita una sola volta, qui sotto, in uno spazio 512×512.
"""
import os, subprocess, tempfile, shutil
from math import cos, sin, radians
from PIL import Image

EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
DARK, LIGHT, CHECK = '#2e7d32', '#7cb342', '#62b83a'
BG = '#f6f8f2'                               # sfondo icone (crema molto chiaro)
CX, CY = 256, 262


def pt(r, deg):
    return CX + r * cos(radians(deg)), CY + r * sin(radians(deg))


def arc(r, a0, a1):
    """Arco orario da a0 a a1 (gradi, y verso il basso come in SVG)."""
    (x0, y0), (x1, y1) = pt(r, a0), pt(r, a1)
    large = 1 if (a1 - a0) % 360 > 180 else 0
    return f'M{x0:.1f},{y0:.1f} A{r},{r} 0 {large} 1 {x1:.1f},{y1:.1f}'


def symbol():
    return f'''
  <path d="{arc(150, -18, 280)}" fill="none" stroke="{DARK}" stroke-width="26" stroke-linecap="round"/>
  <path d="{arc(104, 8, 215)}" fill="none" stroke="{LIGHT}" stroke-width="14" stroke-linecap="round"/>
  <path d="{arc(104, -112, -34)}" fill="none" stroke="{LIGHT}" stroke-width="14" stroke-linecap="round" stroke-dasharray="20 22"/>
  <path d="M112,198 C86,128 150,78 218,92 C226,150 178,214 112,198 Z" fill="{LIGHT}" stroke="{DARK}" stroke-width="14" stroke-linejoin="round"/>
  <path d="M126,184 C150,150 176,122 200,106" fill="none" stroke="{DARK}" stroke-width="8" stroke-linecap="round"/>
  <path d="M178,276 L236,332 L390,150" fill="none" stroke="{DARK}" stroke-width="46" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M178,276 L236,332 L390,150" fill="none" stroke="{CHECK}" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>'''


def svg(bg=None, scale=1.0):
    g = f'<g transform="translate(256 256) scale({scale}) translate(-256 -256)">{symbol()}\n  </g>'
    rect = f'<rect width="512" height="512" fill="{bg}"/>' if bg else ''
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">\n  {rect}\n  {g}\n</svg>\n'


def rasterize(svg_text, out_png, px=1024):
    tmp = tempfile.mkdtemp()
    html = os.path.join(tmp, 'p.html')
    open(html, 'w', encoding='utf-8').write(
        f'<!doctype html><meta charset=utf-8><style>html,body{{margin:0;overflow:hidden;background:{BG}}}svg{{display:block;width:{px}px;height:{px}px}}</style>{svg_text}')
    shot = os.path.join(tmp, 's.png')
    subprocess.run([EDGE, '--headless', '--disable-gpu', f'--user-data-dir={os.path.join(tmp, "u")}', '--hide-scrollbars',
                    '--force-device-scale-factor=1', f'--window-size={px},{px + 200}', f'--screenshot={shot}', 'file:///' + html.replace('\\', '/')],
                   timeout=90, capture_output=True)
    im = Image.open(shot).convert('RGB').crop((0, 0, px, px))
    im.save(out_png)
    shutil.rmtree(tmp, ignore_errors=True)
    return im


here = os.path.dirname(os.path.abspath(__file__))
open(os.path.join(here, 'logo.svg'), 'w', encoding='utf-8').write(svg())            # sorgente: sfondo trasparente

any_big = rasterize(svg(BG, 1.0), os.path.join(here, '_any_1024.png'))
mask_big = rasterize(svg(BG, 0.8), os.path.join(here, '_mask_1024.png'))              # simbolo dentro il 80% centrale: sicuro per le maschere Android
for name, im, size in [('icon-512.png', any_big, 512), ('icon-192.png', any_big, 192), ('icon-maskable-512.png', mask_big, 512)]:
    im.resize((size, size), Image.LANCZOS).save(os.path.join(here, name), optimize=True)
for tmp in ('_any_1024.png', '_mask_1024.png'):
    os.remove(os.path.join(here, tmp))
print('ok: logo.svg, icon-192.png, icon-512.png, icon-maskable-512.png')
