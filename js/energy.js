/* Energy sites from the government's planning database (REPD), shown in the Climate
   section when asked for. Nothing is downloaded until then. Storage sites and waste
   plants are in the database too, but are never counted as renewable here. */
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
    water: ['Hydro and marine', ['Small Hydro', 'Large Hydro', 'Tidal Stream', 'Tidal Lagoon', 'Shoreline Wave']],
    bio: ['Bioenergy', ['Landfill Gas', 'Anaerobic Digestion', 'Biomass (dedicated)', 'Biomass (co-firing)', 'Sewage Sludge Digestion']],
    geothermal: ['Geothermal', ['Geothermal', 'Hot Dry Rocks (HDR)']],
    storage: ['Batteries and other storage', ['Battery', 'Pumped Storage Hydroelectricity', 'Liquid Air Energy Storage', 'Compressed Air Energy Storage']],
    waste: ['Waste incinerators and similar', ['EfW Incineration', 'Advanced Conversion Technologies']],
    other: ['Hydrogen and unknown', []]
  };
  // Why these groups are left out of "All renewable generation".
  const NOT_RENEWABLE = {
    storage: 'Storage holds electricity made elsewhere. It does not generate any.',
    waste: 'We group this with plants that make energy from waste, only part of which is biodegradable.',
    other: 'The database does not say whether its energy comes from a renewable source.'
  };
  const groupOf = (technology) => Object.keys(GROUPS).find((key) => GROUPS[key][1].includes(technology)) || 'other';
  const byId = (id) => document.getElementById(id);
  const number = (value) => value.toLocaleString('en-GB');
  const day = (date) => date && new Date(`${date}T12:00:00Z`)
    .toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

  function connect(app) {
    const { make, showPanel, showMessage, closePanel } = app;
    const bar = byId('energy-bar');
    const choice = byId('energy-group');
    const status = byId('energy-status');

    let data = null;
    let projects = [];
    let loading = null;
    let active = false;
    let match = ''; // words the sites must contain, from a search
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
      const outcome = make('p', 'outcome', project.mw === null ? data.statuses[project.status] : `${data.statuses[project.status]}, ${number(project.mw)} MW`);
      const facts = make('dl', 'facts');
      facts.append(
        app.fact('Technology', project.technology),
        ...(NOT_RENEWABLE[project.group] ? [app.fact('Counted as renewable here?', 'No', NOT_RENEWABLE[project.group])] : []),
        app.fact('County or area', [project.area, project.nation].filter(Boolean).join(', ')),
        app.fact('Capacity', project.mw === null ? '' : `${number(project.mw)} MW`),
        app.fact('Operator or applicant', project.operator === null ? 'Not shown: could be a person’s name' : project.operator),
        app.fact('Database record last updated', day(project.updated)),
        app.fact('Be aware', 'Copied from the database. This site has not checked it. The position is rounded to about 1 km. The address and postcode fields are left out'),
        app.fact('Database reference', project.ref));
      return [outcome, facts, source(), EnvUpdates.note('energy'), app.correctionLink(title(project))];
    }

    const inGroup = (project) => {
      if (choice.value === 'any') return true;
      return choice.value ? project.group === choice.value : !NOT_RENEWABLE[project.group];
    };
    const groupName = () => {
      if (choice.value === 'any') return 'Energy';
      return choice.value ? GROUPS[choice.value][0] : 'Renewable energy';
    };
    const matches = () => {
      const words = match ? EnvSearch.wordsOf(match) : [];
      return projects.filter((project) => inGroup(project)
        && (status.value === '' || project.status === Number(status.value))
        && EnvSearch.matches(words, project.search));
    };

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
      box.append(make('p', 'legend-title', `${groupName()} sites`), list,
        app.clusterNote('12 sites', 'Sites close together. Choose it to zoom in.'));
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
        radius: 84,
        onPick: (item) => open(item.project),
        onStack: (items) => showHere(items.map((item) => item.project)),
        cluster: () => ({ cls: 'cluster-energy', noun: 'energy sites', short: 'sites' })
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
      intro.append(make('p', '', `${number(shown.length)} projects, largest first. Copied from the government’s planning database and not checked by this site. It leaves out small sites, so do not add these up to get a UK total.`), source(), EnvUpdates.note('energy'));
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
      if (!data) return { text: 'Loading energy sites…', cards: [] };
      const shown = matches();
      draw(shown);
      const unplaced = shown.filter((project) => project.lat === null).length;
      const which = status.value === '' ? '' : ` ${data.statuses[Number(status.value)].toLowerCase()}`;
      return {
        text: `${groupName()}${match ? ` sites matching “${match}”` : ''}: ${number(shown.length)}${which} of ${number(projects.filter(inGroup).length)} projects${unplaced ? `, ${unplaced} with no map position` : ''}`,
        cards: cards(shown)
      };
    }

    // Opens a project from its address, widening the filters if they would hide it.
    function openRef(ref) {
      if (!data) { wanted = ref; return; }
      const project = projects.find((item) => item.ref === ref);
      if (!project) { showMessage('That project is not in the current database extract.'); return; }
      const hidden = !inGroup(project) || (status.value !== '' && project.status !== Number(status.value));
      if (!inGroup(project)) choice.value = NOT_RENEWABLE[project.group] ? project.group : '';
      if (status.value !== '' && project.status !== Number(status.value)) status.value = '';
      if (hidden) app.update();
      open(project);
      if (app.map && project.lat !== null) app.map.reveal(project.lat, project.lon, 10);
    }

    /* ---------- Turning the sites on and off ---------- */

    // Downloads the file once. The search box uses it too, without showing the sites.
    function fetchSites() {
      if (!loading) {
        loading = (async () => {
          const response = await fetch(FILE, { cache: 'no-cache' });
          if (!response.ok) throw new Error(`the server answered ${response.status}`);
          const file = await response.json();
          projects = file.projects.map((row) => {
            const project = Object.fromEntries(file.columns.map((column, index) => [column, row[index]]));
            project.group = groupOf(project.technology);
            project.title = title(project);
            project.search = EnvSearch.prepareAll(`${project.name} ${project.operator || ''} ${project.area} ${project.nation} ${project.technology}`);
            return project;
          });
          data = file;
          Object.entries(GROUPS).forEach(([key, [name]]) => {
            const count = projects.filter((project) => project.group === key).length;
            const option = choice.querySelector(`option[value="${key}"]`);
            option.textContent = `${name} (${number(count)})`;
          });
          choice.options[0].textContent = `All renewable generation (${number(projects.filter((project) => !NOT_RENEWABLE[project.group]).length)})`;
        })();
        loading.catch(() => { loading = null; }); // so it can be tried again
      }
      return loading;
    }

    async function load() {
      if (data) return;
      app.loading('energy', 'Loading energy sites…');
      try {
        await fetchSites();
      } catch (error) {
        if (active) showMessage(`Energy sites could not load: ${error.message}. Show them again to retry.`);
      } finally {
        app.loading('energy', '');
      }
      if (active && data) {
        app.update();
        if (wanted) openRef(wanted);
        wanted = null;
      }
    }

    // A search narrows the sites until this is pressed or the visitor leaves.
    const clearMatch = byId('energy-clear');
    function setMatch(text) {
      match = text;
      clearMatch.hidden = !text;
      clearMatch.textContent = `Stop filtering by “${text}”`;
    }
    clearMatch.addEventListener('click', () => { setMatch(''); changed(); choice.focus(); });

    const changed = () => { shownCount = PAGE; app.update(); app.changed(); };
    choice.addEventListener('change', changed);
    status.addEventListener('change', changed);

    return {
      render,
      all: () => fetchSites().then(() => projects),
      open: openRef,
      // Operational is the starting view; "all" in an address means every status.
      filters: () => ({ group: choice.value, status: status.value === '0' ? '' : status.value || 'all', match }),
      set({ group, status: wantedStatus, match: words }) {
        setMatch(words);
        shownCount = PAGE;
        const key = group === 'battery' ? 'storage' : group; // the name in older links
        choice.value = key === 'any' || Object.hasOwn(GROUPS, key) ? key : '';
        status.value = wantedStatus === 'all' ? '' : (['1', '2'].includes(wantedStatus) ? wantedStatus : '0');
      },
      show(wanted) {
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
        setMatch('');
        choice.value = '';
        status.value = '0';
        shownCount = PAGE;
      }
    };
  }

  window.EnvEnergy = { connect };
})();
