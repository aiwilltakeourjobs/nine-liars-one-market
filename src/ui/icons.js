// icons.js: little ink doodles for the goods (24x24, stroked), as SVG strings.
// A wash of colour sits under the ink so they read at small sizes.

const D = {
  wheat: {
    wash: '#e8c25a',
    ink: 'M12 22V8 M12 12c-3-1-4-3-4-5 3 0 4 2 4 5zM12 12c3-1 4-3 4-5-3 0-4 2-4 5zM12 16c-3-1-4-3-4-5 3 0 4 2 4 5zM12 16c3-1 4-3 4-5-3 0-4 2-4 5zM12 8c-1-2-1-4 0-6 1 2 1 4 0 6z',
  },
  fish: { wash: '#8fb8d6', ink: 'M3 12c3-5 10-6 15 0-5 6-12 5-15 0zM18 12l4-4v8zM7 11.2h.1M10 9c1 2 1 4 0 6' },
  wool: { wash: '#e9e1d3', ink: 'M12 4a8 8 0 1 0 .1 0zM6 8c4 1 8 5 10 11M5 13c4 0 8 3 9 7M9 5c3 2 7 7 8 12M15 5c-2 3-1 9 2 12' },
  salt: { wash: '#d9e2ea', ink: 'M8 7h8l1 14H7zM9 3h6v4H9zM7 12h10M10 16h.1M13 17h.1M12 14.5h.1' },
  wood: { wash: '#b98a5a', ink: 'M3 8h15a3 4 0 0 1 0 8H3zM18 8a3 4 0 0 0 0 8M19 11.5a1 1 0 1 0 .1 0M3 12h8M6 10h6' },
  cloth: { wash: '#c86b6b', ink: 'M4 6h14v12H4zM18 6a2 6 0 0 1 0 12M7 6v12M4 10h3M4 14h3M10 9h6M10 12h5M10 15h6' },
  iron: { wash: '#9aa3ad', ink: 'M3 15l4-6h14l-4 6zM3 15v3h14v-3M17 18l4-6v-3M8 12h7' },
  spices: { wash: '#d08a3a', ink: 'M8 9c-3 3-4 8-1 11h10c3-3 2-8-1-11zM8 9h8M9 9l-1-4h8l-1 4M10 14h.1M14 13h.1M12 17h.1' },
  gold: { wash: '#e3b23c', ink: 'M5 15l3-7 6-2 5 4 1 6-5 3-7 0zM9 10l3 2 4-1M12 12l-1 5' },
  herbs: { wash: '#7fae6a', ink: 'M12 22V10M12 14c-4 0-6-3-6-6 4 0 6 3 6 6zM12 12c4 0 6-3 6-6-4 0-6 3-6 6zM12 18c-3 0-5-2-5-4 3 0 5 2 5 4zM12 17c3 0 5-2 5-4-3 0-5 2-5 4zM10 22h4' },
  pearl: { wash: '#f1ece4', ink: 'M12 6a6 6 0 1 0 .1 0zM9 9.5a1.5 1.5 0 1 0 .1 0M4 20c4-2 12-2 16 0' },
  saffron: { wash: '#e05d2a', ink: 'M12 21c0-6-1-10-4-14M12 21c0-6 1-10 4-14M12 21V7M8 7c-1-1-1-3 0-4M16 7c1-1 1-3 0-4M12 7c-1-2 0-4 0-4' },
  map: { wash: '#e3cf9c', ink: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14M5 11l2 1M11 9l2 2M13 9l-2 2M17 14l2-1' },
  coins: { wash: '#e3b23c', ink: 'M12 5a7 7 0 1 0 .1 0zM12 8v8M10 9.5c0-1 4-1 4 .5s-4 1-4 2.5 4 1.5 4 .5' },
};

/** Inline SVG for a good. size in CSS px (defaults to 1.4em via CSS). */
export function goodIcon(good, cls = 'gi') {
  const d = D[good] || D.coins;
  return (
    `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">` +
    `<circle cx="12" cy="13" r="8.5" fill="${d.wash}" opacity=".55"/>` +
    `<path d="${d.ink}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>` +
    `</svg>`
  );
}

/** The same doodle as SVG elements (for the scene), centred on 0,0 at the given scale. */
export function goodGlyph(good, scale = 1) {
  const d = D[good] || D.coins;
  return (
    `<g transform="scale(${scale}) translate(-12 -12)">` +
    `<circle cx="12" cy="13" r="8.5" fill="${d.wash}" opacity=".6"/>` +
    `<path d="${d.ink}" fill="none" stroke="var(--ink)" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>` +
    `</g>`
  );
}

export const SPEAKER_ON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M16 9c1.5 1.5 1.5 4.5 0 6M18.5 6.5c3 3 3 8 0 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
export const SPEAKER_OFF =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M16 9l6 6M22 9l-6 6" fill="none" stroke="#c0392b" stroke-width="2.4" stroke-linecap="round"/></svg>';
