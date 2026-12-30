"""Makes data/processed/flood-areas.json: where each flood warning area is, and which
councils it touches.

Run from any folder:  python3 scripts/build_floodareas.py
Add --fresh to download the outlines again (about 150 MB).

The warnings themselves are read live by the website, and the areas rarely change.
"""
import json
import sys
from collections import defaultdict
from math import ceil, floor

from common import council_areas, download, write
from councils import Councils

AREAS = 'https://environment.data.gov.uk/flood-monitoring/id/floodAreas?_limit=20000'
OUTLINES = ('https://environment.data.gov.uk/spatialdata/{0}/wfs?service=WFS&version=2.0.0&request=GetFeature'
            '&typeNames={1}&srsName=EPSG:4326&outputFormat=application/json')
LAYERS = [
    ('flood-alert-areas', 'dataset-864c72de-d465-11e4-855f-f0def148f590:Flood_Alert_Areas'),
    ('flood-warning-areas', 'dataset-87e5d78f-d465-11e4-9343-f0def148f590:Flood_Warning_Areas'),
]


STEP = 0.003  # degrees; about 300 m


def points(shape):
    """Every corner of an outline, and a grid of points inside it. Without the grid, a
    council that only the middle of an outline touches would be missed."""
    polygons = [shape['coordinates']] if shape['type'] == 'Polygon' else shape['coordinates']
    for rings in polygons:
        crossings = defaultdict(list)
        for ring in rings:
            for (x1, y1, *_), (x2, y2, *_) in zip(ring, ring[1:]):
                yield y1, x1
                for row in range(ceil(min(y1, y2) / STEP), floor(max(y1, y2) / STEP) + 1):
                    y = row * STEP
                    if (y1 > y) != (y2 > y):
                        crossings[row].append(x1 + (y - y1) / (y2 - y1) * (x2 - x1))
        for row, found in crossings.items():
            found.sort()
            for left, right in zip(found[::2], found[1::2]):
                for column in range(ceil(left / STEP), floor(right / STEP) + 1):
                    yield row * STEP, column * STEP


def main():
    fresh = '--fresh' in sys.argv
    items = json.loads(download(AREAS, 'flood-areas.json', fresh=True).read_text('utf-8'))['items']
    if len(items) >= 20000:
        raise SystemExit('There may be more areas than were asked for. Raise _limit.')
    councils = Councils()
    touching = {}
    for name, layer in LAYERS:
        for area in json.loads(download(OUTLINES.format(name, layer), f'{name}.geojson', fresh).read_text('utf-8'))['features']:
            touching[area['properties']['fws_tacode']] = {councils.at(*point) for point in points(area['geometry'])} - {None}

    # The Environment Agency also names the councils, or the county where there are districts.
    by_name = {area['name']: code for code, area in council_areas().items() if code[0] == 'E'}
    by_name.update({'City of Bristol': by_name['Bristol, City of'], 'Herefordshire': by_name['Herefordshire, County of'],
                    'City of Kingston upon Hull': by_name['Kingston upon Hull, City of'], 'City of Westminster': by_name['Westminster']})
    places, added, unmatched = {}, [], []
    for item in items:
        code = item['notation']
        found = {area for area in touching.get(code, set()) if area[0] == 'E'}
        named = {by_name[name.strip()] for name in item.get('county', '').split(',') if name.strip() in by_name}
        added += [(code, area) for area in sorted(named - found)]
        if not found | named:
            unmatched.append(code)
            continue
        if 'lat' in item and 'long' in item:
            places[code] = [round(item['lat'], 4), round(item['long'], 4), sorted(found | named)]
    write('flood-areas.json', places)
    print(f'{len(places)} of {len(items)} flood areas have a position and a council.',
          f'No council: {unmatched}')
    print(f'{len(added)} councils were added only because the Agency names them: {added}')


if __name__ == '__main__':
    main()
