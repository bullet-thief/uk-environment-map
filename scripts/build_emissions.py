"""Turns the official greenhouse gas download into data/processed/emissions.json.

Run from any folder:  python3 scripts/build_emissions.py

It finds the newest release by itself. The script stops if its areas do not
exactly match the council borders (see common.py).
"""
import csv
import re
from collections import defaultdict

from common import council_areas, download, govuk_page, write

COLLECTION = 'government/collections/uk-local-authority-and-regional-greenhouse-gas-emissions-statistics'

CODE = 'Local Authority Code'
EMISSIONS = 'Territorial emissions (kt CO2e)'
POPULATION = 'Mid-year Population (thousands)'
COLUMNS = ['Country', 'Local Authority', CODE, 'Calendar Year', EMISSIONS, POPULATION]


def read_emissions(path):
    """Adds up all sectors and gases for each area and year."""
    totals = defaultdict(float)
    populations = {}
    areas = {}
    incomplete = set()  # area and year pairs with a blank emissions cell
    with open(path, encoding='utf-8-sig', newline='') as file:
        reader = csv.DictReader(file)
        missing = [name for name in COLUMNS if name not in reader.fieldnames]
        if missing:
            raise SystemExit(f'The emissions file has changed. Missing columns: {missing}')
        for row in reader:
            key = (row[CODE], int(row['Calendar Year']))  # the code is blank for "Unallocated"
            if row[EMISSIONS].strip():
                totals[key] += float(row[EMISSIONS])
            else:
                incomplete.add(key)
            if row[CODE]:
                areas[row[CODE]] = (row['Local Authority'], row['Country'])
                if row[POPULATION].strip():
                    populations[key] = float(row[POPULATION])
    return totals, populations, areas, incomplete


def per_person(totals, populations, incomplete, key):
    """Thousand tonnes / thousand people = tonnes per person. None means "No data"."""
    if key in incomplete or key not in totals or not populations.get(key):
        return None
    return round(totals[key] / populations[key], 3)


def main():
    # Releases are named after their last year: "...-2005-to-2024".
    listed = [item['base_path'] for item in govuk_page(COLLECTION, 'emissions-collection.json', fresh=True)['links']['documents']]
    named = {int(found[1]): path for path in listed if (found := re.search(r'emissions-(?:national-)?statistics-2005-to-(\d{4})$', path))}
    if not named:
        raise SystemExit('No emissions release found on GOV.UK. Check the collection page.')
    page = named[max(named)].lstrip('/')
    name = page.rsplit('/', 1)[1]
    release = govuk_page(page, f'{name}.json', fresh=True)
    csv_urls = [item['url'] for item in release['details']['attachments'] if item['url'].endswith('.csv')]
    if len(csv_urls) != 1:
        raise SystemExit(f'Expected one CSV on the release page, found {len(csv_urls)}')

    totals, populations, areas, incomplete = read_emissions(download(csv_urls[0], f'{name}.csv'))
    years = sorted({year for _, year in totals})

    borders = set(council_areas())
    if borders != set(areas):
        raise SystemExit('The areas do not match. Try different BOUNDARIES in common.py.\n'
                         f'Only in emissions: {sorted(set(areas) - borders)}\n'
                         f'Only in borders: {sorted(borders - set(areas))}')

    # The UK average includes emissions that could not be tied to an area.
    average = []
    for year in years:
        keys = [(code, year) for code in areas]
        complete = all(key in populations for key in keys) and not any(key[1] == year for key in incomplete)
        total = sum(value for (_, when), value in totals.items() if when == year)
        average.append(round(total / sum(populations[key] for key in keys), 3) if complete else None)

    write('emissions.json', {
        'published': release['first_published_at'][:10],
        'source': f'https://www.gov.uk/{page}',
        'years': [str(year) for year in years],
        'average': average,
        'areas': {code: {
            'name': name,
            'nation': nation,
            'values': [per_person(totals, populations, incomplete, (code, year)) for year in years]
        } for code, (name, nation) in sorted(areas.items(), key=lambda item: item[1])}
    })
    print(f'{len(areas)} areas, {years[0]} to {years[-1]}')


if __name__ == '__main__':
    main()
