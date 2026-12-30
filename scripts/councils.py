"""Works out which council area things are in, using detailed ONS borders.

Shared by the build scripts. The borders on the map (areas.json) are much rougher.
"""
import json
import math
from collections import defaultdict

from common import BOUNDARIES, ONS, RAW, council_areas, download

DETAILED = BOUNDARIES.replace('_BUC', '_BGC')  # within about 20 m
PAGE = 100
BAND = 0.01  # degrees of latitude


def borders():
    """{code: [ring, ...]} where a ring is [(lon, lat), ...]. Holes are rings too."""
    found, start = {}, 0
    codes = set(council_areas())
    while start < len(codes):
        path = download(
            f'{ONS}/{DETAILED}/FeatureServer/0/query?where=1%3D1&outFields=*&outSR=4326&geometryPrecision=5'
            f'&f=geojson&orderByFields=FID&resultOffset={start}&resultRecordCount={PAGE}', f'{DETAILED}-{start}.geojson')
        for item in json.loads(path.read_text('utf-8'))['features']:
            code = next(value for key, value in item['properties'].items() if key.startswith('LAD') and key.endswith('CD'))
            shape = item['geometry']
            polygons = [shape['coordinates']] if shape['type'] == 'Polygon' else shape['coordinates']
            found[code] = [[tuple(point[:2]) for point in ring] for polygon in polygons for ring in polygon]
        start += PAGE
    if set(found) != codes:
        raise SystemExit(f'The detailed borders cover different councils. Delete data/raw/{DETAILED}-* and try again.')
    return found


class Councils:
    def __init__(self):
        self.rings = borders()
        # Each band of latitude holds, for each council, the border lines that cross it.
        bands = defaultdict(lambda: defaultdict(list))
        for code, rings in self.rings.items():
            for ring in rings:
                for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
                    if y1 == y2:
                        continue
                    for band in range(math.floor(min(y1, y2) / BAND), math.floor(max(y1, y2) / BAND) + 1):
                        bands[band][code].append((x1, y1, x2, y2))
        self.bands = {
            band: [(code, min(min(l[0], l[2]) for l in lines), max(max(l[0], l[2]) for l in lines), lines)
                   for code, lines in councils.items()] for band, councils in bands.items()}

    def at(self, lat, lon):
        """The code of the council containing a point, or None."""
        for code, west, east, lines in self.bands.get(math.floor(lat / BAND), ()):
            if not west <= lon <= east:
                continue
            inside = False
            for x1, y1, x2, y2 in lines:
                if (y1 > lat) != (y2 > lat) and lon < x1 + (lat - y1) / (y2 - y1) * (x2 - x1):
                    inside = not inside
            if inside:
                return code
        return None

    def near(self, lat, lon, metres=300):
        """As `at`, but also accepts a point just outside, such as one on a quay."""
        found = self.at(lat, lon)
        for step in range(8):
            if found:
                break
            angle = step * math.pi / 4
            found = self.at(lat + metres / 111_320 * math.sin(angle),
                            lon + metres / 111_320 / math.cos(math.radians(lat)) * math.cos(angle))
        return found

    def miles(self, code, lat, lon):
        """Roughly how far a point is from a council's border. 0 if it is inside."""
        if self.at(lat, lon) == code:
            return 0
        across = math.cos(math.radians(lat))
        nearest = min((y - lat) ** 2 + ((x - lon) * across) ** 2 for ring in self.rings[code] for x, y in ring)
        return math.sqrt(nearest) * 111.32 / 1.609344
