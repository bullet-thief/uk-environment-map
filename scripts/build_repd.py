"""Makes data/processed/repd.json: renewable energy projects from the government's
Renewable Energy Planning Database (REPD).

Run from any folder:  python3 scripts/build_repd.py
Add --fresh to fetch the newest quarterly extract.

Kept: Operational, Under Construction and Awaiting Construction. Addresses and
postcodes are never copied, locations are rounded to about 1 km, names that look
like a home are withheld, and operators are kept only if they look like an
organisation.
"""
import csv
import re
import sys
from collections import Counter
from datetime import date

from build_sightings import GB, to_wgs84
from common import download, govuk_page, write
from councils import Councils

PAGE = 'government/publications/renewable-energy-planning-database-quarterly-extract'
STATUSES = ['Operational', 'Under Construction', 'Awaiting Construction']
HOME = re.compile(r'\b(house|cottage|cottages|bungalow|flat|mr|mrs|ms|dr)\b|^\d+[a-z]?\s|'
                  r'\b\d+\s+\w+\s+(road|street|lane|avenue|drive|close|way|crescent|place|terrace|court)\b', re.I)
SITE = re.compile(r'solar (farm|park)|wind ?farm|industrial|business park|trading estate|hospital|school|'
                  r'college|university|warehouse|works\b|depot|factory', re.I)
# Withheld even where the name also mentions a school or an industrial site.
ALWAYS_HOME = re.compile(r'farmhouse|\b(school house|coach house|bungalow|manse)\b', re.I)
# A trust or partnership named after a person.
PERSONAL = re.compile(r'\b(mr|mrs|ms|miss|dr)\b|\bfamily\b|^([A-Z]\.? ){1,3}[A-Z][a-z]+ (trust|partnership)( limited)?$', re.I)
POSTCODE = re.compile(r'\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b', re.I)
ORGANISATION = re.compile(
    r'\b(ltd|limited|plc|llp|cic|council|energy|power|water|group|solar|wind|university|trust|company|'
    r'partnership|renewables?|inc|gmbh|authority|nhs|services|holdings|college|hospital|'
    r'co-?operative|society|SSE|EDF|RWE|E\.ON|Viridor|Biffa|Veolia|Dalkia|Statkraft|Vattenfall|'
    r'ScottishPower|Orsted|Ørsted|Cofely|Grundon)\b', re.I)


def site_name(text):
    """The site's name, or '' if it could be somebody's home."""
    name = ' '.join(POSTCODE.sub('', text).split()).strip(' ,-')
    return '' if ALWAYS_HOME.search(name) or (HOME.search(name) and not SITE.search(name)) else name


def iso(text):
    """20/12/2019 -> 2019-12-20, or '' if not given."""
    match = re.fullmatch(r'(\d\d)/(\d\d)/(\d{4})', text.strip())
    return f'{match[3]}-{match[2]}-{match[1]}' if match else ''


def latest(fresh):
    page = govuk_page(PAGE, 'repd-page.json', fresh)
    files = [item for item in page['details']['attachments'] if item.get('url', '').endswith('.csv')]
    if len(files) != 1:
        raise SystemExit(f'Expected one CSV on the page, found {len(files)}. Check {PAGE}')
    url = files[0]['url']
    month = re.search(r':\s*(\w+ \d{4})', files[0].get('title', ''))  # "... (REPD): October 2026 (CSV)"
    return url, download(url, url.rsplit('/', 1)[1], fresh), page['public_updated_at'][:10], month[1] if month else 'latest'


def main():
    url, path, published, extract = latest('--fresh' in sys.argv)
    projects, counts = [], Counter()
    councils = Councils()
    with open(path, encoding='cp1252', newline='') as file:
        for row in csv.DictReader(file):
            status = row['Development Status (short)'].strip()
            if status not in STATUSES:
                continue
            technology = row['Technology Type'].strip() or 'Unknown'
            try:
                east, north = float(row['X-coordinate']), float(row['Y-coordinate'])
                lat, lon = to_wgs84(GB, east, north)
                placed = 49 < lat < 62 and -10 < lon < 4 and east > 0 and north > 0
            except ValueError:
                placed = False
            name = site_name(row['Site Name'])
            operator = ' '.join(row['Operator (or Applicant)'].split())
            if operator and (not ORGANISATION.search(operator) or PERSONAL.search(operator)):
                operator = None  # withheld, which is not the same as blank
            try:
                megawatts = float(row['Installed Capacity (MWelec)'].replace(',', ''))
            except ValueError:
                megawatts = None  # not given is not zero
            area = ' '.join((row['County'] or '').split())
            nation = row['Country'].strip()
            counts['nameless'] += not name
            counts['operator withheld'] += operator is None
            counts[STATUSES.index(status)] += 1
            counts['unplaced'] += not placed
            # From the exact position, because the published one is rounded.
            council = councils.near(lat, lon) if placed else None
            if placed and not council:
                counts[f'outside every council, {"offshore" if "Offshore" in technology or "Tidal" in technology else "other"}'] += 1
            if council and nation and {'E': 'England', 'S': 'Scotland', 'W': 'Wales', 'N': 'Northern Ireland'}[council[0]] != nation:
                counts['council in another nation'] += 1
                council = None  # the position and the record disagree
            projects.append([name, technology, STATUSES.index(status), megawatts, operator,
                             round(lat, 2) if placed else None, round(lon, 2) if placed else None,
                             row['Ref ID'].strip(), iso(row['Record Last Updated (dd/mm/yyyy)']), area, nation, council])
            if not placed:
                print('no position:', name, row['X-coordinate'], row['Y-coordinate'])
    print(len(projects), 'projects;', dict(counts))
    write('repd.json', {
        'extract': extract, 'published': published, 'retrieved': date.fromtimestamp(path.stat().st_mtime).isoformat(),
        'file': url, 'statuses': ['Operational', 'Under construction', 'Awaiting construction'],
        'columns': ['name', 'technology', 'status', 'mw', 'operator', 'lat', 'lon', 'ref', 'updated', 'area', 'nation', 'council'],
        'projects': projects
    })


if __name__ == '__main__':
    main()
