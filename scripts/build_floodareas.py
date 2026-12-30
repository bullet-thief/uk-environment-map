"""Makes data/processed/flood-areas.json: where each flood warning area is, and which
councils it touches.

Run from any folder:  python3 scripts/build_floodareas.py
Add --fresh to download the outlines again (about 150 MB).

The warnings themselves are read live by the website, and the areas rarely change.
"""
import json
import sys

from common import council_areas, download, write
from councils import Councils

AREAS = 'https://environment.data.gov.uk/flood-monitoring/id/floodAreas?_limit=20000'
OUTLINES = ('https://environment.data.gov.uk/spatialdata/{0}/wfs?service=WFS&version=2.0.0&request=GetFeature'
            '&typeNames={1}&srsName=EPSG:4326&outputFormat=application/json')
LAYERS = [
    ('flood-alert-areas', 'dataset-864c72de-d465-11e4-855f-f0def148f590:Flood_Alert_Areas'),
    ('flood-warning-areas', 'dataset-87e5d78f-d465-11e4-9343-f0def148f590:Flood_Warning_Areas'),
]


def points(part):
    """Every corner of an outline, rounded to about 100 m."""
    if isinstance(part[0], (int, float)):
        yield round(part[1], 3), round(part[0], 3)
    else:
        for inner in part:
            yield from points(inner)


def main():
    fresh = '--fresh' in sys.argv
    items = json.loads(download(AREAS, 'flood-areas.json', fresh=True).read_text('utf-8'))['items']
    if len(items) >= 20000:
        raise SystemExit('There may be more areas than were asked for. Raise _limit.')
    councils = Councils()
    touching = {}
    for name, layer in LAYERS:
        for area in json.loads(download(OUTLINES.format(name, layer), f'{name}.geojson', fresh).read_text('utf-8'))['features']:
            corners = set(points(area['geometry']['coordinates']))
            touching[area['properties']['fws_tacode']] = {councils.at(*corner) for corner in corners} - {None}

    # The Environment Agency also names the councils, or the county where there are districts.
    by_name = {area['name']: code for code, area in council_areas().items() if code[0] == 'E'}
    by_name.update({'City of Bristol': by_name['Bristol, City of'], 'Herefordshire': by_name['Herefordshire, County of'],
                    'City of Kingston upon Hull': by_name['Kingston upon Hull, City of'], 'City of Westminster': by_name['Westminster']})
    places, added, unmatched = {}, 0, []
    for item in items:
        code = item['notation']
        found = {area for area in touching.get(code, set()) if area[0] == 'E'}
        named = {by_name[name.strip()] for name in item.get('county', '').split(',') if name.strip() in by_name}
        added += len(named - found)
        if not found | named:
            unmatched.append(code)
            continue
        if 'lat' in item and 'long' in item:
            places[code] = [round(item['lat'], 4), round(item['long'], 4), sorted(found | named)]
    write('flood-areas.json', places)
    print(f'{len(places)} of {len(items)} flood areas have a position and a council.',
          f'{added} councils were added from the Agency\'s own list. No council: {unmatched}')


if __name__ == '__main__':
    main()
