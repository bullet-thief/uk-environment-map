"""Makes data/processed/sightings.json: where four species have been recorded.

Run from any folder:  python3 scripts/build_sightings.py

Source: NBN Atlas. One request per species, 30 seconds apart, as the service's
robots.txt asks. Do not script registry.nbnatlas.org: its robots.txt forbids it.
Records marked non-commercial are included, so the site must not make money.
"""
import json
import math
import re
import time
import urllib.parse
import urllib.request
from datetime import date

from common import RAW, write

SEARCH = 'https://records-ws.nbnatlas.org/occurrences/search'
FIRST, LAST = 2016, date.today().year
SPECIES = {
    'hedgehog': ('Hedgehog', 'Erinaceus europaeus'),
    'water-vole': ('Water vole', 'Arvicola amphibius'),
    'red-squirrel': ('Red squirrel', 'Sciurus vulgaris'),
    'otter': ('Otter', 'Lutra lutra'),
}
LICENCES = {'CC0', 'CC-BY', 'CC-BY-NC', 'OGL'}
ACCEPTED = 'identification_verification_status:(Accepted OR "Accepted - correct" OR "Accepted - considered correct")'

# Grid letters -> latitude and longitude. British and Irish grids use different
# projections and datums. Values are the published Ordnance Survey and OSi ones.
LETTERS = 'ABCDEFGHJKLMNOPQRSTUVWXYZ'
GB = dict(a=6377563.396, b=6356256.909, scale=0.9996012717, lat0=49, lon0=-2, e0=400000, n0=-100000,
          shift=(446.448, -125.157, 542.060, 0.1502, 0.2470, 0.8421, -20.4894))
IRELAND = dict(a=6377340.189, b=6356034.447, scale=1.000035, lat0=53.5, lon0=-8, e0=200000, n0=250000,
               shift=(482.530, -130.596, 564.557, -1.042, -0.214, -0.631, 8.150))


