// Small line icons for the technology notes' seven points (drawn for this site; no stock thumbnails).
const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'square' as const };

const OLED = [
  // picture quality: a pixel with its own light
  <g key="0" {...P}><rect x="6" y="6" width="28" height="20" /><path d="M14 32h12M20 26v6" /><rect x="17" y="13" width="6" height="6" fill="currentColor" /></g>,
  // thinner and lighter: stacked thin layers
  <g key="1" {...P}><path d="M5 14l15-7 15 7-15 7z" /><path d="M5 20l15 7 15-7" /><path d="M5 26l15 7 15-7" /></g>,
  // flexible and curved
  <g key="2" {...P}><path d="M6 28c6-14 22-14 28 0" /><path d="M6 22c6-14 22-14 28 0" opacity=".5" /></g>,
  // faster response: a step
  <g key="3" {...P}><path d="M4 30h8V10h24" /><path d="M28 4l8 6-8 6" /></g>,
  // energy efficiency: a battery with one cell
  <g key="4" {...P}><rect x="5" y="12" width="26" height="16" /><path d="M31 17h4v6h-4" /><rect x="9" y="16" width="6" height="8" fill="currentColor" /></g>,
  // wide colour gamut: overlapping circles
  <g key="5" {...P}><circle cx="15" cy="16" r="8" /><circle cx="25" cy="16" r="8" /><circle cx="20" cy="25" r="8" /></g>,
  // durability and lifespan: an hourglass
  <g key="6" {...P}><path d="M11 5h18M11 35h18M13 5c0 10 14 10 14 15S13 25 13 35M27 5c0 10-14 10-14 15s14 5 14 15" /></g>,
];

const PROC = [
  // high performance: a chip
  <g key="0" {...P}><rect x="10" y="10" width="20" height="20" /><rect x="15" y="15" width="10" height="10" /><path d="M14 4v6M20 4v6M26 4v6M14 30v6M20 30v6M26 30v6M4 14h6M4 20h6M4 26h6M30 14h6M30 20h6M30 26h6" /></g>,
  // hardware acceleration: chevrons
  <g key="1" {...P}><path d="M6 8l12 12L6 32M18 8l12 12-12 12" /></g>,
  // AI and machine learning: a small network
  <g key="2" {...P}><circle cx="8" cy="10" r="3" /><circle cx="8" cy="30" r="3" /><circle cx="20" cy="20" r="3" /><circle cx="32" cy="10" r="3" /><circle cx="32" cy="30" r="3" /><path d="M11 11l6 7M11 29l6-7M23 18l6-6M23 22l6 6" /></g>,
  // low power: a falling curve
  <g key="3" {...P}><path d="M5 8c8 0 10 24 30 24" /><path d="M5 34h30" /></g>,
  // standards support: brackets
  <g key="4" {...P}><path d="M14 6H8v28h6M26 6h6v28h-6" /><path d="M15 16h10M15 24h10" /></g>,
  // connectivity: linked ports
  <g key="5" {...P}><rect x="4" y="14" width="12" height="12" /><rect x="24" y="14" width="12" height="12" /><path d="M16 20h8" /></g>,
  // security: a shield
  <g key="6" {...P}><path d="M20 4l13 5v10c0 9-6 14-13 17C13 33 7 28 7 19V9z" /><path d="M14 20l4 4 8-8" /></g>,
];

export function NoteIcon({ note, index }: { note: 'oled' | 'processors'; index: number }) {
  const set = note === 'oled' ? OLED : PROC;
  return (
    <svg className="note-icon" viewBox="0 0 40 40" width="40" height="40" aria-hidden="true" focusable="false">
      {set[index % set.length]}
    </svg>
  );
}
