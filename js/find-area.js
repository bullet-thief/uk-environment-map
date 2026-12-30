/* The "Find your area" box, on the map page and every area page. Takes a council name
   or a postcode and opens that council's page.
   A postcode is only sent when the visitor presses Go. It is never put in the address,
   the browser's storage or anywhere else on this site. */
(function () {
  'use strict';

  const LOOKUP = 'https://api.postcodes.io/postcodes?filter=codes,admin_district';
  const WAIT = 8000; // milliseconds
  const SHOWN = 8;
  // Everything a postcode, or the first half of one, can look like.
  const FULL = /^[a-z]{1,2}\d[a-z\d]?\s*\d[a-z]{2}$/i;
  const LIKE = /^[a-z]{1,2}\d[a-z\d]?(\s*\d[a-z]{0,2})?$/i;

  const isPostcode = (text) => LIKE.test(text.trim());
  // Also finds one among other words, such as "NE1 4ST Newcastle".
  const hasPostcode = (text) => isPostcode(text) || /\b[a-z]{1,2}\d[a-z\d]?\s*\d[a-z]{2}\b/i.test(text);

  let list = null;
  // Every council as { code, name, nation, page }, from the same file as the search box.
  function councils(root) {
    if (!list) {
      list = fetch(`${root}data/processed/search.json`, { cache: 'no-cache' }).then((response) => {
        if (!response.ok) throw new Error(`the server answered ${response.status}`);
        return response.json();
      }).then((file) => file.areas.map(([code, name, nation, page]) => ({
        code, name, nation, href: `${root}areas/${page}.html`, text: EnvSearch.areaText(code, name)
      })));
      list.catch(() => { list = null; }); // so it can be tried again
    }
    return list;
  }

  // The council code for a postcode, or null if there is no such postcode.
  async function lookUp(postcode) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), WAIT);
    try {
      const response = await fetch(LOOKUP, {
        method: 'POST', // keeps the postcode out of web addresses and caches
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postcodes: [postcode] }),
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: stop.signal
      });
      if (!response.ok) throw new Error(`the server answered ${response.status}`);
      const { result } = (await response.json()).result[0];
      return result ? result.codes.admin_district : null;
    } finally {
      clearTimeout(timer);
    }
  }

  function connect(form) {
    const root = form.dataset.root || '';
    const box = form.querySelector('input');
    const results = form.querySelector('.find-results');
    let turn = 0; // only the newest answer counts

    const say = (text) => {
      const line = document.createElement('p');
      line.textContent = text;
      results.replaceChildren(line);
      return line;
    };

    function offer(found, text) {
      const items = document.createElement('ul');
      found.slice(0, SHOWN).forEach(({ name, nation, href }) => {
        const row = document.createElement('li');
        const link = document.createElement('a');
        link.href = href;
        link.textContent = `${name.replace(/, (City|County) of$/, '')}, ${nation}`;
        row.append(link);
        items.append(row);
      });
      say(found.length > SHOWN ? `${text} Showing ${SHOWN} of ${found.length}.` : text);
      results.append(items);
    }

    function open({ href }) {
      box.value = ''; // so Back does not bring a postcode back
      results.replaceChildren();
      location.href = href;
    }

    const matching = (all, text) => {
      const words = EnvSearch.wordsOf(text);
      return all.filter((area) => EnvSearch.matches(words, area.text));
    };

    async function submit(event) {
      event.preventDefault();
      const text = box.value.trim();
      turn += 1;
      const mine = turn;
      if (!text) { say('Type a council name or a postcode.'); box.focus(); return; }
      say('Looking…');
      let all;
      try {
        all = await councils(root);
      } catch (error) {
        if (mine !== turn) return;
        const link = document.createElement('a');
        link.href = `${root}areas/`;
        link.textContent = 'Choose from the list of councils';
        say('The search could not load. ').append(link);
        return;
      }
      if (mine !== turn) return;

      if (isPostcode(text)) {
        if (!FULL.test(text)) { say('Type the whole postcode, or a council name.'); return; }
        try {
          const code = await lookUp(text);
          if (mine !== turn) return;
          const area = all.find((item) => item.code === code);
          if (area) open(area);
          else if (code) say('That postcode is outside the UK councils we cover, such as in the Channel Islands or the Isle of Man.');
          else say('We could not find that postcode. Check it, or type a council name.');
        } catch (error) {
          if (mine === turn) say('The postcode lookup is not working. You can still type a council name.');
        }
        return;
      }

      const found = matching(all, text);
      const plain = (value) => value.trim().toLowerCase();
      const exact = found.find(({ name }) => plain(name) === plain(text));
      if (exact || found.length === 1) open(exact || found[0]);
      else if (found.length) offer(found, 'Which one?');
      else say(`No council area matches “${text}”. The pages cover district, borough, city and unitary councils, not county councils or towns, so try your postcode.`);
    }

    // Councils are offered while typing. Nothing is sent anywhere for that.
    async function suggest() {
      const text = box.value.trim();
      turn += 1;
      const mine = turn;
      if (text.length < 2 || isPostcode(text)) { results.replaceChildren(); return; }
      try {
        const found = matching(await councils(root), text);
        if (mine !== turn) return;
        if (found.length) offer(found, `${found.length} council ${found.length === 1 ? 'area' : 'areas'}:`);
        else results.replaceChildren();
      } catch (error) { /* pressing Go explains it */ }
    }

    form.addEventListener('submit', submit);
    box.addEventListener('input', suggest);
    box.addEventListener('focus', () => councils(root).catch(() => {}));
    window.addEventListener('pagehide', () => { box.value = ''; });
  }

  document.querySelectorAll('[data-find]').forEach(connect);
  window.EnvFind = { hasPostcode, councils };
})();
