/* Recorded sightings of four species from the NBN Atlas, part of the Wildlife section.
   Squares show where a species was recorded, not how many there are.
   Nothing is downloaded until a species is chosen. */
(function () {
  'use strict';

  const FILE = 'data/processed/sightings.json';
  const TRENDS = 'data/species_trends.csv'; // population trends, only where a reliable one was found
  const ATLAS = 'https://records.nbnatlas.org/occurrences/search';
  const ACCEPTED = 'identification_verification_status:(Accepted OR "Accepted - correct" OR "Accepted - considered correct")';
  /* Records in a square, few to many, in the Wildlife colour. The gaps widen because a few
     squares hold thousands. The same for every species, so the maps can be compared. */
  const STEPS = [5, 25, 100, 500];
  const BANDS = ['1 to 4', '5 to 24', '25 to 99', '100 to 499', '500 or more'];
  const COLOURS = ['#dde8cc', '#b4cc93', '#86a85c', '#577b31', '#314915'];
  const WARNING = 'Shows where people recorded them, not how many there are.';
  const byId = (id) => document.getElementById(id);
  const number = (value) => value.toLocaleString('en-GB');
  const day = (date) => new Date(`${date}T12:00:00Z`)
    .toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

  function connect(app) {
    const { make, showPanel, closePanel, showMessage } = app;
    const bar = byId('sightings-bar');
    const choice = byId('species');
    const about = byId('species-about');

    let data = null;
    let trends = []; // stays empty if the file fails; the squares still work
    let current = ''; // species key, or '' for none
    let drawn = null; // what is on the map now

    const chosen = () => data.species[current];
    const years = () => `${data.first} to ${data.last}`;

    function link(text, href) {
      const node = make('a', '', text);
      node.href = href;
      node.target = '_blank';
      node.rel = 'noopener';
      node.append(make('span', 'visually-hidden', ' (opens in a new tab)'));
      return node;
    }

    /* ---------- Panels ---------- */

    function caveats() {
      const box = make('div', 'be-aware');
      box.append(make('h3', '', 'Be aware'),
        make('p', '', 'These are recorded sightings, not population numbers. More records often means more people were looking.'),
        make('p', '', 'A blank square means no records, not that the animal is absent. Recent records may still be arriving.'),
        make('p', '', 'This site has not checked any record itself. Treat a lone square with few records with caution.'));
      return box;
    }

    // `short` is for the key. The panels add the caveat and source.
    function trend(short) {
      const found = trends.find((row) => row.species === chosen().name);
      if (!found) return short ? [] : [make('p', 'panel-note', 'We have not found a reliable, current UK population trend for this species.')];
      if (short) return [make('p', 'legend-note', found.trend)];
      const box = make('div', 'be-aware');
      const source = make('p', 'panel-note');
      source.append(`${found.caveat} Checked ${day(found.date_checked)}. Source: `, link(new URL(found.source).hostname.replace('www.', ''), found.source));
      box.append(make('h3', '', 'Population trend'), make('p', '', found.trend), source);
      return [box];
    }

    function credits() {
      const species = chosen();
      const box = make('details', 'figures');
      box.append(make('summary', '', `Who recorded these (${species.providers.length} data partners)`));
      const addList = (title, names) => {
        const list = make('ul', 'credit-list');
        list.append(...names.map((name) => make('li', '', name)));
        box.append(make('h3', '', title), list);
      };
      addList('Data partners', species.providers);
      addList('Datasets', species.datasets);
      const line = make('p', 'panel-note');
      line.append('Source: ', link('NBN Atlas', 'https://nbnatlas.org'),
        ` and its data partners, retrieved ${day(data.retrieved)}. Records are shared under CC0, CC BY, CC BY-NC or the Open Government Licence. CC BY-NC records are for non-commercial use only.`);
      return [box, line, EnvUpdates.note('sightings')];
    }

    function summary() {
      const species = chosen();
      const headline = make('p', 'headline');
      headline.append(make('strong', '', number(species.total)), ` sightings accepted by a checker, ${years()}`);
      const facts = make('dl', 'facts');
      Object.entries(species.nations).sort((a, b) => b[1] - a[1]).forEach(([nation, count]) => {
        const row = make('div', 'fact');
        row.append(make('dt', '', nation === 'Not supplied' ? 'Nation not recorded' : nation), make('dd', '', `${number(count)} ${count === 1 ? 'sighting' : 'sightings'}`));
        facts.append(row);
      });
      showPanel({
        kind: 'sightings',
        title: species.name,
        content: [
          make('p', 'place', species.latin),
          headline,
          make('p', 'legend-warn', WARNING),
          make('p', 'change', `Recorded in ${number(Object.keys(species.counts).length)} squares of 10 km. ${number(species.unplaced)} sightings have no square, so are not on the map. Click a square to see its count.`),
          ...trend(), facts, caveats(), ...credits()
        ],
        opener: about
      });
    }

    function showSquare(ref) {
      const species = chosen();
      const count = species.counts[ref];
      const headline = make('p', 'headline');
      headline.append(make('strong', '', number(count)), ` ${count === 1 ? 'sighting' : 'sightings'} accepted by a checker, ${years()}`);
      const see = make('p', 'change');
      const query = new URLSearchParams({ q: `taxon_name:"${species.latin}"` });
      // The same filters as scripts/build_sightings.py, so the list matches the count.
      [`grid_ref_10000:"${ref}"`, 'occurrence_status:present', `year:[${data.first} TO ${data.last}]`, ACCEPTED,
        '-stateProvince:"Isle of Man"'].forEach((filter) => query.append('fq', filter));
      see.append(link('See these records on the NBN Atlas', `${ATLAS}?${query}`));
      showPanel({
        kind: 'square',
        title: `${species.name}, square ${ref}`,
        content: [headline, make('p', 'legend-warn', WARNING), see, ...trend(), caveats(), ...credits()],
        opener: about,
        onClose: () => { if (app.map) app.map.highlight('sightings', ''); },
        onShown: () => { if (app.map) app.map.highlight('sightings', ref); }
      });
    }

    /* ---------- Map ---------- */

    function undraw() {
      if (!drawn) return;
      if (app.map) app.map.removeShape('sightings');
      app.legend('sightings', null);
      app.credit('sightings', null);
      drawn = null;
    }

    function legend() {
      const box = make('div');
      const list = make('ul');
      const addRow = (label, colour) => {
        const row = make('li');
        const swatch = make('span', `swatch ${colour ? '' : 'is-none'}`);
        if (colour) swatch.style.backgroundColor = colour;
        row.append(swatch, make('span', '', label));
        list.append(row);
      };
      [...BANDS].reverse().forEach((label, i) => addRow(label, COLOURS[COLOURS.length - 1 - i]));
      addRow('No records');
      box.append(make('p', 'legend-title', `${chosen().name} sightings in each 10 km square, ${years()}`), list, make('p', 'legend-warn', WARNING), ...trend(true));
      return box;
    }

    function draw() {
      undraw();
      const map = app.map;
      if (!map) return;
      const counts = chosen().counts;
      map.shape('sightings', {
        type: 'FeatureCollection',
        features: Object.keys(counts).map((ref) => {
          const ring = data.squares[ref].map(([lat, lon]) => [lon, lat]);
          return {
            type: 'Feature',
            geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]]] },
            properties: { key: ref, fill: COLOURS[STEPS.filter((step) => counts[ref] >= step).length], line: '#ffffff', width: 0.3, dashed: false, empty: false }
          };
        })
      }, { tip: (ref) => `${ref}: ${number(counts[ref])} recorded`, onClick: showSquare });
      app.legend('sightings', legend());
      app.credit('sightings', ['Sightings: ', { text: 'NBN Atlas and data partners', href: 'sources.html' }, `, ${day(data.retrieved)}, CC BY-NC and open licences`]);
      drawn = true;
    }

    /* ---------- Choosing a species ---------- */

    function clear() {
      if (['sightings', 'square'].includes(app.openKind())) closePanel({ returnFocus: false });
      undraw();
      current = '';
      choice.value = '';
      about.hidden = true;
      app.changed();
    }

    async function choose(key) {
      clear();
      if (!key) return;
      app.clearShading(); // two sets of coloured shapes would be unreadable
      current = key;
      choice.value = key;
      app.changed();
      if (!data) {
        choice.setAttribute('aria-busy', 'true');
        app.loading('sightings', 'Loading sightings…');
        try {
          const response = await fetch(FILE, { cache: 'no-cache' });
          if (!response.ok) throw new Error(`the server answered ${response.status}`);
          data = await response.json();
          trends = await fetch(TRENDS, { cache: 'no-cache' })
            .then((reply) => (reply.ok ? reply.text() : ''))
            .then((text) => Papa.parse(text, { header: true, skipEmptyLines: true }).data.filter((row) => row.verified === 'yes'))
            .catch(() => []);
        } catch (error) {
          if (current === key) clear();
          showMessage(`Sightings could not load: ${error.message}. Try choosing the species again.`);
          return;
        } finally {
          choice.removeAttribute('aria-busy');
          app.loading('sightings', '');
        }
      }
      if (current !== key) return; // something else was chosen while loading
      draw();
      about.hidden = false;
      // Without a visible map (List view, or no map at all), the figures are the only way to see anything.
      if (!app.map || byId('map').classList.contains('is-hidden')) summary();
    }

    choice.addEventListener('change', () => choose(choice.value));
    about.addEventListener('click', () => (app.openKind() === 'sightings' ? closePanel() : summary()));

    return {
      current: () => current,
      set: (key) => choose(['hedgehog', 'water-vole', 'red-squirrel', 'otter'].includes(key) ? key : ''),
      clear: () => { if (current) clear(); },
      sectionChanged(section) {
        const wanted = section === 'Wildlife';
        bar.hidden = !wanted;
        if (!wanted && current) clear();
      }
    };
  }

  window.EnvSightings = { connect };
})();
