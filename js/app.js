/* Map, filters, search, list view and side panel. */
(function () {
  'use strict';

  const NOT_FOUND = 'Not found';

  // Shapes are drawn in a 24 x 24 box. Colours live in styles.css.
  // `map` says what a section shows when it has no researched places.
  const SQUARE = '<rect x="3.5" y="3.5" width="17" height="17"/>';
  const SECTIONS = {
    Wildlife: { shape: '<path d="M12 1.5 22.5 12 12 22.5 1.5 12Z"/>' },
    Pollution: { shape: SQUARE, map: 'Fly-tipping in England' },
    Climate: { shape: '<path d="M12 2.5 22.5 21h-21Z"/>', map: 'Emissions per person.' },
    Projects: { shape: '<circle cx="12" cy="12" r="9"/>' }
  };

  // Kinds that do not use their section's own shape. The colour is always the section's.
  // Land takes its shape from its category.
  const KINDS = { 'Litter initiative': SQUARE, Building: '<path d="M12 2 22 10v12H2V10Z"/>' };

  // Addresses from before the four sections: [section, whether energy sites were on].
  const OLD_LAYERS = {
    projects: ['Projects'], buildings: ['Projects'], wildlife: ['Wildlife'], land: ['Wildlife'],
    litter: ['Pollution'], weather: ['Climate'], energy: ['Climate', true]
  };

  // Every land category gets the same size and colour. Only the shape differs.
  const CATEGORIES = {
    'Protection or restoration': '<path d="M7 3h10l5.5 9L17 21H7L1.5 12Z"/>',
    'Development or extraction': '<path d="M8.5 2h7v6.500H22v7h-6.500V22h-7v-6.500H2v-7h6.500Z"/>',
    'Disputed': '<path d="M2 3l10 7 10-7v18l-10-7-10 7Z"/>',
    'Purpose not stated': '<path d="M2 18a10 11 0 0 1 20 0Z"/>'
  };

  // How the categories are shown. Must match build_entries.py.
  const CATEGORY_LABELS = { 'Protection or restoration': 'Land bought or given for nature', Disputed: 'Land under threat' };
  const categoryLabel = (name) => CATEGORY_LABELS[name] || name;

  // Where "Report a correction" goes.
  const ISSUES_URL = 'https://github.com/bullet-thief/uk-environment-map/issues';
  const STAGES = { planned: 'Planned', 'under construction': 'Under construction', complete: 'Complete' };
  const longDate = (date) => date && new Date(`${date}T12:00:00Z`)
    .toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

  const COST_NOTES = {
    'Total': 'This is the total cost.',
    'Grant': 'This is a grant, not the total cost.',
    "One funder's share": 'This is one funder’s share, not the total cost.',
    'Not stated': 'We have not confirmed whether this is the total cost.'
  };

  const byId = (id) => document.getElementById(id);
  const panel = byId('panel');

  // Must match the bottom sheet rule in styles.css.
  const sheetQuery = window.matchMedia('(max-width: 720px), (max-height: 500px)');
  const calmQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

  let map = null; // from map.js
  let shading = null; // official statistics, from shading.js
  let floods = null; // live warnings, from floods.js
  let climate = null; // region charts, from climate.js
  let sightings = null; // species squares, from sightings.js
  let energy = null; // energy sites, from energy.js
  let renewables = null; // the UK renewables trend, from renewables.js
  let trends = null; // UK species trends, from trends.js
  let sewage = null; // storm overflows, from sewage.js
  let search = null; // the search box, from search.js
  let data = { places: [], national: [] };
  let section = null; // a key of SECTIONS, or null for all
  let sites = false; // Climate only: showing energy sites instead of emissions and floods
  let water = ''; // Pollution only: '' for fly-tipping, 'council', 'sites' or 'live' for sewage
  let category = null; // a land news category, or null for all
  let openPanel = null; // { kind, id, opener, url, onClose } while the panel is open
  let applying = false; // true while an address is being followed, so it is not rewritten
  let started = false;
  let hidSidebar = false; // the drawer closed the menu to make room

  /* ---------- Building blocks ---------- */

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const colourOf = (name) => `in-${name.toLowerCase()}`; // sets the section colour in styles.css

  // data.js only lets known sections, kinds and categories through, so no CSV text reaches innerHTML.
  function symbol({ section: name, kind, category: type }) {
    return `<svg class="symbol ${colourOf(name)}" viewBox="0 0 24 24" aria-hidden="true">${CATEGORIES[type] || KINDS[kind] || SECTIONS[name].shape}</svg>`;
  }

  // What an entry is, in a few words. UK-wide figures have no kind.
  const kindLabel = (entry) => (entry.kind === 'Land' ? categoryLabel(entry.category) : entry.kind);

  function fillLabel(node, entry) {
    node.innerHTML = symbol(entry);
    node.append(make('span', '', kindLabel(entry) || entry.section));
    return node;
  }

  function showMessage(title, items = []) {
    const box = make('div', 'message');
    const dismiss = make('button', 'text-button', 'Dismiss');
    dismiss.type = 'button';
    dismiss.addEventListener('click', () => box.remove());
    box.append(make('p', '', title));
    if (items.length) {
      const list = make('ul');
      items.forEach((item) => list.append(make('li', '', item)));
      box.append(list);
    }
    box.append(dismiss);
    byId('messages').append(box);
  }

  function fact(term, value, note) {
    const group = make('div', 'fact');
    group.append(make('dt', '', term));
    group.append(make('dd', value ? '' : 'missing', value || NOT_FOUND));
    if (note) group.append(make('dd', 'fact-note', note));
    return group;
  }

  function sourceFact({ name, sources }) {
    const group = make('div', 'fact');
    group.append(make('dt', '', sources.length > 1 ? 'Sources' : 'Source'));
    sources.forEach((source) => {
      const line = make('dd');
      const link = make('a', '', new URL(source).hostname.replace(/^www\./, ''));
      link.href = source;
      link.target = '_blank';
      link.rel = 'noopener';
      link.append(make('span', 'visually-hidden', ` source for ${name} (opens in a new tab)`));
      line.append(link);
      group.append(line);
    });
    return group;
  }

  function correctionLink(name) {
    const line = make('p', 'correction');
    const link = make('a', '', 'Report a correction');
    if (ISSUES_URL) {
      link.href = `${ISSUES_URL}/new?title=${encodeURIComponent(`Correction: ${name}`)}`;
      link.target = '_blank';
      link.rel = 'noopener';
    } else {
      link.href = 'corrections.html';
    }
    link.append(make('span', 'visually-hidden', ` to ${name}`));
    line.append(link);
    return line;
  }

  /* Every entry reads in the same order: the result, what was done, the cost, then the
     rest, with the caveat, source and date last. Must match scripts/build_entries.py. */

  // What was found, in large type. A missing result is an ordinary line, never a big "Not found".
  const outcomeOf = (entry) => (entry.kind === 'Building' ? entry.measured_result : entry.result) || '';

  // Land news and buildings say what was done. `what` is an optional column for the rest.
  const doneOf = (entry) => entry.what || (entry.kind === 'Land' ? entry.summary : entry.features) || '';

  // Targets and measured results are always separate lines.
  function buildingFacts(entry) {
    return [
      fact('Design target or prediction', entry.design_target, entry.design_target && 'Not a measurement.'),
      fact('Certification', entry.certification),
      fact('Type and stage', [entry.type, STAGES[entry.status].toLowerCase()].filter(Boolean).join(', ')),
      fact('Developer or client', entry.developer)
    ];
  }

  function landFacts(entry) {
    // A planning decision has no buyer, seller or price, so say that once.
    const sale = [entry.buyer, entry.seller, entry.price];
    const noSale = sale.every((value) => /^not a sale/i.test(value));
    return [
      ...(noSale
        ? [fact('Buyer, seller and price', [...sale].sort((a, b) => b.length - a.length)[0])]
        : [fact('Price', entry.price), fact('Buyer', entry.buyer), fact('Seller', entry.seller)]),
      fact('Area', entry.area_ha && `${Number(entry.area_ha).toLocaleString('en-GB')} hectares`),
      fact('Stated purpose', entry.purpose),
      fact('Concerns raised, and by whom', entry.concerns),
      fact('Response', entry.response),
      fact('Date', longDate(entry.date))
    ];
  }

  // Only entries that need attention get a label.
  function flags(entry) {
    return [
      ...(entry.verified ? [] : [make('p', 'status', 'Not yet checked')]),
      ...(entry.draft ? [make('p', 'status is-draft', 'Draft, not approved')] : [])
    ];
  }

  function quietLine(entry) {
    const date = longDate(entry.date_checked);
    const sources = entry.sources.length > 1 ? 'sources' : 'source';
    if (!entry.verified) return `Hand-researched. Not yet checked against its ${sources}.${date ? ` Last looked at ${date}.` : ''}`;
    return `Hand-researched and checked against its ${sources}${date ? `, ${date}` : ''}.`;
  }

  // The same details are used by the side panel, the list and the UK-wide panel.
  function details(entry) {
    const outcome = outcomeOf(entry);
    const done = doneOf(entry);
    const facts = make('dl', 'facts');
    if (!outcome && entry.kind !== 'Land') facts.append(fact('Result', ''));
    // Only researched places have a cost column. Land has a price instead.
    if (entry.cost !== undefined) facts.append(fact('Cost', entry.cost, entry.cost && COST_NOTES[entry.cost_type]));
    if (entry.kind === 'Building') facts.append(...buildingFacts(entry));
    if (entry.kind === 'Land') facts.append(...landFacts(entry));
    facts.append(fact('Be aware', entry.caveat || 'Nothing noted'), sourceFact(entry));
    return [
      ...flags(entry),
      ...(outcome ? [make('p', `outcome${outcome.length > 60 ? ' is-long' : ''}`, outcome)] : []),
      ...(done ? [make('p', 'done', done)] : []),
      facts,
      make('p', 'quiet', quietLine(entry)),
      correctionLink(entry.name)
    ];
  }

  function card(entry, headingTag) {
    const article = make('article', `card ${colourOf(entry.section)}`);
    article.append(fillLabel(make('p', 'kind'), entry));
    article.append(make(headingTag, '', entry.name));
    if (entry.place) article.append(make('p', 'place', entry.place));
    article.append(...details(entry));
    return article;
  }

  /* ---------- Side panel ---------- */

  // Panels take room from the map and never cover it. On phones they are sheets at
  // the bottom; on most desktop windows the left column makes way for them.
  const narrowQuery = window.matchMedia('(max-width: 1499px)');
  const isSheet = () => sheetQuery.matches;

  function setSidebar(isShown) {
    document.body.classList.toggle('no-sidebar', !isShown);
    byId('side-show').hidden = isShown;
  }

  function setTall(element, grip, isTall) {
    element.classList.toggle('is-tall', isTall);
    byId(grip).setAttribute('aria-expanded', String(isTall));
  }

  // Tap a grip to change a sheet's height, or swipe it up or down.
  function connectGrip(element, gripId, onDismiss) {
    const grip = byId(gripId);
    let startY = null;
    let swiped = false;

    grip.addEventListener('pointerdown', (event) => {
      startY = event.clientY;
      swiped = false;
      grip.setPointerCapture(event.pointerId);
    });
    grip.addEventListener('pointerup', (event) => {
      if (startY === null) return;
      const distance = event.clientY - startY;
      startY = null;
      if (Math.abs(distance) < 30) return;
      swiped = true;
      if (distance < 0) setTall(element, gripId, true);
      else if (element.classList.contains('is-tall')) setTall(element, gripId, false);
      else onDismiss();
    });
    grip.addEventListener('pointercancel', () => { startY = null; });
    grip.addEventListener('click', () => {
      if (!swiped) setTall(element, gripId, !element.classList.contains('is-tall'));
      swiped = false;
    });
  }

  // onShown runs once the panel is in place; onClose when it closes or is replaced.
  function showPanel({ kind, title, label, content, id, at, opener, url, onShown, onClose }) {
    if (openPanel && openPanel.onClose) openPanel.onClose();
    // Closing should return to the whole UK if that is what was showing before.
    const wasHome = openPanel ? openPanel.wasHome : Boolean(map && map.isHome());
    openPanel = { kind, id, opener: opener || document.activeElement, url, onClose, wasHome };

    byId('panel-layer').replaceChildren();
    if (label) fillLabel(byId('panel-layer'), label);
    panel.className = `panel ${label || section ? colourOf(label ? label.section : section) : ''}`;
    byId('panel-title').textContent = title;
    byId('panel-body').replaceChildren(...content);
    byId('open-about').setAttribute('aria-expanded', String(kind === 'about'));

    panel.hidden = false;
    document.body.classList.add('has-panel');
    setTall(panel, 'panel-grip', false);
    panel.scrollTop = 0;
    if (!isSheet() && narrowQuery.matches && !document.body.classList.contains('no-sidebar')) {
      hidSidebar = true;
      setSidebar(false);
    }
    if (isSheet() && at) byId('view').scrollIntoView({ block: 'start' }); // the map shows above the sheet
    if (map) {
      map.select(id || null);
      // Wait for the map to take up its new size before moving to the place.
      if (at) requestAnimationFrame(() => requestAnimationFrame(() => map.reveal(...at)));
    }
    if (onShown) requestAnimationFrame(() => requestAnimationFrame(onShown));
    byId('panel-title').focus({ preventScroll: true });
    writeUrl(Boolean(url));
  }

  function closePanel({ returnFocus = true } = {}) {
    if (!openPanel) return;
    const { id, opener, onClose, wasHome } = openPanel;
    if (onClose) onClose();
    openPanel = null;
    panel.hidden = true;
    document.body.classList.remove('has-panel');
    byId('open-about').setAttribute('aria-expanded', 'false');
    if (hidSidebar) { hidSidebar = false; setSidebar(true); }
    if (map) {
      map.select(null);
      if (wasHome) requestAnimationFrame(() => requestAnimationFrame(() => map.home()));
    }
    writeUrl();
    const target = (id && map && map.elementFor(id)) || (opener && opener !== document.body && opener.isConnected ? opener : byId('main'));
    if (returnFocus) target.focus({ preventScroll: true });
  }

  const slug = (text) => simplify(text).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  // `zoom` is how close to go, or nothing to stay at the same distance.
  function showEntry(entry, zoom) {
    showPanel({
      kind: 'entry',
      title: entry.name,
      label: entry,
      id: entry.id,
      at: [entry.lat, entry.lon, zoom],
      url: { entry: entry.id },
      content: [
        make('p', 'place', entry.place),
        ...details(entry),
        make('p', 'panel-note', 'The marker position is approximate.')
      ]
    });
  }

  function nationalContent() {
    const entries = data.national.filter((entry) => !section || entry.section === section);
    const scope = section
      ? `Showing one section: ${section}.`
      : 'These figures cover the whole UK or one or more of its nations, so they are not on the map.';
    const content = [make('p', 'panel-intro', scope)];
    if (!entries.length) content.push(make('p', '', 'There are no UK-wide figures for this section yet.'));
    return [...content, ...entries.map((entry) => card(entry, 'h3'))];
  }

  function showNational() {
    showPanel({
      kind: 'national',
      title: 'UK-wide figures',
      content: nationalContent(),
      url: { panel: 'national' }
    });
  }

  function showAbout() {
    const content = byId('about-text').content.cloneNode(true);
    const all = [...data.places, ...data.national];
    const checked = all.filter((entry) => entry.verified).length;
    content.querySelector('#about-checked').textContent =
      `${checked} of ${all.length} entries have been checked against their source so far.`;
    const body = make('div', 'about');
    body.append(content);
    showPanel({ kind: 'about', title: 'About this map', content: [body], opener: byId('open-about'), url: { panel: 'about' } });
  }

  function togglePanel(kind, show) {
    if (openPanel && openPanel.kind === kind) closePanel();
    else show();
  }

  /* ---------- Filters and list ---------- */

  // Ignores capitals and accents.
  const simplify = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  // Energy sites and storm overflows replace the researched places in the list.
  const ownList = () => sites || ['sites', 'live'].includes(water);

  const matching = (entries) => entries.filter((entry) => (!section || entry.section === section)
    && (!category || entry.category === category));
  const matchingPlaces = () => matching(data.places);
  const count = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`;

  function describeResults(found) {
    const isEmpty = section && !data.places.some((entry) => entry.section === section);
    let text = section
      ? `${found} of ${count(data.places.length, 'researched place')}`
      : `Emissions per person, and ${count(data.places.length, 'researched place')}`;
    if (!section && (!byId('list').hidden || !shading.current())) text = `All ${count(data.places.length, 'researched place')}`;
    byId('results-action').hidden = !section;
    if (isEmpty) {
      const shows = water === 'council' ? 'Sewage spills per storm overflow in England' : SECTIONS[section].map;
      const parts = byId('list').hidden && shading.current() ? [shows] : [];
      if (byId('list').hidden && section === 'Climate' && floods) parts.push(floods.caption());
      const onMap = parts.join(' ');
      text = onMap || `No single places are listed under ${section}.${byId('list').hidden ? '' : ' The list shows UK-wide figures.'}`;
    }
    if (byId('results').textContent !== text) byId('results').textContent = text;
  }

  // A section's researched markers can be hidden while areas are shaded. The home map always has them.
  const markersWanted = () => !(section && shading.current() && !byId('show-markers').checked);

  // With every section on the map, a marker says only which section it belongs to.
  const lookOf = (entry) => (section ? entry : { section: entry.section });
  const HOME_NAMES = { Wildlife: 'Wildlife and land' };

  // Explains the labels that stand for several markers.
  function clusterNote(example, text) {
    const note = make('p', 'legend-note');
    const sample = make('span', 'cluster', example);
    sample.setAttribute('aria-hidden', 'true');
    note.append(sample, ` ${text}`);
    return note;
  }

  // Which symbol means what, for the places on the map now.
  function placesKey(entries) {
    if (!entries.length) return null;
    const box = make('div');
    const list = make('ul');
    const kinds = new Map(entries.map((entry) => [section ? kindLabel(entry) : HOME_NAMES[entry.section] || entry.section, entry]));
    [...kinds].sort(([a], [b]) => a.localeCompare(b)).forEach(([label, entry]) => {
      const row = make('li');
      row.innerHTML = symbol(lookOf(entry));
      row.append(make('span', '', label));
      list.append(row);
    });
    box.append(make('p', 'legend-title', 'Researched places'), list);
    if (entries.length > 1) box.append(clusterNote('3 places', 'Several close together. Choose it to zoom in.'));
    return box;
  }

  function drawPlaces(matches) {
    if (!map) return;
    setLegend('places', placesKey(markersWanted() ? matches : []));
    map.points('places', (markersWanted() ? matches : []).map((entry) => ({
      id: entry.id,
      lat: entry.lat,
      lon: entry.lon,
      entry,
      cls: 'pin-place',
      icon: symbol(lookOf(entry)),
      label: `${entry.name}, ${entry.place}. ${entry.section}, ${kindLabel(entry)}`,
      title: `${entry.name}, ${entry.place}`
    })), {
      radius: 66,
      onPick: (item) => showEntry(item.entry),
      onStack: (items) => showPanel({
        kind: 'stack',
        title: `${items.length} places here`,
        content: items.map((item) => card(item.entry, 'h3'))
      }),
      cluster: () => ({ cls: 'cluster-place', noun: 'researched places', short: 'places' })
    });
  }

  // The chosen section applies to the map and the list together.
  function update() {
    const matches = matchingPlaces();
    drawPlaces(matches);
    if (ownList()) {
      // Energy sites and overflows come from their own files, so they write their own list and count.
      const shown = sites ? energy.render() : sewage.render();
      byId('list').replaceChildren(...shown.cards);
      byId('results').textContent = shown.text;
      byId('results-action').hidden = false;
    } else {
      // A section's list leads with its UK-wide figures.
      const figures = section && !category ? matching(data.national) : [];
      byId('list').replaceChildren(...[...figures, ...matches].map((entry) => card(entry, 'h2')));
      describeResults(matches.length);
    }
  }

  function setCategory(value) {
    category = value;
    byId('land-bar').querySelectorAll('button').forEach((button) => {
      button.setAttribute('aria-pressed', String((button.dataset.category || null) === value));
    });
  }

  function drawCategories() {
    const used = Object.keys(CATEGORIES).filter((name) => data.places.some((entry) => entry.category === name));
    const buttons = ['', ...used].map((name) => {
      const button = make('button');
      button.type = 'button';
      button.dataset.category = name;
      if (name) button.innerHTML = symbol({ section: 'Wildlife', kind: 'Land', category: name });
      button.append(make('span', '', name ? categoryLabel(name) : 'All wildlife and land places'));
      button.addEventListener('click', () => {
        setCategory(name || null);
        update();
        writeUrl();
      });
      return button;
    });
    byId('land-bar').replaceChildren(...buttons);
  }

  // The section's UK-wide figures, shown first because they are the overall picture.
  function drawLead() {
    const figures = section ? data.national.filter((entry) => entry.section === section) : [];
    byId('lead').hidden = !figures.length || ownList();
    byId('lead').replaceChildren(make('h2', '', 'The bigger picture'), ...figures.map((entry) => {
      const button = make('button');
      button.type = 'button';
      button.append(make('strong', '', entry.name), entry.result);
      button.addEventListener('click', showNational);
      return button;
    }));
  }

  // What the map is for: a section, one of the maps inside it, or null for everything.
  const currentView = () => {
    if (sites) return 'Sites';
    if (water) return water === 'council' ? 'Sewage' : 'Overflows';
    return section;
  };

  function setSection(name, { energySites = false, sewageMap = '' } = {}) {
    section = name;
    sites = energySites && name === 'Climate';
    water = name === 'Pollution' ? sewageMap : '';
    setCategory(null);
    document.body.classList.toggle('in-section', Boolean(section));
    byId('headlines').hidden = Boolean(section);
    byId('browse').hidden = !section;
    byId('browse').className = `browse ${section ? colourOf(section) : ''}`;
    byId('section-title').textContent = section || '';
    byId('land-bar').hidden = section !== 'Wildlife';
    byId('climate-bar').hidden = section !== 'Climate';
    byId('climate-map').hidden = section !== 'Climate';
    byId('show-emissions').setAttribute('aria-pressed', String(!sites));
    byId('show-sites').setAttribute('aria-pressed', String(sites));
    byId('pollution-map').hidden = section !== 'Pollution';
    byId('pollution-map').querySelectorAll('button').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.water === water));
    });
    byId('map-bar').hidden = !shading.belongsTo(section);
    byId('sections').querySelectorAll('a').forEach((link) => {
      if (link.dataset.section === section) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    if (openPanel && ['entry', 'stack'].includes(openPanel.kind)) closePanel({ returnFocus: false });
    drawLead();
    energy.show(sites);
    sewage.show(['sites', 'live'].includes(water) ? water : '');
    update();
    shading.viewChanged(currentView());
    floods.viewChanged(currentView());
    climate.sectionChanged(section);
    renewables.sectionChanged(section);
    sightings.sectionChanged(section);
    trends.sectionChanged(section);
    if (openPanel && openPanel.kind === 'national') byId('panel-body').replaceChildren(...nationalContent());
    writeUrl();
  }

  function drawSections() {
    byId('sections').querySelectorAll('a').forEach((link) => {
      link.href = address({ section: link.dataset.section.toLowerCase() }); // keeps a preview of drafts on
    });
    drawCategories();
  }

  function setView(view) {
    const isList = view === 'list';
    if (openPanel && openPanel.kind === 'entry') closePanel({ returnFocus: false });
    byId('list').hidden = !isList;
    // The map keeps its size while hidden, so it is ready when shown again.
    byId('map').classList.toggle('is-hidden', isList);
    document.body.classList.toggle('is-list', isList);
    byId('view-map').setAttribute('aria-pressed', String(!isList));
    byId('view-list').setAttribute('aria-pressed', String(isList));
    if (!ownList()) describeResults(matchingPlaces().length);
    writeUrl();
  }

  /* ---------- Layout and loading ---------- */

  // Phones read down the page: sections, controls, map, key, then the figures. The parts really
  // move, so that keyboard and screen reader order matches what is on screen.
  function arrange() {
    if (isSheet()) {
      byId('before-map').append(byId('browse'));
      byId('after-map').append(byId('legend'), byId('flood-bar'), byId('headlines'), byId('lead'), byId('actions'));
    } else {
      byId('view').append(byId('legend'));
      byId('land-bar').before(byId('flood-bar'));
      byId('sidebar').append(byId('browse'), byId('lead'), byId('headlines'), byId('actions'));
    }
  }

  // Room around the UK. The right side is for the key. Must match .map-outline in styles.css.
  function padding() {
    const right = isSheet() ? 0 : Math.min(200, byId('map').clientWidth * 0.28);
    return { top: 12, bottom: 12, left: 12, right: 12 + right };
  }

  const tasks = new Map([['map', 'Loading the map…']]);
  function loading(id, text) {
    if (text) tasks.set(id, text);
    else tasks.delete(id);
    byId('map-loading').textContent = [...tasks.values()].pop() || '';
  }

  /* ---------- Key and credits ---------- */

  const keys = new Map(); // one key per thing on the map
  function setLegend(id, node) {
    if (node) keys.set(id, node);
    else keys.delete(id);
    byId('legend-body').replaceChildren(...keys.values());
    byId('legend').hidden = !keys.size;
  }

  const notes = new Map();
  const BASE_CREDIT = [
    { text: 'OpenFreeMap', href: 'https://openfreemap.org' }, ' © ', { text: 'OpenMapTiles', href: 'https://openmaptiles.org' },
    ' Data from ', { text: 'OpenStreetMap', href: 'https://www.openstreetmap.org/copyright' }, '. UK outline: ',
    { text: 'ONS', href: 'https://geoportal.statistics.gov.uk/' }, ', ',
    { text: 'OGL v3', href: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/' },
    '. Contains OS data © Crown copyright and database right 2024'
  ];
  function drawCredits() {
    byId('credits').replaceChildren(...[BASE_CREDIT, ...notes.values()].map((parts) => {
      const line = make('span');
      parts.forEach((part) => {
        if (typeof part === 'string') { line.append(part); return; }
        const link = make('a', '', part.text);
        link.href = part.href;
        link.translate = false; // names of organisations
        line.append(link);
      });
      return line;
    }));
  }
  function setCredit(id, parts) {
    if (parts) notes.set(id, parts);
    else notes.delete(id);
    drawCredits();
  }

  /* ---------- Shareable addresses ---------- */

  // An address on this page, keeping the preview of drafts if it is on.
  function address(parts) {
    const query = new URLSearchParams();
    const preview = new URLSearchParams(location.search).get('preview');
    if (preview) query.set('preview', preview);
    Object.entries(parts).forEach(([name, value]) => { if (value) query.set(name, value); });
    return String(query) ? `?${query}` : './';
  }

  // Changes what is shown and adds one history entry, so Back undoes it.
  function visit(change) {
    applying = true;
    try { change(); } finally { applying = false; }
    writeUrl(true);
  }

  // Sections and search results are real links, followed without reloading the page.
  function followLink(event) {
    const link = event.target.closest('a[data-go]');
    if (!link || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (link.dataset.go === 'section') {
      visit(() => {
        closePanel({ returnFocus: false });
        byId('search').value = '';
        search.run();
        setSection(link.dataset.section || null);
      });
      if (link.id === 'results-action') byId('sections').querySelector('a').focus();
      return;
    }
    const next = new URL(link.href);
    if (!byId('list').hidden) next.searchParams.set('view', 'list'); // stay in the list
    if (next.search !== location.search) history.pushState(null, '', next);
    applyUrl().then(() => {
      // The link has gone, so move on to what it opened.
      if (openPanel) return;
      byId('main').focus({ preventScroll: true });
      if (isSheet()) byId('main').scrollIntoView({ block: 'start' });
    });
  }

  function currentQuery() {
    const query = new URLSearchParams();
    const old = new URLSearchParams(location.search);
    if (old.has('preview')) query.set('preview', old.get('preview'));
    const add = (name, value) => { if (value) query.set(name, value); };
    add('section', section && section.toLowerCase());
    if (sites) add('sites', 'on');
    add('sewage', water);
    add('category', category && slug(category));
    const words = byId('search').value.trim();
    if (!EnvFind.hasPostcode(words)) add('q', words); // a postcode never goes in the address
    add('view', byId('list').hidden ? '' : 'list');
    // The home map has figures of its own, but only a section's belong in an address.
    const shade = section && shading.current();
    add('shade', shade || (shading.belongsTo(currentView()) ? 'none' : ''));
    if (shade && !byId('show-markers').checked) add('markers', 'off');
    if (sites) {
      const filters = energy.filters();
      add('group', filters.group);
      add('status', filters.status);
      add('match', filters.match);
    }
    add('species', sightings.current());
    if (openPanel) Object.entries(openPanel.url || {}).forEach(([name, value]) => add(name, value));
    return query.toString();
  }

  // Opening something adds a history entry, so Back closes it. Filters do not.
  function writeUrl(push = false) {
    if (applying || !started) return;
    const query = currentQuery();
    const next = `${location.pathname}${query ? `?${query}` : ''}`;
    if (next === `${location.pathname}${location.search}`) return;
    history[push ? 'pushState' : 'replaceState'](null, '', next);
  }

  // An old link to an entry that was taken off the site on purpose says so.
  async function explainMissing(id) {
    let removed = [];
    try {
      const response = await fetch('data/removed.json');
      if (response.ok) removed = await response.json();
    } catch (error) { /* the general message below still helps */ }
    const found = removed.find((item) => item.slug === id);
    showMessage(found
      ? `“${found.name}” is no longer on this site. We removed it when we narrowed what the site covers.`
      : 'That entry is not on the site. It may have been renamed or removed. Search for it by name.');
  }

  // Councils used to open in the side panel. Those addresses now go to the council's page.
  async function goToArea(code, grant) {
    try {
      const area = (await EnvFind.councils('')).find((item) => item.code === code);
      if (area) location.replace(area.href + (grant ? `#grant-${grant}` : ''));
      else showMessage('That council area is not in the current figures. Use “Find your area” to look for it.');
    } catch (error) {
      showMessage('The council’s page could not be found. Check your connection, then refresh.');
    }
  }

  async function applyUrl() {
    const query = new URLSearchParams(location.search);
    const get = (name) => query.get(name) || '';
    applying = true;
    try {
      closePanel({ returnFocus: false });
      const old = get('layer').toLowerCase();
      const [older, olderSites] = Object.hasOwn(OLD_LAYERS, old) ? OLD_LAYERS[old] : [];
      const oldSites = Boolean(get('sites') || olderSites || get('energy'));
      let wantedSection = Object.keys(SECTIONS).find((key) => key.toLowerCase() === get('section').toLowerCase()) || older || null;
      if (!wantedSection && get('species')) wantedSection = 'Wildlife';
      if (!wantedSection && get('sewage')) wantedSection = 'Pollution';
      if (!wantedSection && (get('focus') || oldSites) && !get('shade')) wantedSection = 'Climate';
      // Any section could once shade any figures. Those addresses now open the section that has them.
      const owner = shading.sectionOf(get('shade'));
      if (owner && !oldSites && !get('entry') && !get('species')) wantedSection = owner;
      byId('search').value = get('q');
      byId('show-markers').checked = get('markers') !== 'off';
      // The search box used to filter energy sites, so older addresses keep those words in q.
      const oldWords = olderSites ? get('q') : '';
      if (oldWords) byId('search').value = '';
      energy.set({ group: get('group'), status: get('status'), match: get('match') || oldWords });
      const sewageMap = ['council', 'sites', 'live'].find((name) => name === get('sewage')) || (get('shade') === 'sewage' ? 'council' : '');
      setSection(wantedSection, { energySites: oldSites, sewageMap });
      search.run();
      const wanted = Object.keys(CATEGORIES).find((name) => slug(name) === get('category'));
      if (wanted && section === 'Wildlife') { setCategory(wanted); update(); }
      setView(get('view') === 'list' || !map ? 'list' : 'map');
      if (get('shade') === 'none' && section) await shading.set(false);
      if (get('species') && section === 'Wildlife') await sightings.set(get('species'));
      if (get('entry')) {
        const entry = data.places.find((item) => item.id === get('entry'));
        if (entry) {
          showEntry(entry, 9);
        } else await explainMissing(get('entry'));
      } else if (get('energy') && sites) energy.open(get('energy'));
      else if (get('overflow') && water === 'sites') sewage.open(get('overflow'));
      else if (get('area')) await goToArea(get('area'), get('grant'));
      else if (get('focus')) await shading.focusOn(get('focus'));
      else if (get('panel') === 'national') showNational();
      else if (get('panel') === 'about') showAbout();
      else if (get('panel') === 'climate' && section === 'Climate') await climate.open();
      else if (get('panel') === 'renewables' && section === 'Climate') await renewables.open();
      else if (get('panel') === 'trends' && section === 'Wildlife') await trends.open();
      else if (get('panel') === 'floods' && section === 'Climate' && !sites) floods.openList();
    } finally {
      applying = false;
      writeUrl();
    }
  }

  /* ---------- Start ---------- */

  function connectControls() {
    byId('panel-close').addEventListener('click', () => closePanel());
    connectGrip(panel, 'panel-grip', () => closePanel());
    byId('side-hide').addEventListener('click', () => { hidSidebar = false; setSidebar(false); byId('side-show').focus(); });
    byId('side-show').addEventListener('click', () => {
      if (narrowQuery.matches) closePanel({ returnFocus: false });
      hidSidebar = false;
      setSidebar(true);
      byId('side-hide').focus();
    });
    sheetQuery.addEventListener('change', () => { setSidebar(true); arrange(); });
    byId('open-about').addEventListener('click', () => togglePanel('about', showAbout));
    byId('view-map').addEventListener('click', () => setView('map'));
    byId('view-list').addEventListener('click', () => setView('list'));
    let waiting = 0;
    byId('search').addEventListener('input', () => {
      clearTimeout(waiting);
      waiting = setTimeout(() => { search.run(); writeUrl(); }, 200);
    });
    byId('search').addEventListener('focus', () => search.warm());
    document.addEventListener('click', followLink);
    byId('show-markers').addEventListener('change', () => { update(); writeUrl(); });

    const shared = {
      make, showPanel, closePanel, showMessage, calmQuery,
      get map() { return map; },
      legend: setLegend,
      clusterNote,
      loading,
      credit: setCredit,
      // Area shading and species squares take turns on the map.
      clearShading: () => shading.clear(),
      clearSightings: () => { if (sightings) sightings.clear(); },
      // Live flood warnings loaded or failed.
      recaption() { if (started && !ownList()) describeResults(matchingPlaces().length); },
      // A module changed what is shown.
      changed() {
        if (!shading) return;
        byId('markers-choice').hidden = !section || !shading.current() || !matchingPlaces().length;
        if (started) {
          drawPlaces(matchingPlaces());
          if (!ownList()) describeResults(matchingPlaces().length);
        }
        writeUrl();
      },
      fact,
      correctionLink,
      address,
      slug,
      energyProjects: () => energy.all(),
      update,
      openKind: () => openPanel && openPanel.kind
    };
    shading = EnvShading.connect(shared);
    floods = EnvFloods.connect(shared);
    climate = EnvClimate.connect(shared);
    sightings = EnvSightings.connect(shared);
    energy = EnvEnergy.connect(shared);
    renewables = EnvRenewables.connect(shared);
    sewage = EnvSewage.connect(shared);
    trends = EnvTrends.connect(shared);
    search = EnvSearch.connect(shared, {
      box: byId('search'), holder: byId('search-results'), status: byId('search-status'), groups: byId('search-groups')
    });
    search.setData({ places: data.places, national: data.national, label: kindLabel });
    byId('show-emissions').addEventListener('click', () => { if (sites) visit(() => setSection('Climate')); });
    byId('show-sites').addEventListener('click', () => { if (!sites) visit(() => setSection('Climate', { energySites: true })); });
    byId('pollution-map').addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (button && button.dataset.water !== water) visit(() => setSection('Pollution', { sewageMap: button.dataset.water }));
    });
    window.addEventListener('popstate', applyUrl);
    document.addEventListener('keydown', (event) => {
      // In the search box, Escape clears the text instead.
      if (event.key === 'Escape' && event.target !== byId('search')) closePanel();
    });
  }

  async function start() {
    if (location.protocol === 'file:') {
      showMessage('This page has to be run through a local server. The steps are in README.md.');
      return;
    }
    if (!window.Papa) {
      showMessage('Part of the site could not load. Check your internet connection, then refresh.');
      return;
    }

    let outline;
    [data, outline] = await Promise.all([
      EnvData.load(),
      EnvData.loadOutline().catch(() => null)
    ]);
    // Each researched entry gets an address made from its name.
    const used = new Map();
    data.places.forEach((entry) => {
      const base = slug(entry.name);
      used.set(base, (used.get(base) || 0) + 1);
      entry.id = used.get(base) > 1 ? `${base}-${used.get(base)}` : base;
    });

    drawSections();
    connectControls();
    drawCredits();
    byId('open-about').disabled = false;
    byId('search').disabled = false;
    if (data.warnings.length) {
      showMessage('Some data has a problem and is not shown:', data.warnings);
    }
    if (data.previewing) {
      showMessage('Preview: entries marked “Draft” are not approved and are not on the public site.');
    }

    if (window.maplibregl) {
      try {
        map = EnvMap.create({
          container: byId('map'),
          outline,
          make,
          calm: calmQuery,
          padding,
          scrolls: isSheet,
          onDrawn: () => { byId('map-outline').hidden = true; loading('map', ''); },
          onTileError: () => showMessage('The background map could not load. Markers and the UK outline still work.')
        });
        if (!outline) {
          byId('map-outline').hidden = true;
          loading('map', '');
          showMessage('The UK outline could not load, so only the markers are shown. Refresh to try again.');
        }
      } catch (error) {
        map = null; // no WebGL, for example
      }
    }
    if (!map) {
      byId('view-map').disabled = true;
      loading('map', '');
      showMessage('The map could not load, so here is the list. Check your internet connection, then refresh.');
    }

    started = true;
    await applyUrl();
  }

  arrange();
  EnvHeadlines.load(make);
  start();
})();
