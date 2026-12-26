"""Makes data/processed/flood-areas.json: roughly where each flood warning area is.

Run from any folder:  python3 scripts/build_floodareas.py

The warnings themselves are read live by the website. This file only places them on
the map, and the areas rarely change.
"""
import json

from common import download, write

AREAS = 'https://environment.data.gov.uk/flood-monitoring/id/floodAreas?_limit=20000'


def main():
    items = json.loads(download(AREAS, 'flood-areas.json', fresh=True).read_text('utf-8'))['items']
    if len(items) >= 20000:
        raise SystemExit('There may be more areas than were asked for. Raise _limit.')
    places = {item['notation']: [round(item['lat'], 4), round(item['long'], 4)]
              for item in items if 'lat' in item and 'long' in item}
    write('flood-areas.json', places)
    print(f'{len(places)} of {len(items)} flood areas have a position')


if __name__ == '__main__':
    main()
