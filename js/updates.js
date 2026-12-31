/* "Updated" and "Next update expected" for each dataset, made by scripts/build_updates.py.
   If the expected day has passed, it says the figures may be out of date. */
(function () {
  'use strict';

  let loading = null;
  const load = () => {
    if (!loading) {
      loading = fetch('data/processed/updates.json', { cache: 'no-cache' })
        .then((response) => (response.ok ? response.json() : Promise.reject(new Error(response.status))));
      loading.catch(() => { loading = null; }); // so it can be tried again
    }
    return loading;
  };
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' }); // 2026-12-31
  const overdue = (due) => Boolean(due) && due < today();
  const LATE = ' That date has passed, so there may be newer figures';

  // A line for a panel. It fills in once the dates have loaded.
  function note(key) {
    const line = document.createElement('p');
    line.className = 'panel-note';
    load().then(({ items }) => {
      const { updated, next, due } = items[key];
      line.textContent = `Updated: ${updated}. Next update expected: ${next}.${overdue(due) ? `${LATE}.` : ''}`;
    }).catch(() => { line.textContent = 'The update dates could not load.'; });
    return line;
  }

  // Pages that already have their dates written in.
  document.querySelectorAll('[data-due]').forEach((node) => {
    if (overdue(node.dataset.due)) node.append(`.${LATE}`);
  });

  window.EnvUpdates = { note };
})();
