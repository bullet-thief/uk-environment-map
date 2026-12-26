/* Renewable energy projects from the government's planning database (REPD),
   shown as their own layer. Nothing is downloaded until the layer is chosen. */
(function () {
  'use strict';

  const FILE = 'data/processed/repd.json';
  const SOURCE = 'https://www.gov.uk/government/publications/renewable-energy-planning-database-quarterly-extract';
  const PAGE = 60; // cards added to the list at a time
  const BOLT = '<svg class="symbol bolt-STATUS" viewBox="0 0 24 24" aria-hidden="true"><path d="M13 1 3 14h7l-2 9 13-15h-8Z"/></svg>';
  const STATUS_CLASS = ['on', 'building', 'waiting']; // in the order of the file's statuses
  const bolt = (status) => BOLT.replace('STATUS', STATUS_CLASS[status]);
  // The database's technology names, gathered into groups. Anything new goes in "other".
  const GROUPS = {
    wind: ['Wind', ['Wind Onshore', 'Wind Offshore']],
    solar: ['Solar', ['Solar Photovoltaics']],
    battery: ['Battery storage', ['Battery']],
    water: ['Hydro and marine', ['Small Hydro', 'Large Hydro', 'Pumped Storage Hydroelectricity', 'Tidal Stream', 'Tidal Lagoon', 'Shoreline Wave']],
    bio: ['Bioenergy and waste', ['Landfill Gas', 'Anaerobic Digestion', 'Biomass (dedicated)', 'Biomass (co-firing)', 'EfW Incineration', 'Sewage Sludge Digestion', 'Advanced Conversion Technologies']],
    other: ['Other', []]
  };
  const groupOf = (technology) => Object.keys(GROUPS).find((key) => GROUPS[key][1].includes(technology)) || 'other';
  const byId = (id) => document.getElementById(id);
  const number = (value) => value.toLocaleString('en-GB');
  const day = (date) => date && new Date(`${date}T12:00:00Z`)
    .toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

  function connect(app) {
    const { make, showPanel, closePanel, showMessage } = app;
    const bar = byId('energy-bar');
    const choice = byId('energy-group');
    const status = byId('energy-status');

    let data = null;
    let projects = [];
    let loading = false;
    let active = false;
    let words = [];
    let shownCount = PAGE;
    let wanted = null; // a project to open once the file has arrived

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
      (!choice.value || project.group === choice.value)
      && (status.value === '' || project.status === Number(status.value))
      && words.every((word) => project.search.includes(word)));

    /* ---------- Map ---------- */

    function undraw() {
      if (app.map) app.map.removePoints('energy');
      app.legend('energy', null);
      app.credit('energy', null);
    }

    function legend() {
      const box = make('div');
      const list = make('ul');
      data.statuses.forEach((label, index) => {
        const row = make('li');
        row.innerHTML = bolt(index); // fixed SVG
        row.append(make('span', '', label));
        list.append(row);
      });
      box.append(make('p', 'legend-title', 'Renewable energy'), list,
        make('p', 'legend-note', 'A number is how many projects are there.'));
      return box;
    }

    function draw(shown) {
      const map = app.map;
      if (!map) return;
      app.legend('energy', legend());
      app.credit('energy', ['Energy projects: ', { text: 'REPD', href: 'sources.html' }, `, ${data.extract}, OGL v3`]);
      map.points('energy', shown.filter((project) => project.lat !== null).map((project) => ({
        id: `energy:${project.ref}`,
        lat: project.lat,
        lon: project.lon,
        project,
        cls: 'pin-energy',
        icon: bolt(project.status),
        label: `${title(project)}, ${project.technology}, ${data.statuses[project.status]}`,
        title: title(project)
      })), {
        radius: 56,
        onPick: (item) => open(item.project),
        onStack: (items) => showHere(items.map((item) => item.project)),
        cluster: () => ({ cls: 'cluster-energy', noun: 'energy projects' })
      });
    }

    function open(project) {
      showPanel({ kind: 'energy', id: `energy:${project.ref}`, title: title(project), content: details(project), opener: choice, url: { energy: project.ref } });
    }

    function showHere(found) {
      if (found.length === 1) { open(found[0]); return; }
      showPanel({
        kind: 'energy',
        title: `${number(found.length)} projects at this spot`,
        content: found.slice(0, PAGE).flatMap((project) => [make('h3', '', title(project)), ...details(project)]),
        opener: choice
      });
    }

    /* ---------- List and results ---------- */

    function card(project) {
      const article = make('article', 'card card-compact');
      const button = make('button', 'text-button', 'Details');
      button.type = 'button';
      button.append(make('span', 'visually-hidden', ` for ${title(project)}`));
      button.addEventListener('click', () => open(project));
      article.append(make('h2', '', title(project)),
        make('p', 'place', [project.area, project.nation].filter(Boolean).join(', ') || 'Area not given'),
        make('p', '', `${project.technology} · ${project.mw === null ? 'Capacity not found' : `${number(project.mw)} MW`} · ${data.statuses[project.status]}`),
        button);
      return article;
    }

    function cards(shown) {
      const sorted = [...shown].sort((a, b) => (b.mw || 0) - (a.mw || 0));
      const intro = make('div', 'list-intro');
      intro.append(make('p', '', `${number(shown.length)} projects, largest first. Copied from the government’s database and not checked by this site.`), source());
      const list = [intro, ...sorted.slice(0, shownCount).map(card)];
      if (sorted.length > shownCount) {
        const more = make('button', 'solid-button more', `Show ${Math.min(PAGE, sorted.length - shownCount)} more`);
        more.type = 'button';
        more.addEventListener('click', () => {
          const at = shownCount;
          shownCount += PAGE;
          app.update();
          const next = byId('list').querySelectorAll('.card button')[at];
          if (next) next.focus();
        });
        list.push(more);
      }
      return list;
    }

    function render() {
      if (!data) return { text: 'Loading renewable energy projects…', cards: [] };
      const shown = matches();
      draw(shown);
      const unplaced = shown.filter((project) => project.lat === null).length;
      const which = status.value === '' ? '' : ` ${data.statuses[Number(status.value)].toLowerCase()}`;
      return {
        text: `${number(shown.length)}${which} of ${number(projects.length)} projects${unplaced ? `, ${unplaced} with no map position` : ''}`,
        cards: cards(shown)
      };
    }

    // Opens a project from its address, widening the filters if they would hide it.
    function openRef(ref) {
      if (!data) { wanted = ref; return; }
      const project = projects.find((item) => item.ref === ref);
      if (!project) { showMessage('That project is not in the current database extract.'); return; }
      if (status.value !== '' && project.status !== Number(status.value)) { status.value = ''; app.update(); }
      open(project);
      if (app.map && project.lat !== null) app.map.reveal(project.lat, project.lon, 10);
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
          project.group = groupOf(project.technology);
          return project;
        });
        data = file;
        Object.entries(GROUPS).forEach(([key, [name]]) => {
          const count = projects.filter((project) => project.group === key).length;
          const option = choice.querySelector(`option[value="${key}"]`);
          option.textContent = `${name} (${number(count)})`;
        });
      } catch (error) {
        showMessage(`Renewable energy projects could not load: ${error.message}. Choose the layer again to retry.`);
      } finally {
        loading = false;
      }
      if (active && data) {
        app.update();
        if (wanted) openRef(wanted);
        wanted = null;
      }
    }

    const changed = () => { shownCount = PAGE; app.update(); app.changed(); };
    choice.addEventListener('change', changed);
    status.addEventListener('change', changed);

    return {
      search(searchWords) {
        if (searchWords.join(' ') !== words.join(' ')) shownCount = PAGE;
        words = searchWords;
        return render();
      },
      open: openRef,
      // Operational is the starting view; "all" in an address means every status.
      filters: () => ({ group: choice.value, status: status.value === '0' ? '' : status.value || 'all' }),
      set({ group, status: wantedStatus }) {
        choice.value = Object.hasOwn(GROUPS, group) ? group : '';
        status.value = wantedStatus === 'all' ? '' : (['1', '2'].includes(wantedStatus) ? wantedStatus : '0');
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
        choice.value = '';
        status.value = '0';
        shownCount = PAGE;
      }
    };
  }

  window.EnvEnergy = { connect };
})();
