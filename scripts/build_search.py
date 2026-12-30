"""Makes data/processed/search.json: council areas and lottery grant titles, so the
search box does not have to download the full datasets.

Run it after build_areas.py, build_emissions.py or build_grants.py:
    python3 scripts/build_search.py
"""
import json

from build_entries import slug
from common import PROCESSED, write


def main():
    read = lambda name: json.loads((PROCESSED / name).read_text('utf-8'))['areas']
    areas, grants = read('emissions.json'), read('grants.json')
    if set(areas) != set(grants):
        raise SystemExit('The emissions and grants files cover different councils. Rebuild both.')
    write('search.json', {
        'areas': [[code, area['name'], area['nation'], slug(area['name'])] for code, area in areas.items()],
        'grants': [[grant['ref'], grant['title'], code] for code, area in grants.items() for grant in area['grants']],
    })
    print(len(areas), 'areas')


if __name__ == '__main__':
    main()
