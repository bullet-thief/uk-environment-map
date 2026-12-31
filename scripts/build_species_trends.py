"""Makes data/processed/species-trends.json from the UK Biodiversity Indicators (JNCC).

Run from any folder:  python3 scripts/build_species_trends.py

The words "Improving", "Deteriorating" and "Little or no overall change" are JNCC's own
assessments. The script stops if an indicator's page no longer says what is written here.
"""
import html
import json
import re
from datetime import datetime

from common import RAW, download, write
from xlsx import sheets

SITE = 'https://jncc.gov.uk/our-work/uk-bi-abundance-of-'
BETTER, WORSE, SAME = 'Improving', 'Deteriorating', 'Little or no overall change'


def text_of(path):
    page = re.sub(r'(?s)<(script|style).*?</\1>', '', path.read_text('utf-8', 'replace'))
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', page)))


def series(name, points, assessed, last=None):
    """`last` is the last year JNCC assessed, if later figures are not final."""
    points = sorted((int(year[:4]), round(float(value), 1)) for year, value in points if value)
    if last:
        points = [point for point in points if point[0] <= last]
    years = [year for year, _ in points]
    if years != list(range(years[0], years[-1] + 1)):
        raise SystemExit(f'{name} skips a year: {years}')
    return {'name': name, 'first': years[0], 'values': [value for _, value in points], 'assessed': assessed}


def birds(book):
    pick = lambda group: [(row[3], row[5] if row[5] not in ('', '[x]') else row[4]) for row in book['1'] if row[:3] == ['UK', group, 'All']]
    return [series(name, pick(group), word) for name, group, word in (
        ('All breeding birds', 'All species', WORSE), ('Farmland birds', 'Farmland', WORSE), ('Woodland birds', 'Woodland', WORSE),
        ('Seabirds', 'Seabirds', WORSE), ('Upland birds', 'Upland', WORSE), ('Wetland birds', 'Wetland', SAME),
        ('Wintering waterbirds', 'Wintering waterbirds', BETTER))]


def butterflies(book):
    rows = [row + [''] * (12 - len(row)) for row in book['1'][7:]]
    kind = lambda name: [(row[6], row[9]) for row in rows if row[7] == name]
    return [series('All butterflies', [(row[0], row[2]) for row in rows if row[0]], WORSE),
            series('Habitat specialists', kind('Habitat specialists'), WORSE),
            series('Generalists', kind('Generalists'), SAME)]


def bats(book):
    return [series('Bats', [(row[0], row[2]) for row in book['1'][4:] if row and row[0]], BETTER, 2024)]


def plants(book):
    names = {'Arable': 'Arable field edges', 'Bog & wet heath': 'Bog and wet heath',
             'Broadleaved woodland & hedges': 'Broadleaved woods and hedges', 'Lowland grassland': 'Lowland grassland'}
    return [series(name, [(row[1], row[2]) for row in book['1'] if row[0] == key], None) for key, name in names.items()]


def priority(book):
    return [series('Priority species', [(row[0], row[1]) for row in book['1'] if row and re.fullmatch(r'\d{4}', row[0])], WORSE)]


