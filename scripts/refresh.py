"""Refreshes every dataset whose source allows automatic downloads.

Run from any folder:  python3 scripts/refresh.py           (all of them)
                      python3 scripts/refresh.py grants    (only some)

Everything is downloaded and built in a temporary folder. A new file replaces the one in
data/processed/ only if its script finished and it passes the checks below. If not, the
old file stays and the report says why. It ends with an error if anything was held back.

Never add these:
- Met Office temperature and rainfall: their terms forbid automated copying.
- Fly-tipping: the data.gov.uk service it needs asks automated tools to stay away.
- registry.nbnatlas.org: its robots.txt forbids it.
"""
import json
import os
import shutil
import statistics
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
PROCESSED = SCRIPTS.parent / 'data' / 'processed'

# name -> (scripts to run in order, files they make)
SETS = {
    # The home page headline repeats the emissions figure, so the two change together or not at all.
    'emissions': ([['build_emissions.py'], ['build_headlines.py']], ['emissions.json', 'headlines.json']),
    'renewables': ([['build_renewables.py', '--fresh']], ['renewables.json']),
    'energy': ([['build_repd.py', '--fresh']], ['repd.json']),
    'grants': ([['build_grants.py']], ['grants.json']),
    'sewage': ([['build_sewage.py']], ['sewage.json', 'sewage-sites.json']),
    # Many of these records are for non-commercial use only. Take this out if the site ever makes money.
    'sightings': ([['build_sightings.py']], ['sightings.json']),
    'species': ([['build_species_trends.py']], ['species-trends.json']),
}
LAST = [['build_search.py'], ['build_updates.py'], ['build_entries.py'], ['build_area_pages.py']]

def shrunk(what, old, new, least=0.9, most=1.5):
    """A problem if a count moved further than one update should move it."""
    return [] if least * old <= new <= most * old else [f'{what} went from {old:,} to {new:,}']


def moved(what, old, new, limit):
    """A problem if figures for the same years were revised by more than `limit`."""
    changes = [abs(b - a) / abs(a) for a, b in zip(old, new) if a and b is not None]
    return [f'{what}: past figures changed by up to {max(changes):.0%}'] if changes and max(changes) > limit else []


def filled(file):
    """How many values each field has that are not blank: {field: count}."""
    counts = Counter()

    def walk(node, field):
        if isinstance(node, dict):
            for key, value in node.items():
                walk(value, key if key.islower() else field)  # not council codes or grid squares
        elif isinstance(node, list):
            row = field in ('projects', 'sites')  # tables, where each column is a field
            for item in node:
                if row and isinstance(item, list):
                    for column, value in enumerate(item):
                        walk(value, f'{field} column {column + 1}')
                else:
                    walk(item, field)
        elif node not in (None, ''):
            counts[field] += 1
    walk(file, 'rows')
    return counts


def blanked(old, new):
    """Problems where values we have now would become blank."""
    before, after = filled(old), filled(new)
    return [f'"{field}" had {count:,} values and now has {after[field]:,}' for field, count in before.items() if after[field] < 0.9 * count]


def by_year(old, new):
    """Checks a file with years, a national average and a list of values for each council."""
    if set(old['areas']) != set(new['areas']):
        return ['the list of councils changed']
    if new['years'][:len(old['years'])] != old['years']:
        return [f'the years changed from {old["years"][0]}-{old["years"][-1]} to {new["years"][0]}-{new["years"][-1]}']
    found = moved('the national average', old['average'], new['average'], 0.1)
    if None in new['average']:
        found.append('a national average is missing')
    count = lambda file: sum(area['values'][-1] is not None for area in file['areas'].values())
    found += shrunk('councils with a figure for the latest year', count(old), count(new), 0.95)
    at = len(old['years']) - 1
    pairs = [(area['values'][at], new['areas'][code]['values'][at]) for code, area in old['areas'].items()]
    changes = [abs(b - a) / a for a, b in pairs if a and b is not None]
    if changes and statistics.median(changes) > 0.1:
        found.append(f'a typical council figure for {old["years"][-1]} changed by {statistics.median(changes):.0%}')
    return found


