"""Makes data/processed/grants.json: National Lottery Heritage Fund nature grants.

Run from any folder:  python3 scripts/build_grants.py

The filtering rules are below. Tell the owner before changing them.
"""
import csv
import re

from common import council_areas, download, write

PAGE = 'https://www.heritagefund.org.uk/about/insight/open-data'
CATEGORY = 'Landscapes, Nature and Parks'
FROM = '2013-04-01'
SMALLEST = 10000
NATURE_PROGRAMMES = ('Local Places for Nature', 'Nature Networks', 'Facility for Investment Ready Nature',
                     'Woodland Investment Grant', 'Community Woodlands', 'Heathland', 'Nature Towns')
SUPPORT_PROGRAMMES = ('Emergency', 'Resilien', 'Transition', 'Catalyst', 'Start Up')
NATURE_WORDS = re.compile(
    r'\b(nature|natural (history|heritage|environment)|wildlife|biodivers\w*|habitats?|ecolog\w*|'
    r'conserv(e|ing) (the )?(species|wildlife)|species|woodlands?|woods|forests?|trees?|orchards?|hedgerows?|'
    r'meadows?|grasslands?|heath(land)?s?|moor(land)?s?|wetlands?|marsh(es)?|bogs?|peat\w*|fens?|ponds?|rivers?|'
    r'streams?|wetland|coast(al)?|dunes?|reefs?|seagrass|marine|birds?|bats?|bees?|pollinators?|butterfl\w*|moths?|'
    r'otters?|beavers?|voles?|squirrels?|hedgehogs?|newts?|toads?|dormice|dormouse|fish|salmon|ospreys?|'
    r'wildflowers?|nature reserves?|green ?spaces?|allotments?)\b', re.I)
BUILT_WORDS = re.compile(
    r'\b(bandstand|memorial|statue|cenotaph|war|church|chapel|cemetery|fountain|clock|organ|museum|railway|'
    r'camera|festival of britain)\b', re.I)


def matches(row):
    if not row['Award Date'] or row['Award Date'] < FROM or float(row['Amount Awarded']) < SMALLEST:
        return False
    programme = row['Grant Programme:Title']
    if re.search(r'covid|coronavirus', row['Title'], re.I) or any(word in programme for word in SUPPORT_PROGRAMMES):
        return False
    if any(name.lower() in programme.lower() for name in NATURE_PROGRAMMES):
        return True
    return (row['Classifications:Title'] == CATEGORY
            and bool(NATURE_WORDS.search(f"{row['Title']} {row['Description']}"))
            and not BUILT_WORDS.search(row['Title']))


def tidy(text):
    """The files wrap many titles in quotation marks and pad descriptions with blank lines."""
    text = re.sub(r'\n\s*\n+', '\n', text.replace('\r', '')).strip()
    if len(text) > 1 and text[0] == text[-1] == '"':
        text = text[1:-1].strip()
    return text


def main():
    page = download(PAGE, 'nlhf-open-data.html', fresh=True).read_text('utf-8')
    links = sorted(set(re.findall(r'href="(/sites/default/files/[^"]*nlhf_360data_[^"]*\.csv)"', page)))
    if len(links) != 3:
        raise SystemExit(f'Expected three CSV links on {PAGE}, found {len(links)}. The page may have changed.')

    areas = {code: {'name': area['name'], 'nation': area['nation'], 'grants': []}
             for code, area in council_areas().items()}
    modified, latest, kept, unplaced = '', '', 0, 0
    for link in links:
        path = download(f'https://www.heritagefund.org.uk{link}', link.rsplit('/', 1)[1])
        with open(path, encoding='utf-8-sig', newline='') as file:
            for row in csv.DictReader(file):
                modified = max(modified, row['Last Modified'][:10])
                latest = max(latest, row['Award Date'])
                if not row['Identifier'] or not matches(row):
                    continue
                area = areas.get(row['Beneficiary Location:Geographic Code'])
                if not area:
                    unplaced += 1
                    continue
                title, description = tidy(row['Title']), tidy(row['Description'])
                grant = {'ref': row['Project Reference'], 'title': title, 'amount': round(float(row['Amount Awarded'])),
                         'date': row['Award Date'], 'programme': row['Grant Programme:Title'],
                         'to': row['Recipient Org:Name']}
                if description and description != title:
                    grant['description'] = description
                area['grants'].append(grant)
                kept += 1
    if unplaced > kept / 50:
        raise SystemExit(f'{unplaced} grants have area codes that are not on the map. Update the boundaries.')
    for area in areas.values():
        area['grants'].sort(key=lambda grant: (grant['date'], grant['ref']), reverse=True)
    write('grants.json', {'published': modified, 'source': PAGE, 'latest': latest, 'areas': areas})
    print(f'{kept} grants in {sum(bool(a["grants"]) for a in areas.values())} areas, {unplaced} without a mapped area')


if __name__ == '__main__':
    main()
