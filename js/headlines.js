/* The four figures at the top of the home screen. The words come from data/headlines.csv
   by way of scripts/build_headlines.py. Every trend has an icon and a word, not just a colour. */
(function () {
  'use strict';

  const FILE = 'data/processed/headlines.json';
  const ICONS = {
    better: '<circle cx="8" cy="8" r="7"/><path class="mark" d="M4.5 8.2 7 10.8 11.6 5.6"/>',
    worse: '<path d="M8 1 15.5 14.5H.5Z"/><path class="mark" d="M8 5.8V10M8 11.8v1"/>',
    mixed: '<circle class="ring" cx="8" cy="8" r="6.2"/><path d="M8 1.8a6.2 6.2 0 0 0 0 12.4Z"/>'
  };
  const PART_TREND = ['better', 'mixed', 'worse'];

  // The charts repeat what the words say, so they are hidden from screen readers.
  function drawing(viewBox, className) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('class', className);
    svg.setAttribute('aria-hidden', 'true');
    const add = (tag, attributes, text) => {
      const node = document.createElementNS(svg.namespaceURI, tag);
      Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, value));
      if (text !== undefined) node.textContent = text;
      svg.append(node);
    };
    return { svg, add };
  }

  function chart({ type, first, last, values, items, caption }) {
    const { svg, add } = drawing('0 0 150 64', 'spark');
    if (type === 'line') {
      const top = Math.max(...values) * 1.02;
      const spots = values.map((value, i) => [4 + (i / (values.length - 1)) * 142, 46 - (value / top) * 38]); // from zero
      add('path', { class: 'base', d: 'M4 46H146' });
      add('path', { class: 'trend', d: `M${spots.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}` });
      const [x, y] = spots[spots.length - 1];
      add('circle', { cx: x, cy: y.toFixed(1), r: 4 });
      add('text', { x: 4, y: 61 }, first);
      add('text', { x: 146, y: 61, 'text-anchor': 'end' }, last);
    } else if (type === 'bars') {
      const most = Math.max(...items.map(([, value]) => value));
      items.forEach(([label, value], i) => {
        add('rect', { class: i === items.length - 1 ? 'now' : 'before', x: 4, y: 3 + i * 19, width: ((value / most) * 142).toFixed(1), height: 16 });
        add('text', { class: 'inside', x: 10, y: 15.5 + i * 19 }, `${label}: ${value}`);
      });
      add('text', { x: 4, y: 57 }, caption);
    } else {
      const total = items.reduce((sum, [, value]) => sum + value, 0);
      let x = 4;
      items.forEach(([label, value], i) => {
        const width = (value / total) * 142;
        add('rect', { class: `is-${PART_TREND[i]}`, x: x.toFixed(1), y: 8, width: (width - 2).toFixed(1), height: 26 });
        add('text', { class: 'inside', x: (x + width / 2 - 1).toFixed(1), y: 26, 'text-anchor': 'middle' }, value);
        add('text', { x: (x + (width - 2) / 2).toFixed(1), y: 50, 'text-anchor': 'middle' }, label);
        x += width;
      });
    }
    return svg;
  }

  function row(make, item) {
    const line = make('li', 'headline-row');
    const figure = make('p', 'headline-figure');
    figure.append(make('strong', '', item.value), ' ', make('span', '', item.words));
    const trend = make('p', `trend is-${item.trend}`);
    trend.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true">${ICONS[item.trend] || ''}</svg>`; // our own icons
    trend.append(item.trend_words);
    const note = make('p', 'headline-note', `${item.covers}. ${item.note}. `);
    const link = make('a', '', `${item.source_name}, ${item.published}`);
    link.href = item.source;
    link.target = '_blank';
    link.rel = 'noopener';
    link.append(make('span', 'visually-hidden', ' (opens in a new tab)'));
    note.append(link);
    line.append(figure, chart(item.chart), trend, note);
    return line;
  }

  async function load(make) {
    const list = document.getElementById('headline-list');
    try {
      const response = await fetch(FILE, { cache: 'no-cache' });
      if (!response.ok) throw new Error(`the server answered ${response.status}`);
      list.replaceChildren(...(await response.json()).map((item) => row(make, item)));
    } catch (error) {
      list.replaceChildren(make('li', 'headline-row', 'The headline figures could not load. Refresh to try again.'));
    }
  }

  window.EnvHeadlines = { load };
})();
