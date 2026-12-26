"""Turns Defra's council fly-tipping download into data/processed/flytipping.json.

Run from any folder:  python3 scripts/build_flytipping.py

It always looks for the newest file on data.gov.uk. England only: other areas are
written as having no data.
"""
import csv
import json

from common import council_areas, download, govuk_page, write

PACKAGE = 'https://ckan.publishing.service.gov.uk/api/3/action/package_show?id=fly-tipping_in_england_'
RESOURCE = 'local authority fly tipping incidents'
PAGE = 'government/statistics/fly-tipping-statistics-for-england'

# Defra says figures before this year were worked out differently and do not compare.
FIRST_YEAR = '2019-20'

# Same councils, given new codes when their shared border moved slightly in 2025.
NEW_CODES = {'E08000016': 'E08000038', 'E08000019': 'E08000039'}  # Barnsley, Sheffield

CODE = 'ONS Code'
COUNT = 'Total Incidents'
RATE = 'Incidents per 1,000 people'
BASIS = 'Reporting basis'
COLUMNS = ['Year', CODE, 'LA Name', 'Region', COUNT, RATE, BASIS]
BASES = {
    'All incidents': 'all',
    'Customer/public reported only': 'public',
    'Staff/contractor and pro-actively cleared only': 'staff',
    'Reporting basis changed during the year': 'changed'
}
NO_DATA = ':'  # Defra's own marker


def number(text):
    text = text.strip().replace(',', '')
    return None if text in ('', NO_DATA) else float(text)


def read_rows(path):
    with open(path, encoding='cp1252', newline='') as file:
        next(file)  # a title line sits above the column names
        reader = csv.DictReader(file)
        reader.fieldnames = [name.strip() for name in reader.fieldnames]
        missing = [name for name in COLUMNS if name not in reader.fieldnames]
        if missing:
            raise SystemExit(f'The fly-tipping file has changed. Missing columns: {missing}')
        return [row for row in reader if row['Year'].strip() >= FIRST_YEAR]


def main():
    package = json.loads(download(PACKAGE, 'fly-tipping-package.json', fresh=True).read_text('utf-8'))
    urls = [item['url'] for item in package['result']['resources']
            if (item['name'] or '').strip().lower().startswith(RESOURCE)]
    if len(urls) != 1:
        raise SystemExit(f'Expected one council incidents file on data.gov.uk, found {len(urls)}')
    rows = read_rows(download(urls[0], urls[0].rsplit('/', 1)[1].replace('+', '-')))
    page = govuk_page(PAGE, 'fly-tipping-page.json', fresh=True)

    years = sorted({row['Year'].strip() for row in rows})
    average = [None] * len(years)
    councils = {}
    for row in rows:
        index = years.index(row['Year'].strip())
        name = row['LA Name'].strip()
        if row['Region'].strip() == '*Total England':
            average[index] = round(number(row[RATE]), 1)
        if not row[CODE].startswith('E0'):
            continue  # totals for England and its regions
        basis = row[BASIS].strip()
        if basis != NO_DATA and basis not in BASES:
            raise SystemExit(f'Unknown reporting basis for {name}: {basis}')
        code = NEW_CODES.get(row[CODE], row[CODE])
        council = councils.setdefault(code, {'values': [None] * len(years), 'counts': [None] * len(years),
                                             'bases': [None] * len(years)})
        rate, count = number(row[RATE]), number(row[COUNT])
        council['values'][index] = None if rate is None else round(rate, 1)
        council['counts'][index] = None if count is None else int(count)
        council['bases'][index] = BASES.get(basis)

    if None in average:
        raise SystemExit(f'No England average found for every year: {average}')

    # Councils that have since merged only have figures for earlier years. They are
    # left out: the new council shows "No data" for the years before it existed.
    areas = council_areas()
    latest = {NEW_CODES.get(row[CODE], row[CODE]) for row in rows
              if row['Year'].strip() == years[-1] and row[CODE].startswith('E0')}
    england = {code for code, area in areas.items() if area['nation'] == 'England'}
    if latest != england:
        raise SystemExit('The councils do not match the borders in common.py.\n'
                         f'Only in fly-tipping: {sorted(latest - england)}\nOnly in borders: {sorted(england - latest)}')

    result = {}
    for code, area in sorted(areas.items(), key=lambda item: (item[1]['nation'], item[1]['name'])):
        entry = {'name': area['name'], 'nation': area['nation']}
        council = councils.get(code) if code in england else None
        if council:
            used = {basis for basis in council['bases'] if basis}
            entry.update(values=council['values'], count=council['counts'][-1], basis=council['bases'][-1],
                         steady=len(used) == 1 and 'changed' not in used)
        else:
            entry['values'] = [None] * len(years)
        result[code] = entry

    write('flytipping.json', {
        'published': page['public_updated_at'][:10],
        'source': f'https://www.gov.uk/{PAGE}',
        'years': years,
        'average': average,
        'areas': result
    })
    known = sum(result[code]['values'][-1] is not None for code in england)
    print(f'{known} of {len(england)} English councils have a figure for {years[-1]}')


if __name__ == '__main__':
    main()
