"""Makes the storm overflow files from the Environment Agency's yearly returns.

Run from any folder:  python3 scripts/build_sewage.py

data/processed/sewage.json        average spills per overflow for each council, by year
data/processed/sewage-sites.json  every overflow in the latest return, for the map

England only. A spill count of 0 is a real answer. A blank one is not, and is never
counted as 0. If any check fails the old files are left alone.
"""
import html
import json
import math
import re
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from common import council_areas, download, write
from councils import Councils

DATASET = 'https://environment.data.gov.uk/dataset/21e15f12-0df8-4bfc-b763-45226c16a8ac'
SERVICE = ('https://services1.arcgis.com/JZM7qJpmv7vJ0Hzx/arcgis/rest/services/'
           'edm_annual_returns_all_years_public/FeatureServer/0/query')
FIRST_YEAR = 2021
PAGE = 1000  # the most the service sends at once
COUNT, HOURS, WORKING = 'counted_spills_12_24hr_calculated', 'total_spill_duration_hrs_calculated', 'edm_operation_percent_calculated'
COUNCIL, WATER = 'localauthority_area_name_calculated', 'receiving_water_environment_common_name_ea_condat'
FIELDS = ['OBJECTID', 'unique_id', 'site_name_ea_condat', 'site_name_wasc_op_name', 'water_company_name', WATER,
          COUNT, HOURS, WORKING, 'ngr_valid', 'ngr_easting', 'ngr_northing', COUNCIL]


def ask(**query):
    """One question to the service. It can answer 200 with an error inside."""
    url = f'{SERVICE}?{urllib.parse.urlencode({"f": "json", **query})}'
    for attempt in range(4):
        try:
            with urllib.request.urlopen(url, timeout=40) as response:
                answer = json.load(response)
            if 'features' in answer:
                return [feature['attributes'] for feature in answer['features']]
            problem = answer.get('error', 'no features in the reply')
        except OSError as error:
            problem = error
    raise SystemExit(f'The Environment Agency service failed: {problem}')


def returns():
    """{year: [record, ...]}, checked against the service's own totals."""
    statistics = [{'statisticType': 'count', 'onStatisticField': 'OBJECTID', 'outStatisticFieldName': 'records'},
                  {'statisticType': 'sum', 'onStatisticField': COUNT, 'outStatisticFieldName': 'spills'}]
    totals = {int(row['annual_return_year']): row for row in ask(
        where='1=1', groupByFieldsForStatistics='annual_return_year', outStatistics=json.dumps(statistics))}
    years = list(range(FIRST_YEAR, max(totals) + 1))
    jobs = [(year, start) for year in years for start in range(0, totals[year]['records'], PAGE)]
    page = lambda job: ask(where=f"annual_return_year='{job[0]}'", outFields=','.join(FIELDS), returnGeometry='false',
                           orderByFields='OBJECTID', resultOffset=job[1], resultRecordCount=PAGE)
    found = {year: [] for year in years}
    with ThreadPoolExecutor(6) as pool:
        for (year, _), rows in zip(jobs, pool.map(page, jobs)):
            found[year] += rows
    for year, rows in found.items():
        spills = sum(row[COUNT] or 0 for row in rows)
        if len({row['OBJECTID'] for row in rows}) != totals[year]['records'] or spills != totals[year]['spills']:
            raise SystemExit(f'The {year} download is incomplete. Try again.')
    return found


def position(east, north):
    """British National Grid to latitude and longitude, within about 5 metres."""
    a, b, scale = 6377563.396, 6356256.909, 0.9996012717
    lat0, lon0, e2, n = math.radians(49), math.radians(-2), 1 - (b / a) ** 2, (a - b) / (a + b)
    lat, arc = lat0, 0
    while abs(north + 100000 - arc) > 1e-4:
        lat += (north + 100000 - arc) / (a * scale)
        less, more = lat - lat0, lat + lat0
        arc = b * scale * ((1 + n + 1.25 * n ** 2 + 1.25 * n ** 3) * less
                           - (3 * n + 3 * n ** 2 + 2.625 * n ** 3) * math.sin(less) * math.cos(more)
                           + 1.875 * (n ** 2 + n ** 3) * math.sin(2 * less) * math.cos(2 * more)
                           - 35 / 24 * n ** 3 * math.sin(3 * less) * math.cos(3 * more))
    s, c, t = math.sin(lat), math.cos(lat), math.tan(lat)
    nu = a * scale / math.sqrt(1 - e2 * s * s)
    rho = nu * (1 - e2) / (1 - e2 * s * s)
    ratio, d = nu / rho, east - 400000
    y = lat - t / (2 * rho * nu) * d ** 2 + t / (24 * rho * nu ** 3) * (5 + 3 * t * t + (ratio - 1) * (1 - 9 * t * t)) * d ** 4
    x = lon0 + d / (c * nu) - (ratio + 2 * t * t) / (6 * c * nu ** 3) * d ** 3 + (5 + 28 * t * t + 24 * t ** 4) / (120 * c * nu ** 5) * d ** 5
    # From the old datum to the one maps use.
    nu = a / math.sqrt(1 - e2 * math.sin(y) ** 2)
    p, q, r = nu * math.cos(y) * math.cos(x), nu * math.cos(y) * math.sin(x), nu * (1 - e2) * math.sin(y)
    k, (rx, ry, rz) = 1 - 20.4894e-6, [math.radians(v / 3600) for v in (0.1502, 0.2470, 0.8421)]
    p, q, r = 446.448 + p * k - q * rz + r * ry, -125.157 + p * rz + q * k - r * rx, 542.060 - p * ry + q * rx + r * k
    a, e2 = 6378137.0, 0.00669438
    flat, y = math.hypot(p, q), math.atan2(r, math.hypot(p, q) * (1 - e2))
    for _ in range(6):
        y = math.atan2(r + e2 * a / math.sqrt(1 - e2 * math.sin(y) ** 2) * math.sin(y), flat)
    return math.degrees(y), math.degrees(math.atan2(q, p))


