"""Makes one page for each of the UK's council areas, in areas/, and updates sitemap.xml.

Run it last, after any other build script or a change to the CSV files:
    python3 scripts/build_area_pages.py

Everything comes from data/processed/ and the approved CSV files. A dataset that does not
cover an area says so, and a missing figure is never shown as zero. Flood warnings are
the only live part: js/area.js adds them when the page opens.
"""
import json
from collections import Counter
from decimal import ROUND_HALF_UP, Decimal
from math import floor

from build_entries import ROOT, e, entries, label, long_date, page, slug, write_sitemap
from common import PROCESSED
from councils import Councils

OUT = ROOT / 'areas'
NEAR = 30  # miles; how far away a researched place still counts as nearby
NOT_RENEWABLE = {'storage', 'waste', 'other'}
# The same groups as js/energy.js.
GROUPS = {
    'wind': ('Wind', ['Wind Onshore', 'Wind Offshore']),
    'solar': ('Solar', ['Solar Photovoltaics']),
    'water': ('Hydro and marine', ['Small Hydro', 'Large Hydro', 'Tidal Stream', 'Tidal Lagoon', 'Shoreline Wave']),
    'bio': ('Bioenergy', ['Landfill Gas', 'Anaerobic Digestion', 'Biomass (dedicated)', 'Biomass (co-firing)', 'Sewage Sludge Digestion']),
    'geothermal': ('Geothermal', ['Geothermal', 'Hot Dry Rocks (HDR)']),
    'storage': ('Batteries and other storage', ['Battery', 'Pumped Storage Hydroelectricity', 'Liquid Air Energy Storage', 'Compressed Air Energy Storage']),
    'waste': ('Waste incinerators and similar', ['EfW Incineration', 'Advanced Conversion Technologies']),
    'other': ('Hydrogen and unknown', []),
}
# The section each part belongs to, in the order they appear. It sets the colour.
COLOURS = ['climate', 'pollution', 'pollution', 'projects', 'climate', 'projects', 'wildlife']
# How a council counts fly-tipping, when it is not "all incidents". The same as js/shading.js.
PARTIAL = {
    'public': 'This council counts only fly-tips reported by the public, so its figure may be low.',
    'staff': 'This council counts only fly-tips found by its own staff, so its figure may be low.',
    'changed': 'This council changed how it counts fly-tips during the year.',
}
FLOODS_ELSEWHERE = {
    'Scotland': ('the Scottish Environment Protection Agency', 'https://floodline.sepa.org.uk/live-flood-information/'),
    'Wales': ('Natural Resources Wales', 'https://flood-warning.naturalresources.wales/'),
    'Northern Ireland': ('nidirect', 'https://www.nidirect.gov.uk/articles/flooding'),
}


def one(value):
    """One decimal place, rounded the way the map rounds."""
    return str(Decimal(value).quantize(Decimal('0.1'), ROUND_HALF_UP))


def plural(count, word, words=None):
    return f'{count:,} {word if count == 1 else words or word + "s"}'


def listed(items):
    return items[0] if len(items) == 1 else f'{", ".join(items[:-1])} and {items[-1]}'


def display(name):
    """Bristol, City of -> Bristol"""
    return name.split(', ')[0] if name.endswith((', City of', ', County of')) else name


def compare(value, average, name):
    mine, theirs = Decimal(one(value)), Decimal(one(average))
    if mine == theirs:
        return f'the same as {name} of {theirs}'
    return f'{"higher" if mine > theirs else "lower"} than {name} of {theirs}'


def change(first, last):
    """Such as "down 12% since", or '' where a percentage would mislead."""
    if first is None or last is None or first <= 0 or last < 0:
        return ''
    percent = floor((last - first) / first * 100 + 0.5)
    return f'{"down" if percent < 0 else "up"} {abs(percent)}% since' if percent else 'about the same as in'


def link(url, text):
    return f'<a href="{e(url)}">{e(text)}</a>'


