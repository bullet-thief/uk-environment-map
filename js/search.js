/* The search box: council areas, species, topics, UK-wide figures, researched places,
   lottery grants and energy sites. Results are ordinary links, grouped by type.
   Council and grant names download on first use, energy sites after three letters. */
(function () {
  'use strict';

  const FEW = 4; // results shown per group before "Show all"
  const MANY = 40;

  /* ---------- Words ---------- */

  // Different ways of saying the same thing, turned into one word on both sides.
  const SAME = [
    [/\b(storm|sewer|combined sewer) overflows?\b|\bcsos?\b|\b(raw )?sewage( (spill|discharge|dump|pollution|leak)\w*)?\b|\bsewerage\b/g, 'sewage'],
    [/\bfly[ -]?tip(s|ped|ping|per|pers)?\b|\b(dumped|dumping) (rubbish|waste)\b/g, 'flytipping'],
    [/\bwild ?birds?\b/g, 'bird'],
    [/\bbats?\b/g, 'batanimal'], // or it would match Bath and battery
    [/\bco2e?\b|\bcarbon (dioxide|emissions?|footprint)\b|\bgreenhouse gas(es)?( emissions?)?\b|\bghg\b/g, 'carbon'],
    [/\bclimate change\b|\bglobal warming\b/g, 'climate'],
    [/\bsolar (farm|panel|park|power|energy)s?\b|\bphotovoltaics?\b|\bpv\b/g, 'solar'],
    [/\bwind ?(farm|turbine|power|energy)s?\b/g, 'wind'],
    [/\bincinerat(or|ors|ion)\b|\benergy from waste\b|\befw\b/g, 'incinerator'],
    [/\bbatter(y|ies)( storage)?\b/g, 'battery'],
    [/\bbottle (deposit|return)( scheme)?\b|\bdrs\b/g, 'deposit return'],
    [/\bhedge hogs?\b/g, 'hedgehog'],
    [/\bwatervoles?\b/g, 'water vole'],
    [/\bdata ?cent(re|er)s?\b/g, 'datacentre'],
    [/\bsaint\b/g, 'st']
  ];
  const IGNORED = new Set(['a', 'an', 'the', 'in', 'of', 'and', 'on', 'at', 'to', 'for', 'near', 'my', 'is', 'are', 'uk', 'council', 'area']);

  const plain = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’]/g, '');
  const single = (word) => (/[^s]s$/.test(word) && word.length > 3 ? word.slice(0, -1) : word);
  function split(text) {
    const same = SAME.reduce((result, [pattern, word]) => result.replace(pattern, word), plain(text));
    return same.split(/[^a-z0-9]+/).filter(Boolean).map(single);
  }
  // Text to look in: words with a space before each, so a search word can match how one starts.
  const prepare = (text) => ` ${split(text).join(' ')}`;
  // The same, plus the words as written, so "turbine" and half-typed phrases are found too.
  const prepareAll = (text) => `${prepare(text)} ${plain(text).split(/[^a-z0-9]+/).filter(Boolean).map(single).join(' ')}`;
  function wordsOf(query) {
    const all = split(query);
    const useful = all.filter((word) => !IGNORED.has(word));
    return useful.length ? useful : all;
  }
  const matches = (words, prepared) => words.every((word) => prepared.includes(` ${word}`));

  // How many letters differ between two words.
  function distance(a, b) {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i += 1) {
      const next = [i];
      for (let j = 1; j <= b.length; j += 1) {
        next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      row = next;
    }
    return row[b.length];
  }

  /* ---------- What can be found ---------- */

  const sites = (group) => ({ section: 'climate', sites: 'on', group });
  // [group, title, note, other words, address]
  const FIXED = [
    ['Topics', 'Wildlife', 'Section', 'animals nature species biodiversity land', { section: 'wildlife' }],
    ['Topics', 'Pollution', 'Section', 'litter rubbish waste sewage storm overflow', { section: 'pollution' }],
    ['Topics', 'Climate', 'Section', 'weather carbon energy warming net zero', { section: 'climate' }],
    ['Topics', 'Projects', 'Section', 'ideas schemes examples local action what works community', { section: 'projects' }],
    ['Topics', 'Fly-tipping by council', 'Pollution, England only', 'litter rubbish waste pollution dumping', { section: 'pollution' }],
    ['Topics', 'Sewage spills by council', 'Pollution, England only', 'storm overflow water river sea beach pollution discharge', { section: 'pollution', sewage: 'council', shade: 'sewage' }],
    ['Topics', 'Every storm overflow', 'Pollution, on the map, England only', 'sewage spill water river sea beach pollution discharge', { section: 'pollution', sewage: 'sites' }],
    ['Topics', 'Latest overflow readings', 'Pollution, Scotland and most of England, not validated', 'live now storm sewage spill water river sea beach swimming pollution discharge real time', { section: 'pollution', sewage: 'live' }],
    ['Topics', 'UK species trends', 'Wildlife, birds, butterflies, bats, plants and priority species', 'birds butterflies bats wild plants flowers priority species population decline increase biodiversity insect mammal nature index', { section: 'wildlife', panel: 'trends' }],
    ['Topics', 'Emissions per person by council', 'Climate', 'carbon pollution greenhouse net zero methane', { section: 'climate' }],
    ['Topics', 'Temperature and rainfall', 'Climate, since the 1800s', 'weather heat hot warming rain climate drought met office', { section: 'climate', panel: 'climate' }],
    ['Topics', 'Flood warnings in force', 'Climate, England only', 'flooding river weather live alert storm', { section: 'climate', panel: 'floods' }],
    ['Topics', 'Renewable electricity trend', 'Climate, UK since 1990', 'energy solar wind hydro bioenergy green power', { section: 'climate', panel: 'renewables' }],
    ['Topics', 'Renewable energy sites', 'Climate, on the map', 'solar wind hydro power green electricity', { section: 'climate', sites: 'on' }],
    ['Topics', 'Wind farms', 'Energy sites on the map', 'wind turbine renewable energy', sites('wind')],
    ['Topics', 'Solar farms', 'Energy sites on the map', 'solar panels renewable energy', sites('solar')],
    ['Topics', 'Hydro and marine power', 'Energy sites on the map', 'tidal wave water renewable energy', sites('water')],
    ['Topics', 'Bioenergy plants', 'Energy sites on the map', 'biomass landfill gas anaerobic digestion renewable energy', sites('bio')],
    ['Topics', 'Geothermal sites', 'Energy sites on the map', 'heat renewable energy', sites('geothermal')],
    ['Topics', 'Batteries and other storage', 'Energy sites on the map, not counted as renewable', 'battery pumped energy', sites('storage')],
    ['Topics', 'Waste incinerators and similar', 'Energy sites on the map, not counted as renewable', 'incinerator energy burning rubbish', sites('waste')],
    ['Topics', 'Lottery nature grants', 'Projects, by council', 'funding money heritage fund', { section: 'projects', markers: 'off' }],
    ['Topics', 'Land bought or given for nature', 'Wildlife', 'estate rewilding protection restoration', { section: 'wildlife', category: 'protection-or-restoration' }],
    ['Topics', 'Land under threat', 'Wildlife', 'development quarry datacentre green belt disputed planning', { section: 'wildlife', category: 'disputed' }],
    ['UK-wide figures', 'Government environmental targets in England', '12 of 43 with good progress, year to March 2025', 'office for environmental protection oep progress law', {}],
    ['Species', 'Hedgehog', 'Recorded sightings on the map', 'wildlife animal mammal', { section: 'wildlife', species: 'hedgehog' }],
    ['Species', 'Water vole', 'Recorded sightings on the map', 'wildlife animal mammal river', { section: 'wildlife', species: 'water-vole' }],
    ['Species', 'Red squirrel', 'Recorded sightings on the map', 'wildlife animal mammal', { section: 'wildlife', species: 'red-squirrel' }],
    ['Species', 'Otter', 'Recorded sightings on the map', 'wildlife animal mammal river', { section: 'wildlife', species: 'otter' }]
  ];
  const ORDER = ['Topics', 'Council areas', 'Species', 'UK-wide figures', 'Researched places', 'Lottery grants', 'Energy sites'];
  const MORE_WORDS = {
    'Wild birds': 'wild wildlife species animal nature',
    'Sewage spills in England': 'storm overflow water river sea beach pollution discharge',
    'Sea level': 'rise coast ocean',
    'Litter in England': 'rubbish pollution street',
    'Deposit return scheme (England and Northern Ireland)': 'litter bottles cans recycling plastic pollution',
    'Warmest year': 'temperature heat hot weather warming',
    'Hottest summer': 'temperature heat warmest weather warming'
  };
  const OTHER_NAMES = { // council areas people know by another name
    S12000013: 'western isles outer hebrides', E06000010: 'hull', N09000003: 'belfast'
  };
  const SUGGESTED = ['Newcastle', 'hedgehog', 'fly-tipping', 'solar', 'floods'];

  function connect(app, { box, holder, status, groups }) {
    const { make } = app;
    const item = ([group, title, note, extra, url]) => ({
      group, title, note, url, name: prepare(title), text: prepareAll(`${title} ${extra}`)
    });
    let fixed = [];
    let named = null; // council areas and grants
    let energy = null;
    const trouble = new Set(); // downloads that failed
    const expanded = new Set();
    let query = '';

    function setData({ places, national, label }) {
      fixed = [
        ...FIXED.map(item),
        ...national.map((entry) => item(['UK-wide figures', entry.name, entry.result,
          `${entry.result} ${entry.section} ${MORE_WORDS[entry.name] || ''}`, { section: entry.section.toLowerCase(), panel: 'national' }])),
        ...places.map((entry) => item(['Researched places', entry.name, `${entry.place} · ${label(entry)}`,
          [entry.place, label(entry), entry.section, entry.result, entry.features, entry.purpose, entry.summary].filter(Boolean).join(' '),
          { section: entry.section.toLowerCase(), entry: entry.id }]))
      ];
    }

    let loadingNames = null;
    function loadNames() {
      if (!loadingNames) {
        loadingNames = fetch('data/processed/search.json', { cache: 'no-cache' }).then((response) => {
          if (!response.ok) throw new Error(`the server answered ${response.status}`);
          return response.json();
        }).then((file) => {
          const areas = new Map(file.areas.map(([code, name, , page]) => [code, { name, page }]));
          named = [
            ...file.areas.map(([code, name, nation, page]) => item(['Council areas', name, `${nation}. Opens its page`, `${nation} ${OTHER_NAMES[code] || ''}`, { page: `areas/${page}.html` }])),
            ...file.grants.map(([ref, title, code]) => item(['Lottery grants', title, areas.get(code).name, `${areas.get(code).name} lottery grant`,
              { page: `areas/${areas.get(code).page}.html#grant-${ref}` }]))
          ];
        }).catch(() => { loadingNames = null; trouble.add('Council areas and grants could not be searched.'); });
      }
      return loadingNames;
    }

    let loadingEnergy = null;
    function loadEnergy() {
      if (!loadingEnergy) {
        loadingEnergy = app.energyProjects().then((projects) => {
          energy = projects.map((project) => ({
            group: 'Energy sites', title: project.title, note: [project.technology, project.area, project.nation].filter(Boolean).join(', '),
            url: { section: 'climate', sites: 'on', energy: project.ref }, name: project.name ? prepare(project.title) : '', text: project.search
          }));
        }).catch(() => { loadingEnergy = null; trouble.add('Energy sites could not be searched.'); });
      }
      return loadingEnergy;
    }

    /* ---------- Finding ---------- */

    function rank(words, found) {
      const whole = ` ${words.join(' ')}`;
      const score = ({ name }) => (name === whole ? 4 : name.startsWith(whole) ? 3 : matches(words, name) ? 2 : 1);
      return found.map((entry) => [score(entry), entry]).sort((a, b) => b[0] - a[0]).map(([, entry]) => entry);
    }

    // A word in the names we know that is close to one nobody recognises.
    function spelling(words) {
      const known = new Map();
      [...fixed, ...(named || []).filter(({ group }) => group === 'Council areas')].forEach(({ title }) =>
        plain(title).split(/[^a-z]+/).filter((word) => word.length > 3).forEach((word) => known.set(single(word), word)));
      let changed = false;
      const better = words.map((word) => {
        if (word.length < 4 || [...known.keys()].some((name) => name.startsWith(word))) return word;
        const allowed = word.length < 6 ? 1 : 2;
        const [best] = [...known].map(([name, shown]) => [distance(word, name), shown]).filter(([far]) => far <= allowed).sort((a, b) => a[0] - b[0]);
        if (best) changed = true;
        return best ? best[1] : word;
      });
      return changed ? better.join(' ') : '';
    }

    /* ---------- Showing ---------- */

    function tryButton(text) {
      const button = make('button', 'chip', text);
      button.type = 'button';
      button.addEventListener('click', () => {
        box.value = text;
        box.focus();
        box.dispatchEvent(new Event('input', { bubbles: true }));
      });
      return button;
    }

    function group(name, found) {
      const part = make('section', 'result-group');
      const shown = expanded.has(name) ? MANY : FEW;
      const list = make('ul');
      found.slice(0, shown).forEach(({ title, note, url }) => {
        const row = make('li');
        const link = make('a', '', '');
        link.href = url.page || app.address(url);
        if (!url.page) link.dataset.go = 'result'; // other pages open as ordinary links
        link.append(make('span', 'result-title', title), make('span', 'result-note', note));
        row.append(link);
        list.append(row);
      });
      part.append(make('h2', '', `${name} (${found.length.toLocaleString('en-GB')})`), list);
      if (name === 'Energy sites' && found.length > FEW) {
        const all = make('a', 'result-more', `Show all ${found.length.toLocaleString('en-GB')} on the map`);
        all.href = app.address({ section: 'climate', sites: 'on', group: 'any', status: 'all', match: query });
        all.dataset.go = 'result';
        part.append(all);
      } else if (found.length > shown) {
        const more = make('button', 'text-button result-more', found.length > MANY ? `Show the first ${MANY}` : `Show all ${found.length}`);
        if (!expanded.has(name)) {
          more.type = 'button';
          more.addEventListener('click', () => {
            expanded.add(name);
            render();
            const next = groups.querySelectorAll(`[data-group="${name}"] li a`)[FEW];
            if (next) next.focus();
          });
          part.append(more);
        }
      }
      part.dataset.group = name;
      return part;
    }

    function render() {
      const isOn = Boolean(query);
      holder.hidden = !isOn;
      document.body.classList.toggle('is-searching', isOn);
      if (!isOn) { groups.replaceChildren(); status.textContent = ''; return; }

      const words = wordsOf(query);
      const wantsEnergy = query.length > 2;
      const waiting = !trouble.size && (!named || (wantsEnergy && !energy));
      const all = [...fixed, ...(named || []), ...(wantsEnergy ? energy || [] : [])];
      let found = words.length ? all.filter(({ text }) => matches(words, text)) : [];
      const content = [];
      let text = '';
      let better = '';

      if (words.includes('sewage')) content.push(make('p', 'search-note', 'Yearly sewage figures cover England only. The latest overflow readings cover Scotland and most of England.'));
      if (words.includes('air') && /qualit|pollut/.test(plain(query))) content.push(make('p', 'search-note', 'We do not have air quality figures.'));
      if (found.length) {
        text = `${found.length.toLocaleString('en-GB')} ${found.length === 1 ? 'result' : 'results'} for “${query}”.`;
      } else if (!waiting) {
        text = trouble.size ? `Nothing found for “${query}” in what we could search.` : `Nothing matches “${query}”.`;
        if (EnvFind.hasPostcode(query)) {
          content.push(make('p', 'search-note', 'For a postcode, use “Find your area” above.'));
          better = query; // no other suggestions
        } else {
          better = spelling(words);
          if (better) {
            const line = make('p', 'search-note', 'Did you mean ');
            line.append(tryButton(better), '?');
            content.push(line);
          }
          // Some of the words may still help.
          found = words.length > 1
            ? [...fixed, ...(named || []).filter((entry) => entry.group === 'Council areas')].filter((entry) => words.some((word) => matches([word], entry.text)))
            : [];
          if (found.length) text += ' These match part of it.';
        }
        if (!found.length && !better) {
          const line = make('p', 'search-note', 'You can search for a council, a species, a topic, a project or an energy site. Try: ');
          SUGGESTED.forEach((word) => line.append(tryButton(word), ' '));
          content.push(line);
        }
      }
      if (waiting) text += ' Still searching…';
      if (trouble.size) text += ` ${[...trouble].join(' ')} Check your connection and try again.`;

      ORDER.forEach((name) => {
        const inGroup = found.filter((entry) => entry.group === name);
        if (inGroup.length) content.push(group(name, rank(words, inGroup)));
      });
      const focused = groups.contains(document.activeElement) && document.activeElement.getAttribute('href');
      groups.replaceChildren(...content);
      if (focused) {
        const again = [...groups.querySelectorAll('a')].find((link) => link.getAttribute('href') === focused);
        (again || box).focus({ preventScroll: true });
      }
      if (status.textContent !== text.trim()) status.textContent = text.trim();
    }

    function run() {
      const next = box.value.trim();
      if (next !== query) expanded.clear();
      query = next;
      trouble.clear();
      render();
      if (!query) return;
      loadNames().then(render);
      if (query.length > 2) loadEnergy().then(render);
    }

    return { run, setData, warm: loadNames };
  }

  // Used by the "Find your area" box.
  const areaText = (code, name) => prepareAll(`${name} ${OTHER_NAMES[code] || ''}`);

  window.EnvSearch = { connect, areaText, prepareAll, wordsOf, matches };
})();
