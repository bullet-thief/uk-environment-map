/* Renewable energy projects from the government's planning database (REPD),
   shown as their own layer. Nothing is downloaded until the layer is chosen. */
(function () {
  'use strict';

  const FILE = 'data/processed/repd.json';
  const SOURCE = 'https://www.gov.uk/government/publications/renewable-energy-planning-database-quarterly-extract';
  const LIMIT = 100; // cards in the list, so phones stay quick
  const STYLES = [ // in the order of the file's statuses
    { fillColor: '#ff8a1f', color: '#000000', weight: 1, swatch: 'is-operational' },
    { fillColor: '#ffffff', color: '#000000', weight: 1, swatch: 'is-building' },
    { fillColor: '#000000', color: '#ff8a1f', weight: 1.5, swatch: 'is-waiting' }
  ];
  const byId = (id) => document.getElementById(id);
  const number = (value) => value.toLocaleString('en-GB');
  const day = (date) => date && new Date(`${date}T12:00:00Z`)
    .toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

  function connect(app) {
    const { make, showPanel, closePanel, showMessage } = app;
    const bar = byId('energy-bar');
    const technology = byId('energy-technology');
    const status = byId('energy-status');

    let data = null;
    let projects = [];
    let loading = false;
    let active = false;
    let words = [];
    let drawn = null;

    const title = (project) => project.name || `${project.technology} project (name withheld)`;

    function source() {
      const line = make('p', 'panel-note');
      const link = make('a', '', 'Renewable Energy Planning Database');
      link.href = SOURCE;
      link.target = '_blank';
      link.rel = 'noopener';
      link.append(make('span', 'visually-hidden', ' (opens in a new tab)'));
      line.append('Source: ', link, `, ${data.extract} extract, Department for Energy Security and Net Zero. Open Government Licence v3.0. Downloaded ${day(data.retrieved)}.`);
      return line;
    }

    function details(project) {
      const labels = make('div', 'labels');
      labels.append(make('p', 'status is-checked', data.statuses[project.status]), make('p', 'status is-ours', 'Official database'));
      const facts = make('dl', 'facts');
      facts.append(
        app.fact('Technology', project.technology),
        app.fact('County or area', [project.area, project.nation].filter(Boolean).join(', ')),
        app.fact('Capacity', project.mw === null ? '' : `${number(project.mw)} MW`),
        app.fact('Operator or applicant', project.operator === null ? 'Not shown: could be a person’s name' : project.operator),
        app.fact('Database record last updated', day(project.updated)),
        app.fact('Be aware', 'Copied from the database. This site has not checked it. The position is rounded to about 1 km. The address and postcode fields are left out'),
        app.fact('Database reference', project.ref));
      return [labels, facts, source(), app.correctionLink(title(project))];
    }

    const matches = () => projects.filter((project) =>
      (!technology.value || project.technology === technology.value)
      && (status.value === '' || project.status === Number(status.value))
      && words.every((word) => project.search.includes(word)));

    /* ---------- Map ---------- */

    function undraw() {
      if (!drawn) return;
      const map = app.getMap();
      drawn.layer.remove();
      L.Util.cancelAnimFrame(drawn.renderer._redrawRequest); // a queued redraw would fail once removed
      drawn.renderer.remove(); // or its empty canvas would still swallow clicks
      drawn.legend.remove();
      map.attributionControl.removeAttribution(drawn.credit);
      drawn = null;
    }

    function draw(shown) {
      const map = app.getMap();
      if (!map) return;
      if (!drawn) {
        // Above the mask, so that offshore projects can be seen.
        if (!map.getPane('energy')) map.createPane('energy').style.zIndex = 450;
        const renderer = L.canvas({ pane: 'energy', padding: 0.5, tolerance: 6 });
        const legend = L.control({ position: 'topright' });
        legend.onAdd = () => {
          const box = make('div', 'legend');
          const list = make('ul');
          data.statuses.forEach((label, index) => {
            const row = make('li');
            row.append(make('span', `swatch ${STYLES[index].swatch}`), make('span', '', label));
            list.append(row);
          });
          box.append(make('p', 'legend-title', 'Renewable energy projects'), list);
          return box;
        };
        const credit = `Energy projects: <a href="sources.html">REPD</a>, ${data.extract}, OGL v3`;
        legend.addTo(map);
        map.attributionControl.addAttribution(credit);
        drawn = { layer: L.layerGroup().addTo(map), renderer, legend, credit };
      }
      drawn.layer.clearLayers();
      // Projects that round to the same spot would hide each other, so a click lists them all.
      const here = new Map();
      shown.forEach((project) => {
        const key = `${project.lat},${project.lon}`;
        if (!here.has(key)) here.set(key, []);
        here.get(key).push(project);
      });
      // Operating projects are drawn last, so they stay on top.
      [...shown].sort((a, b) => b.status - a.status).forEach((project) => {
        if (project.lat === null) return;
        const dot = L.circleMarker([project.lat, project.lon], { ...STYLES[project.status], renderer: drawn.renderer, radius: 3.5, fillOpacity: 1 });
        dot.bindTooltip(() => make('span', '', title(project)), { className: 'area-tip' });
        dot.on('click', () => showHere(here.get(`${project.lat},${project.lon}`)));
        drawn.layer.addLayer(dot);
      });
    }

    function showHere(found) {
      const content = found.length === 1 ? details(found[0]) : found.flatMap((project) => [make('h3', '', title(project)), ...details(project)]);
      showPanel({
        kind: 'energy',
        title: found.length === 1 ? title(found[0]) : `${found.length} projects at this spot`,
        content,
        opener: technology
      });
    }

    /* ---------- List and results ---------- */

    function card(project) {
      const article = make('article', 'card');
      article.append(make('p', 'layer-name', 'Renewable energy project'), make('h2', '', title(project)), ...details(project));
      return article;
    }

    function render() {
      if (!data) return { text: 'Loading renewable energy projects…', cards: [] };
      const shown = matches();
      draw(shown);
      const unplaced = shown.filter((project) => project.lat === null).length;
      const list = [...shown].sort((a, b) => (b.mw || 0) - (a.mw || 0)).slice(0, LIMIT).map(card);
      if (shown.length > LIMIT) {
        list.unshift(make('p', 'panel-note', `Showing the ${LIMIT} largest of ${number(shown.length)} projects. Search or choose a technology to narrow the list.`));
      }
      return {
        text: `${number(shown.length)} of ${number(projects.length)} projects${unplaced ? `, ${unplaced} with no map position` : ''}`,
        cards: list
      };
    }

    /* ---------- Turning the layer on and off ---------- */

    async function load() {
      if (data || loading) return;
      loading = true;
      try {
        const response = await fetch(FILE, { cache: 'no-cache' });
        if (!response.ok) throw new Error(`the server answered ${response.status}`);
        const file = await response.json();
        projects = file.projects.map((row) => {
          const project = Object.fromEntries(file.columns.map((column, index) => [column, row[index]]));
          project.search = app.simplify(`${project.name} ${project.operator || ''} ${project.area} ${project.nation}`);
          return project;
        });
        data = file;
        const counts = new Map();
        projects.forEach((project) => counts.set(project.technology, (counts.get(project.technology) || 0) + 1));
        [...counts].sort((a, b) => b[1] - a[1]).forEach(([name, count]) => technology.add(new Option(`${name} (${number(count)})`, name)));
        data.statuses.forEach((name, index) => status.add(new Option(name, String(index))));
      } catch (error) {
        showMessage(`Renewable energy projects could not load: ${error.message}. Choose the layer again to retry.`);
      } finally {
        loading = false;
      }
      if (active && data) app.update();
    }

    technology.addEventListener('change', () => app.update());
    status.addEventListener('change', () => app.update());

    return {
      search(searchWords) {
        words = searchWords;
        return render();
      },
      filterChanged(layerName) {
        const wanted = layerName === 'Energy';
        bar.hidden = !wanted;
        if (wanted === active) return;
        active = wanted;
        if (wanted) {
          app.clearShading(); // coloured areas under thousands of dots would be unreadable
          load();
          return;
        }
        if (app.openKind() === 'energy') closePanel({ returnFocus: false });
        undraw();
        technology.value = '';
        status.value = '';
      }
    };
  }

  window.EnvEnergy = { connect };
})();
