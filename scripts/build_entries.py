"""Makes one plain page for each researched entry, in entries/, and sitemap.xml.

Run it after changing places.csv, buildings.csv or land_news.csv. It reads only
the approved files, never data/drafts/ or data/archive/. The wording matches the side
panel (js/app.js); if you change one, change the other.

Entries taken off the site are listed in data/removed.json (address and name only).
Each keeps a short page saying so, hidden from search engines, so old links still work.
"""
import csv
import datetime
import html
import json
import re
import unicodedata
from pathlib import Path
from urllib.parse import quote, urlparse

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'entries'
SITE = 'https://bullet-thief.github.io/uk-environment-map/'
ISSUES = 'https://github.com/bullet-thief/uk-environment-map/issues'

SECTIONS = ['Wildlife', 'Pollution', 'Climate', 'Projects']
CATEGORY_LABELS = {'Protection or restoration': 'Land bought or given for nature', 'Disputed': 'Land under threat'}
STAGES = ['planned', 'under construction', 'complete']
COST_NOTES = {
    'Total': 'This is the total cost.',
    'Grant': 'This is a grant, not the total cost.',
    "One funder's share": 'This is one funder’s share, not the total cost.',
    'Not stated': 'We have not confirmed whether this is the total cost.',
}

e = html.escape


def read(name):
    with open(ROOT / 'data' / f'{name}.csv', encoding='utf-8-sig', newline='') as file:
        rows = [{k.strip(): (v or '').strip() for k, v in row.items()} for row in csv.DictReader(file)]
    return [row for row in rows if any(row.values())]


def entries():
    """In the same order as the site loads them, so the addresses match."""
    found = read('places')
    found += [{**row, 'section': 'Projects', 'kind': 'Building'} for row in read('buildings')]
    found += [{**row, 'section': 'Wildlife', 'kind': 'Land', 'name': row['headline'], 'source': row['sources']}
              for row in read('land_news')]
    used = {}
    for row in found:
        base = slug(row['name'])
        used[base] = used.get(base, 0) + 1
        row['slug'] = f'{base}-{used[base]}' if used[base] > 1 else base
        row['sources'] = [s for s in re.split(r'\s+\|\s+', row['source']) if s]
        # The site leaves such rows off and warns; here, stop instead of publishing one.
        if not row['name'] or not row['sources'] or not all(s.startswith(('http://', 'https://')) for s in row['sources']):
            raise SystemExit(f'Fix this row first: {row["name"] or row}')
        if row['kind'] == 'Building' and row['status'] not in STAGES:
            raise SystemExit(f'Unknown stage "{row["status"]}": {row["name"]}')
        if row['section'] not in SECTIONS:
            raise SystemExit(f'Unknown section "{row["section"]}": {row["name"]}')
    return found


def label(row):
    return CATEGORY_LABELS.get(row['category'], row['category']) if row['kind'] == 'Land' else row['kind']


def long_date(text):
    if not text:
        return ''
    day = datetime.date.fromisoformat(text)
    return f'{day.day} {day:%B %Y}'


def fact(term, value, note=''):
    missing = '' if value else ' class="missing"'
    noted = f'<dd class="fact-note">{e(note)}</dd>' if note else ''
    return f'<div class="fact"><dt>{e(term)}</dt><dd{missing}>{e(value or "Not found")}</dd>{noted}</div>'


def outcome(row):
    """What was found, shown in large type."""
    return (row['measured_result'] if row['kind'] == 'Building' else row.get('result')) or ''


def done(row):
    """What was done. `what` is an optional column in places.csv."""
    return row.get('what') or (row.get('summary') if row['kind'] == 'Land' else row.get('features')) or ''


def facts(row):
    """In the same order as `details` in js/app.js."""
    missing = [] if outcome(row) or row['kind'] == 'Land' else [fact('Result', '')]
    cost = lambda: fact('Cost', row['cost'], COST_NOTES.get(row['cost_type'] or 'Not stated', '') if row['cost'] else '')
    if row['kind'] == 'Building':
        return [
            *missing,
            cost(),
            fact('Design target or prediction', row['design_target'], 'Not a measurement.' if row['design_target'] else ''),
            fact('Certification', row['certification']),
            fact('Type and stage', ', '.join(filter(None, [row['type'], row['status']]))),
            fact('Developer or client', row['developer']),
        ]
    if row['kind'] == 'Land':
        sale = [row['buyer'], row['seller'], row['price']]
        no_sale = all(value.lower().startswith('not a sale') for value in sale)
        area = row['area_ha']
        if area:
            area = f'{float(area):,.3f}'.rstrip('0').rstrip('.') + ' hectares'
        return [
            *([fact('Buyer, seller and price', max(sale, key=len))] if no_sale
              else [fact('Price', row['price']), fact('Buyer', row['buyer']), fact('Seller', row['seller'])]),
            fact('Area', area),
            fact('Stated purpose', row['purpose']),
            fact('Concerns raised, and by whom', row['concerns']),
            fact('Response', row['response']),
            fact('Date', long_date(row['date'])),
        ]
    return [*missing, cost()]


def slug(name):
    """The same as `slug` in js/app.js."""
    plain = ''.join(c for c in unicodedata.normalize('NFD', name) if not '\u0300' <= c <= '\u036f').lower()
    return re.sub(r'[^a-z0-9]+', '-', plain).strip('-')


