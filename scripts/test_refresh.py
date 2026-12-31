"""Proves that a bad download never replaces good data.

Run from any folder:  python3 scripts/test_refresh.py

It uses copies of the real files in a temporary folder and never touches the site or the web.
"""
import copy
import json
import shutil
import tempfile
import unittest
from pathlib import Path

import build_updates
import refresh

GOOD = {file: json.loads((refresh.PROCESSED / file).read_text('utf-8')) for _, files in refresh.SETS.values() for file in files}


def spoil(file, change):
    data = copy.deepcopy(GOOD[file])
    change(data)
    return data


def blank_latest(data):
    for area in data['areas'].values():
        area['values'][-1] = None


def zero_latest(data):
    data['average'][-1] = 0
    for area in data['areas'].values():
        area['values'][-1] = 0


def scaled(data):
    data['total'] = [value * 1000 for value in data['total']]


def blank_total(data):
    data['total'] = [None] * len(data['total'])


def blank_series(data):
    for group in data['groups']:
        for line in group['series']:
            line['values'] = [None] * len(line['values'])


def wrong_series(data):
    for line in data['groups'][0]['series']:
        line['values'] = [value * 3 for value in line['values']]


def blank_past(data):
    for area in data['areas'].values():
        area['values'][:-1] = [None] * (len(area['values']) - 1)


def blank_amounts(data):
    for area in data['areas'].values():
        for grant in area['grants']:
            grant['amount'] = None


# Each is a way a download could go wrong without the script noticing.
BAD = [
    ('emissions.json', blank_latest), ('emissions.json', zero_latest),
    ('emissions.json', lambda d: d['areas'].popitem()), ('emissions.json', lambda d: d.update(published='2020-01-01')),
    ('emissions.json', lambda d: d['years'].pop()), ('emissions.json', lambda d: d.pop('average')),
    ('sewage.json', blank_latest), ('sewage.json', lambda d: d.update(published=None)),
    ('sewage-sites.json', lambda d: d.update(sites=[])), ('sewage-sites.json', lambda d: d.update(sites=d['sites'][:1000])),
    ('sewage-sites.json', lambda d: [row.__setitem__(4, None) for row in d['sites']]),
    ('renewables.json', scaled), ('renewables.json', lambda d: d['total'].pop()),
    ('repd.json', lambda d: d.update(projects=d['projects'][:500])),
    ('repd.json', lambda d: [row.__setitem__(d['columns'].index('council'), None) for row in d['projects']]),
    ('grants.json', lambda d: [area.update(grants=[]) for area in d['areas'].values()]),
    ('sightings.json', lambda d: d['species']['otter'].update(total=3)), ('sightings.json', lambda d: d['species'].pop('otter')),
    ('species-trends.json', lambda d: d['groups'].pop()), ('species-trends.json', lambda d: d['groups'][0]['series'][0]['values'].pop()),
    ('headlines.json', lambda d: d.pop()),
    ('renewables.json', blank_total), ('species-trends.json', blank_series), ('species-trends.json', wrong_series),
    ('emissions.json', blank_past), ('sewage.json', blank_past),
    ('grants.json', blank_amounts), ('repd.json', lambda d: [row.__setitem__(d['columns'].index('mw'), None) for row in d['projects']]),
    ('sewage-sites.json', lambda d: [row.__setitem__(d['columns'].index('lat'), None) for row in d['sites']]),
    ('renewables.json', lambda d: d['sources'].update(Wind=[None] * len(d['total']))),
]
SET_OF = {file: name for name, (_, files) in refresh.SETS.items() for file in files}


