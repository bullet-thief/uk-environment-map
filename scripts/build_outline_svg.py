"""Makes uk-outline.svg from data/uk-outline.json. It is shown until the map has drawn.

Its edges are the UK's own, in the map's projection, so it sits exactly where the map
will appear. Run it again only if the outline changes.
"""
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCALE = 100


def project(lat, lon):
    return lon * SCALE, -math.degrees(math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))) * SCALE


def main():
    rings = [[project(*point[:2]) for point in ring] for ring in json.loads((ROOT / 'data' / 'uk-outline.json').read_text('utf-8'))['rings']]
    left, right = min(x for r in rings for x, _ in r), max(x for r in rings for x, _ in r)
    top, bottom = min(y for r in rings for _, y in r), max(y for r in rings for _, y in r)
    path = ''
    for ring in rings:
        kept = [ring[0]]
        for point in ring[1:]:
            if math.dist(point, kept[-1]) > 1.6:
                kept.append(point)
        if len(kept) > 3:
            path += 'M' + 'L'.join(f'{x - left:.0f} {y - top:.0f}' for x, y in kept) + 'Z'
    out = ROOT / 'uk-outline.svg'
    out.write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {right - left:.1f} {bottom - top:.1f}">'
                   f'<path d="{path}" fill="#F6F8F6" stroke="#8FA0A6" stroke-width="2"/></svg>\n', encoding='utf-8')
    print(f'Wrote uk-outline.svg ({out.stat().st_size // 1000} KB)')


if __name__ == '__main__':
    main()
