/* Loads the CSV files and checks every row.
   Rows with a problem are left out and reported, never silently repaired. */
(function () {
  'use strict';

  const SECTIONS = ['Wildlife', 'Pollution', 'Climate', 'Projects'];
  const KINDS = ['Sustainability project', 'Litter initiative', 'Wildlife project', 'Building', 'Land'];
  const CATEGORIES = ['Protection or restoration', 'Development or extraction', 'Disputed', 'Purpose not stated'];
  const STAGES = ['planned', 'under construction', 'complete'];
  const COST_TYPES = ['Total', 'Grant', "One funder's share", 'Not stated'];

  // A generous box around the UK. It also catches swapped lat and lon.
  const UK = { south: 49, north: 61.5, west: -9, east: 2.5 };

  const PLACE_COLUMNS = ['section', 'kind', 'name', 'place', 'lat', 'lon', 'cost', 'cost_type',
    'result', 'caveat', 'source', 'verified', 'date_checked'];
  const NATIONAL_COLUMNS = ['section', 'name', 'result', 'caveat', 'source', 'verified', 'date_checked'];
  const BUILDING_COLUMNS = ['name', 'place', 'lat', 'lon', 'type', 'status', 'features', 'certification',
    'cost', 'cost_type', 'design_target', 'measured_result', 'developer', 'caveat', 'source',
    'date_checked', 'verified'];

  const LAND_COLUMNS = ['date', 'headline', 'place', 'lat', 'lon', 'buyer', 'seller', 'area_ha', 'price',
    'purpose', 'category', 'summary', 'concerns', 'response', 'caveat', 'sources', 'date_checked', 'verified'];

  function isWebLink(text) {
    try {
      return ['http:', 'https:'].includes(new URL(text).protocol);
    } catch (error) {
      return false;
    }
  }

  // Number('') is 0, so blanks have to be caught first.
  function toCoordinate(text, min, max) {
    if (text === '') return null;
    const value = Number(text);
    return Number.isFinite(value) && value >= min && value <= max ? value : null;
  }

  function checkRow(row, isPlace) {
    const problems = [];
    const sources = (row.source || '').split(/\s+\|\s+/).filter(Boolean);

    if (!SECTIONS.includes(row.section)) problems.push(`unknown section "${row.section}"`);
    if (isPlace && !KINDS.includes(row.kind)) problems.push(`unknown kind "${row.kind}"`);
    if (!row.name) problems.push('no name');
    if (!sources.length) problems.push('no source link');
    else if (!sources.every(isWebLink)) problems.push('source is not a web address');

    const entry = { ...row, sources, verified: row.verified.toLowerCase() === 'yes' };

    if (isPlace) {
      entry.lat = toCoordinate(row.lat, UK.south, UK.north);
      entry.lon = toCoordinate(row.lon, UK.west, UK.east);
      if (!row.place) problems.push('no place');
      if (entry.lat === null || entry.lon === null) {
        problems.push('lat or lon is missing or outside the UK');
      }
      if (row.cost_type && !COST_TYPES.includes(row.cost_type)) {
        problems.push(`unknown cost_type "${row.cost_type}"`);
      }
      if (row.cost && !row.cost_type) entry.cost_type = 'Not stated';
    }
    if (entry.kind === 'Building' && !STAGES.includes(row.status)) {
      problems.push(`status must be ${STAGES.join(', ')}`);
    }
    if (entry.kind === 'Land') {
      if (!CATEGORIES.includes(row.category)) problems.push(`category must be ${CATEGORIES.join(', ')}`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date)) problems.push('date must look like 2026-12-26');
    }
    if (row.date_checked && !/^\d{4}-\d{2}-\d{2}$/.test(row.date_checked)) {
      problems.push('date_checked must look like 2026-12-26');
    }
    return { entry, problems };
  }

  async function loadFile(path, columns, isPlace, extra = {}, adapt = (row) => row) {
    // no-cache makes the browser pick up edits to the CSV on refresh.
    const response = await fetch(path, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`the server answered ${response.status}`);

    const parsed = Papa.parse(await response.text(), {
      header: true,
      delimiter: ',',
      transformHeader: (header) => header.trim(),
      transform: (value) => value.trim()
    });

    const missing = columns.filter((column) => !parsed.meta.fields.includes(column));
    if (missing.length) throw new Error(`missing column: ${missing.join(', ')}`);

    const malformed = new Set(parsed.errors.map((error) => error.row));
    const entries = [];
    const warnings = [];

    parsed.data.forEach((row, index) => {
      const isBlankLine = Object.values(row).every((value) => value === '');
      if (isBlankLine) return;

      const label = `${path}, row ${index + 2}${row.name ? ` (${row.name})` : ''}`;
      if (malformed.has(index)) {
        warnings.push(`${label}: wrong number of columns or a missing quote mark`);
        return;
      }
      const { entry, problems } = checkRow(adapt({ ...row, ...extra }), isPlace);
      if (problems.length) warnings.push(`${label}: ${problems.join('; ')}`);
      else entries.push(entry);
    });

    return { entries, warnings };
  }

  // Drafts are only ever read on this computer, and only when asked for.
  const previewingDrafts = () => ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
    && new URLSearchParams(location.search).get('preview') === 'drafts';

  async function loadApproved(name, columns, isPlace, extra, adapt) {
    const read = (path) => loadFile(path, columns, isPlace, extra, adapt)
      .catch((error) => ({ entries: [], warnings: [`${path} could not be loaded: ${error.message}`] }));
    const approved = await read(`data/${name}.csv`);
    if (!previewingDrafts()) return approved;
    const drafts = await read(`data/drafts/${name}.csv`);
    drafts.entries.forEach((entry) => { entry.draft = true; });
    return { entries: [...approved.entries, ...drafts.entries], warnings: [...approved.warnings, ...drafts.warnings] };
  }

  // One file failing should not stop the other from showing.
  async function load() {
    const [places, national, buildings, land] = await Promise.all([
      loadFile('data/places.csv', PLACE_COLUMNS, true)
        .catch((error) => ({ entries: [], warnings: [`data/places.csv could not be loaded: ${error.message}`] })),
      loadApproved('national', NATIONAL_COLUMNS, false),
      loadApproved('buildings', BUILDING_COLUMNS, true, { section: 'Projects', kind: 'Building' }),
      loadApproved('land_news', LAND_COLUMNS, true, { section: 'Wildlife', kind: 'Land' },
        (row) => ({ ...row, name: row.headline, source: row.sources }))
    ]);
    return {
      places: [...places.entries, ...buildings.entries, ...land.entries],
      previewing: previewingDrafts(),
      national: national.entries,
      warnings: [...places.warnings, ...national.warnings, ...buildings.warnings, ...land.warnings]
    };
  }

  // The coastline and borders used to hide everything outside the UK.
  async function loadOutline() {
    const response = await fetch('data/uk-outline.json');
    if (!response.ok) throw new Error(`the server answered ${response.status}`);
    return (await response.json()).rings;
  }

  window.EnvData = { load, loadOutline };
})();
