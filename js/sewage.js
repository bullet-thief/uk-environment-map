/* Storm overflows, part of the Pollution section. Two separate things:
   "sites" is every overflow in England's latest yearly return, from the Environment Agency.
   "live" is what water companies' monitors say now. It is not validated, and it is never
   mixed with the yearly figures. Nothing downloads until one is chosen.
   A failed or out-of-date check must never look like "no spills". */
(function () {
  'use strict';

  const FILE = 'data/processed/sewage-sites.json';
  const PAGE = 60; // cards added to the list at a time
  const EVERY = 15 * 60 * 1000;
  const TIMEOUT = 20 * 1000;
  const STALE = 3 * 60 * 60 * 1000; // companies say they update at least hourly
  const HUB = 'https://experience.arcgis.com/experience/cb89b71c060f40d394dca026445da4bc';

  // [company, service, area]. These are the layers of the National Storm Overflow Hub's own map.
  const service = (path) => `${path}/FeatureServer/0/query`;
  const FEEDS = [
    ['Anglian Water', service('https://services3.arcgis.com/VCOY1atHWVcDlvlJ/arcgis/rest/services/stream_service_outfall_locations_view')],
    ['Northumbrian Water', service('https://services-eu1.arcgis.com/MSNNjkZ51iVh8yBj/arcgis/rest/services/Northumbrian_Water_Storm_Overflow_Activity_2_view')],
    ['Severn Trent Water', service('https://services1.arcgis.com/NO7lTIlnxRMMG9Gw/arcgis/rest/services/Severn_Trent_Water_Storm_Overflow_Activity')],
    ['South West Water', service('https://services-eu1.arcgis.com/OMdMOtfhATJPcHe3/arcgis/rest/services/NEH_outlets_PROD')],
    ['Southern Water', service('https://services-eu1.arcgis.com/6qJmARkS2dt2IjVA/arcgis/rest/services/SouthernWater_StormOverflowActivity_PROD_view')],
    ['Thames Water', service('https://services2.arcgis.com/g6o32ZDQ33GpCIu3/arcgis/rest/services/Thames_Water_Storm_Overflow_Activity_(Production)_view')],
    ['United Utilities', service('https://services5.arcgis.com/5eoLvR0f8HKb7HWP/arcgis/rest/services/United_Utilities_Storm_Overflow_Activity')],
    ['Wessex Water', service('https://services.arcgis.com/3SZ6e0uCvPROr4mS/arcgis/rest/services/Wessex_Water_Storm_Overflow_Activity')],
    ['Yorkshire Water', service('https://services-eu1.arcgis.com/1WqkK5cDKUbF0CkH/arcgis/rest/services/Yorkshire_Water_Storm_Overflow_Activity')],
    ['Scottish Water', service('https://services3.arcgis.com/SClJFeTjrkPbtMzT/arcgis/rest/services/Scottish_Water_Overflow_Map_Data')]
  ];
  // Field names and status codes, as each service defines them.
  const STREAM = { status: 'Status', updated: 'LastUpdated', start: 'StatusStart', id: 'Id', water: 'ReceivingWaterCourse', lat: 'Latitude', lon: 'Longitude', on: 1, offline: -1 };
  const SCOTTISH = { status: 'OVERFLOW_STATUS_ID', updated: 'LAST_TRANSMITTED_DATETIME', start: 'OVERFLOW_START_DATETIME', id: 'ASSET_ID', name: 'ASSET_NAME', water: 'RECEIVING_WATER', lat: 'DISCHARGE_OVERFLOW_LOCATION_LATITUDE', lon: 'DISCHARGE_OVERFLOW_LOCATION_LONGITUDE', on: 13, offline: 16 };

  const PIPE = '<svg class="symbol CLASS" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.500 4h19L12 21.500Z"/></svg>';
  const pipe = (name) => PIPE.replace('CLASS', name);
  // How many times an overflow spilled in the year.
  const STEPS = [1, 10, 30, 60];
  const BANDS = ['Did not spill', '1 to 9 spills', '10 to 29', '30 to 59', '60 or more'];
  const bandOf = (spills) => (spills === null ? 'spill-none' : `spill-${STEPS.filter((step) => spills >= step).length}`);

  const ABOUT_SITES = 'About these overflows';
  const byId = (id) => document.getElementById(id);
  const number = (value) => value.toLocaleString('en-GB');
  const times = (count, word) => `${number(count)} ${word}${count === 1 ? '' : 's'}`;
  const day = (date) => new Date(`${date}T12:00:00Z`)
    .toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const clock = (time) => new Date(time).toLocaleString('en-GB', {
    day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London',
    ...(new Date(time).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' })
  });

  // The services ignore capitals in questions but not in answers, and companies differ.
  function reader(attributes) {
    const lower = Object.fromEntries(Object.entries(attributes).map(([name, value]) => [name.toLowerCase(), value]));
    return (name) => (name ? lower[name.toLowerCase()] : undefined);
  }

  async function ask(url, query) {
    const response = await fetch(`${url}?${new URLSearchParams({ f: 'json', ...query })}`, { cache: 'no-cache', signal: AbortSignal.timeout(TIMEOUT) });
    if (!response.ok) throw new Error(`the server answered ${response.status}`);
    const body = await response.json();
    // These services can answer 200 with an error inside.
    if (body.error || !Array.isArray(body.features)) throw new Error('unexpected reply');
    return body.features.map(({ attributes }) => reader(attributes));
  }

  // One company: how many monitors are in each state, when it last updated, and what is discharging.
  async function check([company, url]) {
    const fields = company === 'Scottish Water' ? SCOTTISH : STREAM;
    const count = [
      { statisticType: 'count', onStatisticField: fields.status, outStatisticFieldName: 'n' },
      { statisticType: 'max', onStatisticField: fields.updated, outStatisticFieldName: 'newest' }
    ];
    const [states, firstActive] = await Promise.all([
      ask(url, { where: '1=1', groupByFieldsForStatistics: fields.status, outStatistics: JSON.stringify(count) }),
      ask(url, { where: `${fields.status}=${fields.on}`, outFields: '*', returnGeometry: 'false', resultRecordCount: 1000 })
    ]);
    const active = [...firstActive];
    const total = states.reduce((sum, get) => sum + get('n'), 0);
    const updated = Math.max(...states.map((get) => Number(get('newest')) || 0));
    if (!total || !updated) throw new Error('no monitors in the reply');
    const inState = (code) => states.filter((get) => get(fields.status) === code).reduce((sum, get) => sum + get('n'), 0);
    if (inState(fields.offline) === total) throw new Error('every monitor is offline');
    // In very wet weather there can be more than one page of them.
    while (active.length && active.length < inState(fields.on)) {
      const next = await ask(url, { where: `${fields.status}=${fields.on}`, outFields: '*', returnGeometry: 'false', resultRecordCount: 1000, resultOffset: active.length });
      if (!next.length) break;
      active.push(...next);
    }
    return {
      company, total, updated, on: inState(fields.on), offline: inState(fields.offline),
      stale: Date.now() - updated > STALE,
      active: active.map((get) => ({
        id: get(fields.id), company, name: get(fields.name) || '', water: get(fields.water) || '',
        lat: get(fields.lat), lon: get(fields.lon), start: get(fields.start)
      }))
    };
  }

  function connect(app) {
    const { make, showPanel, closePanel, showMessage } = app;
    const about = byId('sewage-about');

    let mode = ''; // 'sites', 'live' or ''
    let data = null; // the yearly file
    let sites = [];
    let loading = null;
    let failed = false; // the yearly file could not load
    let wanted = null; // an overflow to open once the file has arrived
    let shownCount = PAGE;
    let feeds = null; // one result per company, or null before the first check ends
    let checked = null;
    let request = 0;
    let timer = null;

    function link(text, href) {
      const node = make('a', '', text);
      node.href = href;
      node.target = '_blank';
      node.rel = 'noopener';
      node.append(make('span', 'visually-hidden', ' (opens in a new tab)'));
      return node;
    }

    function aware(...notes) {
      const box = make('div', 'be-aware');
      box.append(make('h3', '', 'Be aware'), ...notes.map((note) => make('p', '', note)));
      return box;
    }

    const elsewhere = () => {
      const line = make('p', 'panel-note');
      line.append('Not included: Wales and Northern Ireland. We did not find open data we can show on a map. See ',
        link('Natural Resources Wales’s yearly reports', 'https://www.naturalresourceswales.gov.uk/evidence-and-data/research-and-reports/water-reports/storm-overflow-spill-data-reports?lang=en'), ' and ',
        link('Northern Ireland Water’s monitors', 'https://www.niwater.com/about-your-water/storm-overflows/storm-event-duration-monitors'), '.');
      return line;
    };

    /* ---------- Every overflow, by year ---------- */

    const title = (site) => site.name || `Overflow ${site.id}`;
    const result = (site) => {
      if (site.spills === null) return `No spill figure for ${data.year}`;
      return site.spills ? `${times(site.spills, 'spill')} in ${data.year}` : `No spills recorded in ${data.year}`;
    };

    function yearlySource() {
      const line = make('p', 'panel-note');
      line.append('Source: ', link('storm overflow annual returns', 'https://environment.data.gov.uk/dataset/21e15f12-0df8-4bfc-b763-45226c16a8ac'),
        `, Environment Agency, revised ${day(data.published)}. Open Government Licence v3.0. © Environment Agency copyright and/or database right 2025. All rights reserved.`);
      return line;
    }

    const yearlyWarnings = () => aware(
      'A spill is counted in blocks of time, so one long discharge can count as several, and several short ones as one. The figures do not say how much sewage was released, or whether it did harm.',
      'Water companies supply these figures. The Environment Agency says they may contain errors, and a monitor can trigger by mistake.',
      'The weather in 2025 was unusually dry, which kept spills down.');

    function siteDetails(site) {
      const facts = make('dl', 'facts');
      facts.append(
        app.fact('Time spent spilling', site.hours === null ? '' : `${number(site.hours)} hours in total`),
        app.fact('Flows into', site.water),
        app.fact('Water company', site.company),
        app.fact('Monitor working', site.working === null ? '' : `${site.working}% of the year`, site.working !== null && site.working < 90 ? 'Under 90%, so some spills may have been missed.' : ''),
        app.fact('Reference', site.id));
      return [make('p', 'outcome', result(site)), facts, yearlyWarnings(), yearlySource(), EnvUpdates.note('sewage'), app.correctionLink(title(site))];
    }

    function open(site) {
      showPanel({ kind: 'overflow', id: `overflow:${site.id}`, title: title(site), content: siteDetails(site), opener: about, url: { overflow: site.id } });
    }

    function siteLegend() {
      const box = make('div');
      const list = make('ul');
      [...BANDS.map((label, index) => [`spill-${index}`, label]).reverse(), ['spill-none', 'No figure']].forEach(([name, label]) => {
        const row = make('li');
        row.innerHTML = pipe(name); // fixed SVG
        row.append(make('span', '', label));
        list.append(row);
      });
      box.append(make('p', 'legend-title', `Storm overflows in England, ${data.year}`), list,
        app.clusterNote('12 overflows', 'Several close together. Choose it to zoom in.'));
      return box;
    }

    function drawSites() {
      if (!app.map) return;
      app.legend('sewage', siteLegend());
      app.credit('sewage', ['Storm overflows: ', { text: 'Environment Agency', href: 'sources.html' }, `, ${data.year}, OGL v3`]);
      app.map.points('sewage', sites.filter((site) => site.lat !== null).map((site) => ({
        id: `overflow:${site.id}`, lat: site.lat, lon: site.lon, site,
        cls: 'pin-overflow', icon: pipe(bandOf(site.spills)),
        label: `${title(site)}, storm overflow. ${result(site)}`, title: `${title(site)}: ${result(site)}`
      })), {
        radius: 84,
        onPick: (item) => open(item.site),
        onStack: (items) => showPanel({
          kind: 'overflow', title: `${number(items.length)} overflows at this spot`, opener: about,
          content: items.slice(0, PAGE).flatMap(({ site }) => [make('h3', '', title(site)), make('p', '', `${result(site)}. ${site.company}.`)])
        }),
        cluster: () => ({ cls: 'cluster-overflow', noun: 'storm overflows', short: 'overflows' })
      });
    }

    function moreCards(all, build, intro) {
      const list = [intro, ...all.slice(0, shownCount).map(build)];
      if (all.length > shownCount) {
        const more = make('button', 'solid-button more', `Show ${Math.min(PAGE, all.length - shownCount)} more`);
        more.type = 'button';
        more.addEventListener('click', () => {
          const at = shownCount;
          shownCount += PAGE;
          app.update();
          const next = byId('list').querySelectorAll('.card')[at];
          if (next) { next.tabIndex = -1; next.focus(); }
        });
        list.push(more);
      }
      return list;
    }

    function siteCard(site) {
      const card = make('article', 'card card-compact');
      const button = make('button', 'text-button', 'Details');
      button.type = 'button';
      button.append(make('span', 'visually-hidden', ` for ${title(site)}`));
      button.addEventListener('click', () => open(site));
      card.append(make('h2', '', title(site)), make('p', 'place', [site.water, site.company].filter(Boolean).join(' · ')), make('p', '', result(site)), button);
      return card;
    }

    function renderSites() {
      if (failed) return { text: 'Storm overflows could not load. This does not mean there are none.', cards: [] };
      if (!data) return { text: 'Loading storm overflows…', cards: [] };
      drawSites();
      const unknown = sites.filter((site) => site.spills === null).length;
      const unplaced = sites.filter((site) => site.lat === null).length;
      const intro = make('div', 'list-intro');
      intro.append(make('p', '', `Every storm overflow in England in the ${data.year} return, most spills first.`), yearlySource(), EnvUpdates.note('sewage'), elsewhere());
      return {
        text: `${times(sites.length, 'storm overflow')} in England, ${data.year}. ${number(unknown)} have no spill figure${unplaced ? `, and ${unplaced} no map position` : ''}.`,
        cards: moreCards([...sites].sort((a, b) => (b.spills ?? -1) - (a.spills ?? -1)), siteCard, intro)
      };
    }

    async function loadSites() {
      failed = false;
      about.textContent = ABOUT_SITES;
      app.loading('sewage', 'Loading storm overflows…');
      try {
        if (!loading) {
          loading = (async () => {
            const response = await fetch(FILE, { cache: 'no-cache' });
            if (!response.ok) throw new Error(`the server answered ${response.status}`);
            const file = await response.json();
            sites = file.sites.map((row) => Object.fromEntries(file.columns.map((column, index) => [column, row[index]])));
            data = file;
          })();
          loading.catch(() => { loading = null; }); // so it can be tried again
        }
        await loading;
      } catch {
        if (mode === 'sites') {
          failed = true;
          about.textContent = 'Try loading the overflows again';
          app.update();
        }
      } finally {
        app.loading('sewage', '');
      }
      if (mode === 'sites' && data) {
        app.update();
        if (wanted) openId(wanted);
        wanted = null;
      }
    }

    function openId(id) {
      if (!data) { wanted = id; return; }
      const site = sites.find((item) => item.id === id);
      if (!site) { showMessage('That overflow is not in the latest yearly return.'); return; }
      open(site);
      if (app.map && site.lat !== null) app.map.reveal(site.lat, site.lon, 12);
    }

    /* ---------- Now ---------- */

    const fresh = () => feeds.filter((feed) => !feed.failed && !feed.stale);
    const left = () => feeds.filter((feed) => feed.failed || feed.stale);
    const activeNow = () => fresh().flatMap((feed) => feed.active);
    const names = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0]);

    function liveText() {
      if (!feeds) return 'Checking storm overflows…';
      const usable = fresh();
      if (!usable.length) return 'Live overflow status could not load, or is out of date. This does not mean there are no spills.';
      const missing = left();
      const count = usable.reduce((sum, feed) => sum + feed.on, 0);
      const gap = missing.length ? ` No current data from ${names(missing.map((feed) => feed.company))}.` : '';
      const lead = count
        ? `At least ${times(count, 'overflow')} reported as spilling in the latest readings`
        : `No spills in the latest readings from the ${usable.length} companies we could check`;
      const offline = usable.reduce((sum, feed) => sum + feed.offline, 0);
      const silent = offline ? ` ${times(offline, 'monitor')} sending no data.` : '';
      return `${lead}, England and Scotland. Not validated.${silent} Checked ${clock(checked)}.${gap}`;
    }

    function companyList() {
      const list = make('dl', 'facts');
      feeds.forEach((feed) => {
        if (feed.failed) { list.append(app.fact(feed.company, 'Could not check', 'This does not mean there are no spills.')); return; }
        const updated = `Its data was last updated ${clock(feed.updated)}.`;
        if (feed.stale) { list.append(app.fact(feed.company, 'Out of date, so not counted', updated)); return; }
        list.append(app.fact(feed.company, `${number(feed.on)} of ${number(feed.total)} spilling`,
          `${feed.offline ? `${times(feed.offline, 'monitor')} sending no data, so we cannot tell. ` : ''}${updated}`));
      });
      return list;
    }

    function liveNotes() {
      const source = make('p', 'panel-note');
      source.append('Sources: ', link('National Storm Overflow Hub', HUB), ` (${names(FEEDS.map(([company]) => company).filter((company) => company !== 'Scottish Water'))}), CC BY 4.0. Scotland: `,
        link('Scottish Water', 'https://www.arcgis.com/home/item.html?id=b5124ddad99e4dff98d56df83cf65ac3'), ', © Scottish Water.');
      return [aware(
        'This comes straight from the companies’ monitors and has not been validated. A monitor can trigger by mistake.',
        'Scottish Water says its data should not be read as real-time conditions, or as confirmation of pollution. It is refreshed about once an hour.',
        'Some overflows in England are missing. Dŵr Cymru Welsh Water runs 122, mostly in Cheshire and Herefordshire, and we found no open live data for them.',
        'It is not a guide to whether water is safe for swimming.',
        'It is separate from the yearly figures and cannot be compared with them. Not every overflow in Scotland has a monitor.'), source, elsewhere()];
    }

    function liveDetails(item) {
      const facts = make('dl', 'facts');
      facts.append(app.fact('Since', item.start ? clock(item.start) : ''), app.fact('Flows into', item.water),
        app.fact('Water company', item.company), app.fact('Reference', item.id));
      return [make('p', 'outcome is-long', 'Reported as spilling when last checked'), facts, make('p', 'panel-note', `Checked ${clock(checked)}.`), ...liveNotes()];
    }
    const liveTitle = (item) => item.name || (item.water ? `Overflow into ${item.water}` : `Overflow ${item.id}`);
    const openLive = (item) => showPanel({ kind: 'live-overflow', id: `live:${item.company}:${item.id}`, title: liveTitle(item), content: liveDetails(item), opener: about });

    function showAbout() {
      if (mode === 'sites') {
        if (!data) return;
        showPanel({ kind: 'sewage', title: 'Storm overflows', opener: about, content: [
          make('p', 'panel-intro', 'Storm overflows release untreated sewage and rainwater into rivers and the sea, usually when heavy rain fills the sewers. Each marker is one overflow, shaded by how many times it spilled.'),
          yearlyWarnings(), yearlySource(), EnvUpdates.note('sewage'), elsewhere()] });
        return;
      }
      const again = make('button', 'solid-button', 'Check again');
      again.type = 'button';
      again.addEventListener('click', refresh);
      showPanel({ kind: 'sewage', title: 'Latest overflow readings', opener: about, content: [make('p', 'panel-intro', liveText()), ...(feeds ? [companyList()] : []), again, ...liveNotes()] });
    }

    function liveLegend() {
      const box = make('div');
      const list = make('ul');
      const row = make('li');
      row.innerHTML = pipe('spill-now');
      row.append(make('span', '', 'Reported as spilling'));
      list.append(row);
      box.append(make('p', 'legend-title', 'Latest readings, not validated'), list);
      const missing = feeds ? left() : [];
      if (missing.length) box.append(make('p', 'legend-warn', `No current data from ${names(missing.map((feed) => feed.company))}.`));
      box.append(make('p', 'legend-note', 'Not included: Wales, Northern Ireland, and Dŵr Cymru Welsh Water’s overflows in England.'));
      return box;
    }

    function renderLive() {
      if (app.map) {
        app.legend('sewage', liveLegend());
        app.credit('sewage', ['Live overflows: ', { text: 'water companies via Stream, CC BY 4.0, and © Scottish Water', href: 'sources.html' }]);
        app.map.points('sewage', (feeds ? activeNow() : []).filter((item) => typeof item.lat === 'number' && typeof item.lon === 'number').map((item) => ({
          id: `live:${item.company}:${item.id}`, lat: item.lat, lon: item.lon, item,
          cls: 'pin-overflow', icon: pipe('spill-now'), label: `${liveTitle(item)}, ${item.company}. Reported as spilling`, title: liveTitle(item)
        })), {
          radius: 66,
          onPick: (point) => openLive(point.item),
          onStack: (points) => showPanel({
            kind: 'live-overflow', title: `${points.length} overflows at this spot`, opener: about,
            content: points.flatMap(({ item }) => [make('h3', '', liveTitle(item)), make('p', '', `${item.company}. Since ${item.start ? clock(item.start) : 'an unknown time'}.`)])
          }),
          cluster: () => ({ cls: 'cluster-overflow', noun: 'overflows reported as spilling', short: 'overflows' })
        });
      }
      const intro = make('div', 'list-intro');
      if (feeds) intro.append(companyList());
      intro.append(...liveNotes());
      return {
        text: liveText(),
        cards: moreCards(feeds ? activeNow().sort((a, b) => (b.start || 0) - (a.start || 0)) : [], (item) => {
          const card = make('article', 'card card-compact');
          card.append(make('h2', '', liveTitle(item)), make('p', 'place', item.company), make('p', '', `Reported as spilling${item.start ? ` since ${clock(item.start)}` : ''}`));
          return card;
        }, intro)
      };
    }

    async function refresh() {
      request += 1;
      const mine = request;
      app.loading('sewage', 'Checking storm overflows…');
      const results = await Promise.allSettled(FEEDS.map(check));
      if (mine !== request || mode !== 'live') return;
      app.loading('sewage', '');
      feeds = results.map((outcome, index) => (outcome.status === 'fulfilled' ? outcome.value : { company: FEEDS[index][0], failed: true }));
      checked = Date.now();
      app.update();
      if (app.openKind() === 'sewage') {
        const inPanel = byId('panel').contains(document.activeElement);
        showAbout();
        if (inPanel) byId('panel-title').focus({ preventScroll: true });
      }
    }

    /* ---------- Turning on and off ---------- */

    function stop() {
      request += 1;
      clearInterval(timer);
      app.loading('sewage', '');
      if (['overflow', 'live-overflow', 'sewage'].includes(app.openKind())) closePanel({ returnFocus: false });
      if (app.map) app.map.removePoints('sewage');
      app.legend('sewage', null);
      app.credit('sewage', null);
      // Old readings must not come back as if they were current.
      feeds = null;
      checked = null;
      wanted = null;
      failed = false;
      shownCount = PAGE;
    }

    about.addEventListener('click', () => {
      if (failed) {
        loadSites();
        app.update();
        return;
      }
      if (app.openKind() === 'sewage') closePanel();
      else showAbout();
    });
    document.addEventListener('visibilitychange', () => {
      if (mode === 'live' && !document.hidden && (!checked || Date.now() - checked > EVERY)) refresh();
    });

    return {
      render: () => (mode === 'live' ? renderLive() : renderSites()),
      open: openId,
      show(next) {
        if (next === mode) return;
        about.hidden = !next;
        about.textContent = next === 'live' ? 'See each company' : ABOUT_SITES;
        stop();
        mode = next;
        if (mode === 'sites') loadSites();
        if (mode === 'live') {
          refresh();
          timer = setInterval(refresh, EVERY);
        }
      }
    };
  }

  window.EnvSewage = { connect };
})();