class Refresh(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.live, self.work = Path(folder.name) / 'live', Path(folder.name) / 'work'
        self.live.mkdir()
        self.work.mkdir()
        for file in GOOD:
            shutil.copyfile(refresh.PROCESSED / file, self.live / file)

    def go(self, name, write=None, says=''):
        """Runs one set with a pretend script that writes `write` as {file: text}."""
        def runner(command, env):
            for file, text in (write or {}).items():
                (Path(env['OUT_DIR']) / file).write_text(text, 'utf-8')
            return says
        return refresh.refresh(name, self.work, self.live, runner)

    def unchanged(self):
        return all((self.live / file).read_bytes() == (refresh.PROCESSED / file).read_bytes() for file in GOOD)

    def test_bad_files_are_held(self):
        for number, (file, change) in enumerate(BAD):
            with self.subTest(file=file, number=number):
                shutil.rmtree(self.work)
                self.work.mkdir()
                outcome, reasons = self.go(SET_OF[file], {file: json.dumps(spoil(file, change))})
                self.assertEqual(outcome, 'held')
                self.assertTrue(reasons)
                self.assertTrue(self.unchanged())

    def test_broken_or_empty_file_is_held(self):
        for text in ('', '{"areas": {', '<html>Error</html>', '[]', 'null'):
            shutil.rmtree(self.work)
            self.work.mkdir()
            self.assertEqual(self.go('grants', {'grants.json': text})[0], 'held', text)
            self.assertTrue(self.unchanged())

    def test_failed_script_is_held(self):
        outcome, reasons = self.go('sewage', {'sewage.json': '{}'}, says='build_sewage.py stopped: no internet')
        self.assertEqual((outcome, self.unchanged()), ('held', True))
        self.assertIn('no internet', reasons[0])

    def test_one_bad_file_holds_its_whole_set(self):
        good = spoil('sewage.json', lambda d: d.update(published='2027-01-01'))
        bad = spoil('sewage-sites.json', lambda d: d.update(sites=[]))
        self.assertEqual(self.go('sewage', {'sewage.json': json.dumps(good), 'sewage-sites.json': json.dumps(bad)})[0], 'held')
        self.assertTrue(self.unchanged())

    def test_same_data_is_left_alone(self):
        new = spoil('renewables.json', lambda d: d.update(retrieved='2030-01-01'))
        self.assertEqual(self.go('renewables', {'renewables.json': json.dumps(new)}), ('same', []))
        self.assertTrue(self.unchanged())

    def test_a_good_new_year_goes_in(self):
        def next_year(data):
            data['years'].append('2025')
            data['average'].append(5.0)
            data['published'] = '2027-06-29'
            for area in data['areas'].values():
                area['values'].append(area['values'][-1])
        new = spoil('emissions.json', next_year)
        self.assertEqual(self.go('emissions', {'emissions.json': json.dumps(new)}), ('updated', []))
        self.assertEqual(json.loads((self.live / 'emissions.json').read_text('utf-8')), new)
        self.assertFalse(list(self.live.glob('*.part')))

    def test_a_missed_release_stays_flagged(self):
        old = {'updated': '25 June 2026', 'next': '29 June 2027', 'due': '2027-06-29'}
        kept = lambda updated, following, today: build_updates.still_due(old, updated, following, today)
        nothing = ('no date announced', '')
        # The day passed, we still hold the old figures, and the calendar has moved on.
        self.assertEqual(kept('25 June 2026', nothing, '2027-07-10'), ('29 June 2027', '2027-06-29'))
        self.assertEqual(kept('25 June 2026', ('27 June 2028', '2028-06-27'), '2027-07-10'), ('29 June 2027', '2027-06-29'))
        # Put back by a few weeks: show the new day.
        self.assertEqual(kept('25 June 2026', ('20 July 2027', '2027-07-20'), '2027-07-10'), ('20 July 2027', '2027-07-20'))
        # The new figures arrived, or the day has not come yet.
        self.assertEqual(kept('29 June 2027', nothing, '2027-07-10'), nothing)
        self.assertEqual(kept('25 June 2026', nothing, '2027-01-01'), nothing)
        self.assertEqual(build_updates.still_due(None, '25 June 2026', nothing, '2027-07-10'), nothing)

    def test_forbidden_sources_stay_out(self):
        used = [command[0] for commands, _ in refresh.SETS.values() for command in commands] + [command[0] for command in refresh.LAST]
        self.assertNotIn('build_climate.py', used)
        self.assertNotIn('build_flytipping.py', used)


if __name__ == '__main__':
    unittest.main()