def problems(name, old, new):
    """Everything that makes a new file look wrong next to the one it would replace."""
    found = []
    if isinstance(old, dict):
        gone = set(old) - set(new)
        if gone:
            return [f'missing: {", ".join(sorted(gone))}']
        if old.get('published') and (new['published'] or '') < old['published']:
            found.append(f'it is older ({new["published"] or "no date"}) than ours ({old["published"]})')
    found += blanked(old, new)
    if name in ('emissions.json', 'sewage.json'):
        found += by_year(old, new)
    elif name == 'headlines.json':
        if [row['id'] for row in old] != [row['id'] for row in new]:
            found.append('the headlines are not the same four')
    elif name == 'renewables.json':
        if new['first'] != old['first'] or len(new['total']) < len(old['total']):
            found.append('some years have gone')
        found += moved('the UK total', old['total'], new['total'], 0.1)
    elif name == 'repd.json':
        found += shrunk('projects', len(old['projects']), len(new['projects']))
        placed = lambda file: sum(row[file['columns'].index('council')] is not None for row in file['projects'])
        found += shrunk('projects matched to a council', placed(old), placed(new))
        if new['columns'] != old['columns'] or new['statuses'] != old['statuses']:
            found.append('the columns changed')
    elif name == 'grants.json':
        if set(old['areas']) != set(new['areas']):
            found.append('the list of councils changed')
        total = lambda file: sum(len(area['grants']) for area in file['areas'].values())
        found += shrunk('grants', total(old), total(new), 0.95)
    elif name == 'sewage-sites.json':
        found += shrunk('overflows', len(old['sites']), len(new['sites']))
        if new['columns'] != old['columns']:
            found.append('the columns changed')
        # A blank must stay blank. Far more of them would mean the column was misread.
        blank = lambda file: sum(row[file['columns'].index('spills')] is None for row in file['sites'])
        if blank(new) > max(3 * blank(old), 0.05 * len(new['sites'])):
            found.append(f'overflows with no spill figure went from {blank(old):,} to {blank(new):,}')
    elif name == 'sightings.json':
        if set(old['species']) != set(new['species']):
            found.append('the species changed')
        else:
            for key, species in old['species'].items():
                found += shrunk(f'{species["name"]} sightings', species['total'], new['species'][key]['total'], 0.8)
    elif name == 'species-trends.json':
        lines = lambda file: {(group['key'], line['name']): line for group in file['groups'] for line in group['series']}
        before, after = lines(old), lines(new)
        if set(before) != set(after):
            found.append('the list of trends changed')
        elif any(len(after[key]['values']) < len(line['values']) for key, line in before.items()):
            found.append('some years have gone')
        else:  # these are revised every year, so allow a lot
            changes = [abs(b - a) / a for key, line in before.items() for a, b in zip(line['values'], after[key]['values']) if a and b is not None]
            if changes and statistics.quantiles(changes, n=10)[-1] > 0.25:
                found.append('past figures changed a lot')
    return found


def without_fetch_date(file):
    return {key: value for key, value in file.items() if key != 'retrieved'} if isinstance(file, dict) else file


def run(command, env):
    done = subprocess.run([sys.executable, str(SCRIPTS / command[0]), *command[1:]], env=env, capture_output=True, text=True, timeout=1800)
    if done.returncode:
        words = (done.stderr.strip() or done.stdout.strip() or 'no message').splitlines()
        return f'{command[0]} stopped: {" ".join(words[-3:])[:400]}'
    return ''


def refresh(name, work, live=PROCESSED, runner=run):
    """Builds one set and replaces its files if they are good. Returns (outcome, reasons)."""
    commands, files = SETS[name]
    out = work / name
    shutil.copytree(live, out)  # scripts read each other's files, so start from the good ones
    env = {**os.environ, 'RAW_DIR': str(work / 'raw'), 'OUT_DIR': str(out)}
    for command in commands:
        try:
            reason = runner(command, env)
        except subprocess.TimeoutExpired:
            reason = f'{command[0]} took too long'
        if reason:
            return 'held', [reason]
    reasons, changed = [], False
    for file in files:
        old = json.loads((live / file).read_text('utf-8'))
        try:
            new = json.loads((out / file).read_text('utf-8'))
            reasons += [f'{file}: {reason}' for reason in problems(file, old, new)]
        except (ValueError, OSError, KeyError, TypeError, IndexError, AttributeError) as error:
            reasons.append(f'{file}: could not be read ({type(error).__name__}: {error})')
            continue
        changed = changed or without_fetch_date(new) != without_fetch_date(old)
    if reasons:
        return 'held', reasons
    if not changed:
        return 'same', []
    for file in files:
        part = live / f'{file}.part'
        shutil.copyfile(out / file, part)
        part.replace(live / file)
    return 'updated', []


def main():
    wanted = sys.argv[1:] or list(SETS)
    if set(wanted) - set(SETS):
        raise SystemExit(f'Choose from: {", ".join(SETS)}')
    results = {}
    with tempfile.TemporaryDirectory() as folder:
        for name in wanted:
            print(f'{name}...', flush=True)
            results[name] = refresh(name, Path(folder))
    later = [reason for command in LAST if (reason := run(command, dict(os.environ)))]

    said = {'updated': 'Updated', 'same': 'No change', 'held': 'KEPT THE OLD VERSION'}
    report = ['## Data refresh', ''] + [
        f'- **{name}**: {said[outcome]}' + ''.join(f'\n  - {reason}' for reason in reasons) for name, (outcome, reasons) in results.items()]
    report += [f'- **pages**: {reason}' for reason in later]
    report += ['', 'Before publishing, check the words around any new figure: `sources.html`, `data/headlines.csv`,',
               'and the notes about dry weather in 2025. Look over any new energy site names, in case one is a home. Temperature, rainfall and fly-tipping are refreshed by hand.']
    print('\n'.join(report))
    if os.environ.get('REPORT'):
        Path(os.environ['REPORT']).write_text('\n'.join(report) + '\n', 'utf-8')
    if later or any(outcome == 'held' for outcome, _ in results.values()):
        raise SystemExit(1)


if __name__ == '__main__':
    main()
