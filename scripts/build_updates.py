"""Makes data/processed/updates.json: when each dataset was updated and when the next
update is expected. It also writes those dates into sources.html.

Run from any folder, after the other build scripts:  python3 scripts/build_updates.py
Then run build_area_pages.py, because council pages show the dates too.

No date is typed here. "Updated" comes from the dataset. "Next" comes from the source:
the GOV.UK release calendar, or a date inside the file. A source that says only how often
it updates is quoted as that, and only while its page still says so. Otherwise the site
says no date has been announced.
"""
import csv
import html
import json
import re
import urllib.parse
import urllib.request
from datetime import date, datetime, timezone

from common import DATA, PROCESSED, download, write

CALENDAR = 'https://www.gov.uk/api/search.json?'
SOURCES = DATA.parent / 'sources.html'
NOT_ANNOUNCED = 'no date announced'

# How often a source says it updates: page, words that must still be on it, our words.
RHYTHM = {
    'sewage': ('https://environment.data.gov.uk/dataset/21e15f12-0df8-4bfc-b763-45226c16a8ac', 'edm-page.html',
               'Update frequency annually', 'The source says it updates every year'),
    'grants': ('https://www.heritagefund.org.uk/about/insight/open-data', 'nlhf-open-data.html',
               'we update our data quarterly', 'The source says it updates every three months'),
    'energy': ('https://www.gov.uk/api/content/government/publications/renewable-energy-planning-database-quarterly-extract',
               'repd-page.json', 'quarterly extract', 'The source says it updates every three months'),
}
# What to search the GOV.UK calendar for, and the title an entry must have.
RELEASES = {
    'emissions': ('local authority greenhouse gas emissions estimates', r'(UK )?Local authority (and regional )?greenhouse gas emissions'),
    'flytipping': ('fly-tipping statistics for England', r'Fly-tipping statistics for England'),
    'birds': ('wild bird populations in the UK', r'Wild bird populations in the UK'),
    'biodiversity': ('UK biodiversity indicators', r'UK Biodiversity indicators'),
}


def read(name):
    return json.loads((PROCESSED / name).read_text('utf-8'))


def words(iso):
    """2026-06-25 -> 25 June 2026, and 2025-12 -> December 2025."""
    if len(iso) == 7:
        return f'{datetime.strptime(iso, "%Y-%m"):%B %Y}'
    day = date.fromisoformat(iso)
    return f'{day.day} {day:%B %Y}'


def announced(key):
    """The next release in the GOV.UK calendar as (words, last day it is due), or None."""
    query, title = RELEASES[key]
    url = CALENDAR + urllib.parse.urlencode({
        'q': query, 'filter_format': 'statistics_announcement', 'count': 50,
        'fields': 'title,link,release_timestamp,statistics_announcement_state'})
    with urllib.request.urlopen(url, timeout=60) as reply:
        found = json.load(reply)['results']
    now = datetime.now(timezone.utc)
    ahead = [item for item in found if re.match(title, item['title'], re.I)
             and item.get('statistics_announcement_state') in ('confirmed', 'provisional')
             and datetime.fromisoformat(item['release_timestamp']) > now]
    if not ahead:
        return None
    first = min(ahead, key=lambda item: datetime.fromisoformat(item['release_timestamp']))
    with urllib.request.urlopen(f'https://www.gov.uk/api/content{first["link"]}', timeout=60) as reply:
        details = json.load(reply)['details']
    text = re.sub(r' \d{1,2}(:\d\d)?[ap]m$', '', details['display_date'])
    return text + (' (provisional)' if details['state'] == 'provisional' else ''), details['release_timestamp'][:10]


def still_due(old, updated, following, today):
    """Keeps a passed date on show while we still hold the figures it was meant to replace.

    The calendar drops a release once its day has passed, even if we never got it."""
    if not old or not old['due'] or old['updated'] != updated or old['due'] >= today:
        return following
    if following[1] and (date.fromisoformat(following[1]) - date.fromisoformat(old['due'])).days < 180:
        return following  # the same release, put back
    return old['next'], old['due']


