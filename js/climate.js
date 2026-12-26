/* Met Office temperature and rainfall by region, part of the Weather layer.
   Nothing is downloaded until the charts are opened. */
(function () {
  'use strict';

  const CREDIT = 'Climate charts: Met Office, Open Government Licence v3.0';
  // The wording the Met Office terms require next to their figures.
  const ATTRIBUTION = 'Contains public sector information licensed under the Open Government Licence v3.0';
  const SOURCE = 'https://www.metoffice.gov.uk/research/climate/maps-and-data/uk-and-regional-series';
  const PERIODS = {
    ann: 'Whole year',
    win: 'Winter (December to February)',
    spr: 'Spring (March to May)',
    sum: 'Summer (June to August)',
    aut: 'Autumn (September to November)'
  };
  const MEASURES = {
    temperature: { title: 'Average temperature', unit: '°C', places: 2, className: 'line-area' },
    rainfall: { title: 'Total rainfall', unit: 'mm', places: 1, className: 'line-average' }
  };
  const byId = (id) => document.getElementById(id);
  const isKnown = (value) => value !== null && value !== undefined;

  function connect(app) {
    const { make, showPanel, closePanel, showMessage } = app;
    const button = byId('climate-open');
    let data = null;
    let region = 'UK';
    let period = 'ann';

    const show = (value, { places, unit }) => (isKnown(value) ? `${value.toFixed(places)} ${unit}` : 'No data');

    function chart(name, key) {
      const measure = MEASURES[key];
      const series = data.regions[region][key];
      const first = series.first;
      // Stop at the last year with a figure: the newest one may be unfinished.
      let values = series[period];
      while (values.length && !isKnown(values[values.length - 1])) values = values.slice(0, -1);
      const end = first + values.length - 1;
      const width = 332;
      const height = 160;
      const plot = { left: 38, right: width - 10, top: 10, bottom: height - 24 };
      const known = values.filter(isKnown);
      const low = Math.min(...known);
      const high = Math.max(...known);
      const rough = (high - low) / 4;
      const power = 10 ** Math.floor(Math.log10(rough));
      const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough);
      const bottom = Math.floor(low / step) * step;
      const top = Math.ceil(high / step) * step;
      const x = (index) => plot.left + (index / (values.length - 1)) * (plot.right - plot.left);
      const y = (value) => plot.bottom - ((value - bottom) / (top - bottom)) * (plot.bottom - plot.top);

      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      const draw = (tag, attributes, text) => {
        const node = document.createElementNS(svg.namespaceURI, tag);
        Object.entries(attributes).forEach(([attribute, value]) => node.setAttribute(attribute, value));
        if (text !== undefined) node.textContent = text;
        svg.append(node);
        return node;
      };
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      svg.setAttribute('role', 'img');
      svg.setAttribute('aria-label', `Line chart for ${name}. ${measure.title} in ${measure.unit}, ${first} to ${end}. The same figures are in the table below.`);
      for (let i = 0; i <= Math.round((top - bottom) / step); i += 1) {
        const value = bottom + i * step;
        draw('line', { class: 'grid', x1: plot.left, x2: plot.right, y1: y(value), y2: y(value) });
        draw('text', { x: plot.left - 6, y: y(value) + 4, 'text-anchor': 'end' }, String(Number(value.toFixed(2))));
      }
      [0, Math.floor((values.length - 1) / 2), values.length - 1].forEach((index, position) => {
        draw('text', { x: x(index), y: height - 6, 'text-anchor': ['start', 'middle', 'end'][position] }, first + index);
      });
      let path = '';
      values.forEach((value, index) => {
        if (!isKnown(value)) return; // a gap stays a gap
        path += `${index && isKnown(values[index - 1]) ? 'L' : 'M'}${x(index).toFixed(1)} ${y(value).toFixed(1)}`;
      });
      draw('path', { class: measure.className, d: path });
      const guide = draw('line', { class: 'guide', y1: plot.top, y2: plot.bottom });
      const dot = draw('circle', { class: key === 'temperature' ? 'dot-area' : 'dot-average', r: 4 });

      // The newest figure, until the reader points at another year.
      const readout = make('p', 'chart-key');
      let latest = values.length - 1;
      while (latest > 0 && !isKnown(values[latest])) latest -= 1;
      const select = (index) => {
        readout.replaceChildren(make('strong', '', String(first + index)), make('span', '', show(values[index], measure)));
        guide.setAttribute('x1', x(index));
        guide.setAttribute('x2', x(index));
        dot.style.display = isKnown(values[index]) ? '' : 'none';
        if (!isKnown(values[index])) return;
        dot.setAttribute('cx', x(index));
        dot.setAttribute('cy', y(values[index]));
      };
      const follow = (event) => {
        const box = svg.getBoundingClientRect();
        const across = ((event.clientX - box.left) / box.width) * width;
        const index = Math.round(((across - plot.left) / (plot.right - plot.left)) * (values.length - 1));
        select(Math.max(0, Math.min(values.length - 1, index)));
      };
      svg.addEventListener('pointermove', follow);
      svg.addEventListener('pointerdown', follow);
      svg.addEventListener('pointerleave', () => select(latest));
      select(latest);

      const figure = make('figure', 'chart');
      figure.append(make('figcaption', '', `${measure.title} (${measure.unit}), ${first} to ${end}`), readout, svg);
      return figure;
    }

    function table(name) {
      const { temperature, rainfall } = data.regions[region];
      const box = make('details', 'figures');
      box.append(make('summary', '', 'Show these figures as a table'));
      const grid = make('table');
      grid.append(make('caption', 'visually-hidden', `Temperature and rainfall for ${name}, ${PERIODS[period]}`));
      const addRow = (parent, cells, heading) => {
        const row = make('tr');
        cells.forEach((text, index) => {
          const cell = make(heading || !index ? 'th' : 'td', '', text);
          if (heading || !index) cell.scope = heading ? 'col' : 'row';
          row.append(cell);
        });
        parent.append(row);
      };
      const head = make('thead');
      const body = make('tbody');
      addRow(head, ['Year', 'Temperature', 'Rainfall'], true);
      const first = Math.min(temperature.first, rainfall.first);
      const lastYear = (series) => {
        let index = series[period].length - 1;
        while (index >= 0 && !isKnown(series[period][index])) index -= 1;
        return series.first + index;
      };
      const end = Math.max(lastYear(temperature), lastYear(rainfall));
      for (let year = end; year >= first; year -= 1) {
        addRow(body, [
          String(year),
          show(temperature[period][year - temperature.first], MEASURES.temperature),
          show(rainfall[period][year - rainfall.first], MEASURES.rainfall)
        ]);
      }
      grid.append(head, body);
      box.append(grid);
      return box;
    }

    function results() {
      const { name } = data.regions[region];
      return [chart(name, 'temperature'), chart(name, 'rainfall'), table(name)];
    }

    function picker(label, id, options, chosen, onChange) {
      const row = make('p', 'picker');
      const title = make('label', '', label);
      title.htmlFor = id;
      const select = make('select');
      select.id = id;
      options.forEach(([value, text]) => {
        const option = make('option', '', text);
        option.value = value;
        select.append(option);
      });
      select.value = chosen;
      select.addEventListener('change', () => onChange(select.value));
      row.append(title, select);
      return row;
    }

    function content() {
      const holder = make('div');
      const redraw = () => holder.replaceChildren(...results());
      redraw();

      const source = make('p', 'panel-note');
      const link = make('a', '', 'Met Office UK and regional series');
      link.href = SOURCE;
      link.target = '_blank';
      link.rel = 'noopener';
      link.append(make('span', 'visually-hidden', ' (opens in a new tab)'));
      source.append('Source: ', link, `, updated ${data.updated}. ${ATTRIBUTION}.`);

      return [
        picker('Region', 'climate-region', Object.entries(data.regions).map(([key, value]) => [key, value.name]), region, (value) => { region = value; redraw(); }),
        picker('Time of year', 'climate-period', Object.entries(PERIODS), period, (value) => { period = value; redraw(); }),
        holder,
        make('p', 'panel-note', 'These are averages over large areas, not towns. “No data” means the figure is not available yet or the record had not started. A winter is named after the year it ends in.'),
        source
      ];
    }

    async function open() {
      if (app.openKind() === 'climate') { closePanel(); return; }
      if (!data) {
        button.setAttribute('aria-busy', 'true');
        try {
          const response = await fetch('data/processed/climate.json', { cache: 'no-cache' });
          if (!response.ok) throw new Error(`the server answered ${response.status}`);
          data = await response.json();
        } catch (error) {
          showMessage(`Climate charts could not load: ${error.message}. Try again.`);
          return;
        } finally {
          button.removeAttribute('aria-busy');
        }
        if (byId('flood-bar').hidden) return; // left the Weather layer while loading
      }
      showPanel({
        kind: 'climate',
        title: 'Temperature and rainfall',
        content: content(),
        opener: button,
        url: { panel: 'climate' },
        onShown: () => app.credit('climate', [CREDIT]),
        onClose: () => app.credit('climate', null)
      });
    }

    button.addEventListener('click', open);

    return {
      open: () => (app.openKind() === 'climate' ? null : open()),
      filterChanged(layerName) {
        if (layerName !== 'Weather' && app.openKind() === 'climate') closePanel({ returnFocus: false });
      }
    };
  }

  window.EnvClimate = { connect };
})();
