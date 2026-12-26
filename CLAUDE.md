# UK Environment Map

An interactive map of the UK showing what is being done about the environment,
where, what it cost and whether it worked. Someone clicks a place and sees what
was done, the cost, the result, how reliable that is, and the source. It should
help other towns find ideas they could copy.

"UK Environment Map" is a placeholder name.

## Run it

    python3 -m http.server 8000 --bind 127.0.0.1

Run that in this folder, then open http://localhost:8000. Opening `index.html`
directly does not work, because the page loads CSV files.

## Online

Published with the owner's approval on 26 December 2026:
https://bullet-thief.github.io/uk-environment-map/ (repository
`bullet-thief/uk-environment-map`, branch `main`). A push updates the public site,
so ask the owner before pushing.

## Data rules (do not break these)

- Never invent, estimate or fill in a figure. Leave the cell blank; the site shows "Not found".
- Every entry needs a source link and shows its caveat.
- Say whether a cost is a total, a grant or one funder's share (`cost_type`).
- Coordinates are approximate.
- New rows start as `verified` = `no`.
- `verified` is `yes` only when the source has been opened and supports every
  claim in the row. Anything else shows as "Not yet checked".
- If a source disagrees with a figure, tell the owner. Do not change the figure
  without their agreement.

## Layers

| CSV value | Shown as |
| --- | --- |
| Projects | Sustainability projects |
| Wildlife | Wildlife and animal populations |
| Weather | Weather events and climate effects |
| Litter | Litter initiatives |
| Buildings (own CSV) | Sustainable buildings |
| Land (own CSV) | Land and investment news |
| Energy (own file, `data/processed/repd.json`) | Renewable energy projects |

## Files

- `index.html`: page structure
- `css/styles.css`: all styling
- `js/data.js`: loads and checks the CSVs
- `js/app.js`: map, filters, side panel
- `data/places.csv`: entries on the map
- `data/national.csv`: UK-wide figures
- `data/buildings.csv`: approved sustainable buildings. `data/drafts/` holds
  unapproved ones (never publish it); preview at `?preview=drafts` on localhost
- `data/land_news.csv`: approved land and investment news
- `corrections.html`: explains corrections; entries link to `ISSUES_URL` in
  `js/app.js`
- `sources.html`: Data sources page (licences, dates, limits)
- `js/shading.js`: official statistics by council area: shading, legend, finder, chart.
  Add a dataset by adding to `DATASETS`
- `js/floods.js`: live flood warnings, on only while the Weather filter is chosen.
  A failed check must never read as "no floods". `flood-areas.json` places the markers
- `js/climate.js`: Met Office region charts, opened from the Weather layer
- `js/sightings.js`: species squares under the Wildlife filter; `js/credits.js`
  lists the data partners on the sources page
- `js/energy.js`: renewable energy projects (REPD), its own layer
- `scripts/build_*.py`, `common.py`: download to `data/raw/`, write `data/processed/`
- `data/processed/`: `areas.json` (borders) and one file per dataset, loaded only when chosen
- `data/uk-outline.json`: UK coastline and borders, from ONS open data
- `README.md`: plain-English instructions

`places.csv` columns: layer, name, place, lat, lon, cost, cost_type, result,
caveat, source, verified, date_checked. `national.csv` columns: layer, name,
result, caveat, source, verified, date_checked. `buildings.csv` columns: name,
place, lat, lon, type, status, features, certification, cost, cost_type,
design_target, measured_result, developer, caveat, source, date_checked,
verified. `land_news.csv` columns: date, headline, place, lat, lon, buyer,
seller, area_ha, price, purpose, category, summary, concerns, response, caveat,
sources, date_checked, verified. Separate several source links with ` | `.

`cost_type` is Total, Grant, One funder's share, or Not stated. Leave it blank
if the cost is blank.

## Tech

- Plain HTML, CSS and JavaScript. No framework, build step, accounts or database.
- Leaflet with OpenStreetMap tiles. The attribution must stay visible.
- Papa Parse for CSV, because fields contain commas.
- Both libraries load from a CDN with integrity hashes. Update the hash if you change a version.
- Put CSV text on the page with `textContent`, never `innerHTML`.

