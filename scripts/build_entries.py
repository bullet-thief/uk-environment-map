"""Makes one plain page for each researched entry, in entries/, and sitemap.xml.

Run it after changing places.csv, buildings.csv or land_news.csv. It reads only
the approved files, never data/drafts/. The wording matches the side panel
(js/app.js); if you change one, change the other.
"""
import csv
import datetime
import html
import re
import unicodedata
from pathlib import Path
from urllib.parse import quote, urlparse

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'entries'
SITE = 'https://bullet-thief.github.io/uk-environment-map/'
ISSUES = 'https://github.com/bullet-thief/uk-environment-map/issues'

LAYERS = {
    'Projects': 'Sustainability projects',
    'Wildlife': 'Wildlife and animal populations',
    'Weather': 'Weather events and climate effects',
    'Litter': 'Litter initiatives',
    'Buildings': 'Sustainable buildings',
    'Land': 'Land and investment news',
}
STAGES = {'planned': 'Planned', 'under construction': 'Under construction', 'complete': 'Complete'}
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
    found += [{**row, 'layer': 'Buildings'} for row in read('buildings')]
    found += [{**row, 'layer': 'Land', 'name': row['headline'], 'source': row['sources']}
              for row in read('land_news')]
    used = {}
    for row in found:
        plain = unicodedata.normalize('NFD', row['name'])
        plain = ''.join(c for c in plain if not '\u0300' <= c <= '\u036f').lower()
        base = re.sub(r'[^a-z0-9]+', '-', plain).strip('-')
        used[base] = used.get(base, 0) + 1
        row['slug'] = f'{base}-{used[base]}' if used[base] > 1 else base
        row['sources'] = [s for s in re.split(r'\s+\|\s+', row['source']) if s]
        # The site leaves such rows off and warns; here, stop instead of publishing one.
        if not row['name'] or not row['sources'] or not all(s.startswith(('http://', 'https://')) for s in row['sources']):
            raise SystemExit(f'Fix this row first: {row["name"] or row}')
    return found


def long_date(text):
    if not text:
        return ''
    day = datetime.date.fromisoformat(text)
    return f'{day.day} {day:%B %Y}'


def fact(term, value, note=''):
    missing = '' if value else ' class="missing"'
    noted = f'<dd class="fact-note">{e(note)}</dd>' if note else ''
    return f'<div class="fact"><dt>{e(term)}</dt><dd{missing}>{e(value or "Not found")}</dd>{noted}</div>'


def facts(row):
    cost = lambda: fact('Cost', row['cost'], COST_NOTES.get(row['cost_type'] or 'Not stated', '') if row['cost'] else '')
    if row['layer'] == 'Buildings':
        return [
            fact('Stage', STAGES[row['status']]),
            fact('Type', row['type']),
            fact('Environmental features', row['features']),
            fact('Certification', row['certification']),
            cost(),
            fact('Design target or prediction', row['design_target'], 'Not a measurement.' if row['design_target'] else ''),
            fact('Measured result', row['measured_result']),
            fact('Developer or client', row['developer']),
        ]
    if row['layer'] == 'Land':
        sale = [row['buyer'], row['seller'], row['price']]
        no_sale = all(value.lower().startswith('not a sale') for value in sale)
        area = row['area_ha']
        if area:
            area = f'{float(area):,.3f}'.rstrip('0').rstrip('.') + ' hectares'
        return [
            fact('Date', long_date(row['date'])),
            fact('Category', row['category']),
            fact('What happened', row['summary']),
            *([fact('Buyer, seller and price', max(sale, key=len))] if no_sale
              else [fact('Buyer', row['buyer']), fact('Seller', row['seller'])]),
            fact('Area', area),
            *([] if no_sale else [fact('Price', row['price'])]),
            fact('Stated purpose', row['purpose']),
            fact('Concerns raised, and by whom', row['concerns']),
            fact('Response', row['response']),
        ]
    return [cost(), fact('Result', row['result'])]


def page(path, title, description, body):
    """`path` is relative to the site's top folder."""
    url = SITE + path
    return f'''<!DOCTYPE html>
<html lang="en-GB">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{e(title)} - UK Environment Map</title>
  <meta name="description" content="{e(description)}">
  <link rel="canonical" href="{e(url)}">
  <meta property="og:title" content="{e(title)}">
  <meta property="og:description" content="{e(description)}">
  <meta property="og:url" content="{e(url)}">
  <meta property="og:image" content="{SITE}social.png">
  <meta name="theme-color" content="#0d0d0d">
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
    checked = row['verified'].lower() == 'yes'
    layer = LAYERS[row['layer']] + (f' · {row["category"]}' if row['layer'] == 'Land' else '')
    body = f'''    <nav aria-label="Site"><a href="../?entry={row['slug']}">See it on the map</a> · <a href="./">All entries</a></nav>
    <p class="layer-name">{e(layer)}</p>
    <h1>{e(row['name'])}</h1>
    <p class="place">{e(row['place'])}</p>
    <div class="labels"><p class="status{' is-checked' if checked else ''}">{'Checked against the source' if checked else 'Not yet checked'}</p><p class="status is-ours">Hand-researched</p></div>
    <dl class="facts">
      {''.join(facts(row))}
      {fact('Be aware', row['caveat'])}
      <div class="fact"><dt>{'Sources' if len(row['sources']) > 1 else 'Source'}</dt>{sources}</div>
      {fact('Last checked', long_date(row['date_checked']))}
    </dl>
    <p class="correction"><a href="{ISSUES}/new?title={quote('Correction: ' + row['name'], safe="!'()*")}" rel="noopener">Report a correction</a></p>'''
    summary = f'{row["name"]}, {row["place"]}. {layer}: cost, result, caveat and sources.'
    return page(f'entries/{row["slug"]}.html', row['name'], summary, body)


def index_page(rows):
    parts = ['    <nav aria-label="Site"><a href="../">Back to the map</a></nav>', '    <h1>All researched entries</h1>']
    for layer, label in LAYERS.items():
        links = ''.join(f'<li><a href="{r["slug"]}.html">{e(r["name"])}</a>, {e(r["place"])}</li>'
                        for r in rows if r['layer'] == layer)
        if links:
            parts.append(f'    <h2>{e(label)}</h2>\n    <ul>{links}</ul>')
    return page('entries/', 'All researched entries',
                'Environmental projects, buildings and land news around the UK, each with its sources.',
                '\n'.join(parts))


def main():
    rows = entries()
    OUT.mkdir(exist_ok=True)
    for old in OUT.glob('*.html'):
        old.unlink()
    for row in rows:
        (OUT / f'{row["slug"]}.html').write_text(entry_page(row), encoding='utf-8')
    (OUT / 'index.html').write_text(index_page(rows), encoding='utf-8')
    paths = ['', 'sources.html', 'corrections.html', 'entries/'] + [f'entries/{r["slug"]}.html' for r in rows]
    (ROOT / 'sitemap.xml').write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + ''.join(f'  <url><loc>{SITE}{p}</loc></url>\n' for p in paths) + '</urlset>\n', encoding='utf-8')
    print(f'{len(rows)} entry pages written')


if __name__ == '__main__':
    main()
