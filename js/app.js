/* Map, filters, search, list view and side panel. */
(function () {
  'use strict';

  const NOT_FOUND = 'Not found';

  // Shapes are drawn in a 24 x 24 box. Colours live in styles.css.
  const LAYERS = {
    Projects: { short: 'Projects', label: 'Sustainability projects', shape: '<circle cx="12" cy="12" r="9"/>' },
    Wildlife: { short: 'Wildlife', label: 'Wildlife and animal populations', shape: '<path d="M12 1.5 22.5 12 12 22.5 1.5 12Z"/>' },
    Weather: { short: 'Weather', label: 'Weather events and climate effects', shape: '<path d="M12 2.5 22.5 21h-21Z"/>' },
    Litter: { short: 'Litter', label: 'Litter initiatives', shape: '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/>' },
    Buildings: { short: 'Buildings', label: 'Sustainable buildings', shape: '<path d="M12 2 22 10v12H2V10Z"/>' },
    Land: { short: 'Land', label: 'Land and investment news', shape: '<path d="M4 2h3v20H4ZM7 3h15l-5 5.5 5 5.5H7Z"/>' },
    Energy: { short: 'Energy', label: 'Renewable energy projects', shape: '<path d="M13 1 3 14h7l-2 9 13-15h-8Z"/>' }
  };

  // Every category gets the same size and colour. Only the shape differs.
  const CATEGORIES = {
    'Protection or restoration': '<path d="M7 3h10l5.5 9L17 21H7L1.5 12Z"/>',
    'Development or extraction': '<path d="M8.5 2h7v6.500H22v7h-6.500V22h-7v-6.500H2v-7h6.500Z"/>',
    'Disputed': '<path d="M2 3l10 7 10-7v18l-10-7-10 7Z"/>',
    'Purpose not stated': '<path d="M2 18a10 11 0 0 1 20 0Z"/>'
  };

  // Where "Report a correction" goes.
  const ISSUES_URL = 'https://github.com/bullet-thief/uk-environment-map/issues';
  const STAGES = { planned: 'Planned', 'under construction': 'Under construction', complete: 'Complete' };
  const longDate = (date) => date && new Date(`${date}T12:00:00Z`)
    .toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

  const COST_NOTES = {
    'Total': 'This is the total cost.',
    'Grant': 'This is a grant, not the total cost.',
    "One funder's share": "This is one funder's share, not the total cost.",
    'Not stated': 'We have not confirmed whether this is the total cost.'
  };

  const FALLBACK_BOUNDS = [[49.8, -8.2], [60.9, 1.9]];

  const byId = (id) => document.getElementById(id);
  const panel = byId('panel');
  const markers = []; // { entry, marker, home }, where home is the position in the CSV

  // Must match the bottom sheet rule in styles.css.
  const sheetQuery = window.matchMedia('(max-width: 720px) and (min-height: 501px)');
  const calmQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

  let map = null;
  let keepUkInView = null; // refits the whole UK, if the visitor has not zoomed in
  let shading = null; // official statistics, from shading.js
  let floods = null; // live warnings, from floods.js
  let climate = null; // region charts, from climate.js
  let sightings = null; // species squares, from sightings.js
  let energy = null; // renewable energy projects, from energy.js
  let panLimit = null; // how far the map can be dragged
  let data = { places: [], national: [] };
  let layerFilter = null; // a key of LAYERS, or null for all
  let category = null; // a land news category, or null for all
  let openPanel = null; // { kind, marker, opener, onClose } while the panel is open

  /* ---------- Building blocks ---------- */

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // Only ever receives a known layer and category, so no CSV text reaches innerHTML.
  function symbol(layer, kind) {
    const shape = Object.hasOwn(CATEGORIES, kind) ? CATEGORIES[kind] : LAYERS[layer].shape;
    return `<svg class="symbol layer-${layer}" viewBox="0 0 24 24" aria-hidden="true">${shape}</svg>`;
  }

  function fillLayerName(node, layer, kind) {
    node.innerHTML = symbol(layer, kind);
    node.append(make('span', '', kind ? `${LAYERS[layer].label} · ${kind}` : LAYERS[layer].label));
    return node;
  }

  function refitMap() {
    if (!map) return;
    map.invalidateSize({ pan: false });
    // The credits change height, so check the fit even if the map did not change size.
    if (keepUkInView && map.options.maxBounds) keepUkInView();
    // Re-centre straight away if the new size leaves the UK off to one side.
    if (map.options.maxBounds) map.panInsideBounds(panLimit, { animate: false });
  }

  function showMessage(title, items = []) {
    const box = make('div', 'message');
    box.append(make('p', '', title));
    if (items.length) {
      const list = make('ul');
      items.forEach((item) => list.append(make('li', '', item)));
      box.append(list);
    }
    byId('messages').append(box);
    refitMap();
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

  // Targets and measured results are always separate lines.
  function buildingFacts(entry) {
    return [
      fact('Stage', STAGES[entry.status]),
      fact('Type', entry.type),
      fact('Environmental features', entry.features),
      fact('Certification', entry.certification),
      fact('Cost', entry.cost, entry.cost && COST_NOTES[entry.cost_type]),
      fact('Design target or prediction', entry.design_target, entry.design_target && 'Not a measurement.'),
      fact('Measured result', entry.measured_result),
      fact('Developer or client', entry.developer)
    ];
  }

  function landFacts(entry) {
    return [
      fact('Date', longDate(entry.date)),
      fact('Category', entry.category),
      fact('What happened', entry.summary),
      fact('Buyer', entry.buyer),
      fact('Seller', entry.seller),
      fact('Area', entry.area_ha && `${Number(entry.area_ha).toLocaleString('en-GB')} hectares`),
      fact('Price', entry.price),
      fact('Stated purpose', entry.purpose),
      fact('Concerns raised, and by whom', entry.concerns),
      fact('Response', entry.response)
    ];
  }

  // The same details are used by the side panel, the list and the UK-wide panel.
  function details(entry) {
    const status = make('p', 'status', entry.verified ? 'Checked against the source' : 'Not yet checked');
    status.classList.toggle('is-checked', entry.verified);

    const facts = make('dl', 'facts');
    if (entry.layer === 'Buildings' && entry.status) {
      facts.append(...buildingFacts(entry));
    } else if (entry.layer === 'Land') {
      facts.append(...landFacts(entry));
    } else {
      // Only map entries have a cost column.
      if (entry.cost !== undefined) {
        facts.append(fact('Cost', entry.cost, entry.cost && COST_NOTES[entry.cost_type]));
      }
      facts.append(fact('Result', entry.result));
    }
    facts.append(fact('Be aware', entry.caveat), sourceFact(entry), fact('Last checked', longDate(entry.date_checked)));
    const labels = make('div', 'labels');
    labels.append(status, make('p', 'status is-ours', 'Hand-researched'));
    if (entry.draft) labels.append(make('p', 'status is-draft', 'Draft, not approved'));
    return [labels, facts, correctionLink(entry.name)];
  }

  function card(entry, headingTag) {
    const article = make('article', 'card');
    article.append(fillLayerName(make('p', 'layer-name'), entry.layer, entry.category));
    article.append(make(headingTag, '', entry.name));
    if (entry.place) article.append(make('p', 'place', entry.place));
    article.append(...details(entry));
    return article;
  }

  /* ---------- Side panel ---------- */

  function markSelected(marker, isSelected) {
    const element = marker && marker.getElement();
    if (element) element.classList.toggle('is-selected', isSelected);
  }

  // On phones the panel is a sheet that covers the bottom of the map. Let the map
  // move freely underneath, so a marker in the south can be brought into view.
  // Returns how many pixels of the map are covered.
  function fitSheet() {
    const isSheet = Boolean(openPanel) && sheetQuery.matches;
    const covered = isSheet
      ? Math.max(0, byId('map').getBoundingClientRect().bottom - panel.getBoundingClientRect().top)
      : 0;
    byId('map').style.setProperty('--covered', `${covered}px`); // lifts the map credits
    if (map) map.setMaxBounds(isSheet ? null : panLimit);
    refitMap();
    return covered;
  }

  function setSheetTall(isTall) {
    panel.classList.toggle('is-tall', isTall);
    byId('panel-grip').setAttribute('aria-expanded', String(isTall));
  }

  // Tap the grip to change the sheet's height, or swipe it up or down.
  function connectGrip() {
    const grip = byId('panel-grip');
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
      if (distance < 0) setSheetTall(true);
      else if (panel.classList.contains('is-tall')) setSheetTall(false);
      else closePanel();
    });
    grip.addEventListener('pointercancel', () => { startY = null; });
    grip.addEventListener('click', () => {
      if (!swiped) setSheetTall(!panel.classList.contains('is-tall'));
      swiped = false;
    });
  }

  // onShown runs once the panel is in place; onClose when it closes or is replaced.
  function showPanel({ kind, title, layer, category: subtype, content, marker, opener, onShown, onClose }) {
    if (openPanel) {
      markSelected(openPanel.marker, false);
      if (openPanel.onClose) openPanel.onClose();
    }
    openPanel = { kind, marker, opener, onClose };

    byId('panel-layer').replaceChildren();
    if (layer) fillLayerName(byId('panel-layer'), layer, subtype);
    byId('panel-title').textContent = title;
    byId('panel-body').replaceChildren(...content);
    byId('open-national').setAttribute('aria-expanded', String(kind === 'national'));
    byId('open-about').setAttribute('aria-expanded', String(kind === 'about'));

    panel.hidden = false;
    setSheetTall(false);
    panel.scrollTop = 0;
    const covered = fitSheet();
    if (marker) {
      markSelected(marker, true);
      map.panInside(marker.getLatLng(), {
        paddingTopLeft: [60, 60],
        paddingBottomRight: [60, covered + 60],
        animate: !calmQuery.matches
      });
    }
    if (onShown) onShown(covered);
    byId('panel-title').focus({ preventScroll: true });
  }

  function closePanel({ returnFocus = true } = {}) {
    if (!openPanel) return;
    const { marker, opener, onClose } = openPanel;
    markSelected(marker, false);
    if (onClose) onClose();
    openPanel = null;
    panel.hidden = true;
    byId('open-national').setAttribute('aria-expanded', 'false');
    byId('open-about').setAttribute('aria-expanded', 'false');
    fitSheet();
    const target = marker ? marker.getElement() : opener;
    if (returnFocus && target) target.focus({ preventScroll: true });
  }

  function showEntry(entry, marker) {
    showPanel({
      kind: 'entry',
      title: entry.name,
      layer: entry.layer,
      category: entry.category,
      marker,
      content: [
        make('p', 'place', entry.place),
        ...details(entry),
        make('p', 'panel-note', 'The marker position is approximate. Nearby markers are spread apart until you zoom in.')
      ]
    });
  }

  function nationalContent() {
    const entries = data.national.filter((entry) => !layerFilter || entry.layer === layerFilter);
    const scope = layerFilter
      ? `Showing one layer: ${LAYERS[layerFilter].label.toLowerCase()}.`
      : 'These figures cover the whole UK or one or more of its nations, so they are not on the map.';
    const content = [make('p', 'panel-intro', scope)];
    if (!entries.length) content.push(make('p', '', 'There are no UK-wide figures for this layer yet.'));
    return [...content, ...entries.map((entry) => card(entry, 'h3'))];
  }

  function showNational() {
    showPanel({
      kind: 'national',
      title: 'UK-wide figures',
      content: nationalContent(),
      opener: byId('open-national')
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
    showPanel({ kind: 'about', title: 'About this map', content: [body], opener: byId('open-about') });
  }

  function togglePanel(kind, show) {
    if (openPanel && openPanel.kind === kind) closePanel();
    else show();
  }

  /* ---------- Filters, search and list ---------- */

  // Ignores capitals and accents.
  const simplify = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  function matchingPlaces() {
    const words = simplify(byId('search').value).split(/\s+/).filter(Boolean);
    return data.places.filter((entry) => {
      const text = simplify(`${entry.name} ${entry.place}`);
      return (!layerFilter || entry.layer === layerFilter)
        && (!category || entry.category === category) && words.every((word) => text.includes(word));
    });
  }

  function describeResults(count) {
    const action = byId('results-action');
    const layerIsEmpty = layerFilter && !data.places.some((entry) => entry.layer === layerFilter);
    const isFiltered = Boolean(layerFilter || category || byId('search').value.trim());
    let text = `${count} of ${data.places.length} places`;
    action.hidden = true;

    if (layerIsEmpty) {
      text = 'No places in this layer yet.';
      if (data.national.some((entry) => entry.layer === layerFilter)) {
        action.textContent = 'See the UK-wide figures';
        action.onclick = showNational;
        action.hidden = false;
      }
    } else if (isFiltered) {
      if (!count) text = 'No places match.';
      action.textContent = 'Show all places';
      action.onclick = () => {
        byId('search').value = '';
        setLayer(null);
        byId('search').focus();
      };
      action.hidden = false;
    }
    if (byId('results').textContent !== text) byId('results').textContent = text;
  }

  // Search and layer filters apply to the map and the list together.
  function update() {
    const matches = matchingPlaces();

    if (map) {
      markers.forEach(({ entry, marker }) => {
        if (matches.includes(entry)) marker.addTo(map);
        else {
          if (openPanel && openPanel.marker === marker) closePanel({ returnFocus: false });
          marker.remove();
        }
      });
      spreadMarkers();
      if (openPanel) markSelected(openPanel.marker, true);
    }

    if (energy && layerFilter === 'Energy') {
      // That layer comes from its own file, so it writes its own list and count.
      const shown = energy.search(simplify(byId('search').value).split(/\s+/).filter(Boolean));
      byId('list').replaceChildren(...shown.cards);
      byId('results').textContent = shown.text;
      byId('results-action').textContent = 'Show all places';
      byId('results-action').onclick = () => {
        byId('search').value = '';
        setLayer(null);
        byId('search').focus();
      };
      byId('results-action').hidden = false;
    } else {
      byId('list').replaceChildren(...matches.map((entry) => card(entry, 'h2')));
      describeResults(matches.length);
    }
    refitMap();
  }

  function setCategory(value) {
    category = value;
    byId('land-bar').querySelectorAll('button').forEach((button) => {
      button.setAttribute('aria-pressed', String((button.dataset.category || null) === value));
    });
  }

  function drawCategories() {
    const buttons = ['', ...Object.keys(CATEGORIES)].map((name) => {
      const button = make('button');
      button.type = 'button';
      button.dataset.category = name;
      if (name) button.innerHTML = symbol('Land', name);
      button.append(make('span', '', name || 'All land news'));
      button.addEventListener('click', () => {
        setCategory(name || null);
        update();
      });
      return button;
    });
    byId('land-bar').replaceChildren(...buttons);
  }

  function setLayer(layer) {
    layerFilter = layer;
    setCategory(null);
    byId('land-bar').hidden = layer !== 'Land';
    byId('filters').querySelectorAll('button').forEach((button) => {
      button.setAttribute('aria-pressed', String((button.dataset.layer || null) === layer));
    });
    update();
    shading.filterChanged(layer);
    floods.filterChanged(layer);
    climate.filterChanged(layer);
    sightings.filterChanged(layer);
    energy.filterChanged(layer);
    if (openPanel && openPanel.kind === 'national') byId('panel-body').replaceChildren(...nationalContent());
  }

  // The filter buttons double as the map legend.
  function drawFilters() {
    const all = make('button', '', 'All');
    const buttons = [all, ...Object.keys(LAYERS).map((layer) => {
      const button = make('button');
      const { label, short } = LAYERS[layer];
      button.innerHTML = symbol(layer);
      button.append(make('span', 'label-full', label), make('span', 'label-short', short));
      button.setAttribute('aria-label', label);
      button.dataset.layer = layer;
      return button;
    })];
    buttons.forEach((button) => {
      button.type = 'button';
      button.addEventListener('click', () => setLayer(button.dataset.layer || null));
    });
    byId('filters').replaceChildren(...buttons);
    drawCategories();
  }

  function setView(view) {
    const isList = view === 'list';
    if (openPanel && openPanel.kind === 'entry') closePanel({ returnFocus: false });
    byId('list').hidden = !isList;
    // The map keeps its size while hidden, so it is ready when shown again.
    byId('map').classList.toggle('is-hidden', isList);
    byId('view-map').setAttribute('aria-pressed', String(!isList));
    byId('view-list').setAttribute('aria-pressed', String(isList));
  }

  /* ---------- Map ---------- */

  // Nearby places would hide each other when zoomed out, so push overlapping
  // markers apart on screen. They return to their real position on zooming in.
  function spreadMarkers() {
    // Short maps get smaller markers, so they need less pushing apart.
    const isShort = map.getSize().y < 400;
    map.getContainer().classList.toggle('is-short', isShort);
    const minGap = isShort ? 19 : 32; // between marker centres, in pixels

    const shown = markers.filter(({ marker }) => map.hasLayer(marker));
    const points = shown.map(({ home }) => map.latLngToLayerPoint(home));
    for (let round = 0; round < 60; round += 1) {
      let moved = false;
      for (let i = 0; i < points.length; i += 1) {
        for (let j = i + 1; j < points.length; j += 1) {
          let gap = points[j].subtract(points[i]);
          let distance = gap.distanceTo([0, 0]);
          if (distance >= minGap - 0.5) continue;
          if (distance < 0.01) {
            gap = L.point(1, 0); // same spot: separate sideways
            distance = 1;
          }
          const shift = gap.multiplyBy((minGap - Math.min(distance, minGap)) / 2 / distance);
          points[i] = points[i].subtract(shift);
          points[j] = points[j].add(shift);
          moved = true;
        }
      }
      if (!moved) break;
    }
    shown.forEach(({ marker, home }, index) => {
      const moved = points[index].distanceTo(map.latLngToLayerPoint(home)) > 1;
      marker.setLatLng(moved ? map.layerPointToLatLng(points[index]) : home);
    });
  }

  function addMarker(entry) {
    const marker = L.marker([entry.lat, entry.lon], {
      icon: L.divIcon({ className: 'marker', html: symbol(entry.layer, entry.category), iconSize: [36, 36] }),
      riseOnHover: true
    });
    markers.push({ entry, marker, home: marker.getLatLng() });

    marker.on('click', () => showEntry(entry, marker));
    // Leaflet builds a new element each time a filter brings the marker back.
    marker.on('add', () => {
      const element = marker.getElement();
      const kind = entry.category ? `, ${entry.category}` : '';
      element.setAttribute('aria-label', `${entry.name}, ${entry.place}. ${LAYERS[entry.layer].label}${kind}`);
      element.title = `${entry.name}, ${entry.place}`;
      // Leaflet makes markers focusable but does not turn Enter or Space into a click.
      element.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        showEntry(entry, marker);
      });
    });
  }

  function drawMap(outline) {
    const ukBounds = L.latLngBounds(outline ? outline.flat() : FALLBACK_BOUNDS);
    // Extra room to the south, so the credits never have to cover Cornwall.
    const height = ukBounds.getNorth() - ukBounds.getSouth();
    panLimit = ukBounds.pad(0.1).extend([ukBounds.getSouth() - height * 0.25, ukBounds.getWest()]);
    map = L.map('map', {
      zoomSnap: 0.25,
      maxZoom: 14, // the outline is accurate to about 200 m, so go no closer
      maxBounds: panLimit,
      maxBoundsViscosity: 1,
      zoomAnimation: !calmQuery.matches,
      fadeAnimation: !calmQuery.matches,
      markerZoomAnimation: !calmQuery.matches,
      inertia: !calmQuery.matches
    });
    map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');

    // Leave room for the map credits along the bottom edge. They can wrap.
    const creditsHeight = () => Math.max(20, map.attributionControl.getContainer().offsetHeight);
    const fitUk = () => map.fitBounds(ukBounds, {
      paddingTopLeft: [10, 10],
      paddingBottomRight: [10, creditsHeight() + 10],
      animate: false
    });
    fitUk();

    // Never zoom out further than the whole UK. If the whole UK is in view when
    // the map changes size, fit it to the new space.
    const limitZoom = () => {
      const showsWholeUk = map.getZoom() <= map.getMinZoom();
      const zoom = map.getBoundsZoom(ukBounds, false, L.point(20, creditsHeight() + 20));
      if (showsWholeUk) {
        map.options.minZoom = 0;
        fitUk();
      }
      map.setMinZoom(zoom);
    };
    map.setMinZoom(map.getZoom());
    map.on('resize', limitZoom);
    keepUkInView = limitZoom;

    // Without the outline we cannot hide other countries, so show no background.
    if (!outline) {
      showMessage('The UK outline could not load, so only the markers are shown. Refresh to try again.');
      return;
    }

    let warned = false;
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 14,
      bounds: ukBounds,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).on('tileerror', () => {
      if (warned) return;
      warned = true;
      showMessage('Some of the background map could not load. Check your internet connection.');
    }).addTo(map);

    // Cover the world with one shape that has UK-shaped holes in it. The large
    // padding keeps other countries covered while the map is being dragged.
    const world = [[-85, -180], [-85, 180], [85, 180], [85, -180]];
    L.polygon([world, ...outline], {
      className: 'mask',
      renderer: L.svg({ padding: 2 }),
      interactive: false,
      smoothFactor: 0.5,
      attribution: 'UK outline: <a href="https://geoportal.statistics.gov.uk/">ONS</a>, <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/">OGL v3</a>. Contains OS data &copy; Crown copyright and database right 2024'
    }).addTo(map);
  }

  /* ---------- Start ---------- */

  function connectControls() {
    byId('panel-close').addEventListener('click', () => closePanel());
    connectGrip();
    sheetQuery.addEventListener('change', fitSheet);
    byId('open-national').addEventListener('click', () => togglePanel('national', showNational));
    byId('open-about').addEventListener('click', () => togglePanel('about', showAbout));
    byId('view-map').addEventListener('click', () => setView('map'));
    byId('view-list').addEventListener('click', () => setView('list'));
    byId('search').addEventListener('input', update);
    const shared = {
      make, showPanel, closePanel, showMessage, refitMap, calmQuery,
      // Area shading and species squares take turns on the map.
      clearShading: () => shading.clear(),
      clearSightings() {
        if (sightings) sightings.clear();
        if (layerFilter === 'Energy') setLayer(null); // its dots would cover the shaded areas
      },
      fact,
      correctionLink,
      simplify,
      update,
      getMap: () => map,
      openKind: () => openPanel && openPanel.kind
    };
    shading = EnvShading.connect(shared);
    floods = EnvFloods.connect(shared);
    climate = EnvClimate.connect(shared);
    sightings = EnvSightings.connect(shared);
    energy = EnvEnergy.connect(shared);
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

    drawFilters();
    connectControls();
    byId('actions').hidden = false;
    byId('toolbar').hidden = false;
    if (data.warnings.length) {
      showMessage('Some data has a problem and is not shown:', data.warnings);
    }
    if (data.previewing) {
      showMessage('Preview: entries marked “Draft” are not approved and are not on the public site.');
    }
    setLayer(null);

    if (!window.L) {
      byId('view-map').disabled = true;
      setView('list');
      showMessage('The map could not load, so here is the list. Check your internet connection, then refresh.');
      return;
    }

    // Draw the map last, so it fits the UK to the space that is really left.
    drawMap(outline);
    data.places.forEach(addMarker);
    update();
    map.on('zoomend resize', spreadMarkers);
  }

  start();
})();
