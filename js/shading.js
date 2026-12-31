/* Official statistics shown by shading council areas, with a key. Choosing an area opens its page.
   One dataset shows at a time, and nothing downloads until it is first chosen. */
(function () {
  'use strict';

  const NO_DATA = 'No data';

  /* Low to high, in the colour of the section. Darker means more, never worse. Checked to
     stay in order of brightness for colour-blind visitors. */
  const COLOURS = {
    Climate: ['#e3ebf7', '#b9cdeb', '#86a7da', '#4b76bc', '#01388b'],
    Pollution: ['#f1e3ef', '#d9b8d6', '#ba88b6', '#8f528b', '#5c2a59'],
    Projects: ['#f3e6d3', '#dfc196', '#c2955a', '#8f5b1f', '#573510']
  };

  /* `steps` are where the second to fifth colours start. They are compared with the
     figure as shown, rounded to one decimal place. */
  const DATASETS = {
    emissions: {
      file: 'data/processed/emissions.json',
      title: 'Emissions per person',
      steps: [3, 4, 5, 7],
      legend: (year) => `Tonnes per person, ${year}`,
      tip: 'tonnes per person',
      headline: (year) => `tonnes of CO2e per person in ${year}`,
      measure: 'Tonnes of CO2e per person',
      averageName: 'UK average',
      publisher: 'Department for Energy Security and Net Zero',
      credit: ['Emissions: ', 'DESNZ'],
      intro: (year, average) => `Greenhouse gases produced in each council area in ${year}, divided by the number of people living there. The UK average is ${average} tonnes.`,
      warnings: [
        'A high figure does not mean a council is doing badly. Industry, farming, peatland, main roads or having few residents can all push it up, and councils have little influence over some emissions.',
        'Aviation, shipping, military transport and fluorinated gases are not counted. Nor are emissions from making imported goods.'
      ]
    },
    flytipping: {
      file: 'data/processed/flytipping.json',
      title: 'Fly-tipping',
      steps: [5, 10, 15, 25],
      legend: (year) => `Fly-tips per 1,000 people, ${year}`,
      tip: 'fly-tips per 1,000 people',
      headline: (year) => `fly-tipping incidents reported per 1,000 people in ${year}`,
      measure: 'Fly-tipping incidents per 1,000 people',
      averageName: 'England average',
      publisher: 'Department for Environment, Food and Rural Affairs',
      credit: ['Fly-tipping: ', 'Defra'],
      nation: 'England', // the only nation covered
      intro: (year, average) => `Fly-tipping means dumping waste illegally. It is not the same as dropping litter. These are the incidents councils in England reported in ${year}, for every 1,000 residents. The England average is ${average}.`,
      warnings: [
        'More reports do not mean a council is doing badly. Councils that look hardest for fly-tipping, or make it easy to report, often record the most.',
        'Councils count in different ways, so compare them with care. Fly-tips cleared by private landowners are not included.'
      ]
    },
    sewage: {
      file: 'data/processed/sewage.json',
      title: 'Sewage spills',
      steps: [5, 10, 15, 25],
      legend: (year) => `Average spills per storm overflow, ${year}`,
      tip: 'spills per overflow',
      publisher: 'Environment Agency',
      credit: ['Sewage spills: ', 'Environment Agency'],
      nation: 'England',
      intro: (year, average) => `Storm overflows release untreated sewage and rainwater into rivers and the sea, usually when heavy rain fills the sewers. This is the average number of spills from each overflow in ${year}. The England average is ${average}.`,
      warnings: [
        'Councils do not run the sewers. Water companies do. A high figure is not a verdict on the council.',
        'The figures do not say how much sewage was released, or whether it did harm. Water companies supply them, and they may contain errors.',
        'The weather in 2025 was unusually dry, which kept spills down.'
      ]
    },
    // A list of grants in each area, not a figure over time.
    grants: {
      file: 'data/processed/grants.json',
      title: 'Lottery nature grants',
      list: true,
      steps: [2, 4, 7, 11],
      bands: ['1', '2 to 3', '4 to 6', '7 to 10', '11 or more'],
      legend: (year, latest) => `Nature grants, April 2013 to ${latest}`,
      publisher: 'The National Lottery Heritage Fund',
      credit: ['Grants: ', 'National Lottery Heritage Fund'],
      intro: (year, latest) => `Nature and environment projects that the National Lottery Heritage Fund gave £10,000 or more to, from April 2013 to ${latest}.`,
      warnings: [
        'A grant is not the total cost of a project, or proof that it worked. Amounts are the National Lottery share only, and some larger projects show only their first, development grant.',
        'These grants were picked out by rules about their category and wording, so some nature projects are missed and some entries are only partly about nature.',
        'The area is the one the Fund records. It can be where the organisation is based, not where the work happened.'
      ]
    }
  };

  // How a council counts fly-tipping, when it is not "all incidents".
  const PARTIAL = {
    public: 'This council counts only fly-tips reported by the public, so its figure may be low.',
    staff: 'This council counts only fly-tips found by its own staff, so its figure may be low.',
    changed: 'This council changed how it counts fly-tips during the year.'
  };

  const byId = (id) => document.getElementById(id);
  const isKnown = (value) => typeof value === 'number' && Number.isFinite(value);
  const show = (value) => (isKnown(value) ? value.toFixed(1) : NO_DATA);
  const last = (list) => list[list.length - 1];
  const counted = (count) => (count ? `${count} matching ${count === 1 ? 'grant' : 'grants'}` : 'No matching grants');
  const day = (date) => new Date(`${date}T12:00:00Z`)
    .toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const bandOf = (value, steps) => steps.filter((step) => Number(value.toFixed(1)) >= step).length;

  // The dataset each section opens with. Changing section always brings up its own.
  const BELONGS = { Pollution: 'flytipping', Sewage: 'sewage', Climate: 'emissions', Projects: 'grants' };
  const HOME = 'emissions'; // the home map. It has no controls there and is never written in an address
  // "Sewage" is a second map inside Pollution.
  const sectionOf = (key) => (key === 'sewage' ? 'Pollution' : Object.keys(BELONGS).find((name) => BELONGS[name] === key) || null);

  // `app` holds the helpers shared by app.js.
  function connect(app) {
    const { make, showPanel, closePanel } = app;
    const choice = byId('shading'); // a checkbox for the section's own dataset
    const holder = byId('shade-choice');
    const about = byId('shading-about');

    let own = ''; // the dataset the open section has, or ''
    let current = ''; // a key of DATASETS, or '' for none
    let borders = null; // the download of council borders, shared by the datasets
    const loaded = {}; // dataset key -> { info, areas }

    // The dataset on show. These are only used while one is.
    const dataset = () => DATASETS[current];
    const info = () => loaded[current].info;
    const latestYear = () => last(info().years);

    async function fetchJson(path) {
      const response = await fetch(path, { cache: 'no-cache' });
      if (!response.ok) throw new Error(`the server answered ${response.status}`);
      return response.json();
    }

    const published = (date) => new Date(`${date}T12:00:00Z`)
      .toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

    /* ---------- Map ---------- */

    function style(area, steps, colours) {
      const value = last(area.values);
      const base = { line: '#ffffff', width: 0.6, dashed: false, empty: false };
      // No matching grants is a real answer. A missing figure is not, so it is striped.
      if (area.listed === 0) return { ...base, line: '#9aa9ae', fill: '#f6f8f6' };
      if (!isKnown(value)) return dataset().list ? { ...base, line: '#9aa9ae', fill: '#f6f8f6' } : { ...base, fill: '#ffffff', empty: true };
      const shaded = { ...base, fill: colours[bandOf(value, steps)] };
      return PARTIAL[area.basis] ? { ...shaded, line: '#15282e', width: 1.3, dashed: true } : shaded;
    }

    function words(code) {
      const { name, values, grants, listed } = info().areas[code];
      const value = last(values);
      if (listed === 0) return `${name}: no storm overflows listed`;
      const figure = dataset().list ? counted(grants.length) : (isKnown(value) ? `${show(value)} ${dataset().tip}` : NO_DATA);
      return `${name}: ${figure}`;
    }

    // Every position in an area's outline, as [lat, lon].
    function pointsOf(code) {
      const feature = loaded[current].areas.features.find((item) => item.properties.code === code);
      const all = [];
      const walk = (part) => (typeof part[0] === 'number' ? all.push([part[1], part[0]]) : part.forEach(walk));
      walk(feature.geometry.coordinates);
      return all;
    }

    function draw() {
      const map = app.map;
      const { areas, info: figures } = loaded[current];
      const { steps, credit } = dataset();
      if (!map) return;
      map.shape('shading', {
        type: 'FeatureCollection',
        features: areas.features.map((feature) => ({
          type: 'Feature',
          geometry: feature.geometry,
          properties: { key: feature.properties.code, ...style(figures.areas[feature.properties.code], steps, COLOURS[sectionOf(current)]) }
        }))
      }, { tip: words, onClick: openPage });
      app.legend('shading', buildLegend(current, figures));
      app.credit('shading', [credit[0], { text: credit[1], href: 'sources.html' }, `, ${published(figures.published)}, OGL v3. Area borders: ONS 2026`]);
    }

    function buildLegend(key, figures) {
      const { steps, bands, list: isList, legend: title } = DATASETS[key];
      const areas = Object.values(figures.areas);
      const box = make('div');
      const list = make('ul');
      const addRow = (label, className, colour) => {
        const row = make('li');
        const swatch = make('span', `swatch ${className}`);
        if (colour) swatch.style.backgroundColor = colour;
        row.append(swatch, make('span', '', label));
        list.append(row);
      };
      COLOURS[sectionOf(key)].map((colour, index) => {
        if (bands) return [bands[index], colour];
        if (!index) return [`Under ${steps[0]}`, colour];
        if (index === steps.length) return [`${last(steps)} or more`, colour];
        return [`${steps[index - 1]} to ${steps[index] - 1}.9`, colour];
      }).reverse().forEach(([label, colour]) => addRow(label, '', colour));
      if (areas.some(({ basis }) => PARTIAL[basis])) addRow('Counted differently', 'is-partial');
      if (areas.some(({ listed }) => listed === 0)) addRow('No overflows listed', 'is-none');
      if (areas.some(({ values, listed }) => listed !== 0 && !isKnown(last(values)))) addRow(isList ? 'None matched' : NO_DATA, isList ? 'is-none' : 'is-empty');
      box.append(make('p', 'legend-title', figures.latest ? title('', published(figures.latest)) : title(last(figures.years))), list, make('p', 'legend-note', 'Choose an area to open its page.'));
      return box;
    }

    /* ---------- Panels ---------- */

    function sourceNote() {
      const group = make('dl', 'facts');
      const source = make('div', 'fact');
      const line = make('dd');
      const link = make('a', '', dataset().publisher);
      link.href = info().source;
      link.target = '_blank';
      link.rel = 'noopener';
      link.append(make('span', 'visually-hidden', ' (opens in a new tab)'));
      line.append(link);
      const more = make('dd', 'fact-note');
      const page = make('a', '', 'More about this data');
      page.href = 'sources.html';
      more.append(page);
      source.append(make('dt', '', 'Source'), line,
        make('dd', 'fact-note', `Published ${published(info().published)}. Open Government Licence v3.0.`), more);
      group.append(source);
      return group;
    }

    function warning() {
      const box = make('div', 'be-aware');
      box.append(make('h3', '', 'Be aware'));
      dataset().warnings.forEach((text) => box.append(make('p', '', text)));
      return box;
    }

    function showAbout() {
      showPanel({
        kind: 'dataset',
        title: dataset().title,
        content: [
          make('p', 'panel-intro', dataset().list ? dataset().intro('', published(info().latest)) : dataset().intro(latestYear(), show(last(info().average)))),
          make('p', '', 'Choose an area on the map, or use “Find your area”, to open its page.'),
          warning(), sourceNote(), EnvUpdates.note(current)
        ],
        opener: about
      });
    }

    // Each council has its own page, made by scripts/build_area_pages.py.
    function openPage(code) {
      location.href = `areas/${app.slug(info().areas[code].name)}.html`;
    }

    /* ---------- Choosing a dataset ---------- */

    async function load(key) {
      const map = app.map;
      const figures = fetchJson(DATASETS[key].file);
      // The borders are no use without a map. A failed download can be tried again.
      if (map && !borders) {
        borders = fetchJson('data/processed/areas.json');
        borders.catch(() => { borders = null; });
      }
      const [data, areas] = await Promise.all([figures, map ? borders : null]);
      if (DATASETS[key].list) {
        // The map shades by how many grants each area has.
        data.years = [''];
        Object.values(data.areas).forEach((area) => { area.values = [area.grants.length || null]; });
      }
      loaded[key] = { info: data, areas };
    }

    function hide() {
      if (app.openKind() === 'dataset') closePanel({ returnFocus: false });
      if (app.map) app.map.removeShape('shading');
      app.legend('shading', null);
      app.credit('shading', null);
      about.hidden = true;
      current = '';
    }

    async function choose(key) {
      hide();
      if (key) app.clearSightings();
      current = key;
      choice.checked = Boolean(key && own);
      app.changed();
      if (key && !loaded[key]) {
        choice.setAttribute('aria-busy', 'true');
        app.loading('shading', `Loading ${DATASETS[key].title.toLowerCase()} by council…`);
        try {
          await load(key);
        } catch (error) {
          if (current === key) { current = ''; choice.checked = false; app.changed(); }
          app.showMessage(`${DATASETS[key].title} could not load: ${error.message}. Try choosing it again.`);
        } finally {
          app.loading('shading', '');
          choice.removeAttribute('aria-busy');
        }
      }
      // Something else may have been chosen while this was loading.
      if (key && current === key) {
        draw();
        about.hidden = !own;
      }
    }

    choice.addEventListener('change', () => choose(choice.checked ? own : ''));
    about.addEventListener('click', () => (app.openKind() === 'dataset' ? closePanel() : showAbout()));

    // `view` is a section, 'Sites' for energy sites, or null for the home screen.
    function viewChanged(view) {
      own = BELONGS[view] || '';
      const wanted = view === null ? HOME : own;
      holder.hidden = !own;
      if (own) byId('shade-name').textContent = `${DATASETS[own].title} by council${DATASETS[own].nation ? ` (${DATASETS[own].nation} only)` : ''}`;
      if (current !== wanted) { choose(wanted); return; }
      // The same figures as before, such as going from the home screen to Climate.
      choice.checked = Boolean(own);
      about.hidden = !own || !loaded[current];
    }

    function clear() {
      if (current) choose('');
    }

    // Zooms to one council and outlines it.
    async function focusOn(code) {
      if (current && !loaded[current]) await load(current);
      if (!app.map || !current || !Object.hasOwn(info().areas, code)) return;
      draw();
      app.map.highlight('shading', code);
      app.map.fit(pointsOf(code), 9);
    }

    return {
      viewChanged,
      clear,
      focusOn,
      current: () => current,
      set: (isOn) => choose(isOn ? own : ''),
      sectionOf,
      belongsTo: (view) => BELONGS[view] || ''
    };
  }

  window.EnvShading = { connect };
})();
