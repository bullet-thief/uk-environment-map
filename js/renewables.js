/* UK renewable electricity each year, from official statistics (DUKES table 6.2).
   Opened from the Climate section. Nothing downloads until then. */
(function () {
  'use strict';

  const byId = (id) => document.getElementById(id);
  const last = (list) => list[list.length - 1];
  const day = (date) => new Date(`${date}T12:00:00Z`)
    .toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

  function connect(app) {
    const { make, showPanel, closePanel, showMessage } = app;
    const button = byId('renewables-open');
    let data = null;

    function content() {
      const { first, unit, total, official, waste, sources } = data;
      const latest = first + total.length - 1;
      const headline = make('p', 'headline');
      headline.append(make('strong', '', last(total).toFixed(1)), ` ${unit} of renewable electricity in ${latest}, not counting burned waste`);

      const facts = make('dl', 'facts');
      Object.entries(sources).forEach(([name, values]) => facts.append(app.fact(name, `${last(values).toFixed(1)} ${unit}`)));

      const aware = make('div', 'be-aware');
      aware.append(make('h3', '', 'Be aware'),
        make('p', '', `The ${last(total).toFixed(1)} is our own subtraction. We took the published figure for energy from waste (${last(waste).toFixed(1)} ${unit}) away from the published total.`),
        make('p', '', 'This is electricity only. Heating and transport fuels are not included. Bioenergy means electricity from burning plant and animal material such as wood pellets, and from gas made by landfill, sewage and rotting waste.'),
        make('p', '', 'Batteries and pumped storage hold electricity made elsewhere, so they are not counted.'));

      const source = make('p', 'panel-note');
      const link = make('a', '', 'Digest of UK Energy Statistics, table 6.2');
      link.href = data.source;
      link.target = '_blank';
      link.rel = 'noopener';
      link.append(make('span', 'visually-hidden', ' (opens in a new tab)'));
      source.append('Source: ', link, `, Department for Energy Security and Net Zero, published ${day(data.published)}. Open Government Licence v3.0. A terawatt-hour (TWh) is a billion units of electricity.`);

      return [
        make('p', 'place', 'Whole UK'),
        headline,
        make('p', 'change', `The official total is ${last(official).toFixed(1)} ${unit}, which includes the biodegradable part of burned waste. In ${first} our figure was ${total[0].toFixed(1)} ${unit}.`),
        EnvCharts.lineChart(make, {
          title: 'Renewable electricity generated', unit, first,
          lines: [{ name: 'Without waste', className: 'area', values: total }, { name: 'Official total', className: 'average', values: official }]
        }),
        EnvCharts.yearTable(make, {
          caption: 'Renewable electricity generated in the UK', unit, first,
          columns: [{ name: 'Without waste', values: total }, { name: 'Official total', values: official }]
        }),
        make('h3', 'flood-heading', `Where it came from in ${latest}`), facts, aware, source, EnvUpdates.note('renewables')
      ];
    }

    async function open() {
      if (app.openKind() === 'renewables') return;
      if (!data) {
        button.setAttribute('aria-busy', 'true');
        try {
          const response = await fetch('data/processed/renewables.json', { cache: 'no-cache' });
          if (!response.ok) throw new Error(`the server answered ${response.status}`);
          data = await response.json();
        } catch (error) {
          showMessage(`The renewable electricity trend could not load: ${error.message}. Try again.`);
          return;
        } finally {
          button.removeAttribute('aria-busy');
        }
        if (byId('climate-bar').hidden) return; // left the section while loading
      }
      showPanel({ kind: 'renewables', title: 'Renewable electricity', content: content(), opener: button, url: { panel: 'renewables' } });
    }

    button.addEventListener('click', () => (app.openKind() === 'renewables' ? closePanel() : open()));

    return {
      open,
      sectionChanged(section) {
        if (section !== 'Climate' && app.openKind() === 'renewables') closePanel({ returnFocus: false });
      }
    };
  }

  window.EnvRenewables = { connect };
})();
