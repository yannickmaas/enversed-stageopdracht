# Combine the obstacle renders: shadow render as base, a dark outline around the model, the model on top; 
# then write them as data URLs into case_sprites-like JS. Usage: python3 build_obst.py <dir> <out.js>
import sys, json, base64, io
from PIL import Image, ImageFilter
d, out = sys.argv[1], sys.argv[2]
meta = json.load(open(f'{d}/meta.json'))
COL = {'Foodtruck': '#3E8ED0', 'Hek': '#17A3A3', 'Toiletten': '#8C6BC8', 'Merch': '#E0337A'}
res = {}
for n, m in meta.items():
    withg = Image.open(f'{d}/{n}_1.png').convert('RGBA')
    model = Image.open(f'{d}/{n}_0.png').convert('RGBA')
    a = model.getchannel('A').point(lambda v: 255 if v > 110 else 0)
    ring = a.filter(ImageFilter.MaxFilter(7))  # ~1.5 game px outline at PX=2
    c = COL[n].lstrip('#'); r, g, b = (int(c[i:i+2], 16) for i in (0, 2, 4))
    k = 0.38
    outline = Image.new('RGBA', model.size, (int(r*k), int(g*k), int(b*k), 255))
    img = withg.copy()
    img.paste(outline, (0, 0), ring)
    img.alpha_composite(model)
    img.save(f'{d}/{n}_final.png')
    buf = io.BytesIO(); img.save(buf, 'PNG')
    res[n] = dict(m, src='data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode())
js = '// 3D models of the fixed obstacles, rendered with three.js (tools/render3d/obstacles.html). Generated file.\n'
js += '// Draw at (o.x - ox, o.y - oy) with size w x h (game px); top = height of the roof, for the name label.\n'
js += 'window.FC_OBST_SPRITES = ' + json.dumps(res) + ';\n'
open(out, 'w').write(js)
print({n: len(v['src'])//1024 for n, v in res.items()})
