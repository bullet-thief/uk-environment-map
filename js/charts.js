/* A line chart with a table of the same figures. Used by newer panels. */
(function () {
  'use strict';

  const isKnown = (value) => typeof value === 'number' && Number.isFinite(value);

  /* `lines` is a list of { name, className, values }, the first being the main one.
     classNames are 'area' (strong) or 'average' (quiet). Every list starts at `first`. */
  function lineChart(make, { title, unit, places = 1, first, lines }) {
    const width = 332;
    const height = 170;
    const plot = { left: 34, right: width - 10, top: 10, bottom: height - 24 };
    const count = lines[0].values.length;
    const show = (value) => (isKnown(value) ? `${value.toFixed(places)}${unit && ` ${unit}`}` : 'No data');
    const known = lines.flatMap(({ values }) => values).filter(isKnown);
    const high = Math.max(...known);
    const rough = high / 4;
    const power = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough);
    const top = Math.ceil(high / step) * step;
    const x = (index) => plot.left + (index / (count - 1)) * (plot.right - plot.left);
    const y = (value) => plot.bottom - (value / top) * (plot.bottom - plot.top); // always from zero

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const draw = (tag, attributes, text) => {
      const node = document.createElementNS(svg.namespaceURI, tag);
      Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, value));
      if (text !== undefined) node.textContent = text;
      svg.append(node);
      return node;
    };
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `Line chart. ${title}, ${first} to ${first + count - 1}. The same figures are in the table below.`);
    for (let i = 0; i <= Math.round(top / step); i += 1) {
      draw('line', { class: 'grid', x1: plot.left, x2: plot.right, y1: y(i * step), y2: y(i * step) });
      draw('text', { x: plot.left - 6, y: y(i * step) + 4, 'text-anchor': 'end' }, String(Number((i * step).toFixed(2))));
    }
    [0, Math.floor((count - 1) / 2), count - 1].forEach((index, position) => {
      draw('text', { x: x(index), y: height - 6, 'text-anchor': ['start', 'middle', 'end'][position] }, first + index);
    });
    // Quiet lines first, so the main one is on top.
    [...lines].reverse().forEach(({ values, className }) => {
      let path = '';
      values.forEach((value, index) => {
        if (isKnown(value)) path += `${index && isKnown(values[index - 1]) ? 'L' : 'M'}${x(index).toFixed(1)} ${y(value).toFixed(1)}`;
      });
      draw('path', { class: `line-${className}`, d: path });
    });
    const guide = draw('line', { class: 'guide', y1: plot.top, y2: plot.bottom });
    const dots = lines.map(({ className }) => draw('circle', { class: `dot-${className}`, r: 4 }));

    // Doubles as the legend. Pointing at the chart changes the year.
    const key = make('p', 'chart-key');
    const select = (index) => {
      key.replaceChildren(make('strong', '', String(first + index)), ...lines.map(({ name, className, values }) =>
        make('span', `key key-${className}`, `${name} ${show(values[index])}`)));
      guide.setAttribute('x1', x(index));
      guide.setAttribute('x2', x(index));
      lines.forEach(({ values }, i) => {
        dots[i].style.display = isKnown(values[index]) ? '' : 'none';
        if (!isKnown(values[index])) return;
        dots[i].setAttribute('cx', x(index));
        dots[i].setAttribute('cy', y(values[index]));
      });
    };
    const follow = (event) => {
      const box = svg.getBoundingClientRect();
      const across = ((event.clientX - box.left) / box.width) * width;
      const index = Math.round(((across - plot.left) / (plot.right - plot.left)) * (count - 1));
      select(Math.max(0, Math.min(count - 1, index)));
    };
    svg.addEventListener('pointermove', follow);
    svg.addEventListener('pointerdown', follow);
    svg.addEventListener('pointerleave', () => select(count - 1));
    select(count - 1);

    const figure = make('figure', 'chart');
    figure.append(make('figcaption', '', `${title}${unit && ` (${unit})`}, ${first} to ${first + count - 1}`), key, svg);
    return figure;
  }

  // `columns` is a list of { name, values }. The newest year comes first.
  function yearTable(make, { caption, unit, places = 1, first, columns }) {
    const box = make('details', 'figures');
    const grid = make('table');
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
    addRow(head, ['Year', ...columns.map(({ name }) => name)], true);
    for (let index = columns[0].values.length - 1; index >= 0; index -= 1) {
      addRow(body, [String(first + index), ...columns.map(({ values }) => (isKnown(values[index]) ? values[index].toFixed(places) : 'No data'))]);
    }
    grid.append(make('caption', 'visually-hidden', `${caption}${unit && `, in ${unit}`}`), head, body);
    box.append(make('summary', '', 'Show these figures as a table'), grid);
    return box;
  }

  window.EnvCharts = { lineChart, yearTable };
})();