def south_west(ref):
    """The grid and the south-west corner of a 10 km square such as SU43 or J37."""
    letters, digits = ref[:-2], ref[-2:]
    if len(letters) == 2:
        first, second = LETTERS.index(letters[0]), LETTERS.index(letters[1])
        east = ((first - 2) % 5) * 5 + second % 5
        north = 19 - (first // 5) * 5 - second // 5
        grid = GB
    else:
        index = LETTERS.index(letters)
        east, north = index % 5, 4 - index // 5
        grid = IRELAND
    return grid, east * 100000 + int(digits[0]) * 10000, north * 100000 + int(digits[1]) * 10000


def to_wgs84(grid, east, north):
    """Grid metres to latitude and longitude as used by web maps."""
    a, b, scale = grid['a'], grid['b'], grid['scale']
    lat0, lon0 = math.radians(grid['lat0']), math.radians(grid['lon0'])
    e2 = 1 - (b * b) / (a * a)
    n = (a - b) / (a + b)

    def arc(lat):
        return b * scale * (
            (1 + n + 5 / 4 * n ** 2 + 5 / 4 * n ** 3) * (lat - lat0)
            - (3 * n + 3 * n ** 2 + 21 / 8 * n ** 3) * math.sin(lat - lat0) * math.cos(lat + lat0)
            + (15 / 8 * n ** 2 + 15 / 8 * n ** 3) * math.sin(2 * (lat - lat0)) * math.cos(2 * (lat + lat0))
            - 35 / 24 * n ** 3 * math.sin(3 * (lat - lat0)) * math.cos(3 * (lat + lat0)))

    lat = (north - grid['n0']) / (a * scale) + lat0
    while abs(north - grid['n0'] - arc(lat)) > 0.0001:
        lat += (north - grid['n0'] - arc(lat)) / (a * scale)
    sin, tan, sec = math.sin(lat), math.tan(lat), 1 / math.cos(lat)
    nu = a * scale / math.sqrt(1 - e2 * sin * sin)
    rho = a * scale * (1 - e2) / (1 - e2 * sin * sin) ** 1.5
    eta2 = nu / rho - 1
    d = east - grid['e0']
    lat_out = (lat - tan / (2 * rho * nu) * d ** 2
               + tan / (24 * rho * nu ** 3) * (5 + 3 * tan ** 2 + eta2 - 9 * tan ** 2 * eta2) * d ** 4
               - tan / (720 * rho * nu ** 5) * (61 + 90 * tan ** 2 + 45 * tan ** 4) * d ** 6)
    lon_out = (lon0 + sec / nu * d
               - sec / (6 * nu ** 3) * (nu / rho + 2 * tan ** 2) * d ** 3
               + sec / (120 * nu ** 5) * (5 + 28 * tan ** 2 + 24 * tan ** 4) * d ** 5
               - sec / (5040 * nu ** 7) * (61 + 662 * tan ** 2 + 1320 * tan ** 4 + 720 * tan ** 6) * d ** 7)

    # Move from the local datum to WGS84.
    nu = a / math.sqrt(1 - e2 * math.sin(lat_out) ** 2)
    x = nu * math.cos(lat_out) * math.cos(lon_out)
    y = nu * math.cos(lat_out) * math.sin(lon_out)
    z = nu * (1 - e2) * math.sin(lat_out)
    tx, ty, tz, rx, ry, rz, ppm = grid['shift']
    rx, ry, rz = (math.radians(value / 3600) for value in (rx, ry, rz))
    s = 1 + ppm / 1e6
    x, y, z = tx + s * (x - rz * y + ry * z), ty + s * (rz * x + y - rx * z), tz + s * (-ry * x + rx * y + z)
    a, b = 6378137.0, 6356752.314245
    e2 = 1 - (b * b) / (a * a)
    p = math.hypot(x, y)
    lat = math.atan2(z, p * (1 - e2))
    for _ in range(6):
        lat = math.atan2(z + e2 * a / math.sqrt(1 - e2 * math.sin(lat) ** 2) * math.sin(lat), p)
    return [round(math.degrees(lat), 4), round(math.degrees(math.atan2(y, x)), 4)]


def corners(ref):
    grid, east, north = south_west(ref)
    return [to_wgs84(grid, east + de, north + dn) for de, dn in ((0, 0), (10000, 0), (10000, 10000), (0, 10000))]


def inside(lat, lon, square):
    """True if a point is in the square (its corners run anticlockwise)."""
    return all((b[1] - a[1]) * (lat - a[0]) - (b[0] - a[0]) * (lon - a[1]) >= -2e-5
               for a, b in zip(square, square[1:] + square[:1]))


def agrees(lat, lon, square):
    """Positions in the records are often rounded to two decimal places, so allow for that."""
    return any(inside(lat + up, lon + along, square)
               for up in (-0.006, 0, 0.006) for along in (-0.006, 0, 0.006))


def search(latin):
    query = [('q', f'taxon_name:"{latin}"'), ('fq', 'occurrence_status:present'), ('fq', f'year:[{FIRST} TO {LAST}]'),
             ('fq', ACCEPTED), ('fq', '-stateProvince:"Isle of Man"'), ('pageSize', '300'), ('flimit', '10000')]
    query += [('facets', name) for name in
              ('grid_ref_10000', 'license', 'stateProvince', 'data_resource_uid', 'data_provider_uid')]
    with urllib.request.urlopen(f'{SEARCH}?{urllib.parse.urlencode(query)}', timeout=180) as response:
        return json.load(response)


def main():
    species, squares, checked = {}, {}, 0
    for number, (key, (name, latin)) in enumerate(SPECIES.items()):
        if number:
            time.sleep(30)
        print(f'Asking for {name.lower()} records')
        reply = search(latin)
        RAW.mkdir(parents=True, exist_ok=True)
        (RAW / f'nbn-{key}.json').write_text(json.dumps(reply), 'utf-8')
        facets = {facet['fieldName']: [item for item in facet['fieldResult'] if item['count']]
                  for facet in reply['facetResults']}
        other = {item['label'] for item in facets['license']} - LICENCES
        if other:
            raise SystemExit(f'{name}: new licence {other}. Check it allows this use before going on.')
        # Some records have no grid reference ("Not supplied"), so cannot be drawn.
        counts = {item['label']: item['count'] for item in facets['grid_ref_10000']
                  if re.fullmatch(r'[A-HJ-Z]{1,2}\d\d', item['label'])}
        for ref in counts:
            squares.setdefault(ref, corners(ref))
        # Each sample record's own position must fall inside the square worked out for it.
        for record in reply['occurrences']:
            ref = record.get('gridReference') or ''
            letters = ref.rstrip('0123456789')
            digits = ref[len(letters):]
            if not letters or len(digits) < 2 or len(digits) % 2 or 'decimalLatitude' not in record:
                continue
            square = letters + digits[0] + digits[len(digits) // 2]
            if not agrees(record['decimalLatitude'], record['decimalLongitude'], corners(square)):
                raise SystemExit(f'{name}: {ref} is not inside square {square}. The conversion is wrong.')
            checked += 1
        species[key] = {
            'name': name, 'latin': latin, 'total': reply['totalRecords'], 'counts': counts,
            'nations': {item['label']: item['count'] for item in facets['stateProvince']},
            'datasets': sorted(item['label'] for item in facets['data_resource_uid']),
            'providers': sorted(item['label'] for item in facets['data_provider_uid']),
        }
        species[key]['unplaced'] = reply['totalRecords'] - sum(counts.values())
        print(f'  {reply["totalRecords"]:,} records in {len(counts):,} squares, {species[key]["unplaced"]:,} with no square')
    write('sightings.json', {'retrieved': date.today().isoformat(), 'first': FIRST, 'last': LAST,
                             'squares': squares, 'species': species})
    print(f'{checked} record positions checked against their squares')


if __name__ == '__main__':
    main()
