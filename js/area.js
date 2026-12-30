/* The live parts of a council's page: flood warnings (England only) and opening the
   grant named in the address. A failed check must never look like "no warnings". */
(function () {
  'use strict';

  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  function openGrant() {
    const id = decodeURIComponent(location.hash.slice(1));
    const item = id.startsWith('grant-') && document.getElementById(id);
    const more = item && item.querySelector('details');
    if (more) more.open = true;
  }
  window.addEventListener('hashchange', openGrant);
  openGrant();

  const box = document.getElementById('flood-now');
  if (!box) return;
  const { API, OFFICIAL, EVERY, LEVELS, clock } = window.EnvFloods;
  const state = document.getElementById('flood-state');
  const list = document.getElementById('flood-items');
  const { code } = box.dataset;
  let lookup = null; // flood area -> [lat, lon, councils it touches]
  let checked = null;

  async function getJson(url) {
    const response = await fetch(url, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`the server answered ${response.status}`);
    return response.json();
  }

  function officialLink(text, href = OFFICIAL) {
    const link = make('a', '', text);
    link.href = href;
    return link;
  }

  function show(warnings) {
    const here = warnings.filter(({ floodAreaID }) => lookup[floodAreaID] && lookup[floodAreaID][2].includes(code))
      .sort((a, b) => a.severityLevel - b.severityLevel);
    // An area newer than our list. It might be here, so say so.
    const unknown = warnings.filter(({ floodAreaID }) => !lookup[floodAreaID]).length;
    state.textContent = here.length
      ? `${here.length} flood ${here.length === 1 ? 'warning or alert covers' : 'warnings and alerts cover'} part of this area. Checked ${clock(checked)}.`
      : `${unknown ? 'We found no' : 'No'} flood warnings or alerts in this area. Checked ${clock(checked)}.`;
    const items = make('ul', 'grants');
    here.forEach((item) => {
      const level = LEVELS[item.severityLevel];
      const row = make('li');
      const heading = make('h3');
      heading.append(`${level.name}: `, officialLink(item.description || 'No description', `${OFFICIAL}target-area/${encodeURIComponent(item.floodAreaID)}`));
      row.append(heading, make('p', 'grant-detail', level.meaning));
      items.append(row);
    });
    list.replaceChildren(...(here.length ? [items] : []));
    if (unknown) {
      const line = make('p', 'partial', `${unknown} other ${unknown === 1 ? 'warning' : 'warnings'} in England could not be matched to a council. `);
      line.append(officialLink('Check on GOV.UK'), '.');
      list.append(line);
    }
  }

  async function check() {
    if (!checked) state.textContent = 'Checking for flood warnings…';
    try {
      const [feed, areas] = await Promise.all([getJson(`${API}/id/floods`), lookup || getJson('../data/processed/flood-areas.json')]);
      if (!Array.isArray(feed.items)) throw new Error('unexpected reply');
      lookup = areas;
      checked = new Date();
      show(feed.items.filter((item) => LEVELS[item.severityLevel]));
    } catch (error) {
      state.textContent = checked
        ? `The latest check failed, so this may be out of date. Last checked ${clock(checked)}.`
        : 'Flood warnings could not be checked. This does not mean there are none.';
    }
  }

  const again = make('button', 'solid-button', 'Check again');
  again.type = 'button';
  again.addEventListener('click', check);
  list.after(again);
  check();
  setInterval(check, EVERY);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && (!checked || Date.now() - checked > EVERY)) check();
  });
})();
