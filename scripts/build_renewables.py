"""Makes data/processed/renewables.json: UK renewable electricity each year since 1990,
from table 6.2 of the Digest of UK Energy Statistics (DUKES).

Run from any folder:  python3 scripts/build_renewables.py --fresh
Without --fresh it reuses the saved copy.

The official total counts the part of burned waste that is biodegradable. The site
leaves waste out, so this script subtracts that one published row from the published
total and keeps both. Nothing is estimated. Batteries and pumped storage are not in
the table's total.
"""
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from datetime import date

from common import download, govuk_page, write

PAGE = 'government/statistics/renewable-sources-of-energy-chapter-6-digest-of-united-kingdom-energy-statistics-dukes'
NS = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
MONTHS = 'January February March April May June July August September October November December'.split()
# Shown name -> the table's rows. Together with waste they must add up to the total.
SOURCES = {
    'Wind': ['Wind:'],
    'Solar': ['Solar photovoltaics'],
    'Bioenergy': ['Solid biomass:', 'Biogas:', 'Bioliquids', 'Co-firing with fossil fuels'],
    'Hydro and marine': ['Hydro:', 'Marine energy (wave and tidal stream)'],
}
WASTE = 'Energy from waste'
TOTAL = 'Total generation'


def sheet(path, name):
    """Rows of one worksheet as {row number: {column letters: text}}."""
    with zipfile.ZipFile(path) as book:
        strings = [''.join(t.text or '' for t in item.iter(f'{NS}t'))
                   for item in ET.fromstring(book.read('xl/sharedStrings.xml'))]
        names = [s.get('name') for s in ET.fromstring(book.read('xl/workbook.xml')).iter(f'{NS}sheet')]
        root = ET.fromstring(book.read(f'xl/worksheets/sheet{names.index(name) + 1}.xml'))
    rows = {}
    for cell in root.iter(f'{NS}c'):
        value = cell.find(f'{NS}v')
        if value is None:
            continue
        column, row = re.fullmatch(r'([A-Z]+)(\d+)', cell.get('r')).groups()
        rows.setdefault(int(row), {})[column] = strings[int(value.text)] if cell.get('t') == 's' else value.text
    return rows


def main():
    fresh = '--fresh' in sys.argv
    page = govuk_page(PAGE, 'dukes-6-page.json', fresh)
    url = next(a['url'] for a in page['details']['attachments'] if a.get('url', '').endswith('DUKES_6.2.xlsx'))
    path = download(url, 'DUKES_6.2.xlsx', fresh)
    rows = sheet(path, '6.2')

    start = next(n for n, row in sorted(rows.items()) if row.get('A', '').startswith('Generation (GWh)'))
    years = {column: int(float(text)) for column, text in rows[start].items() if column != 'A'}
    table = {}
    for number in sorted(n for n in rows if n > start):
        label = re.sub(r'\s*\[note \d+\]', '', rows[number].get('A', '')).strip()
        table[label] = [float(rows[number][c]) if c in rows[number] and rows[number][c] != '[x]' else None for c in years]
        if label == TOTAL:
            break  # the shares below reuse the same row names

    listed = list(years.values())
    official, waste = table[TOTAL], table[WASTE]
    if listed != list(range(listed[0], listed[-1] + 1)) or None in official or None in waste:
        raise SystemExit('The table has gaps. Check it by hand.')
    sources = {name: [sum(table[row][i] for row in wanted) for i in range(len(listed))]
               for name, wanted in SOURCES.items()}
    for i, year in enumerate(listed):
        if abs(sum(values[i] for values in sources.values()) + waste[i] - official[i]) > 1:
            raise SystemExit(f'{year}: the sources do not add up to the published total. Check the table.')

    cover = ' '.join(text for row in sheet(path, 'Cover Sheet').values() for text in row.values())

    def dated(pattern):
        match = re.search(pattern + r' \w+ (\d+)\w* (\w+) (\d{4})', cover)
        return date(int(match[3]), MONTHS.index(match[2]) + 1, int(match[1])).isoformat() if match else ''

    twh = lambda values: [round(value / 1000, 3) for value in values]
    write('renewables.json', {
        'source': f'https://www.gov.uk/{PAGE}', 'file': url,
        'published': dated('published on'), 'next': dated('next publication date is'),
        'retrieved': date.today().isoformat(), 'first': listed[0], 'unit': 'TWh',
        'total': twh([a - b for a, b in zip(official, waste)]),
        'official': twh(official), 'waste': twh(waste),
        'sources': {name: twh(values) for name, values in sources.items()}
    })
    print(f'{listed[-1]}: {(official[-1] - waste[-1]) / 1000:.1f} TWh without waste, {official[-1] / 1000:.1f} official')


if __name__ == '__main__':
    main()
