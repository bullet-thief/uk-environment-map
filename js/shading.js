/* Official statistics shown by shading council areas: legend, area finder and chart.
   One dataset shows at a time, and nothing downloads until it is first chosen. */
(function () {
  'use strict';

  const NO_DATA = 'No data';

  // Low to high. Checked to stay in order of brightness for colour-blind visitors.
  const COLOURS = ['#4a4a4a', '#75583f', '#a3652f', '#d17524', '#ff9a3d'];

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
    // A list of grants in each area, not a figure over time.
    grants: {
      file: 'data/processed/grants.json',
      title: 'Lottery nature grants',
      list: true,
      steps: [2, 4, 7, 11],
      bands: ['1', '2 to 3', '4 to 6', '7 to 10', '11 or more'],
      legend: () => 'Nature grants, April 2013 to September 2026',
      publisher: 'The National Lottery Heritage Fund',
      credit: ['Grants: ', 'National Lottery Heritage Fund'],
      intro: () => 'Nature and environment projects that the National Lottery Heritage Fund gave £10,000 or more to, from April 2013 to September 2026. Choose an area to see them.',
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
  const colourFor = (value, steps) => COLOURS[steps.filter((step) => Number(value.toFixed(1)) >= step).length];

  // `app` holds the helpers shared by app.js.
  function connect(app) {
    const { make, showPanel, closePanel } = app;
    const choice = byId('shading'); // a checkbox for the section's own dataset
    const holder = byId('shade-choice');
    const finder = byId('find-area');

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

    function style(area, steps) {
      const value = last(area.values);
      const base = { line: '#0d0d0d', width: 0.7, dashed: false };
      if (!isKnown(value)) return { ...base, line: '#6a6a6a', fill: '#0d0d0d' };
      const shaded = { ...base, fill: colourFor(value, steps) };
      return PARTIAL[area.basis] ? { ...shaded, line: '#ffffff', width: 1.2, dashed: true } : shaded;
    }

    function words(code) {
      const { name, values, grants } = info().areas[code];
      const value = last(values);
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
          properties: { key: feature.properties.code, ...style(figures.areas[feature.properties.code], steps) }
        }))
      }, { tip: words, onClick: (code) => showArea(code) });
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
      COLOURS.map((colour, index) => {
        if (bands) return [bands[index], colour];
        if (!index) return [`Under ${steps[0]}`, colour];
        if (index === steps.length) return [`${last(steps)} or more`, colour];
        return [`${steps[index - 1]} to ${steps[index] - 1}.9`, colour];
      }).reverse().forEach(([label, colour]) => addRow(label, '', colour));
      if (areas.some(({ basis }) => PARTIAL[basis])) addRow('Counted differently', 'is-partial');
      if (areas.some(({ values }) => !isKnown(last(values)))) addRow(isList ? 'None matched' : NO_DATA, 'is-empty');
      box.append(make('p', 'legend-title', title(last(figures.years))), list);
      return box;
    }

    /* ---------- Chart ---------- */

    function chart(area) {
      const { years, average } = info();
      const { values } = area;
      const { measure, averageName } = dataset();
      const width = 332;
      const height = 170;
      const plot = { left: 30, right: width - 10, top: 10, bottom: height - 24 };
      const known = [...values, ...average].filter(isKnown);
      const low = Math.min(0, ...known);
      const high = Math.max(...known);
      const rough = (high - low) / 4;
      const power = 10 ** Math.floor(Math.log10(rough));
      const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough);
      const bottom = Math.floor(low / step) * step;
      const top = Math.ceil(high / step) * step;
      const x = (index) => plot.left + (index / (years.length - 1)) * (plot.right - plot.left);
      const y = (value) => plot.bottom - ((value - bottom) / (top - bottom)) * (plot.bottom - plot.top);

      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      const draw = (tag, attributes, text) => {
        const node = document.createElementNS(svg.namespaceURI, tag);
        Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, value));
        if (text !== undefined) node.textContent = text;
        svg.append(node);
        return node;
      };
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      svg.setAttribute('role', 'img');
      svg.setAttribute('aria-label', `Line chart for ${area.name}. ${measure}, ${years[0]} to ${last(years)}. The same figures are in the table below.`);

      for (let i = 0; i <= Math.round((top - bottom) / step); i += 1) {
        const value = bottom + i * step;
        draw('line', { class: 'grid', x1: plot.left, x2: plot.right, y1: y(value), y2: y(value) });
        draw('text', { x: plot.left - 6, y: y(value) + 4, 'text-anchor': 'end' }, String(Number(value.toFixed(2))));
      }
      [0, Math.floor((years.length - 1) / 2), years.length - 1].forEach((index, position) => {
        draw('text', { x: x(index), y: height - 6, 'text-anchor': ['start', 'middle', 'end'][position] }, years[index]);
      });

      const line = (points, className) => {
        let path = '';
        points.forEach((value, index) => {
          if (!isKnown(value)) return; // a gap stays a gap
          path += `${index && isKnown(points[index - 1]) ? 'L' : 'M'}${x(index).toFixed(1)} ${y(value).toFixed(1)}`;
        });
        draw('path', { class: className, d: path });
      };
      line(average, 'line-average');
      line(values, 'line-area');
      const guide = draw('line', { class: 'guide', y1: plot.top, y2: plot.bottom });
      const dots = [draw('circle', { class: 'dot-average', r: 4 }), draw('circle', { class: 'dot-area', r: 5 })];

      // Doubles as the legend. Hovering or touching the chart changes the year.
      const key = make('p', 'chart-key');
      const year = make('strong');
      const keyFor = (className) => {
        const item = make('span', `key ${className}`);
        key.append(item);
        return item;
      };
      key.append(year);
      const areaKey = keyFor('key-area');
      const averageKey = keyFor('key-average');

      function select(index) {
        year.textContent = years[index];
        areaKey.textContent = `${area.name} ${show(values[index])}`;
        averageKey.textContent = `${averageName} ${show(average[index])}`;
        guide.setAttribute('x1', x(index));
        guide.setAttribute('x2', x(index));
        [average[index], values[index]].forEach((value, i) => {
          dots[i].style.display = isKnown(value) ? '' : 'none';
          if (!isKnown(value)) return;
          dots[i].setAttribute('cx', x(index));
          dots[i].setAttribute('cy', y(value));
        });
      }
      const follow = (event) => {
        const box = svg.getBoundingClientRect();
        const across = ((event.clientX - box.left) / box.width) * width;
        const index = Math.round(((across - plot.left) / (plot.right - plot.left)) * (years.length - 1));
        select(Math.max(0, Math.min(years.length - 1, index)));
      };
      svg.addEventListener('pointermove', follow);
      svg.addEventListener('pointerdown', follow);
      svg.addEventListener('pointerleave', () => select(years.length - 1));
      select(years.length - 1);

      const figure = make('figure', 'chart');
      figure.append(make('figcaption', '', `${measure}, ${years[0]} to ${last(years)}`), key, svg);
      return figure;
    }

    function table(area) {
      const { years, average } = info();
      const { measure, averageName } = dataset();
      const box = make('details', 'figures');
      box.append(make('summary', '', 'Show these figures as a table'));
      const grid = make('table');
      grid.append(make('caption', 'visually-hidden', `${measure} in ${area.name}`));
      const addRow = (parent, cells, heading) => {
        const row = make('tr');
        cells.forEach((text, index) => {
          const cell = make(heading || !index ? 'th' : 'td', '', text);
          if (heading || !index) cell.scope = heading ? 'col' : 'row';
          row.append(cell);
        });
        parent.append(row);
      };
      const head = make('thead');
      const body = make('tbody');
      addRow(head, ['Year', area.name, averageName], true);
      years.forEach((year, index) => addRow(body, [year, show(area.values[index]), show(average[index])]));
      grid.append(head, body);
      box.append(grid);
      if (!area.values.every(isKnown)) {
        box.append(make('p', 'panel-note', '“No data” means there was no usable figure that year, or the council did not exist yet.'));
      }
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

    function grantItem(grant) {
      const item = make('li');
      item.dataset.ref = grant.ref;
      item.append(make('h3', '', grant.title),
        make('p', 'grant-money', `Grant: £${grant.amount.toLocaleString('en-GB')}`),
        make('p', 'grant-detail', `Awarded ${day(grant.date)} to ${grant.to}. ${grant.programme}. Reference ${grant.ref}.`));
      if (grant.description) {
        const more = make('details', 'figures');
        more.append(make('summary', '', 'What it was for'), make('p', 'grant-text', grant.description));
        item.append(more);
      }
      return item;
    }

    function grantContent(area) {
      const headline = make('p', 'headline');
      headline.append(make('strong', '', String(area.grants.length)),
        ` nature ${area.grants.length === 1 ? 'grant' : 'grants'} matched`);
      const content = [make('p', 'place', area.nation), make('p', 'status is-checked', 'National Lottery open data'), headline,
        make('p', 'change', 'A grant is not the total cost of a project, or proof that it worked.')];
      if (area.grants.length) {
        const list = make('ul', 'grants');
        list.append(...area.grants.map(grantItem));
        content.push(make('p', 'panel-note', 'Newest first. The data does not record what any project achieved.'), list);
      } else {
        content.push(make('p', 'change', 'No grants here matched the rules. That does not mean nothing has been done.'));
      }
      content.push(warning());
      return content;
    }

    function figureContent(area) {
      const { years } = info();
      const first = area.values[0];
      const latest = last(area.values);
      const isCovered = !dataset().nation || dataset().nation === area.nation;

      const headline = make('p', 'headline');
      headline.append(make('strong', '', show(latest)));
      if (isKnown(latest)) headline.append(` ${dataset().headline(latestYear())}`);
      const content = [make('p', 'place', area.nation), make('p', 'status is-checked', 'Official statistics'), headline];

      if (isKnown(area.count)) {
        content.push(make('p', 'change', `${area.count.toLocaleString('en-GB')} incidents in total.`));
      }
      if (PARTIAL[area.basis]) content.push(make('p', 'partial', PARTIAL[area.basis]));
      if (area.steady === false) {
        content.push(make('p', 'change', 'The way this council counts has changed since the first year shown, so its years may not compare.'));
      } else if (isKnown(first) && isKnown(latest) && first > 0) {
        const change = Math.round(((latest - first) / first) * 100);
        const words = change ? `${change < 0 ? 'Down' : 'Up'} ${Math.abs(change)}% since` : 'About the same as in';
        content.push(make('p', 'change', `${words} ${years[0]}, when it was ${show(first)}.`));
      }
      if (!isCovered) content.push(make('p', 'change', `These figures cover ${dataset().nation} only.`));
      if (area.values.some(isKnown)) content.push(chart(area), table(area));
      if (isCovered) content.push(warning());
      return content;
    }

    function showArea(code, { zoom = false, grant = '' } = {}) {
      const area = info().areas[code];
      const content = dataset().list ? grantContent(area) : figureContent(area);
      const another = make('button', 'text-button', 'Find another area');
      another.type = 'button';
      another.addEventListener('click', showFinder);
      content.push(sourceNote(), another);

      showPanel({
        kind: 'area',
        title: area.name,
        content,
        opener: finder,
        url: { area: code, grant },
        onClose: () => { if (app.map) app.map.highlight('shading', ''); },
        onShown: () => {
          const item = grant && byId('panel-body').querySelector(`[data-ref="${CSS.escape(grant)}"]`);
          if (item) {
            item.classList.add('is-found');
            const more = item.querySelector('details');
            if (more) more.open = true;
            item.scrollIntoView({ block: 'center' });
          }
          const map = app.map;
          if (!map) return;
          map.highlight('shading', code);
          const all = pointsOf(code);
          if (zoom) map.fit(all, 9);
          else map.reveal(all.reduce((sum, point) => sum + point[0], 0) / all.length, all.reduce((sum, point) => sum + point[1], 0) / all.length);
        }
      });
    }

    function showFinder() {
      const form = make('form', 'finder');
      const label = make('label', '', 'Council area');
      const select = make('select');
      select.id = 'area-choice';
      label.htmlFor = select.id;
      const nations = new Map();
      Object.entries(info().areas).forEach(([code, { name, nation }]) => {
        if (dataset().nation && nation !== dataset().nation) return;
        if (!nations.has(nation)) nations.set(nation, make('optgroup'));
        nations.get(nation).label = nation;
        const option = make('option', '', name);
        option.value = code;
        nations.get(nation).append(option);
      });
      const prompt = make('option', '', 'Choose an area');
      prompt.value = '';
      select.append(prompt, ...nations.values());
      select.required = true;
      const button = make('button', 'solid-button', 'Show area');
      form.append(label, select, button);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (select.value) showArea(select.value, { zoom: true });
      });
      showPanel({
        kind: 'finder',
        title: dataset().title,
        content: [
          make('p', 'panel-intro', dataset().list ? dataset().intro() : dataset().intro(latestYear(), show(last(info().average)))),
          form, warning(), sourceNote()
        ],
        opener: finder
      });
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
      if (['area', 'finder'].includes(app.openKind())) closePanel({ returnFocus: false });
      if (app.map) app.map.removeShape('shading');
      app.legend('shading', null);
      app.credit('shading', null);
      finder.hidden = true;
      current = '';
    }

    async function choose(key) {
      hide();
      if (key) app.clearSightings();
      current = key;
      choice.checked = Boolean(key);
      app.changed();
      if (key && !loaded[key]) {
        choice.setAttribute('aria-busy', 'true');
        try {
          await load(key);
        } catch (error) {
          if (current === key) { current = ''; choice.checked = false; app.changed(); }
          app.showMessage(`${DATASETS[key].title} could not load: ${error.message}. Try choosing it again.`);
        } finally {
          choice.removeAttribute('aria-busy');
        }
      }
      // Something else may have been chosen while this was loading.
      if (key && current === key) {
        draw();
        finder.hidden = false;
      }
    }

    choice.addEventListener('change', () => choose(choice.checked ? own : ''));
    finder.addEventListener('click', () => (app.openKind() === 'finder' ? closePanel() : showFinder()));

    // The dataset each section opens with. Changing section always brings up its own.
    const BELONGS = { Pollution: 'flytipping', Climate: 'emissions', Projects: 'grants' };
    function viewChanged(view) {
      own = BELONGS[view] || '';
      holder.hidden = !own;
      if (own) byId('shade-name').textContent = `${DATASETS[own].title} by council${DATASETS[own].nation ? ` (${DATASETS[own].nation} only)` : ''}`;
      if (current !== own) choose(own);
    }

    function clear() {
      if (current) choose('');
    }

    async function openArea(code, grant) {
      if (current && !loaded[current]) await load(current);
      if (current && Object.hasOwn(info().areas, code)) {
        draw();
        showArea(code, { zoom: true, grant });
      }
    }

    return {
      viewChanged,
      clear,
      openArea,
      current: () => current,
      set: (isOn) => choose(isOn ? own : ''),
      sectionOf: (key) => Object.keys(BELONGS).find((name) => BELONGS[name] === key) || null,
      belongsTo: (view) => BELONGS[view] || ''
    };
  }

  window.EnvShading = { connect };
})();
