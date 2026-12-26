/* Lists everyone whose wildlife records are used, on the Data sources page. */
(function () {
  'use strict';
  const holder = document.getElementById('sighting-credits');
  const add = (parent, tag, text) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    parent.append(node);
    return node;
  };
  fetch('data/processed/sightings.json', { cache: 'no-cache' })
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error())))
    .then((data) => {
      Object.values(data.species).forEach((species) => {
        const box = add(holder, 'details');
        add(box, 'summary', `${species.name}: ${species.providers.length} data partners, ${species.datasets.length} datasets`);
        [['Data partners', species.providers], ['Datasets', species.datasets]].forEach(([title, names]) => {
          add(box, 'h3', title);
          const list = add(box, 'ul');
          names.forEach((name) => add(list, 'li', name));
        });
      });
    })
    .catch(() => add(holder, 'p', 'The list of data partners could not load. Refresh to try again.'));
})();