def aware(*notes):
    return '<div class="be-aware"><h3>Be aware</h3>' + ''.join(f'<p>{e(note)}</p>' for note in notes) + '</div>'


def capacity(megawatts):
    return 'capacity not found' if megawatts is None else f'{megawatts:,g} MW'


DATES = json.loads((PROCESSED / 'updates.json').read_text('utf-8'))['items']


def dates(key):
    """When a dataset was updated and is next due, from build_updates.py."""
    item = DATES[key]
    due = f' data-due="{item["due"]}"' if item['due'] else ''
    return f'Updated: {e(item["updated"])}. Next update expected: <span{due}>{e(item["next"])}</span>.'


def source(name, url, key):
    return (f'<p class="panel-note">Source: {link(url, name)}. Open Government Licence v3.0. {dates(key)} '
            f'{link("../sources.html", "More about this data")}.</p>')


# ---------- Charts ----------

def chart(title, years, mine, average, average_name):
    """A line chart as SVG. The table under it has the same figures."""
    width, height, left, right, top, bottom = 640, 240, 40, 628, 12, 210
    known = [value for value in [*mine, *average] if value is not None]
    low, high = min(0, *known), max(known)
    rough = (high - low) / 4 or 1
    step = next(n * 10 ** power for power in range(-2, 5) for n in (1, 2, 5) if n * 10 ** power >= rough)
    first, last = floor(low / step), -floor(-high / step)
    x = lambda index: left + index / (len(years) - 1) * (right - left)
    y = lambda value: bottom - (value / step - first) / (last - first) * (bottom - top)
    parts = []
    for tick in range(first, last + 1):
        at = y(tick * step)
        parts.append(f'<line class="grid" x1="{left}" x2="{right}" y1="{at:.1f}" y2="{at:.1f}"/>'
                     f'<text x="{left - 6}" y="{at + 4:.1f}" text-anchor="end">{round(tick * step, 2):g}</text>')
    for index, anchor in ((0, 'start'), ((len(years) - 1) // 2, 'middle'), (len(years) - 1, 'end')):
        parts.append(f'<text x="{x(index):.1f}" y="{height - 8}" text-anchor="{anchor}">{years[index]}</text>')
    for values, kind in ((average, 'average'), (mine, 'area')):
        path = ''.join(f'{"L" if index and values[index - 1] is not None else "M"}{x(index):.1f} {y(value):.1f}'
                       for index, value in enumerate(values) if value is not None)
        parts.append(f'<path class="line-{kind}" d="{path}"/>')
        # A dot on each year next to a gap, and on the latest, so that none disappears.
        for index, value in enumerate(values):
            alone = all(not 0 <= i < len(values) or values[i] is None for i in (index - 1, index + 1))
            if value is not None and (alone or index == len(values) - 1):
                parts.append(f'<circle class="dot-{kind}" cx="{x(index):.1f}" cy="{y(value):.1f}" r="4"/>')
    return (f'<figure class="chart"><figcaption>{e(title)}, {years[0]} to {years[-1]}</figcaption>'
            f'<p class="chart-key"><span class="key key-area">This area</span><span class="key key-average">{e(average_name)}</span></p>'
            f'<svg viewBox="0 0 {width} {height}" role="img" aria-label="Line chart. {e(title)}. The same figures are in the table below.">'
            f'{"".join(parts)}</svg></figure>')


def table(title, years, mine, average, average_name):
    show = lambda value: 'No data' if value is None else one(value)
    rows = ''.join(f'<tr><th scope="row">{years[i]}</th><td>{show(mine[i])}</td><td>{show(average[i])}</td></tr>'
                   for i in reversed(range(len(years))))
    gap = '' if None not in mine else ('<p class="panel-note">“No data” means there was no usable figure that year, '
                                       'or the council did not exist yet.</p>')
    return (f'<details class="figures"><summary>Show these figures as a table</summary><table>'
            f'<caption class="visually-hidden">{e(title)}</caption><thead><tr><th scope="col">Year</th>'
            f'<th scope="col">This area</th><th scope="col">{e(average_name)}</th></tr></thead><tbody>{rows}</tbody></table>{gap}</details>')


# ---------- Sections. Each returns (summary sentence, HTML) ----------

def emissions(data, area):
    values, years, average = area['values'], data['years'], data['average']
    latest, title = values[-1], 'Tonnes of CO2e per person'
    parts = ['<h2 id="emissions">Emissions per person</h2>']
    if latest is None:
        text = f'There is no emissions figure for {years[-1]}.'
        parts.append(f'<p>{text}</p>')
    else:
        since = change(values[0], latest)
        text = f'Greenhouse gas emissions were {one(latest)} tonnes per person in {years[-1]}, {compare(latest, average[-1], "the UK average")}.'
        if since:
            text += f' That is {since} {years[0]}.'
        note = f'{since.capitalize()} {years[0]}, when it was {one(values[0])}. ' if since else ''
        parts.append(f'<p class="headline"><strong>{one(latest)}</strong> tonnes of CO2e per person in {years[-1]}</p>'
                     f'<p class="change">{note}The UK average is {one(average[-1])}.</p>')
        if latest < 0:
            parts.append('<p>A figure below zero means more greenhouse gas was taken in here than was given off.</p>')
    if any(value is not None for value in values):
        parts += [chart(title, years, values, average, 'UK average'), table(title, years, values, average, 'UK average')]
    parts += [aware('A high figure does not mean a council is doing badly. Industry, farming, peatland, main roads or having few '
                    'residents can all push it up, and councils have little influence over some emissions.',
                    'Aviation, shipping, military transport and fluorinated gases are not counted. Nor are emissions from making imported goods.'),
              source('Department for Energy Security and Net Zero', data['source'], 'emissions')]
    return text, ''.join(parts)


def flytipping(data, area):
    values, years, average = area['values'], data['years'], data['average']
    parts = ['<h2 id="fly-tipping">Fly-tipping</h2>']
    if area['nation'] != 'England':
        parts.append(f'<p>Not covered. These figures are for England only, so we have none for {area["nation"]}.</p>')
        return '', ''.join(parts)
    latest, title = values[-1], 'Fly-tipping incidents per 1,000 people'
    if latest is None:
        text = f'There is no fly-tipping figure for {years[-1]}.'
        parts.append(f'<p>{text} That does not mean there was none.</p>')
    else:
        text = (f'The council recorded {plural(area["count"], "fly-tipping incident") if area["count"] else "no fly-tipping incidents"} in {years[-1]}: {one(latest)} for every 1,000 people, '
                f'{compare(latest, average[-1], "the England average")}.')
        parts.append(f'<p class="headline"><strong>{one(latest)}</strong> fly-tipping incidents reported per 1,000 people in {years[-1]}</p>'
                     f'<p class="change">{plural(area["count"], "incident")} in total. The England average is {one(average[-1])}.</p>')
        since = change(values[0], latest)
        if area.get('steady') is False:
            parts.append('<p>The way this council counts has changed since the first year shown, so its years may not compare.</p>')
        elif since:
            parts.append(f'<p class="change">{since.capitalize()} {years[0]}, when it was {one(values[0])}.</p>')
    if area.get('basis') in PARTIAL:
        parts.append(f'<p class="partial">{PARTIAL[area["basis"]]}</p>')
        text += ' It counts these differently from most councils.' if latest is not None else ''
    if any(value is not None for value in values):
        parts += [chart(title, years, values, average, 'England average'), table(title, years, values, average, 'England average')]
    parts += [aware('Fly-tipping means dumping waste illegally. It is not the same as dropping litter.',
                    'More reports do not mean a council is doing badly. Councils that look hardest for fly-tipping, or make it easy to report, often record the most.',
                    'Councils count in different ways, so compare them with care. Fly-tips cleared by private landowners are not included.'),
              source('Department for Environment, Food and Rural Affairs', data['source'], 'flytipping')]
    return text, ''.join(parts)


SEWAGE_ELSEWHERE = {
    'Scotland': 'Scottish Water shares recent readings from its monitors. <a href="../?section=pollution&amp;sewage=live">See the latest overflow readings</a>.',
    'Wales': 'Natural Resources Wales publishes <a href="https://www.naturalresourceswales.gov.uk/evidence-and-data/research-and-reports/water-reports/storm-overflow-spill-data-reports?lang=en">yearly reports for Wales</a>.',
    'Northern Ireland': 'Northern Ireland Water has <a href="https://www.niwater.com/about-your-water/storm-overflows/storm-event-duration-monitors">figures for the overflows it monitors</a>.'
}


def sewage(data, area, sites):
    parts = ['<h2 id="sewage">Sewage spills</h2>']
    if area['nation'] != 'England':
        parts.append(f'<p>Not covered. Our yearly figures are for England only, so we have none for {area["nation"]}. {SEWAGE_ELSEWHERE[area["nation"]]}</p>')
        return '', ''.join(parts)
    values, years, average, listed = area['values'], data['years'], data['average'], area['listed']
    year, title = years[-1], 'Average spills per storm overflow'
    live = '<p><a href="../?section=pollution&amp;sewage=live">See the latest overflow readings</a>. They have not been validated, and are separate from these figures.</p>'
    welsh = sum(site['company'] == 'Dwr Cymru Welsh Water' for site in sites)
    if welsh:
        live = live.replace('</p>', f' They leave out the {plural(welsh, "overflow")} here run by Dŵr Cymru Welsh Water, because we found no open data.</p>')
    checks = source('Environment Agency, storm overflow annual returns', data['source'], 'sewage')
    parts.append('<p>Storm overflows release untreated sewage and rainwater into rivers and the sea, usually when heavy rain fills the sewers.</p>')
    if not listed:
        parts.append(f'<p>No storm overflows are listed in this area in the {year} return.</p>{live}{checks}')
        return f'No storm overflows are listed here in the {year} return.', ''.join(parts)
    counted, latest = area['counted'], values[-1]
    if latest is None:
        text = f'{plural(listed, "storm overflow")} {"is" if listed == 1 else "are"} listed here, with no spill figure for {year}.'
        parts.append(f'<p>{text} That does not mean there were none.</p>')
    else:
        text = (f'{plural(counted, "storm overflow")} here recorded {plural(area["spills"], "sewage spill") if area["spills"] else "no sewage spills"} in {year}, '
                f'an average of {one(latest)} each, {compare(latest, average[-1], "the England average")}.')
        parts.append(f'<p class="headline"><strong>{one(latest)}</strong> spills per storm overflow on average in {year}</p>'
                     f'<p class="change">{plural(area["spills"], "spill")} from {plural(counted, "overflow")}, lasting {area["hours"]:,} hours in total. The England average is {one(average[-1])} per overflow.</p>')
        before = values[-2]
        since = change(before, latest)
        dry = ' The weather in 2025 was unusually dry, which kept spills down.' if year == 2025 and before and latest < before else ''
        if since:
            parts.append(f'<p class="change">{since.capitalize()} {years[-2]}, when it was {one(before)}.{dry}</p>')
        gaps = []
        if listed > counted:
            gaps.append(f'{plural(listed - counted, "more overflow")} here {"has" if listed - counted == 1 else "have"} no spill figure')
        if area['patchy']:
            gaps.append(f'{plural(area["patchy"], "monitor")} worked for less than 90% of the year, so some spills may be missing')
        if gaps:
            parts.append(f'<p class="partial">{". ".join(gap[0].upper() + gap[1:] for gap in gaps)}.</p>')
    if any(value is not None for value in values):
        parts += [chart(title, years, values, average, 'England average'), table(title, years, values, average, 'England average')]
    most = sorted((site for site in sites if site['spills']), key=lambda site: (-site['spills'], site['name']))[:5]
    if most:
        items = ''.join((f'<li><a href="../?section=pollution&amp;sewage=sites&amp;overflow={e(site["id"])}">{e(site["name"] or site["id"])}</a>: ' if site['id'] else f'<li>{e(site["name"])}: ')
                        +
                        f'{plural(site["spills"], "spill")}{", into " + e(site["water"]) if site["water"] else ""}</li>' for site in most)
        parts.append(f'<h3>Most spills in {year}</h3><ul>{items}</ul>')
    parts += [live, aware('Councils do not run the sewers. Water companies do. A high figure is not a verdict on the council.',
                          'Not every overflow had a working monitor before the end of 2023, so earlier years compare less well.',
                          'The figures do not say how much sewage was released, or whether it did harm. Water companies supply them, and they may contain errors.'), checks]
    return text, ''.join(parts)


def grants(data, area):
    found = area['grants']
    to = long_date(data['latest']).split(' ', 1)[1]
    parts = ['<h2 id="grants">Lottery nature grants</h2>',
             f'<p class="headline"><strong>{len(found)}</strong> nature {"grant" if len(found) == 1 else "grants"} matched, April 2013 to {to}</p>']
    if found:
        items = ''
        for grant in found:
            more = (f'<details class="figures"><summary>What it was for</summary><p class="grant-text">{e(grant["description"])}</p></details>'
                    if grant.get('description') else '')
            items += (f'<li id="grant-{e(grant["ref"])}"><h3>{e(grant["title"])}</h3><p class="grant-money">Grant: £{grant["amount"]:,}</p>'
                      f'<p class="grant-detail">Awarded {long_date(grant["date"])} to {e(grant["to"])}. {e(grant["programme"])}. Reference {e(grant["ref"])}.</p>{more}</li>')
        parts.append(f'<p>Newest first. The data does not record what any project achieved.</p><ul class="grants">{items}</ul>')
        text = f'We matched {plural(len(found), "National Lottery nature grant")} to this area since April 2013.'
    else:
        parts.append('<p>That does not mean nothing has been done here.</p>')
        text = 'We matched no National Lottery nature grants to this area.'
    parts += [aware('A grant is not the total cost of a project, or proof that it worked. Amounts are the National Lottery share only, '
                    'and some larger projects show only their first, development grant.',
                    'We picked these grants out by rules about their category and wording and £10,000 or more, so some nature projects are missed '
                    'and some entries are only partly about nature.',
                    'The area is the one the Fund records. It can be where the organisation is based, not where the work happened.'),
              source('The National Lottery Heritage Fund', data['source'], 'grants')]
    return text, ''.join(parts)


def energy(data, found):
    parts = ['<h2 id="energy">Energy sites</h2>']
    group = lambda site: next((key for key, (_, names) in GROUPS.items() if site['technology'] in names), 'other')
    renewable = [site for site in found if group(site) not in NOT_RENEWABLE]
    working = sum(site['status'] == 0 for site in renewable)
    if not found:
        parts.append('<p>The planning database lists no sites here that are working, being built or waiting to be built. It leaves out small sites.</p>')
        text = 'The government’s planning database lists no energy sites here.'
    else:
        coming = len(renewable) - working
        text = (f'The government’s planning database lists {plural(working, "working renewable energy site") if working else "no working renewable energy sites"} here'
                + (f', and {coming:,} being built or waiting to be built.' if coming else '.'))
        counts = Counter((group(site), site['status']) for site in found)
        rows = lambda keys: ''.join(
            f'<tr><th scope="row">{GROUPS[key][0]}</th>' + ''.join(f'<td>{counts[key, status]}</td>' for status in range(3)) + '</tr>'
            for key in keys if any(counts[key, status] for status in range(3)))
        body = ''
        for title, keys in (('Renewable generation', [k for k in GROUPS if k not in NOT_RENEWABLE]), ('Not counted as renewable', [k for k in GROUPS if k in NOT_RENEWABLE])):
            if rows(keys):
                body += f'<tbody><tr><th colspan="4" scope="rowgroup" class="group">{title}</th></tr>{rows(keys)}</tbody>'
        heads = ''.join(f'<th scope="col">{name}</th>' for name in ('Working', 'Being built', 'Waiting to be built'))
        ordered = sorted(found, key=lambda site: (site['status'], -(site['mw'] or 0)))
        items = ''.join(
            f'<li><a href="../?section=climate&amp;sites=on&amp;energy={e(site["ref"])}">{e(site["name"] or site["technology"] + " project (name withheld)")}</a>, '
            f'{e(site["technology"])}, {capacity(site["mw"])}, {data["statuses"][site["status"]].lower()}</li>'
            for site in ordered)
        parts += [f'<p class="headline"><strong>{working}</strong> working renewable energy {"site" if working == 1 else "sites"}</p>',
                  f'<div class="figures table-wide"><table><caption class="visually-hidden">Number of energy sites by type and stage</caption>'
                  f'<thead><tr><th scope="col">Number of sites</th>{heads}</tr></thead>{body}</table></div>',
                  f'<details class="figures"><summary>List {"the site" if len(found) == 1 else f"all {len(found)} sites"}</summary><ul class="credit-list">{items}</ul></details>']
    parts += [aware('Copied from the database and not checked by this site. It leaves out small sites, such as most rooftop solar panels, '
                    'so these numbers are not everything in the area.',
                    'A site waiting to be built may never be built.',
                    'We matched sites to councils by their position. Offshore sites belong to no council, and a few sites have no usable position, so neither are here.'),
              f'<p class="panel-note">Source: {link("https://www.gov.uk/government/publications/renewable-energy-planning-database-quarterly-extract", "Renewable Energy Planning Database")}, '
              f'{data["extract"]} extract, Department for Energy Security and Net Zero. Open Government Licence v3.0. {dates("energy")} {link("../sources.html", "More about this data")}.</p>']
    return text, ''.join(parts)


def projects(places, councils, code):
    away = sorted(((councils.miles(code, float(row['lat']), float(row['lon'])), row) for row in places), key=lambda item: item[0])
    near = [item for item in away if item[0] <= NEAR]
    inside = sum(not miles for miles, _ in near)

    def item(miles, row):
        where = 'In this area' if not miles else f'About {max(1, round(miles))} {"mile" if round(miles) <= 1 else "miles"} away'
        result = row.get('result') or row.get('measured_result') or row.get('summary') or ''
        flag = '' if row['verified'].lower() == 'yes' else ' <strong>Not yet checked.</strong>'
        return (f'<li><h3><a href="../entries/{row["slug"]}.html">{e(row["name"])}</a></h3><p class="grant-detail">{where}. {e(row["place"])}. {e(label(row))}.{flag}</p>'
                + (f'<p>{e(result)}</p>' if result else '<p class="grant-detail">Result: not found</p>')
                + (f'<p class="grant-detail">Be aware: {e(row["caveat"])}</p>' if row['caveat'] else '') + '</li>')

    parts = ['<h2 id="projects">Projects and places nearby</h2>']
    if near:
        parts.append(f'<p>Places we have researched that are here or within about {NEAR} miles.</p><ul class="grants">{"".join(item(*pair) for pair in near)}</ul>')
    else:
        miles, row = away[0]
        parts.append(f'<p>We have not researched any within about {NEAR} miles. The nearest is about {round(miles)} miles away:</p><ul class="grants">{item(miles, row)}</ul>')
    parts.append('<p class="panel-note">We have researched only a small selection of places, so a short list does not mean little is happening. '
                 'Positions are approximate, and distances are from the edge of the council area.</p>')
    return f'We have researched {plural(inside, "project or place", "projects and places")} in this area.' if inside else '', ''.join(parts)


def species(data, touching):
    parts = ['<h2 id="species">Species recorded in or near this area</h2>']
    rows, seen = '', []
    for item in data['species'].values():
        squares = [ref for ref in touching if item['counts'].get(ref)]
        count = sum(item['counts'][ref] for ref in squares)
        if squares:
            seen.append(item['name'].lower())
        rows += (f'<tr><th scope="row">{e(item["name"])}</th>' + (f'<td>{count:,}</td><td>{len(squares)}</td></tr>' if squares else '<td colspan="2">No records found</td></tr>'))
    parts += [f'<div class="figures table-wide"><table><caption class="visually-hidden">Accepted sightings, {data["first"]} to {data["last"]}</caption>'
              f'<thead><tr><th scope="col">Species</th><th scope="col">Sightings, {data["first"]} to {data["last"]}</th><th scope="col">10 km squares with records</th></tr></thead><tbody>{rows}</tbody></table></div>',
              aware('This shows where people recorded them, not how many there are. More records often mean more people were looking.',
                    'Records are counted in 10 km squares that cross council borders. We count every square that touches this area, so some sightings were in a neighbouring one.',
                    'No records does not mean an animal is absent. We look for only these four species.'),
              f'<p class="panel-note">Source: {link("https://nbnatlas.org", "NBN Atlas")} and its data partners. {dates("sightings")} '
              f'Some records are for non-commercial use only. {link("../sources.html", "Data partners and licences")}.</p>']
    text = f'{listed(seen).capitalize()} {"has" if len(seen) == 1 else "have"} been recorded in or near it since {data["first"]}.' if seen else ''
    return text, ''.join(parts)


def floods(code, nation):
    heading = '<h2 id="floods">Flood warnings now</h2>'
    if nation == 'England':
        return (f'<section id="flood-now" data-code="{code}">{heading}<p id="flood-state" role="status">Live warnings need JavaScript. '
                f'{link("https://check-for-flooding.service.gov.uk/", "Check for flooding on GOV.UK")}.</p><div id="flood-items"></div>'
                f'<p class="official">Do not rely on this page in an emergency. {link("https://check-for-flooding.service.gov.uk/", "Check for flooding on GOV.UK")}.</p>'
                '<p class="panel-note">This uses Environment Agency flood and river level data from the real-time data API (Beta). Open Government Licence v3.0. England only.</p></section>')
    name, url = FLOODS_ELSEWHERE[nation]
    return f'<section>{heading}<p>Not covered. Our live warnings are for England only, so this does not mean there are none. For {nation}, see {link(url, name)}.</p></section>'


# ---------- Pages ----------

def finder(root='../'):
    return (f'<form class="find" data-find data-root="{root}" role="search" aria-label="Find your area">'
            '<label for="find-area">Find your area</label><div class="find-row">'
            '<input type="text" id="find-area" placeholder="Council or postcode" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="find-note">'
            '<button class="solid-button">Go</button></div>'
            '<p class="panel-note" id="find-note">A postcode is sent to Postcodes.io to find its council. We do not keep it.</p>'
            '<div class="find-results" role="status"></div></form>')


SCRIPTS = '''
    <script src="../js/updates.js"></script>
    <script src="../js/search.js"></script>
    <script src="../js/find-area.js"></script>'''


def touching(square, councils):
    """Every council a 10 km square reaches, tested at points about 600 m apart."""
    (a, b, c, d), steps, found = square, 16, set()
    for i in range(steps + 1):
        for j in range(steps + 1):
            u, v = i / steps, j / steps
            spot = [a[k] * (1 - u) * (1 - v) + b[k] * u * (1 - v) + c[k] * u * v + d[k] * (1 - u) * v for k in (0, 1)]
            found.add(councils.at(*spot))
    return found - {None}


def main():
    read = lambda name: json.loads((PROCESSED / f'{name}.json').read_text('utf-8'))
    data = {name: read(name) for name in ('emissions', 'flytipping', 'grants', 'repd', 'sightings', 'sewage', 'sewage-sites')}
    councils, places = Councils(), entries()
    areas = data['emissions']['areas']
    for name in ('flytipping', 'grants', 'sewage'):
        if set(data[name]['areas']) != set(areas):
            raise SystemExit(f'emissions.json and {name}.json cover different councils. Rebuild both.')
    slugs = {code: slug(area['name']) for code, area in areas.items()}
    if len(set(slugs.values())) != len(slugs) or 'index' in slugs.values():
        raise SystemExit('Two councils would share an address.')

    sites, squares, overflows = ({code: [] for code in areas} for _ in range(3))
    for row in data['sewage-sites']['sites']:
        site = dict(zip(data['sewage-sites']['columns'], row))
        if site['council']:
            overflows[site['council']].append(site)
    for row in data['repd']['projects']:
        site = dict(zip(data['repd']['columns'], row))
        if site['council']:
            sites[site['council']].append(site)
    for ref, corners in data['sightings']['squares'].items():
        for code in touching(corners, councils):
            squares[code].append(ref)

    OUT.mkdir(exist_ok=True)
    for old in OUT.glob('*.html'):
        old.unlink()
    for code, area in areas.items():
        name, nation = display(area['name']), area['nation']
        made = [emissions(data['emissions'], area), flytipping(data['flytipping'], data['flytipping']['areas'][code]),
                sewage(data['sewage'], data['sewage']['areas'][code], overflows[code]),
                grants(data['grants'], data['grants']['areas'][code]), energy(data['repd'], sites[code]),
                projects(places, councils, code), species(data['sightings'], squares[code])]
        summary = ' '.join(text for text, _ in made if text)
        if nation != 'England':
            summary += ' Our fly-tipping and yearly sewage figures, and live flood warnings, cover England only.'
        body = f'''    <nav aria-label="Site"><a href="../">Home and map</a> · <a href="./">All council areas</a></nav>
    <h1>{e(name)}</h1>
    <p class="place">Council area, {nation}</p>
    <p class="summary">{e(summary)}</p>
    <p><a href="../?section=climate&amp;focus={code}">See it on the map</a></p>
    {floods(code, nation)}
    {"".join(f'<section class="in-{name}">{part}</section>' for name, (_, part) in zip(COLOURS, made))}
    <section>{finder()}</section>{SCRIPTS}''' + ('''
    <script src="../js/floods.js"></script>''' if nation == 'England' else '') + '''
    <script src="../js/area.js"></script>'''
        (OUT / f'{slugs[code]}.html').write_text(
            page(f'areas/{slugs[code]}.html', name, f'{name}: {made[0][0]} Also sewage spills, nature grants, energy sites, projects and species.', body), encoding='utf-8')

    lists = ''
    for nation in ('England', 'Scotland', 'Wales', 'Northern Ireland'):
        inside = sorted((display(area['name']), slugs[code]) for code, area in areas.items() if area['nation'] == nation)
        lists += f'    <h2>{nation} ({len(inside)})</h2>\n    <ul class="area-list">' + ''.join(f'<li><a href="{s}.html">{e(n)}</a></li>' for n, s in inside) + '</ul>\n'
    body = f'''    <nav aria-label="Site"><a href="../">Home and map</a></nav>
    <h1>Find your area</h1>
    <p>Each of the UK’s {len(areas)} council areas has a page with everything we hold about it.</p>
    {finder()}
{lists}{SCRIPTS}'''
    (OUT / 'index.html').write_text(page('areas/', 'All council areas', 'Emissions, fly-tipping, sewage spills, nature grants, energy sites, projects and species for every council area in the UK.', body), encoding='utf-8')
    write_sitemap()
    print(f'{len(areas)} area pages written')


if __name__ == '__main__':
    main()
