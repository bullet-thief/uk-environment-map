/* The map: MapLibre with OpenFreeMap tiles, over our own UK outline. Everything
   we show (markers, counts, nation names, shaded areas) is drawn from local files,
   so it still works if the tiles do not load. */
(function () {
  'use strict';

  const SEA = '#dce8ec'; // the same as --sea in styles.css
  const LAND = '#f6f8f6';
  const INK = '#15282e';
  const HALO = '#ffffff';
  const TILES = 'https://tiles.openfreemap.org/planet';
  const FONTS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
  const MAX_ZOOM = 14; // the outline is accurate to about 200 m, so go no closer
  const EMPTY = { type: 'FeatureCollection', features: [] };

  // Shown while the whole UK is in view. Tile labels take over on zooming in.
  const NATIONS = [['Scotland', 57.1, -4.4], ['England', 53.0, -1.0], ['Wales', 52.35, -3.75], ['Northern Ireland', 54.85, -6.75]];
  const CITIES = [['London', 51.507, -0.128], ['Birmingham', 52.48, -1.9], ['Manchester', 53.48, -2.244],
    ['Glasgow', 55.861, -4.25], ['Edinburgh', 55.953, -3.189], ['Cardiff', 51.481, -3.179], ['Belfast', 54.597, -5.93]];

  const toLngLat = ([lat, lon]) => [lon, lat];

  function boundsOf(points) {
    const bounds = new maplibregl.LngLatBounds();
    points.forEach(([lat, lon]) => bounds.extend([lon, lat]));
    return bounds;
  }

  // Douglas-Peucker, so that testing whether a place name is in the UK stays quick.
  function simplify(ring, tolerance) {
    const keep = new Set([0, ring.length - 1]);
    const stack = [[0, ring.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      const [ay, ax] = ring[a];
      const [by, bx] = ring[b];
      const length = Math.hypot(bx - ax, by - ay);
      let worst = 0;
      let at = -1;
      for (let i = a + 1; i < b; i += 1) {
        const [y, x] = ring[i];
        const off = length
          ? Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / length
          : Math.hypot(x - ax, y - ay);
        if (off > worst) { worst = off; at = i; }
      }
      if (worst > tolerance) { keep.add(at); stack.push([a, at], [at, b]); }
    }
    return [...keep].sort((a, b) => a - b).map((i) => ring[i]);
  }

  // Groups points that would overlap at this zoom. A group is drawn on whichever
  // member is nearest its middle, so it is always at a real place, never at sea.
  function group(items, zoom, radius) {
    const world = 512 * 2 ** zoom;
    const cells = new Map();
    const groups = [];
    items.forEach((item) => {
      const sin = Math.sin((item.lat * Math.PI) / 180);
      const x = ((item.lon + 180) / 360) * world;
      const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world;
      const column = Math.floor(x / radius);
      const row = Math.floor(y / radius);
      let found = null;
      if (!item.solo) {
        for (let i = column - 1; i <= column + 1 && !found; i += 1) {
          for (let j = row - 1; j <= row + 1 && !found; j += 1) {
            found = (cells.get(`${i},${j}`) || []).find((other) => Math.hypot(other.x - x, other.y - y) < radius);
          }
        }
      }
      if (found) {
        found.items.push(item);
        return;
      }
      const fresh = { x, y, items: [item] };
      groups.push(fresh);
      if (item.solo) return;
      const key = `${column},${row}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(fresh);
    });
    const project = (item) => {
      const sin = Math.sin((item.lat * Math.PI) / 180);
      return [((item.lon + 180) / 360) * world, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world];
    };
    const anchor = (entry) => {
      const points = entry.items.map(project);
      const mx = points.reduce((sum, point) => sum + point[0], 0) / points.length;
      const my = points.reduce((sum, point) => sum + point[1], 0) / points.length;
      let best = 0;
      points.forEach((point, i) => {
        if (Math.hypot(point[0] - mx, point[1] - my) < Math.hypot(points[best][0] - mx, points[best][1] - my)) best = i;
      });
      [entry.x, entry.y] = points[best];
      entry.lat = entry.items[best].lat;
      entry.lon = entry.items[best].lon;
    };
    groups.forEach(anchor);
    // Join any groups that would still be drawn on top of each other, biggest first.
    let merged = true;
    while (merged) {
      merged = false;
      groups.sort((a, b) => b.items.length - a.items.length);
      const kept = [];
      groups.forEach((entry) => {
        const near = !entry.items[0].solo && kept.find((other) => !other.items[0].solo
          && Math.hypot(other.x - entry.x, other.y - entry.y) < radius * 0.9);
        if (!near) { kept.push(entry); return; }
        near.items.push(...entry.items);
        anchor(near);
        merged = true;
      });
      groups.length = 0;
      groups.push(...kept);
    }
    return groups;
  }

  // Stripes for areas with no figure, so they never look like a low one.
  function hatch() {
    const size = 12;
    const data = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        data.set((x + y) % 6 < 2 ? [154, 169, 174, 255] : [255, 255, 255, 255], (y * size + x) * 4);
      }
    }
    return { width: size, height: size, data };
  }

  /* `padding` says how much room to leave around the UK. `scrolls` is true on phones, where
     one finger moves the page and two move the map. `onDrawn` runs once the UK is on screen. */
  function create({ container, outline, make, calm, padding, scrolls, onDrawn, onTileError }) {
    const ukBounds = boundsOf(outline ? outline.flat() : [[49.8, -8.2], [60.9, 1.9]]);
    const sets = new Map(); // id -> { items, options, groups, zoom, markers }
    const shapes = new Map(); // id -> { options, data }
    let selected = null; // id of the highlighted marker
    let atHome = true; // still showing the whole UK
    let ready = false;
    let tilesShown = false;
    const waiting = [];

    const map = new maplibregl.Map({
      container,
      style: { version: 8, glyphs: FONTS, sources: {}, layers: [{ id: 'sea', type: 'background', paint: { 'background-color': SEA } }] },
      bounds: ukBounds,
      fitBoundsOptions: { padding: padding() },
      cooperativeGestures: scrolls(),
      maxBounds: [[-40, 40], [34, 68]],
      maxZoom: MAX_ZOOM,
      attributionControl: false, // the credits have their own strip, off the map
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false
    });
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    // Quicker than the defaults (1/450 for a wheel, 1/100 for a trackpad).
    map.scrollZoom.setWheelZoomRate(1 / 180);
    map.scrollZoom.setZoomRate(1 / 60);
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');
    map.getCanvas().setAttribute('aria-label', 'Map of the UK. Arrow keys move the map, plus and minus zoom.');

    /* ---------- Place names drawn by us ---------- */

    function placeName(text, className, lat, lon) {
      const element = make('div', className, text);
      element.setAttribute('aria-hidden', 'true');
      new maplibregl.Marker({ element }).setLngLat([lon, lat]).addTo(map);
    }
    NATIONS.forEach(([name, lat, lon]) => placeName(name, 'nation-name', lat, lon));
    CITIES.forEach(([name, lat, lon]) => placeName(name, 'city-name', lat, lon));

    const labelState = () => {
      const zoom = map.getZoom();
      container.classList.toggle('is-near', tilesShown && zoom >= 6.6);
      container.classList.toggle('is-far', zoom < 5.1);
    };
    map.on('zoom', labelState);
    labelState();

    /* ---------- Base layers ---------- */

    function baseLayers() {
      const rings = (outline || []).map((ring) => ring.map(toLngLat));
      const uk = { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: rings.map((ring) => [ring]) } };
      const world = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
      const mask = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [world, ...rings] } };

      if (outline) {
        map.addSource('uk', { type: 'geojson', data: uk });
        map.addLayer({ id: 'land', type: 'fill', source: 'uk', paint: { 'fill-color': LAND } });
      }

      // Without the outline other countries could not be hidden, so show no tiles.
      if (outline) {
        map.addSource('ofm', { type: 'vector', url: TILES });
        const tile = (id, type, layer, extra) => map.addLayer({ id, type, source: 'ofm', 'source-layer': layer, ...extra });
        tile('water', 'fill', 'water', { paint: { 'fill-color': SEA } });
        tile('woods', 'fill', 'landcover', { minzoom: 9, filter: ['==', ['get', 'class'], 'wood'], paint: { 'fill-color': '#e3ecdc' } });
        tile('roads-main', 'line', 'transportation', {
          minzoom: 7,
          filter: ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], true, false],
          paint: { 'line-color': '#b5c0c3', 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.4, 14, 3] }
        });
        tile('roads-small', 'line', 'transportation', {
          minzoom: 11,
          filter: ['match', ['get', 'class'], ['secondary', 'tertiary', 'minor'], true, false],
          paint: { 'line-color': '#d3dbdd', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.3, 14, 1.6] }
        });
        map.addSource('mask', { type: 'geojson', data: mask });
        map.addLayer({ id: 'mask', type: 'fill', source: 'mask', paint: { 'fill-color': SEA } });
      }

      // Shaded areas go just under this, and so under the place names.
      map.addSource('empty', { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'above-shapes', type: 'line', source: 'empty' });

      if (!outline) return;
      // Over the shading, so that pale areas do not fade into the sea.
      map.addLayer({ id: 'coast', type: 'line', source: 'uk', paint: { 'line-color': '#7f9198', 'line-width': 0.8 } });
      const big = outline.filter((ring) => ring.length > 60).map((ring) => simplify(ring, 0.015)).filter((ring) => ring.length > 3);
      const inUk = ['within', { type: 'MultiPolygon', coordinates: big.map((ring) => [ring.map(toLngLat)]) }];
      // Each kind of place appears at a closer zoom than the one before.
      [['city', 6.6, 13], ['town', 8.8, 12], ['village', 11, 11.5], ['suburb', 12, 11]].forEach(([kind, minzoom, size]) => {
        map.addLayer({
          id: `name-${kind}`, type: 'symbol', source: 'ofm', 'source-layer': 'place', minzoom,
          filter: ['all', ['==', ['get', 'class'], kind], inUk],
          layout: { 'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']], 'text-font': ['Noto Sans Regular'], 'text-size': size },
          paint: { 'text-color': INK, 'text-halo-color': HALO, 'text-halo-width': 1.6 }
        });
      });
      map.addLayer({
        id: 'name-road', type: 'symbol', source: 'ofm', 'source-layer': 'transportation_name', minzoom: 12.5,
        layout: { 'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'symbol-placement': 'line' },
        paint: { 'text-color': '#4a5b61', 'text-halo-color': HALO, 'text-halo-width': 1.6 }
      });
    }

    let warned = false;
    map.on('error', (event) => {
      if (warned || !/openfreemap|ofm/.test(`${event.sourceId || ''} ${event.error && event.error.message}`)) return;
      warned = true;
      onTileError();
    });
    map.on('sourcedata', (event) => {
      if (tilesShown || event.sourceId !== 'ofm' || !event.tile) return;
      tilesShown = true;
      labelState();
    });
    map.once('style.load', () => {
      map.addImage('hatch', hatch(), { pixelRatio: 2 });
      baseLayers();
      ready = true;
      // Slow or failed background tiles must not hold this up, so wait only for our own outline.
      const check = () => {
        if (outline && !map.isSourceLoaded('uk')) return;
        map.off('render', check);
        onDrawn();
      };
      map.on('render', check);
      waiting.splice(0).forEach((task) => task());
    });
    const whenReady = (task) => (ready ? task() : waiting.push(task));

    /* ---------- Markers and counts ---------- */

    function zoomInto(set, entry) {
      const bounds = boundsOf(entry.items.map((item) => [item.lat, item.lon]));
      const camera = map.cameraForBounds(bounds, { padding: 70, maxZoom: MAX_ZOOM });
      const spread = Math.max(bounds.getEast() - bounds.getWest(), bounds.getNorth() - bounds.getSouth());
      if (set.options.onStack && (spread < 0.002 || map.getZoom() >= MAX_ZOOM - 0.5)) {
        set.options.onStack(entry.items);
        return;
      }
      atHome = false;
      map.easeTo({ center: camera.center, zoom: Math.max(camera.zoom, map.getZoom() + 1) });
    }

    function build(set, entry) {
      const element = make('button');
      element.type = 'button';
      const { items } = entry;
      if (items.length === 1) {
        const [item] = items;
        element.className = `pin ${item.cls || ''}`;
        element.innerHTML = item.icon; // fixed SVG chosen by our code, never file text
        element.setAttribute('aria-label', item.label);
        element.title = item.title || item.label;
        element.classList.toggle('is-selected', item.id === selected);
        element.addEventListener('click', (event) => { event.stopPropagation(); set.options.onPick(item); });
      } else {
        const look = set.options.cluster(items); // { cls, icon, noun, short }
        element.className = `cluster ${look.cls}`;
        element.innerHTML = look.icon || '';
        element.append(make('span', '', `${items.length.toLocaleString('en-GB')} ${look.short}`));
        const label = `${items.length.toLocaleString('en-GB')} ${look.noun} close together. Zoom in`;
        element.setAttribute('aria-label', label);
        element.title = label;
        element.classList.toggle('is-selected', items.some((item) => item.id === selected));
        element.addEventListener('click', (event) => { event.stopPropagation(); zoomInto(set, entry); });
      }
      return new maplibregl.Marker({ element }).setLngLat([entry.lon, entry.lat]);
    }

    function draw(set) {
      const zoom = Math.floor(map.getZoom() * 2) / 2;
      if (set.zoom !== zoom) {
        set.groups = group(set.items, zoom, set.options.radius || 44);
        set.zoom = zoom;
      }
      const view = map.getBounds();
      const padX = (view.getEast() - view.getWest()) * 0.2;
      const padY = (view.getNorth() - view.getSouth()) * 0.2;
      const wanted = new Map();
      set.groups.forEach((entry) => {
        if (entry.lon < view.getWest() - padX || entry.lon > view.getEast() + padX
          || entry.lat < view.getSouth() - padY || entry.lat > view.getNorth() + padY) return;
        wanted.set(`${entry.items[0].id}|${entry.items.length}|${entry.lat.toFixed(5)}`, entry);
      });
      // Remember whose marker had keyboard focus, in case it is about to be replaced.
      let focused = null;
      set.markers.forEach((marker, key) => {
        if (wanted.has(key)) return;
        if (marker.getElement() === document.activeElement) focused = key.split('|')[0];
        marker.remove();
        set.markers.delete(key);
      });
      wanted.forEach((entry, key) => {
        if (!set.markers.has(key)) set.markers.set(key, build(set, entry).addTo(map));
      });
      if (focused === null) return;
      const next = [...wanted].find(([, entry]) => entry.items.some((item) => String(item.id) === focused));
      (next ? set.markers.get(next[0]).getElement() : map.getCanvas()).focus({ preventScroll: true });
    }

    const redraw = () => sets.forEach(draw);
    map.on('moveend', redraw);

    function removePoints(id) {
      const set = sets.get(id);
      if (!set) return;
      set.markers.forEach((marker) => marker.remove());
      sets.delete(id);
    }

    function points(id, items, options) {
      removePoints(id);
      const set = { items, options, zoom: null, groups: [], markers: new Map() };
      sets.set(id, set);
      draw(set);
    }

    function select(id) {
      selected = id;
      sets.forEach((set) => {
        set.markers.forEach((marker) => marker.remove());
        set.markers.clear();
        draw(set);
      });
    }

    const elementFor = (id) => {
      for (const set of sets.values()) {
        for (const [key, marker] of set.markers) if (key.startsWith(`${id}|`)) return marker.getElement();
      }
      return null;
    };

    /* ---------- Shaded shapes ---------- */

    const tip = make('div', 'map-tip');
    tip.hidden = true;
    container.append(tip);

    function removeShape(id) {
      const shape = shapes.get(id);
      shapes.delete(id);
      tip.hidden = true;
      if (!shape || !shape.added) return;
      shape.handlers.forEach(([type, handler]) => map.off(type, `${id}-fill`, handler));
      [`${id}-fill`, `${id}-none`, `${id}-line`, `${id}-dash`, `${id}-casing`, `${id}-selected`].forEach((layer) => map.removeLayer(layer));
      map.removeSource(id);
      map.getCanvas().style.cursor = '';
    }

    // Each feature carries: key, fill, line, width, dashed, and empty when there is no figure.
    function shape(id, data, options = {}) {
      removeShape(id);
      const entry = { handlers: [], added: false };
      shapes.set(id, entry);
      whenReady(() => {
        if (shapes.get(id) !== entry) return;
        entry.added = true;
        map.addSource(id, { type: 'geojson', data });
        const add = (suffix, type, extra) => map.addLayer({ id: `${id}-${suffix}`, type, source: id, ...extra }, 'above-shapes');
        add('fill', 'fill', { paint: {
          'fill-color': ['get', 'fill'],
          // Solid from afar, to match the key. Roads and towns show through close up.
          'fill-opacity': options.opacity || ['interpolate', ['linear'], ['zoom'], 7, 1, 10, 0.6]
        } });
        add('none', 'fill', { filter: ['==', ['get', 'empty'], true], paint: { 'fill-pattern': 'hatch' } });
        add('line', 'line', { filter: ['!=', ['get', 'dashed'], true], paint: { 'line-color': ['get', 'line'], 'line-width': ['get', 'width'] } });
        add('dash', 'line', { filter: ['==', ['get', 'dashed'], true], paint: { 'line-color': ['get', 'line'], 'line-width': ['get', 'width'], 'line-dasharray': [2, 2] } });
        add('casing', 'line', { filter: ['==', ['get', 'key'], ''], paint: { 'line-color': '#ffffff', 'line-width': 7 } });
        add('selected', 'line', { filter: ['==', ['get', 'key'], ''], paint: { 'line-color': INK, 'line-width': 3 } });
        const on = (type, handler) => { entry.handlers.push([type, handler]); map.on(type, `${id}-fill`, handler); };
        if (options.tip) {
          on('mousemove', (event) => {
            tip.textContent = options.tip(event.features[0].properties.key);
            tip.hidden = false;
            tip.style.transform = `translate(${event.point.x + 14}px, ${event.point.y + 14}px)`;
            map.getCanvas().style.cursor = 'pointer';
          });
          on('mouseleave', () => { tip.hidden = true; map.getCanvas().style.cursor = ''; });
        }
        if (options.onClick) on('click', (event) => { tip.hidden = true; options.onClick(event.features[0].properties.key); });
      });
    }

    function highlight(id, key) {
      whenReady(() => {
        if (!map.getLayer(`${id}-selected`)) return;
        ['casing', 'selected'].forEach((part) => map.setFilter(`${id}-${part}`, ['==', ['get', 'key'], key || '']));
      });
    }

    /* ---------- Moving about ---------- */

    function home() {
      atHome = true;
      map.fitBounds(ukBounds, { padding: padding(), duration: 0 });
    }
    map.on('movestart', (event) => { if (event.originalEvent) atHome = false; });

    let queued = 0;
    new ResizeObserver(() => {
      cancelAnimationFrame(queued);
      queued = requestAnimationFrame(() => {
        if (!container.clientWidth || !container.clientHeight) return;
        map.resize();
        if (scrolls()) map.cooperativeGestures.enable();
        else map.cooperativeGestures.disable();
        if (atHome) home();
        redraw();
      });
    }).observe(container);

    function reveal(lat, lon, zoom) {
      const { x, y } = map.project([lon, lat]);
      const inside = x > 60 && y > 60 && x < container.clientWidth - 60 && y < container.clientHeight - 60;
      if (inside && !zoom) return;
      atHome = false;
      map.easeTo({ center: [lon, lat], zoom: zoom ? Math.max(zoom, map.getZoom()) : map.getZoom(), duration: calm.matches ? 0 : 500 });
    }

    function fit(points2, maxZoom = 11) {
      atHome = false;
      map.fitBounds(boundsOf(points2), { padding: 40, maxZoom, duration: calm.matches ? 0 : 500 });
    }

    return { points, removePoints, select, elementFor, shape, removeShape, highlight, reveal, fit, home, isHome: () => atHome };
  }

  window.EnvMap = { create };
})();