# key: (title, address, reader, what the page must still say, covers, what it means, be aware)
GROUPS = {
    'birds': ('Birds', 'birds', birds, [
        'All breeding bird species 1970 to 2025 Deteriorating', 'Farmland 1970 to 2025 Deteriorating', 'Seabirds 1986 to 2025 Deteriorating',
        'Upland 1994 to 2025 Deteriorating', 'Wetland 1975 to 2025 Little or no overall change',
        'Wintering waterbirds 1975/76 to 2024/25 Improving', 'Woodland 1970 to 2025 Deteriorating'],
        'UK', 'The average change in the numbers of common native birds.',
        'An average hides differences: some species rose while others fell. Winter counts run over two calendar years, so 1975 means the winter of 1975 to 1976.'),
    'butterflies': ('Butterflies', 'butterflies', butterflies, [
        'All-species Long term 1976 to 2025 Deteriorating', 'Habitat specialist butterflies Long term 1990 to 2025 Deteriorating',
        'Generalist butterflies Long term 1990 to 2025 Little or no overall change'],
        'UK', 'The average change in the numbers of resident butterflies. Specialists need one kind of habitat, such as chalk grassland. Generalists live in many.',
        'Butterfly numbers swing with the weather, so the line is smoothed.'),
    'bats': ('Bats', 'bats', bats, ['Bat populations Long term 1999 to 2024 Improving', 'smoothed bat index has increased by 62% between 1999 and 2024'],
        'Great Britain', 'The average change in the numbers of 11 of Great Britain’s 17 breeding bat species.',
        'It does not cover Northern Ireland or the rarest bats. JNCC says bats are thought to have fallen a lot before counting began, so this is a partial recovery. It assesses the change to 2024, so the 2025 figure is left out here.'),
    'plants': ('Wild plants', 'plants', plants, ['As this is an official statistic in development, it has not been assessed', 'all of the 4 habitat types presented are comparable to their 2015 baseline level'],
        'UK', 'The average change in how much ground is covered by plants that show a habitat is in good condition.',
        'This is a new measure, still being developed, and JNCC has not assessed it. JNCC says all four habitats are similar to 2015. The figures are very uncertain, so do not read much into small rises or falls.'),
    'priority': ('Priority species', 'priority-species', priority, ['Priority species Long term 1970 to 2023 Deteriorating', '2,890 species in total', '251 species for which abundance trends are available'],
        'UK', 'The average change in the numbers of species that the UK’s nations list as most in need of conservation.',
        'It covers 251 of the 2,890 species on the lists. They were chosen partly because many were already falling. The method is still being developed, and this has not been updated since 2025.')
}


def main():
    groups = []
    for key, (title, address, reader, said, covers, meaning, aware) in GROUPS.items():
        page = download(f'{SITE}{address}/', f'jncc-{key}.html', fresh=True)
        words = text_of(page)
        missing = [line for line in said if line not in words]
        if missing:
            raise SystemExit(f'The {title} page has changed and no longer says: {missing}')
        resource = re.search(r'resources/([0-9a-f-]{36})"[^>]*>(?:\s*<[^>]+>)*\s*(?:published )?datafile', page.read_text('utf-8', 'replace'))[1]
        listing = download(f'https://jncc.gov.uk/resources/{resource}', f'jncc-{key}-file.html', fresh=True).read_text('utf-8', 'replace')
        url = re.search(r'href="([^"]+\.xlsx)"', listing)[1]
        # "first published at 09:30 on 17 November 2026", or only "in December 2025"
        first = re.search(r'first published (?:at [\d:]+ )?(?:on (\d+) |in )(\w+ \d{4})', text_of(RAW / f'jncc-{key}-file.html'))
        month = datetime.strptime(first[2], '%B %Y')
        updated = re.search(r'Last updated: (\d{4}) Latest data available: (\d{4})', words)
        groups.append({'key': key, 'title': title, 'covers': covers, 'meaning': meaning, 'aware': aware, 'source': f'{SITE}{address}/',
                       'updated': int(updated[1]),
                       'published': f'{month:%Y-%m}' + (f'-{int(first[1]):02}' if first[1] else ''), 'latest': int(updated[2]),
                       'series': reader(sheets(download(url, f'jncc-{key}-{updated[1]}.xlsx', fresh=True)))})
    # The published changes, to prove the right columns were read.
    ends = {line['name']: round(line['values'][-1] - 100) for group in groups for line in group['series']}
    expected = {'All breeding birds': -19, 'Farmland birds': -63, 'Seabirds': -52, 'Woodland birds': -32, 'Upland birds': -19,
                'All butterflies': -18, 'Habitat specialists': -37, 'Bats': 62, 'Priority species': -62}
    wrong = {name: (ends[name], change) for name, change in expected.items() if ends[name] != change}
    print(json.dumps(ends))
    if wrong:
        raise SystemExit(f'These no longer match what JNCC published (found, expected): {wrong}. Check the page, then update this script.')
    write('species-trends.json', {'publisher': 'Joint Nature Conservation Committee', 'groups': groups})


if __name__ == '__main__':
    main()
