/* UK species trends from the UK Biodiversity Indicators (JNCC), opened from Wildlife.
   Nothing downloads until then. The verdicts are JNCC's own words. */
(function () {
  'use strict';

  const byId = (id) => document.getElementById(id);
  // [class, icon]. Always shown with the word as well.
  const VERDICTS = {
    Improving: ['is-better', '▲'],
    Deteriorating: ['is-worse', '▼'],
    'Little or no overall change': ['is-same', '■']
  };
  const last = (list) => list[list.length - 1];
  const change = ({ values }) => {
    const percent = Math.round(last(values) - 100);
    return percent ? `${percent < 0 ? 'Down' : 'Up'} ${Math.abs(percent)}%` : 'No change';
  };
  const years = ({ first, values }) => `${first} to ${first + values.length - 1}`;

  function connect(app) {
    const { make, showPanel, closePanel, showMessage } = app;
    const button = byId('trends-open');
    let data = null;

    function verdict({ assessed }) {
      const [name, icon] = VERDICTS[assessed] || ['is-same', ''];
      const line = make('p', `verdict ${name}`);
      if (icon) {
        const mark = make('span', '', `${icon} `);
        mark.setAttribute('aria-hidden', 'true');
        line.append(mark);
      }
      line.append(assessed || 'Not assessed');
      return line;
    }

    function chart(series) {
      const options = { title: `${series.name} (${series.first} = 100)`, unit: '', first: series.first };
      return [
        EnvCharts.lineChart(make, { ...options, lines: [{ name: 'Index', className: 'area', values: series.values }] }),
        EnvCharts.yearTable(make, { ...options, caption: options.title, columns: [{ name: 'Index', values: series.values }] })
      ];
    }

    function part(group) {
      const box = make('section', 'species-group');
      const [main, ...rest] = group.key === 'plants' ? [null, ...group.series] : group.series;
      box.append(make('h3', '', group.title), make('p', 'panel-note', `${group.covers}. ${group.meaning}`));
      if (main) {
        const headline = make('p', 'headline');
        headline.append(make('strong', '', change(main)), ` ${years(main)}`);
        box.append(headline, verdict(main), ...chart(main));
      }
      rest.forEach((series) => {
        const more = make('details', 'trend-more');
        const summary = make('summary');
        summary.append(make('strong', '', series.name), `: ${change(series).toLowerCase()}, ${years(series)}`);
        more.append(summary, verdict(series), ...chart(series));
        box.append(more);
      });
      const source = make('p', 'panel-note');
      const link = make('a', '', 'UK Biodiversity Indicators');
      link.href = group.source;
      link.target = '_blank';
      link.rel = 'noopener';
      link.append(make('span', 'visually-hidden', `: ${group.title} (opens in a new tab)`));
      source.append('Source: ', link, `, ${data.publisher}. Open Government Licence v3.0.`);
      box.append(make('p', 'trend-aware', `Be aware: ${group.aware}`), source, EnvUpdates.note(`species-${group.key}`));
      return box;
    }

    async function open() {
      if (!data) {
        button.setAttribute('aria-busy', 'true');
        try {
          const response = await fetch('data/processed/species-trends.json', { cache: 'no-cache' });
          if (!response.ok) throw new Error(`the server answered ${response.status}`);
          data = await response.json();
        } catch (error) {
          showMessage(`The species trends could not load: ${error.message}. Try again.`);
          return;
        } finally {
          button.removeAttribute('aria-busy');
        }
        if (byId('wildlife-bar').hidden) return; // left the section while loading
      }
      showPanel({
        kind: 'trends', title: 'UK species trends', opener: button, url: { panel: 'trends' },
        content: [
          make('p', 'panel-intro', 'How groups of species have changed since counting began. Each chart starts at 100, so 50 means half the level of the first year.'),
          make('p', 'panel-note', 'The labels are the official assessment by the Joint Nature Conservation Committee. They allow for uncertainty, so a small change can count as little or none.'),
          ...data.groups.map(part)
        ]
      });
    }

    button.addEventListener('click', () => (app.openKind() === 'trends' ? closePanel() : open()));
    return {
      open,
      sectionChanged(section) {
        byId('wildlife-bar').hidden = section !== 'Wildlife';
        if (section !== 'Wildlife' && app.openKind() === 'trends') closePanel({ returnFocus: false });
      }
    };
  }

  window.EnvTrends = { connect };
})();
