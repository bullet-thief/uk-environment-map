/* Recorded sightings of four species from the NBN Atlas, part of the Wildlife layer.
   Squares show where a species was recorded, not how many there are.
   Nothing is downloaded until a species is chosen. */
(function () {
  'use strict';

  const FILE = 'data/processed/sightings.json';
  const ATLAS = 'https://records.nbnatlas.org/occurrences/search';
  const ACCEPTED = 'identification_verification_status:(Accepted OR "Accepted - correct" OR "Accepted - considered correct")';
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
      return [box, line];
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
          make('p', 'status is-checked', 'Recorded sightings'),
          headline,
          make('p', 'change', `Recorded in ${number(Object.keys(species.counts).length)} squares of 10 km. ${number(species.unplaced)} sightings have no square, so are not on the map. Click a square to see its count.`),
          facts, caveats(), ...credits()
        ],
        opener: about
      });
    }

    function showSquare(ref, shape) {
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
        content: [make('p', 'status is-checked', 'Recorded sightings'), headline, see, caveats(), ...credits()],
        opener: about,
        onClose: () => shape.setStyle({ color: '#0d0d0d', weight: 0.5 }),
        onShown: () => shape.setStyle({ color: '#ffffff', weight: 2 }).bringToFront()
      });
    }

    /* ---------- Map ---------- */

    function undraw() {
      if (!drawn) return;
      const map = app.getMap();
      drawn.layer.remove();
      L.Util.cancelAnimFrame(drawn.renderer._redrawRequest); // a queued redraw would fail once removed
      drawn.renderer.remove(); // or its empty canvas would still swallow clicks on other layers
      drawn.legend.remove();
      map.attributionControl.removeAttribution(drawn.credit);
      drawn = null;
    }

    function draw() {
      undraw();
      const map = app.getMap();
      if (!map) return;
      if (!map.getPane('sightings')) map.createPane('sightings').style.zIndex = 360; // below the mask and markers
      const renderer = L.canvas({ pane: 'sightings', padding: 0.5 });
      const layer = L.layerGroup();
      Object.entries(chosen().counts).forEach(([ref, count]) => {
        const shape = L.polygon(data.squares[ref], { renderer, color: '#0d0d0d', weight: 0.5, fillColor: '#ff8a1f', fillOpacity: 0.65 });
        shape.bindTooltip(make('span', '', `${ref}: ${number(count)} recorded`), { sticky: true, className: 'area-tip' });
        shape.on('click', () => { shape.closeTooltip(); showSquare(ref, shape); });
        layer.addLayer(shape);
      });
      const legend = L.control({ position: 'topright' });
      legend.onAdd = () => {
        const box = make('div', 'legend');
        const list = make('ul');
        const addRow = (label, className) => {
          const row = make('li');
          row.append(make('span', `swatch ${className}`), make('span', '', label));
          list.append(row);
        };
        addRow('Recorded', 'is-recorded');
        addRow('No records', 'is-empty');
        box.append(make('p', 'legend-title', `${chosen().name} sightings, ${years()}`), list);
        return box;
      };
      const credit = `Sightings: <a href="sources.html">NBN Atlas and data partners</a>, ${day(data.retrieved)}, CC BY-NC and open licences`;
      layer.addTo(map);
      legend.addTo(map);
      map.attributionControl.addAttribution(credit);
      drawn = { layer, renderer, legend, credit };
    }

    /* ---------- Choosing a species ---------- */

    function clear() {
      if (['sightings', 'square'].includes(app.openKind())) closePanel({ returnFocus: false });
      undraw();
      current = '';
      choice.value = '';
      about.hidden = true;
    }

    async function choose(key) {
      clear();
      if (!key) { app.refitMap(); return; }
      app.clearShading(); // two sets of coloured shapes would be unreadable
      current = key;
      choice.value = key;
      if (!data) {
        choice.setAttribute('aria-busy', 'true');
        try {
          const response = await fetch(FILE, { cache: 'no-cache' });
          if (!response.ok) throw new Error(`the server answered ${response.status}`);
          data = await response.json();
        } catch (error) {
          if (current === key) clear();
          showMessage(`Sightings could not load: ${error.message}. Try choosing the species again.`);
          return;
        } finally {
          choice.removeAttribute('aria-busy');
        }
      }
      if (current !== key) return; // something else was chosen while loading
      draw();
      about.hidden = false;
      app.refitMap();
      // Without a visible map (List view, or no map at all), the figures are the only way to see anything.
      if (!app.getMap() || byId('map').classList.contains('is-hidden')) summary();
    }

    choice.addEventListener('change', () => choose(choice.value));
    about.addEventListener('click', () => (app.openKind() === 'sightings' ? closePanel() : summary()));

    return {
      clear: () => { if (current) clear(); },
      filterChanged(layerName) {
        const wanted = layerName === 'Wildlife';
        bar.hidden = !wanted;
        if (!wanted && current) clear();
      }
    };
  }

  window.EnvSightings = { connect };
})();