## Features for version 1

- UK map, one marker per place, coloured by layer, with a legend
- Buttons to filter by layer
- Side panel: name, place, layer, cost, result, caveat, source links
- "UK-wide" panel for national figures
- Search by place or project name
- List view of the same entries, for people who can't use the map
- About section: where the data comes from and its limits
- Works on phones (side panel becomes a bottom sheet) and with a keyboard

## Design

Clean, calm and easy to read. The map is the main thing. Black, grey and orange
only (the owner's choice, replacing the original light design). Each layer has
its own shape plus an orange, grey or black style. Readable contrast, no clutter
or stock imagery.

## Decisions

- Add new entries only with a source that has been read, and the owner's approval.
- If a layer has no map entries, its filter says so and points to the UK-wide figures.
- Reliability is the caveat plus the checked status. No invented score.
- The layer filter buttons are also the legend. Filters and search apply to the
  map and the list together; the layer filter also applies to the UK-wide panel.
- On phones the panel is a bottom sheet over the map. The breakpoint is written in
  both `styles.css` and `app.js` (`sheetQuery`); change them together.
- If the map software fails to load, the list still works.
- Only the UK is visible. A mask with UK-shaped holes covers everything else, and
  panning and zooming stop at the UK. The ONS credit must stay visible too.
- Markers that would overlap are pushed apart on screen until the user zooms in.
- Rows with a problem are left off and listed in a warning on the page.

## Buildings and land news (brief approved 26 December 2026)

Order, stopping after each: buildings, land news, renewable energy layer (REPD).
Buildings: built, and the owner approved all 10 entries on 26 December 2026.
Land news: built, and the owner approved all 10 stories on 26 December 2026.
Renewable energy: built (`scripts/build_repd.py`), and the owner said they were happy
with it on 26 December 2026.

- New entries go in `data/drafts/` until the owner has checked and approved them.
  Then move the row to the public CSV.
- Keep design targets separate from measured results.
- Corrections go through GitHub issues (the owner's choice).
- Show "last checked" (`date_checked`) on every entry.
- State facts from sources; attribute claims and criticism. Never guess a buyer's
  motive, price or impact. Negative or disputed entries need a primary source or
  two independent reliable sources, plus any response. No private individuals'
  names or home addresses. Short original summaries; no copied text or images.
- Land news categories: Protection or restoration; Development or extraction;
  Disputed; Purpose not stated. Shown equally, with filters.
- REPD: operational, under construction and awaiting construction only; no
  addresses or postcodes; locations rounded to about 1 km.

## How to work: stop after each step and wait for the owner

1. [x] Plan and questions
2. [x] Create the files and data
3. [x] Map and side panel
4. [x] Filters, UK-wide panel, search, list view, About
5. [x] Mobile layout (bottom sheet) and accessibility
6. [x] Open each source, check each figure, report mismatches
7. [x] Explain free hosting (steps in README). Never publish without approval.

## Next stage: real datasets, one at a time

For each: check documentation and licence, report contents, gaps and nations
covered, **wait for the owner's OK**, build, test, show, then wait again.

1. [x] Local authority greenhouse gas emissions (built)
2. [x] Fly-tipping in England, in the Litter layer. Label it fly-tipping, not litter
3. [x] Environment Agency flood warnings, in the Weather layer
4. [x] Met Office regional climate series. Not the gridded files
5. [x] National Lottery Heritage Fund grants, in the Projects layer. Show the
   filtering rules and 20 sample matches first
6. [x] NBN Atlas "recorded sightings". Ask whether the site will make money

Rules for this stage:

- Missing means "No data", never zero. A grant is not a total cost or proof of success.
- Raw downloads go in `data/raw/` (not committed). A script in `scripts/` turns them
  into small files in `data/processed/`.
- Show source, licence and date on the map. Load a layer only when it is switched on.
- Keep `data/places.csv` separate and clearly marked as hand-researched.
- If something needs a server, API key or payment, stop and explain the options.
- Keep the "Data sources" page up to date, and add README steps to refresh each dataset.
- Shading must stay black, grey and orange, and only the UK is visible.

On 26 December 2026 the owner said to go on from dataset 1 to dataset 2 with no
questions. For later datasets, check whether they still want to approve each one.

How shading works: one dataset at a time, chosen from "Shade areas". The Litter
filter turns fly-tipping on and the Projects filter turns Lottery grants on, unless
the visitor already chose a dataset. Leaving that filter turns it off again.

Dataset 6 findings, 26 December 2026 (built):

- The owner says the site will not make money, so CC-BY-NC records may be used. If
  that changes, they must be removed.
- Terms: https://nbnatlas.freshdesk.com/support/solutions/articles/201000131927-nbn-atlas-terms-of-use
  Credit NBN Atlas and each data partner's dataset.
- https://records-ws.nbnatlas.org/occurrences/search answers without an account.
  Facet `grid_ref_10000` gives counts per 10 km square (NI uses the Irish grid).
- Licences for the four species are only CC0, CC-BY, CC-BY-NC and OGL.
- Shown: present, 2016 to 2026, accepted by a checker, as squares.
- registry.nbnatlas.org forbids automated access in robots.txt. Do not script it.

Dataset 5 findings, 26 December 2026 (built with the rules the owner saw):

- Three CSVs from https://www.heritagefund.org.uk/about/insight/open-data (OGL v3),
  saved in `data/raw/nlhf_*.csv`. 49,279 grants, 1995 to September 2026.
- Location is only a council area (no coordinates), and can be the applicant's base.
- Draft rules: category "Landscapes, Nature and Parks" with a nature word, or a
  nature programme; from April 2013; GBP 10,000 or more; no emergency, Covid,
  resilience, catalyst or start-up grants. 834 grants match.

Dataset 4 findings, 26 December 2026 (built; the owner downloads the files):

- Met Office terms (https://www.metoffice.gov.uk/policies/tandc) allow reuse under
  OGL v3 but forbid automated copying from the site. Do not script these downloads.
- Required wording: "Contains public sector information licensed under the Open
  Government Licence v3.0". No Met Office logo or implied endorsement.
- Temperature from 1884 and rainfall from 1836, all four nations. No region outlines
  found. The CEDA copy needs a login.

Dataset 3 findings, 26 December 2026:

- England only. Levels 1 to 3 shown; level 4 ("no longer in force") left out.
- Read live in the browser. No key, account or server. Refreshed every 15 minutes.
- The reply's `Last-Modified` header is shown as the feed's update time.
- Outlines are fetched one at a time when a warning is opened.

Dataset 2 findings, 26 December 2026:

- Source: https://www.gov.uk/government/statistics/fly-tipping-statistics-for-england
  (council CSV on data.gov.uk). England only. Next release: February to March 2027.
- Only 2019-20 onwards is comparable. `:` means no data. Fylde has none for 2024-25.
  The Isles of Scilly really did report 0.
- 26 councils do not count all incidents or changed method: dashed on the map. Where a
  council's method changed between years, no percentage change is shown.
- All 1,755 council figures match Defra's separate spreadsheet.

Dataset 1 findings, 26 December 2026:

- Release: https://www.gov.uk/government/statistics/uk-local-authority-and-regional-greenhouse-gas-emissions-statistics-2005-to-2024
- The CSV has 361 authorities in all four nations, every year 2005 to 2024, with
  population. Rows without an authority code are "Unallocated"; leave them off the map.
- Per person = sum of "Territorial emissions (kt CO2e)" / "Mid-year Population (thousands)".
- All 7,220 per-person figures match the published Excel table 1_1.
- The finder and the table in the panel are the way in for people who can't use the map.
- Use ONS May 2026 boundaries. The 2023 and 2024 sets have old codes for Barnsley
  and Sheffield.

## Source check, 26 December 2026

All 15 rows were compared with their sources and are verified. With the owner's
agreement, five rows had links or wording corrected and four weather events were
added. Points to remember:

- The heat network page lists CO2 for Gateshead and Bristol as "tonnes / year"
  without saying whether that is carbon saved or emitted. Both caveats say so.
- The local.gov.uk page for Leeds blocks automated reading, so the council's own
  releases are used instead. A later council release calls it a £62 million network.
- Wild bird figures are updated each year, and the old link stops working.
