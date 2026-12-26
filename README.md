# UK Environment Map

A map of environmental projects around the UK: what was done, what it cost,
whether it worked, and where the information came from.

Every entry was checked against its source on 26 December 2026. New entries show
"Not yet checked" until someone does the same for them.

## See it on your computer

1. Open the Terminal app.
2. Go to this folder:

   ```bash
   cd ~/environmental-web
   ```

3. Start the site:

   ```bash
   python3 -m http.server 8000 --bind 127.0.0.1
   ```

4. Open <http://localhost:8000> in your browser.
5. To stop it, go back to Terminal and press Control + C.

You need an internet connection for the map. Double-clicking `index.html` won't
work, because browsers don't let a page opened that way load the data files.

## Add an entry

Map entries are in `data/places.csv`. UK-wide figures are in `data/national.csv`.
Add one row per entry, then refresh the page.

| Column | What to put |
| --- | --- |
| layer | `Projects`, `Wildlife`, `Weather` or `Litter` |
| name | Name of the project |
| place | Town or area |
| lat, lon | Approximate position, such as `54.25` and `-0.78` |
| cost | The cost as the source gives it. Leave blank if you can't find it |
| cost_type | `Total`, `Grant`, `One funder's share` or `Not stated`. Leave blank if there is no cost |
| result | What happened, as the source gives it |
| caveat | Anything readers should be careful about |
| source | Full web address. Separate more than one with ` \| ` |
| verified | `no`, until you have opened the source and checked every claim in the row |
| date_checked | The day you last checked the row, written like 2026-12-26 |

`national.csv` has the same columns without place, lat, lon, cost and cost_type.

- Never guess a figure. A blank shows as "Not found".
- If you edit the file as text, put double quotes around anything containing a
  comma: `"£247,000 in total"`.
- If you use Excel, save as **CSV UTF-8**, or symbols such as £ and ° may break.
- If a row has a problem, the page leaves it out and shows a warning saying which
  row and why.

## Refresh the official statistics

In Terminal, go to this folder first: `cd ~/environmental-web`. After any refresh,
update the dates in `sources.html` and check the map.

**Emissions per person** (new figures once a year, usually in June)

1. Find the newest release on the
   [GOV.UK emissions page](https://www.gov.uk/government/collections/uk-local-authority-and-regional-greenhouse-gas-emissions-statistics).
2. Open `scripts/build_emissions.py`. Change `RELEASE` to the last part of the
   new release's web address.
3. Run:

   ```bash
   python3 scripts/build_emissions.py
   ```

**Fly-tipping** (new figures once a year, usually in February or March)

The script finds the newest file by itself:

```bash
python3 scripts/build_flytipping.py
```

**Flood warnings** need no refreshing: the site reads them live. If the
Environment Agency changes its flood areas, run:

```bash
python3 scripts/build_floodareas.py
```

**Temperature and rainfall** must be downloaded by hand, because the Met Office
terms do not allow scripts to copy from their website.

1. Open the [UK and regional series page](https://www.metoffice.gov.uk/research/climate/maps-and-data/uk-and-regional-series).
2. Choose "Year ordered statistics", then each region below with "Mean temp".
   Save each file, without renaming it, into `data/raw/metoffice/temperature/`.
3. Do the same with "Rainfall" into `data/raw/metoffice/rainfall/`.
4. Run `python3 scripts/build_climate.py`.

- `UK.txt`
- `Scotland_N.txt`
- `Scotland_E.txt`
- `Scotland_W.txt`
- `Northern_Ireland.txt`
- `England_E_and_NE.txt`
- `England_NW_and_N_Wales.txt`
- `Midlands.txt`
- `East_Anglia.txt`
- `England_SW_and_S_Wales.txt`
- `England_SE_and_Central_S.txt`

Then change the dates in `sources.html`.

**Lottery grants** are updated by the Fund every three months:

```bash
python3 scripts/build_grants.py
```

It prints how many grants matched. Then change the dates and numbers in
`sources.html`, and the dates in the `grants` entry in `js/shading.js`.

**Wildlife sightings** (takes about two minutes):

```bash
python3 scripts/build_sightings.py
```

Then change the date in `sources.html`. Many of these records are licensed for
non-commercial use only. If the site ever makes money, remove them first.

**If a script says the areas do not match**, councils have changed:

1. Find the newest "Local Authority Districts" set ending in `BUC` on the
   [ONS Open Geography Portal](https://geoportal.statistics.gov.uk/).
2. Change `BOUNDARIES` and `BOUNDARIES_NAME` in `scripts/common.py`, and the border
   year in `js/shading.js` and `sources.html`.
3. Run this, then run the other two again:

   ```bash
   python3 scripts/build_areas.py
   ```

The original downloads (about 88 MB) stay in `data/raw/`. The website uses only the
small files in `data/processed/`.

## Put it online

The site is on GitHub Pages at <https://bullet-thief.github.io/uk-environment-map/>.
The files are in the public repository
<https://github.com/bullet-thief/uk-environment-map>, so anyone can read them,
including these notes.

To update the site, run these in this folder:

```
git add -A
git commit -m "Say what changed"
git push
```

The new version appears within about 10 minutes. `.gitignore` keeps `data/raw`,
`data/drafts` and `.claude` off GitHub. To take the site offline, open the
repository's **Settings**, then **Pages**, and unpublish it.

Limits checked on 26 December 2026: the site can be up to 1 GB, with about 100 GB
of visitor traffic a month. GitHub Pages is not for online shops or other sites
mainly about selling things.

## Sustainable buildings and approving new entries

New entries wait in `data/drafts/buildings.csv`. To see them on your own
computer, open <http://localhost:8000/?preview=drafts>. To approve one, move its
row into `data/buildings.csv`. `verified` means the source was opened and
supports the row. Update `date_checked` whenever you check it again.

When you publish the site, **leave out `data/drafts` and `data/raw`**.

## Corrections link

"Report a correction" opens a new issue in the GitHub repository. The address is
`ISSUES_URL` in `js/app.js`.

## Land and investment news

Stories live in `data/land_news.csv`; unapproved ones are in
`data/drafts/land_news.csv`. Preview them at
`http://localhost:8000/?preview=drafts`, then approve one by moving its row to
`data/land_news.csv`.

- `date` is written like 2026-12-26.
- `category` is exactly one of: Protection or restoration, Development or
  extraction, Disputed, Purpose not stated.
- Negative or disputed stories need a primary source or two independent reliable
  sources, and any response from the organisation concerned.
- Do not name private individuals or give home addresses.
- Write your own short summary. Do not copy article text or images.

## Renewable energy projects

The database is updated every quarter. To refresh it:

```
python3 scripts/build_repd.py --fresh
```

Then change the dates in `sources.html`. The script never copies addresses or
postcodes and withholds names that look like a home. Look over the site names
after each refresh, as new ones may need withholding.
