/* Live flood warnings in England, part of the Climate section. Nothing is downloaded
   until that section is chosen. A failed download must never look like "no floods". */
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
    let drawn = false; // markers and key are on the map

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
      if (!warnings) return failed ? 'Flood warnings could not load. This does not mean there are none. Refresh to try again.' : 'Loading flood warnings…';
      const count = warnings.length;
      const text = count
        ? `${count} flood ${count === 1 ? 'warning or alert' : 'warnings and alerts'} in England`
        : 'No flood warnings or alerts in England';
      return failed
        ? `Could not update, so this may be out of date. As of ${asOf()}: ${text}.`
        : `${text}. ${updated ? 'Feed updated' : 'Checked'} ${asOf()}.`;
    }

    // For the line above the map. On phones the full status is below the map, so a
    // failed check has to be said here too.
    function caption() {
      if (failed && !warnings) return 'Flood warnings could not load. This does not mean there are none.';
      if (failed) return 'Flood warnings may be out of date.';
      if (!warnings) return 'Checking flood warnings…';
      return warnings.length ? 'Flood warnings in England.' : 'No flood warnings in England now.';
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
      showPanel({ kind: 'floods', title: 'Flood warnings', content: listContent(), opener: listButton, url: { panel: 'floods' } });
    }

    function removeOutline() {
      if (app.map) app.map.removeShape('flood-outline');
    }

    // Outlines can be large, so each is fetched only when its warning is opened.
    async function drawOutline(code) {
      const map = app.map;
      if (!map) return;
      const where = positions && positions[code];
      try {
        const { body } = await getJson(`${API}/id/floodAreas/${encodeURIComponent(code)}/polygon`);
        if (shownId !== code || app.openKind() !== 'flood') return; // moved on while loading
        const all = [];
        const walk = (part) => (typeof part[0] === 'number' ? all.push([part[1], part[0]]) : part.forEach(walk));
        body.features.forEach((feature) => {
          walk(feature.geometry.coordinates);
          feature.properties = { key: code, fill: '#c23421', line: '#8f2013', width: 2, dashed: false, empty: false };
        });
        map.shape('flood-outline', body, { opacity: 0.3 });
        map.fit(all, 11);
      } catch (error) {
        if (shownId === code && where) map.reveal(where[0], where[1], 9);
      }
    }

    function showOne(code) {
      const item = warnings.find((warning) => warning.floodAreaID === code);
      showPanel({
        kind: 'flood',
        title: (item && item.description) || 'Flood warning',
        content: oneContent(item),
        opener: listButton,
        url: { panel: 'floods' },
        onShown: () => { shownId = code; drawOutline(code); },
        onClose: () => { shownId = null; removeOutline(); }
      });
    }

    /* ---------- Map ---------- */

    function legend() {
      const box = make('div');
      box.append(make('p', 'legend-title', 'Flood warnings now'));
      const list = make('ul');
      Object.entries(LEVELS).forEach(([level, { short }]) => {
        const row = make('li');
        row.innerHTML = symbol(level); // the level is a key of LEVELS, never feed text
        row.append(make('span', '', short));
        list.append(row);
      });
      box.append(list, app.clusterNote('3 areas', 'Several warnings close together, with the worst one’s symbol.'));
      return box;
    }

    function drawMarkers() {
      const map = app.map;
      if (!map) return;
      if (!drawn) {
        app.legend('floods', legend());
        app.credit('floods', [CREDIT]);
        drawn = true;
      }
      const items = [];
      (warnings || []).forEach((item) => {
        const where = positions && positions[item.floodAreaID];
        if (!where) return;
        items.push({
          id: `flood:${item.floodAreaID}`,
          lat: where[0],
          lon: where[1],
          level: item.severityLevel,
          code: item.floodAreaID,
          solo: item.severityLevel === 1, // a severe warning is never hidden inside a count
          cls: `pin-flood pin-level-${item.severityLevel}`,
          icon: symbol(item.severityLevel),
          label: `${LEVELS[item.severityLevel].name}: ${item.description || 'No description'}`
        });
      });
      map.points('floods', items, {
        radius: 80,
        onPick: (item) => showOne(item.code),
        onStack: () => showList(),
        // A group shows the worst level inside it.
        cluster: (members) => ({
          cls: `cluster-flood pin-level-${Math.min(...members.map((item) => item.level))}`,
          icon: symbol(Math.min(...members.map((item) => item.level))),
          noun: 'flood warnings and alerts',
          short: 'areas'
        })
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
      app.recaption();
      drawMarkers();
      const kind = app.openKind();
      if (kind === 'floods') replaceBody(listContent());
      if (kind === 'flood') {
        const item = (warnings || []).find((warning) => warning.floodAreaID === shownId);
        if (!item) removeOutline();
        replaceBody(oneContent(item));
      }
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
      if (app.map) app.map.removePoints('floods');
      app.legend('floods', null);
      app.credit('floods', null);
      drawn = false;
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
      caption,
      openList: showList,
      viewChanged(view) {
        const wanted = view === 'Climate';
        if (wanted && !isOn) start();
        else if (!wanted && isOn) stop();
      }
    };
  }

  // js/area.js uses the rest on the council pages.
  window.EnvFloods = { connect, API, OFFICIAL, EVERY, LEVELS, clock };
})();
