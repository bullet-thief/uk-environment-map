/* Live flood warnings in England, part of the Weather layer. Nothing is downloaded
   until that layer is chosen. A failed download must never look like "no floods". */
(function () {
  'use strict';

  const API = 'https://environment.data.gov.uk/flood-monitoring';
  const OFFICIAL = 'https://check-for-flooding.service.gov.uk/';
  const CREDIT = 'Flood warnings: this uses Environment Agency flood and river level data from the real-time data API (Beta)';
  const EVERY = 15 * 60 * 1000; // the Environment Agency updates this often

  // severityLevel in the feed. Level 4 means no longer in force, so it is not shown.
  const LEVELS = {
    1: { name: 'Severe flood warning', short: 'Severe warning', meaning: 'Severe flooding. Danger to life.' },
    2: { name: 'Flood warning', short: 'Warning', meaning: 'Flooding is expected. Immediate action required.' },
    3: { name: 'Flood alert', short: 'Alert', meaning: 'Flooding is possible. Be prepared.' }
  };
  // Leaflet stacks markers by screen position plus this, so the gaps must be large.
  // Warnings go above our own researched markers (0), and alerts below them.
  const STACK = { 1: 200000, 2: 100000, 3: -100000 };
  const DROP = '<path d="M12 2C12 2 4.5 11 4.5 15.5a7.5 7.5 0 0 0 15 0C19.5 11 12 2 12 2Z"/>';

  const byId = (id) => document.getElementById(id);
  const symbol = (level) => `<svg class="symbol flood-${level}" viewBox="0 0 24 24" aria-hidden="true">${DROP}</svg>`;

  const clock = (date) => date.toLocaleString('en-GB', {
    day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London'
  });
  // Times in the feed carry no time zone, so show them as written.
  function written(text) {
    const match = /^(\d{4})-(\d\d)-(\d\d)T(\d\d:\d\d)/.exec(text || '');
    if (!match) return 'No data';
    const month = new Date(Date.UTC(2000, match[2] - 1, 1)).toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' });
    return `${Number(match[3])} ${month} ${match[1]}, ${match[4]}`;
  }

  function connect(app) {
    const { make, showPanel, closePanel } = app;
    const bar = byId('flood-bar');
    const status = byId('flood-status');
    const listButton = byId('flood-list');

    let isOn = false;
    let timer = null;
    let request = 0; // only the newest download counts
    let positions = null; // area code -> [lat, lon]
    let warnings = null; // null until a download has worked
    let checked = null; // when that was
    let updated = null; // when the feed says it last changed
    let failed = false;
    let shownId = null; // the warning open in the panel
    let outline = null;
    let group = null; // markers on the map
    let legend = null;

    async function getJson(url) {
      const response = await fetch(url, { cache: 'no-cache' });
      if (!response.ok) throw new Error(`the server answered ${response.status}`);
      return { body: await response.json(), modified: response.headers.get('last-modified') };
    }

    /* ---------- Words ---------- */

    function officialLink() {
      const line = make('p', 'official');
      const link = make('a', '', 'Check for flooding on GOV.UK');
      link.href = OFFICIAL;
      link.target = '_blank';
      link.rel = 'noopener';
      link.append(make('span', 'visually-hidden', ' (opens in a new tab)'));
      line.append('Do not rely on this map in an emergency. ', link, '.');
      return line;
    }

    function freshness() {
      const parts = [];
      if (failed) parts.push('The latest check failed.');
      if (checked) parts.push(`Checked ${clock(checked)}.`);
      if (updated) parts.push(`Feed last updated ${clock(updated)}.`);
      return parts.join(' ');
    }

    // The feed's own time, or when we checked if it does not say.
    function asOf() {
      const time = updated || checked;
      const sameDay = clock(time).split(' at ')[0] === clock(checked).split(' at ')[0];
      return sameDay ? clock(time).split(' at ').pop() : clock(time);
    }

    function summary() {
      if (!warnings) return failed ? 'Flood warnings could not load. This does not mean there are none.' : 'Loading flood warnings…';
      const count = warnings.length;
      const text = count
        ? `${count} flood ${count === 1 ? 'warning or alert' : 'warnings and alerts'} in England`
        : 'No flood warnings or alerts in England';
      return failed
        ? `Could not update, so this may be out of date. As of ${asOf()}: ${text}.`
        : `${text}. ${updated ? 'Feed updated' : 'Checked'} ${asOf()}.`;
    }

    function credit() {
      return make('p', 'panel-note', `${CREDIT.replace('Flood warnings: this', 'This')}. Open Government Licence v3.0. England only: Scotland, Wales and Northern Ireland run their own flood services.`);
    }

    /* ---------- Panels ---------- */

    function listContent() {
      const content = [make('p', 'panel-intro', summary()), officialLink()];
      if (warnings && warnings.length) {
        Object.entries(LEVELS).forEach(([level, { name, meaning }]) => {
          const inLevel = warnings.filter((item) => String(item.severityLevel) === level);
          if (!inLevel.length) return;
          content.push(make('h3', 'flood-heading', `${name} (${inLevel.length})`), make('p', 'panel-note', meaning));
          const list = make('ul', 'flood-list');
          inLevel.forEach((item) => {
            const button = make('button', 'text-button', item.description || 'No description');
            button.type = 'button';
            button.addEventListener('click', () => showOne(item.floodAreaID));
            const row = make('li');
            row.append(button);
            list.append(row);
          });
          content.push(list);
        });
      }
      const again = make('button', 'solid-button', 'Check again');
      again.type = 'button';
      again.addEventListener('click', refresh);
      content.push(make('p', 'panel-note', freshness()), again, credit());
      return content;
    }

    function oneContent(item) {
      const back = make('button', 'text-button', 'All flood warnings');
      back.type = 'button';
      back.addEventListener('click', showList);
      if (!item) {
        return [make('p', 'panel-intro', 'This warning is no longer in the feed.'), officialLink(), back, credit()];
      }
      const level = LEVELS[item.severityLevel];
      const labels = make('p', 'status', level.name);
      const facts = make('dl', 'facts');
      const add = (term, value) => {
        const block = make('div', 'fact');
        block.append(make('dt', '', term), make('dd', value ? '' : 'missing', value || 'No data'));
        facts.append(block);
      };
      add('What it means', level.meaning);
      add('River or sea', item.floodArea && item.floodArea.riverOrSea);
      add('County', item.floodArea && item.floodArea.county);
      add('Message from the Environment Agency', (item.message || '').trim());
      add('Message last changed', written(item.timeMessageChanged));
      const content = [labels, officialLink(), facts];
      if (!positions || !positions[item.floodAreaID]) content.push(make('p', 'panel-note', 'We do not have a position for this area, so it is not on the map.'));
      content.push(make('p', 'panel-note', freshness()), back, credit());
      return content;
    }

    function showList() {
      showPanel({ kind: 'floods', title: 'Flood warnings', content: listContent(), opener: listButton });
    }

    function removeOutline() {
      if (outline) outline.remove();
      outline = null;
    }

    // Outlines can be large, so each is fetched only when its warning is opened.
    async function drawOutline(code, covered) {
      const map = app.getMap();
      if (!map) return;
      const where = positions && positions[code];
      try {
        const { body } = await getJson(`${API}/id/floodAreas/${encodeURIComponent(code)}/polygon`);
        if (shownId !== code || app.openKind() !== 'flood') return; // moved on while loading
        removeOutline();
        outline = L.geoJSON(body, { interactive: false, style: { color: '#ffffff', weight: 2, fillColor: '#ff8a1f', fillOpacity: 0.35 } }).addTo(map);
        map.fitBounds(outline.getBounds(), {
          maxZoom: 11, paddingTopLeft: [40, 40], paddingBottomRight: [40, covered + 40], animate: !app.calmQuery.matches
        });
      } catch (error) {
        if (shownId === code && where) map.panInside(where, { paddingTopLeft: [60, 60], paddingBottomRight: [60, covered + 60] });
      }
    }

    function showOne(code) {
      const item = warnings.find((warning) => warning.floodAreaID === code);
      showPanel({
        kind: 'flood',
        title: (item && item.description) || 'Flood warning',
        content: oneContent(item),
        opener: listButton,
        onShown: (covered) => { shownId = code; drawOutline(code, covered); },
        onClose: () => { shownId = null; removeOutline(); }
      });
    }

    /* ---------- Map ---------- */

    function drawMarkers() {
      const map = app.getMap();
      if (!map) return;
      if (!group) {
        group = L.layerGroup();
        legend = L.control({ position: 'topright' });
        legend.onAdd = () => {
          const box = make('div', 'legend');
          box.append(make('p', 'legend-title', 'Flood warnings now'));
          const list = make('ul');
          Object.entries(LEVELS).forEach(([level, { short }]) => {
            const row = make('li');
            row.innerHTML = symbol(level); // the level is a key of LEVELS, never feed text
            row.append(make('span', '', short));
            list.append(row);
          });
          box.append(list);
          return box;
        };
        group.addTo(map);
        legend.addTo(map);
        map.attributionControl.addAttribution(CREDIT);
      }
      group.clearLayers();
      (warnings || []).forEach((item) => {
        const where = positions && positions[item.floodAreaID];
        if (!where) return;
        const label = `${LEVELS[item.severityLevel].name}: ${item.description || 'No description'}`;
        const marker = L.marker(where, {
          icon: L.divIcon({ className: 'flood-marker', html: symbol(item.severityLevel), iconSize: [28, 28] }),
          zIndexOffset: STACK[item.severityLevel],
          title: label
        });
        marker.on('click', () => showOne(item.floodAreaID));
        marker.on('add', () => {
          const element = marker.getElement();
          element.setAttribute('aria-label', label);
          element.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            event.stopPropagation();
            showOne(item.floodAreaID);
          });
        });
        group.addLayer(marker);
      });
    }

    // Rebuilds an open panel without losing the reader's place or keyboard focus.
    function replaceBody(content) {
      const body = byId('panel-body');
      const panel = byId('panel');
      const hadFocus = body.contains(document.activeElement);
      const top = panel.scrollTop;
      body.replaceChildren(...content);
      panel.scrollTop = top;
      if (hadFocus) (body.querySelector('.solid-button') || byId('panel-title')).focus({ preventScroll: true });
    }

    function render() {
      const text = summary();
      if (status.textContent !== text) status.textContent = text;
      drawMarkers();
      const kind = app.openKind();
      if (kind === 'floods') replaceBody(listContent());
      if (kind === 'flood') {
        const item = (warnings || []).find((warning) => warning.floodAreaID === shownId);
        if (!item) removeOutline();
        replaceBody(oneContent(item));
      }
      app.refitMap();
    }

    /* ---------- Download ---------- */

    async function refresh() {
      request += 1;
      const mine = request;
      status.textContent = 'Checking flood warnings…';
      try {
        const [feed, places] = await Promise.all([
          getJson(`${API}/id/floods`),
          // Without positions the warnings can still be listed.
          positions || getJson('data/processed/flood-areas.json').then((result) => result.body).catch(() => null)
        ]);
        if (mine !== request || !isOn) return;
        if (!Array.isArray(feed.body.items)) throw new Error('unexpected reply');
        positions = places;
        warnings = feed.body.items.filter((item) => LEVELS[item.severityLevel]);
        checked = new Date();
        updated = feed.modified ? new Date(feed.modified) : null;
        failed = false;
      } catch (error) {
        if (mine !== request || !isOn) return;
        failed = true;
      }
      render();
    }

    function start() {
      isOn = true;
      bar.hidden = false;
      render();
      refresh();
      timer = setInterval(refresh, EVERY);
    }

    function stop() {
      isOn = false;
      request += 1;
      clearInterval(timer);
      bar.hidden = true;
      if (['floods', 'flood'].includes(app.openKind())) closePanel({ returnFocus: false });
      removeOutline();
      const map = app.getMap();
      if (group) {
        group.remove();
        legend.remove();
        map.attributionControl.removeAttribution(CREDIT);
        group = null;
      }
      // Old warnings must not reappear as if they were current.
      warnings = null;
      checked = null;
      updated = null;
      failed = false;
    }

    listButton.addEventListener('click', () => (app.openKind() === 'floods' ? closePanel() : showList()));
    // A phone may pause the timer while the page is in the background.
    document.addEventListener('visibilitychange', () => {
      if (isOn && !document.hidden && (!checked || Date.now() - checked > EVERY)) refresh();
    });

    return {
      filterChanged(layerName) {
        const wanted = layerName === 'Weather';
        if (wanted && !isOn) start();
        else if (!wanted && isOn) stop();
      }
    };
  }

  window.EnvFloods = { connect };
})();
