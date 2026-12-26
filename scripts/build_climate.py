"""Makes data/processed/climate.json from Met Office files you downloaded by hand.

Run from any folder:  python3 scripts/build_climate.py

It never contacts the Met Office: their website terms do not allow automated
copying. Save the files into data/raw/metoffice/temperature/ and .../rainfall/
first (the list is in README.md).
"""
import re
from datetime import datetime

from common import RAW, write

# File name -> name shown. Together the ten regions cover the whole UK.
REGIONS = {
    'UK': 'United Kingdom',
    'Scotland_N': 'North Scotland',
    'Scotland_E': 'East Scotland',
    'Scotland_W': 'West Scotland',
    'Northern_Ireland': 'Northern Ireland',
    'England_E_and_NE': 'East and North East England',
    'England_NW_and_N_Wales': 'North West England and North Wales',
    'Midlands': 'Midlands',
    'East_Anglia': 'East Anglia',
    'England_SW_and_S_Wales': 'South West England and South Wales',
    'England_SE_and_Central_S': 'South East and central southern England',
}
KINDS = {'temperature': 'mean air temperature', 'rainfall': 'total precipitation'}
MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split()
PERIODS = ['ann', 'win', 'spr', 'sum', 'aut']


def read(kind, key):
    """One file: (last updated, {year: {column: number or None}})."""
    path = RAW / 'metoffice' / kind / f'{key}.txt'
    if not path.exists():
        raise SystemExit(f'Missing file: data/raw/metoffice/{kind}/{key}.txt')
    lines = path.read_text('utf-8').splitlines()
    title = next((line for line in lines if line.startswith('Monthly')), '')
    area = key.replace('_', ' ')
    if KINDS[kind] not in title or not title.endswith(f' for {area}'):
        raise SystemExit(f'{kind}/{key}.txt is not the {kind} file for {area}. It says: {title}')
    updated = next(line for line in lines if line.startswith('Last updated')).split()[2]
    start = next(i for i, line in enumerate(lines) if line.startswith('year'))
    columns = lines[start].split()[1:]
    # Values are right-aligned under their headings, and blank when there is none.
    ends = [match.end() for match in re.finditer(r'\S+', lines[start])]
    rows = {}
    for line in lines[start + 1:]:
        if not line[:4].isdigit():
            continue
        values = {}
        for column, left, right in zip(columns, ends, ends[1:]):
            text = line[left:right].strip()
            values[column] = None if text in ('', '---') else float(text)
        rows[int(line[:4])] = values
    return updated, rows


def check(kind, key, rows):
    """Stops if the yearly figure does not match the months, which would mean a misread."""
    for year, row in rows.items():
        months = [row[month] for month in MONTHS]
        if row['ann'] is None or None in months:
            continue
        expected = sum(months) if kind == 'rainfall' else sum(months) / 12
        if abs(expected - row['ann']) > (1 if kind == 'rainfall' else 0.15):
            raise SystemExit(f'{kind}/{key}.txt {year}: months give {expected:.2f}, file says {row["ann"]}')


def main():
    regions, dates = {}, set()
    for key, name in REGIONS.items():
        region = {'name': name}
        for kind in KINDS:
            updated, rows = read(kind, key)
            check(kind, key, rows)
            dates.add(updated)
            years = sorted(rows)
            if years != list(range(years[0], years[-1] + 1)):
                raise SystemExit(f'{kind}/{key}.txt has a missing year.')
            region[kind] = {'first': years[0], **{p: [rows[y][p] for y in years] for p in PERIODS}}
        regions[key] = region
    if len(dates) != 1:
        raise SystemExit(f'The files were updated on different days ({", ".join(sorted(dates))}). Download them all again.')
    when = datetime.strptime(dates.pop(), '%d-%b-%Y')
    write('climate.json', {'updated': f'{when.day} {when:%B %Y}', 'regions': regions})


if __name__ == '__main__':
    main()
