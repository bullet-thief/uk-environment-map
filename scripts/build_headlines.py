"""Makes data/processed/headlines.json: the four figures at the top of the home screen.

The words, sources and dates are in data/headlines.csv. This script adds the two trend
lines from the official files and stops if they no longer match the words.

Birds come from worksheet 1 of the workbook on Defra's "Wild bird populations in the UK"
page. The script finds the newest one itself, and takes the published month from the page.
Emissions come from data/processed/emissions.json, so run build_emissions.py first.
"""
import csv
import json
from datetime import datetime
import xml.etree.ElementTree as ET
import zipfile

from common import DATA, PROCESSED, download, govuk_page, write

BIRDS = 'government/statistics/wild-bird-populations-in-the-uk'
TABLE = '{urn:oasis:names:tc:opendocument:xmlns:table:1.0}'
OFFICE = '{urn:oasis:names:tc:opendocument:xmlns:office:1.0}'
TEXT = '{urn:oasis:names:tc:opendocument:xmlns:text:1.0}'


def sheet(path, name):
    root = ET.fromstring(zipfile.ZipFile(path).read('content.xml'))
    found = next(item for item in root.iter(TABLE + 'table') if item.get(TABLE + 'name') == name)
    for row in found.iter(TABLE + 'table-row'):
        cells = []
        for cell in row.iter(TABLE + 'table-cell'):
            value = cell.get(OFFICE + 'value') or ' '.join(''.join(p.itertext()) for p in cell.iter(TEXT + 'p'))
            cells += [value] * min(int(cell.get(TABLE + 'number-columns-repeated', '1')), 12)
        yield cells


def birds():
    """The smoothed index for all species in the UK, where 1970 is 100, and the month it was published."""
    page = govuk_page(BIRDS, 'wild-birds-page.json', fresh=True)
    files = [item['url'] for item in page['details']['attachments'] if item.get('url', '').endswith('UK_and_England.ods')]
    if len(files) != 1:
        raise SystemExit(f'Expected one wild bird workbook, found {len(files)}. Check https://www.gov.uk/{BIRDS}')
    rows = [row for row in sheet(download(files[0], 'wild_birds.ods', fresh=True), '1') if row[:3] == ['UK', 'All species', 'All']]
    years = [int(float(row[3])) for row in rows]
    if years != list(range(1970, years[-1] + 1)):
        raise SystemExit(f'The bird figures skip a year: {years}')
    return years, [round(float(row[5]), 1) for row in rows], f'{datetime.fromisoformat(page["public_updated_at"]):%B %Y}'


def main():
    with open(DATA / 'headlines.csv', encoding='utf-8-sig', newline='') as file:
        rows = {row['id']: row for row in csv.DictReader(file)}
    emissions = json.loads((PROCESSED / 'emissions.json').read_text('utf-8'))
    bird_years, bird_index, bird_month = birds()
    average = [round(value, 1) for value in emissions['average']]

    checks = [
        (rows['birds']['value'], f'Down {round(100 - bird_index[-1])}%'),
        (rows['birds']['covers'], f'UK, {bird_years[0]} to {bird_years[-1]}'),
        (rows['emissions']['value'], f'{average[-1]} tonnes'),
        (rows['emissions']['words'], f'of emissions per person, down from {average[0]}'),
        (rows['emissions']['covers'], f'UK, {emissions["years"][0]} to {emissions["years"][-1]}'),
        (rows['birds']['published'], bird_month),
        (rows['emissions']['published'], f'{datetime.fromisoformat(emissions["published"]):%B %Y}'),
    ]
    wrong = [f'headlines.csv says "{said}", the data says "{found}"' for said, found in checks if said != found]
    if wrong:
        raise SystemExit('\n'.join(wrong))

    series = {'birds': (bird_years, bird_index), 'emissions': (emissions['years'], average)}
    out = []
    for name, row in rows.items():
        if row['verified'] != 'yes' or not row['source'].startswith('https://'):
            raise SystemExit(f'{name} needs a source that has been checked')
        if name in series:
            years, values = series[name]
            row['chart'] = {'type': 'line', 'first': years[0], 'last': years[-1], 'values': values}
        else:
            kind, *parts = row['chart'].split('|')
            row['chart'] = {'type': kind, 'items': [[label, float(value)] for label, value in (p.split('=') for p in parts if '=' in p)],
                            'caption': next((p for p in parts if '=' not in p), '')}
        out.append(row)
    write('headlines.json', out)


if __name__ == '__main__':
    main()
