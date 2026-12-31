"""Shared by the build scripts: downloads, council areas and writing files."""
import json
import os
import urllib.request
from pathlib import Path

# If councils change, pick a newer set ending in BUC from the ONS Open Geography
# Portal and change both lines.
BOUNDARIES = 'Local_Authority_Districts_May_2026_Boundaries_UK_BUC'
BOUNDARIES_NAME = 'Local Authority Districts (May 2026), ultra generalised'
ONS = 'https://services1.arcgis.com/ESMARspQHYMw9BZ9/arcgis/rest/services'

DATA = Path(__file__).resolve().parent.parent / 'data'
# refresh.py sets these, so new files can be checked before they replace good ones.
RAW = Path(os.environ.get('RAW_DIR') or DATA / 'raw')
PROCESSED = Path(os.environ.get('OUT_DIR') or DATA / 'processed')

NATIONS = {'E': 'England', 'N': 'Northern Ireland', 'S': 'Scotland', 'W': 'Wales'}


def download(url, name, fresh=False):
    """Saves a file in data/raw/. Reuses the saved copy unless `fresh` is set."""
    path = RAW / name
    if fresh or not path.exists():
        print(f'Downloading {name}')
        RAW.mkdir(parents=True, exist_ok=True)
        part = path.with_name(path.name + '.part')
        with urllib.request.urlopen(url, timeout=120) as response, open(part, 'wb') as out:
            while chunk := response.read(1 << 20):
                out.write(chunk)
        part.replace(path)  # only a finished download gets the real name
    return path


def govuk_page(path, name, fresh=False):
    """The details of a GOV.UK page, from its public content API."""
    return json.loads(download(f'https://www.gov.uk/api/content/{path}', name, fresh).read_text('utf-8'))


def council_areas():
    """Every UK council area: {code: {'name', 'nation', 'geometry'}}."""
    path = download(
        f'{ONS}/{BOUNDARIES}/FeatureServer/0/query?where=1%3D1&outFields=*&outSR=4326'
        '&geometryPrecision=4&f=geojson', f'{BOUNDARIES}.geojson')
    features = json.loads(path.read_text('utf-8'))['features']
    prefix = next(key[:-2] for key in features[0]['properties'] if key.startswith('LAD') and key.endswith('CD'))
    return {
        item['properties'][f'{prefix}CD']: {
            'name': item['properties'][f'{prefix}NM'],
            'nation': NATIONS[item['properties'][f'{prefix}CD'][0]],
            'geometry': item['geometry']
        } for item in features
    }


def write(name, content):
    PROCESSED.mkdir(parents=True, exist_ok=True)
    path = PROCESSED / name
    part = path.with_name(path.name + '.part')
    part.write_text(json.dumps(content, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    part.replace(path)  # never leaves half a file
    print(f'Wrote {name} ({path.stat().st_size // 1000} KB)')