def rhythm(key):
    url, name, said, ours = RHYTHM[key]
    page = html.unescape(re.sub(r'<[^>]+>', ' ', download(url, name, fresh=True).read_text('utf-8', 'replace')))
    return (f'{NOT_ANNOUNCED}. {ours}', '') if said.lower() in re.sub(r'\s+', ' ', page).lower() else (NOT_ANNOUNCED, '')


def main():
    nothing = (NOT_ANNOUNCED, '')
    renewables, headlines = read('renewables.json'), {row['id']: row for row in read('headlines.json')}
    calendar = {key: announced(key) or nothing for key in RELEASES}
    items, today = {}, date.today().isoformat()
    old = read('updates.json')['items'] if (PROCESSED / 'updates.json').exists() else {}

    def add(key, title, updated, following):
        following = still_due(old.get(key), updated, following, today)
        items[key] = {'title': title, 'updated': updated, 'next': following[0], 'due': following[1]}

    add('headline-birds', 'Headline: wild birds', headlines['birds']['published'], calendar['birds'])
    add('headline-sewage', 'Headline: sewage spills', headlines['sewage']['published'], nothing)
    add('headline-targets', 'Headline: government targets', headlines['targets']['published'], nothing)
    add('emissions', 'Emissions per person', words(read('emissions.json')['published']), calendar['emissions'])
    add('flytipping', 'Fly-tipping', words(read('flytipping.json')['published']), calendar['flytipping'])
    add('sewage', 'Sewage spills by year', words(read('sewage.json')['published']), rhythm('sewage'))
    for group in read('species-trends.json')['groups']:
        add(f'species-{group["key"]}', f'Species trends: {group["title"].lower()}', words(group['published']), calendar['biodiversity'])
    add('climate', 'Temperature and rainfall', read('climate.json')['updated'], nothing)
    add('grants', 'Lottery nature grants', words(read('grants.json')['published']), rhythm('grants'))
    add('sightings', 'Wildlife sightings', f'{words(read("sightings.json")["retrieved"])}, when we collected them', nothing)
    add('renewables', 'Renewable electricity over time', words(renewables['published']),
        (words(renewables['next']), renewables['next']) if renewables['next'] else nothing)
    add('energy', 'Renewable energy sites', words(read('repd.json')['published']), rhythm('energy'))
    dates = []
    for name in ('places', 'buildings', 'land_news', 'national', 'species_trends'):
        with open(DATA / f'{name}.csv', encoding='utf-8-sig', newline='') as file:
            dates += [row['date_checked'] for row in csv.DictReader(file) if row.get('date_checked')]
    add('researched', 'Our own researched entries', f'last checked between {words(min(dates))} and {words(max(dates))}',
        ('no set date. We check them by hand', ''))
    write('updates.json', {'items': items})
    write_sources(items)


def write_sources(items):
    """Puts the dates into the table and rows of sources.html."""
    e = html.escape
    due = lambda item: f' data-due="{item["due"]}"' if item['due'] else ''
    rows = '\n'.join(f'      <tr><th scope="row">{e(item["title"])}</th><td>{e(item["updated"][0].upper() + item["updated"][1:])}</td>'
                     f'<td{due(item)}>{e(item["next"][0].upper() + item["next"][1:])}</td></tr>' for item in items.values())
    page = SOURCES.read_text('utf-8')
    page, count = re.subn(r'(<!-- dates: made by build_updates.py -->\n).*?(\n\s*<!-- end dates -->)',
                          lambda match: match[1] + rows + match[2], page, flags=re.S)
    if count != 1:
        raise SystemExit('sources.html has lost its table of dates.')
    for key in re.findall(r'data-dates="([\w-]+)"', page):
        item = items[key]
        line = f'{item["updated"]}. Next update expected: <span{due(item)}>{e(item["next"])}</span>.'
        page = re.sub(rf'(data-dates="{key}">).*?(</dd>)', lambda match: match[1] + line[0].upper() + line[1:] + match[2], page)
    checked = min(row['date_checked'] for row in read('headlines.json'))
    page = re.sub(r'(data-checked="headlines">).*?(</dd>)', lambda match: match[1] + words(checked) + match[2], page)
    SOURCES.write_text(page, 'utf-8')
    print('Dates written into sources.html. Now run build_area_pages.py')


if __name__ == '__main__':
    main()
