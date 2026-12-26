"""Makes data/processed/areas.json, the simplified council borders used for shading.

Run from any folder:  python3 scripts/build_areas.py
"""
from common import council_areas, write


def simplify_ring(ring):
    """Rounds to about 100 m and drops repeated points."""
    points = []
    for lon, lat in ring:
        point = [round(lon, 3), round(lat, 3)]
        if not points or point != points[-1]:
            points.append(point)
    return points if len(points) >= 4 else None


def simplify_shape(geometry):
    polygons = geometry['coordinates']
    if geometry['type'] == 'Polygon':
        polygons = [polygons]
    kept = []
    for polygon in polygons:
        rings = [simplify_ring(ring) for ring in polygon]
        if rings[0]:
            kept.append([ring for ring in rings if ring])
    return {'type': 'MultiPolygon', 'coordinates': kept}


def main():
    shapes = {code: simplify_shape(area['geometry']) for code, area in council_areas().items()}
    empty = [code for code, shape in shapes.items() if not shape['coordinates']]
    if empty:
        raise SystemExit(f'These areas lost their shape when simplified: {empty}')
    write('areas.json', {'type': 'FeatureCollection', 'features': [
        {'type': 'Feature', 'properties': {'code': code}, 'geometry': shape} for code, shape in sorted(shapes.items())
    ]})


if __name__ == '__main__':
    main()