def page(path, title, description, body, listed=True):
    """`path` is relative to the site's top folder."""
    url = SITE + path
    robots = '' if listed else '\n  <meta name="robots" content="noindex">'
    return f'''<!DOCTYPE html>
<html lang="en-GB">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{e(title)} - UK Environment Map</title>
  <meta name="description" content="{e(description)}">{robots}
  <link rel="canonical" href="{e(url)}">
  <meta property="og:title" content="{e(title)}">
  <meta property="og:description" content="{e(description)}">
  <meta property="og:url" content="{e(url)}">
  <meta property="og:image" content="{SITE}social.png">
  <meta name="theme-color" content="#ffffff">
  <link rel="icon" href="../favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="../css/styles.css">
</head>
<body class="page">
  <main>
{body}
  </main>
</body>
</html>
'''


def entry_page(row):
    sources = ''.join(
        f'<dd><a href="{e(s)}" rel="noopener">{e(re.sub(r"^www[.]", "", urlparse(s).hostname))}'
        f'<span class="visually-hidden"> source for {e(row["name"])}</span></a></dd>' for s in row['sources'])
    checked, date = row['verified'].lower() == 'yes', long_date(row['date_checked'])
    many = 'sources' if len(row['sources']) > 1 else 'source'
    if checked:
        quiet = f'Hand-researched and checked against its {many}' + (f', {date}.' if date else '.')
    else:
        quiet = f'Hand-researched. Not yet checked against its {many}.' + (f' Last looked at {date}.' if date else '')
    result, what = outcome(row), done(row)
    body = f'''    <nav aria-label="Site"><a href="../?entry={row['slug']}">See it on the map</a> · <a href="./">All entries</a></nav>
    <div class="in-{row['section'].lower()}">
    <p class="kind">{e(label(row))}</p>
    <h1>{e(row['name'])}</h1>
    <p class="place">{e(row['place'])}</p>
    {'' if checked else '<p class="status">Not yet checked</p>'}
    {f'<p class="outcome{" is-long" if len(result) > 60 else ""}">{e(result)}</p>' if result else ''}
    {f'<p class="done">{e(what)}</p>' if what else ''}
    <dl class="facts">
      {''.join(facts(row))}
      {fact('Be aware', row['caveat'] or 'Nothing noted')}
      <div class="fact"><dt>{'Sources' if len(row['sources']) > 1 else 'Source'}</dt>{sources}</div>
    </dl>
    <p class="quiet">{e(quiet)}</p>
    <p class="correction"><a href="{ISSUES}/new?title={quote('Correction: ' + row['name'], safe="!'()*")}" rel="noopener">Report a correction</a></p>
    </div>'''
    summary = f'{row["name"]}, {row["place"]}. {label(row)}: result, cost, caveat and sources.'
    return page(f'entries/{row["slug"]}.html', row['name'], summary, body)


def removed_page(item):
    body = f'''    <nav aria-label="Site"><a href="../">Go to the map</a> · <a href="./">All entries</a></nav>
    <h1>{e(item['name'])}</h1>
    <p>This entry is no longer on the site. We removed it when we narrowed what the site covers.</p>
    <p>You can <a href="./">see the entries we still have</a>, or <a href="../">go to the map</a>.</p>'''
    return page(f'entries/{item["slug"]}.html', item['name'], 'This entry is no longer on the UK Environment Map.', body, listed=False)


def index_page(rows):
    parts = ['    <nav aria-label="Site"><a href="../">Back to the map</a></nav>', '    <h1>All researched entries</h1>']
    for section in SECTIONS:
        links = ''.join(f'<li><a href="{r["slug"]}.html">{e(r["name"])}</a>, {e(r["place"])}</li>'
                        for r in rows if r['section'] == section)
        if links:
            parts.append(f'    <h2>{e(section)}</h2>\n    <ul>{links}</ul>')
    return page('entries/', 'All researched entries',
                'Researched wildlife, land and local projects around the UK, each with its result, caveat and sources.',
                '\n'.join(parts))


def main():
    rows = entries()
    removed = json.loads((ROOT / 'data' / 'removed.json').read_text('utf-8'))
    clash = {r['slug'] for r in rows} & {r['slug'] for r in removed}
    if clash:
        raise SystemExit(f'On the site and in removed.json: {clash}')
    OUT.mkdir(exist_ok=True)
    for old in OUT.glob('*.html'):
        old.unlink()
    for row in rows:
        (OUT / f'{row["slug"]}.html').write_text(entry_page(row), encoding='utf-8')
    for item in removed:
        (OUT / f'{item["slug"]}.html').write_text(removed_page(item), encoding='utf-8')
    (OUT / 'index.html').write_text(index_page(rows), encoding='utf-8')
    write_sitemap()
    print(f'{len(rows)} entry pages and {len(removed)} "no longer here" pages written')


def write_sitemap():
    """Lists every page there is now, except those hidden from search engines."""
    paths = ['', 'sources.html', 'corrections.html']
    for folder in ('entries', 'areas'):
        pages = sorted(path for path in (ROOT / folder).glob('*.html') if 'content="noindex"' not in path.read_text('utf-8')[:1500])
        paths += [f'{folder}/' if path.name == 'index.html' else f'{folder}/{path.name}' for path in pages]
    (ROOT / 'sitemap.xml').write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + ''.join(f'  <url><loc>{SITE}{p}</loc></url>\n' for p in paths) + '</urlset>\n', encoding='utf-8')


if __name__ == '__main__':
    main()