def short(name):
    """City of Bristol (B) and Bristol, City of -> bristol"""
    name = re.sub(r' (London Boro|District)$', '', re.sub(r' \(B\)$', '', name))
    name = re.sub(r'^(The )?((City and )?County of (the )?|City of )+|, (City|County) of$', '', name)
    return name.replace('.', '').replace('-', ' ').lower()


class Matcher:
    """The council an overflow is in: the Environment Agency's own answer where it gives one."""

    def __init__(self):
        self.areas, self.councils = council_areas(), Councils()
        self.english = {code for code, area in self.areas.items() if area['nation'] == 'England'}
        self.codes = {short(self.areas[code]['name']): code for code in self.english}
        if len(self.codes) != len(self.english):
            raise SystemExit('Two councils have the same short name.')

    def find(self, row, spot):
        label = row[COUNCIL]
        if label:
            code = self.codes.get(short(label))
            if not code and not any(place in label for place in ('Rhondda', 'Flintshire', 'Scottish Borders')):
                raise SystemExit(f'Unknown council name in the returns: {label}')
            return code  # None just over the border
        if not spot:
            return None
        lat, lon = spot
        for metres in (0, 50, 100, 150, 200, 250, 300):  # the nearest first
            for step in range(16 if metres else 1):
                angle = step * math.pi / 8
                code = self.councils.at(lat + metres / 111_320 * math.sin(angle),
                                        lon + metres / 111_320 / math.cos(math.radians(lat)) * math.cos(angle))
                if code in self.english:
                    return code
        return None


def tidy(name):
    """ELSWICK WHARF CSO -> Elswick Wharf CSO"""
    small = {'AND', 'OF', 'THE', 'AT', 'TO', 'IN', 'ON', 'NEAR'}
    kept = {'CSO', 'SSO', 'STW', 'WWTW', 'SPS', 'PS', 'WPC', 'WRC', 'EO', 'TPS', 'SO', 'WTW', 'NE', 'NW', 'SE', 'SW'}
    words = re.sub(r'\s+', ' ', name).strip().split(' ')
    return ' '.join(word if word.strip('().,') in kept else word.lower() if index and word in small
                    else re.sub(r"(^|[^A-Za-z'’])([a-z])", lambda m: m[1] + m[2].upper(), word.lower())
                    for index, word in enumerate(words)) if name.isupper() else ' '.join(words)


def main():
    page = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', download(DATASET, 'edm-page.html', fresh=True).read_text('utf-8'))))
    revised = re.search(r'Revision date (\d{1,2}) (\w+) (\d{4})', page)
    if not revised:
        raise SystemExit('The dataset page no longer says when it was revised.')
    months = 'January February March April May June July August September October November December'.split()
    published = f'{revised[3]}-{months.index(revised[2]) + 1:02}-{int(revised[1]):02}'

    found, match = returns(), Matcher()
    years = sorted(found)
    areas = {code: {'name': area['name'], 'nation': area['nation'], 'values': [None] * len(years)}
             for code, area in match.areas.items()}
    average, counted, sites, moved = [], [], [], 0
    for index, year in enumerate(years):
        inside = {code: [] for code in match.english}
        for row in found[year]:
            spot = position(row['ngr_easting'], row['ngr_northing']) if row['ngr_valid'] else None
            code = match.find(row, spot)
            if code:
                inside[code].append(row)
            if year == years[-1]:
                moved += bool(row[COUNCIL] and spot and match.councils.at(*spot) not in (code, None))
                sites.append([row['unique_id'], tidy(row['site_name_ea_condat'] or row['site_name_wasc_op_name'] or ''),
                              row['water_company_name'], tidy(row[WATER] or ''), row[COUNT],
                              None if row[HOURS] is None else round(row[HOURS], 1),
                              None if row[WORKING] is None else round(row[WORKING]), code,
                              *([round(value, 4) for value in spot] if spot else [None, None])])
        known = [row[COUNT] for row in found[year] if row[COUNT] is not None]
        average.append(round(sum(known) / len(known), 1))
        counted.append([len(known), len(found[year])])
        for code, rows in inside.items():
            known = [row for row in rows if row[COUNT] is not None]
            if known:
                areas[code]['values'][index] = round(sum(row[COUNT] for row in known) / len(known), 1)
            if year == years[-1]:
                areas[code].update(listed=len(rows), counted=len(known), spills=sum(row[COUNT] for row in known),
                                   hours=round(sum(row[HOURS] or 0 for row in known)),
                                   patchy=sum((row[WORKING] or 0) < 90 for row in known))

    unmatched = sum(site[7] is None for site in sites)
    print(f'{years[-1]}: {len(sites)} overflows, {unmatched} matched to no English council, '
          f'{moved} where our borders put the point in a different council from the Environment Agency')
    print(f'Average spills per overflow: {dict(zip(years, average))}')
    if unmatched > len(sites) * 0.02 or not 5 < average[-1] < 80:
        raise SystemExit('Those figures look wrong. The old files were kept.')
    write('sewage.json', {'published': published, 'source': DATASET, 'years': years, 'average': average,
                          'counted': counted, 'unmatched': unmatched, 'areas': areas})
    write('sewage-sites.json', {'published': published, 'year': years[-1],
                                'columns': ['id', 'name', 'company', 'water', 'spills', 'hours', 'working', 'council', 'lat', 'lon'],
                                'sites': sites})


if __name__ == '__main__':
    main()
