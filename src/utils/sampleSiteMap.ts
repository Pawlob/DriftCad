/**
 * Built-in architectural cadastral site plan encoded as a crisp vector SVG data URL.
 * Natural dimensions: 1200 x 800 px.
 * True scale: 20 px/m -> represents a 60 m x 40 m site context.
 * The printed graphic scale bar near the bottom-left spans exactly 400 px (20 m)
 * so users can immediately test the 2-Point Scale Calibration tool on it.
 */
export const SAMPLE_SITE_MAP_WIDTH = 1200;
export const SAMPLE_SITE_MAP_HEIGHT = 800;
export const SAMPLE_SITE_MAP_PIXELS_PER_METER = 20;

const SAMPLE_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
  <defs>
    <pattern id="hatch" width="12" height="12" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
      <line x1="0" y1="0" x2="0" y2="12" stroke="#cbd5e1" stroke-width="1" />
    </pattern>
    <pattern id="streetHatch" width="8" height="8" patternTransform="rotate(-45 0 0)" patternUnits="userSpaceOnUse">
      <line x1="0" y1="0" x2="0" y2="8" stroke="#e2e8f0" stroke-width="0.7" />
    </pattern>
  </defs>

  <!-- Crisp drafting paper background -->
  <rect width="1200" height="800" fill="#f8fafc" />

  <!-- Subtle topographic contour lines -->
  <g fill="none" stroke="#dce5ee" stroke-width="1.2">
    <path d="M -20 260 C 180 220, 320 120, 560 150 S 940 90, 1220 140" />
    <path d="M -20 350 C 210 300, 380 210, 620 235 S 960 180, 1220 230" />
    <path d="M -20 440 C 220 400, 420 310, 680 340 S 990 295, 1220 330" />
    <path d="M -20 535 C 260 500, 460 440, 740 465 S 1020 420, 1220 455" />
    <path d="M -20 620 C 290 605, 510 560, 790 580 S 1040 545, 1220 570" />
  </g>
  <g fill="#94a3b8" font-family="ui-monospace, SFMono-Regular, monospace" font-size="11">
    <text x="1110" y="128">+104.0</text>
    <text x="1110" y="218">+103.0</text>
    <text x="1110" y="318">+102.0</text>
    <text x="1110" y="443">+101.0</text>
    <text x="1110" y="558">+100.0</text>
  </g>

  <!-- Neighboring building footprints (context) -->
  <g fill="#eef2f6" stroke="#cbd5e1" stroke-width="1.5">
    <rect x="30" y="130" width="120" height="240" />
    <rect x="30" y="130" width="120" height="240" fill="url(#hatch)" opacity="0.45" />
    <rect x="1030" y="110" width="135" height="210" />
    <rect x="1030" y="110" width="135" height="210" fill="url(#hatch)" opacity="0.45" />
    <rect x="1030" y="385" width="135" height="195" />
    <rect x="1030" y="385" width="135" height="195" fill="url(#hatch)" opacity="0.45" />
  </g>
  <g fill="#64748b" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11" font-weight="600" letter-spacing="0.06em">
    <text x="90" y="255" text-anchor="middle">LOT 12</text>
    <text x="1097" y="220" text-anchor="middle">LOT 15A</text>
    <text x="1097" y="486" text-anchor="middle">LOT 15B</text>
  </g>

  <!-- North Parkland strip -->
  <rect x="180" y="20" width="820" height="72" fill="#eef6ee" stroke="#cbd5e1" stroke-width="1" stroke-dasharray="6 4" />
  <text x="590" y="61" text-anchor="middle" fill="#64748b" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12" font-weight="600" letter-spacing="0.14em">GREENWAY CORRIDOR · PEDESTRIAN TRAIL</text>

  <!-- South Street Right-of-Way -->
  <rect x="0" y="646" width="1200" height="154" fill="#edf0f4" />
  <rect x="0" y="646" width="1200" height="28" fill="url(#streetHatch)" stroke="#cbd5e1" stroke-width="1" />
  <line x1="0" y1="674" x2="1200" y2="674" stroke="#94a3b8" stroke-width="1.5" />
  <line x1="0" y1="730" x2="1200" y2="730" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="18 14" />
  <line x1="0" y1="786" x2="1200" y2="786" stroke="#94a3b8" stroke-width="1.5" />
  <text x="600" y="712" text-anchor="middle" fill="#64748b" font-family="ui-sans-serif, system-ui, sans-serif" font-size="13" font-weight="600" letter-spacing="0.18em">HARBOR BOULEVARD (12.0 m ROW)</text>

  <!-- Subject Parcel Cadastral Boundary (dashed reference line underneath editable vector layer) -->
  <!-- 800 px x 500 px = 40.0 m x 25.0 m parcel -->
  <rect x="200" y="120" width="800" height="500" fill="#ffffff" fill-opacity="0.72" stroke="#475569" stroke-width="2" stroke-dasharray="10 6" />

  <!-- Corner survey pins -->
  <g fill="#ffffff" stroke="#334155" stroke-width="1.8">
    <circle cx="200" cy="120" r="5" />
    <circle cx="1000" cy="120" r="5" />
    <circle cx="1000" cy="620" r="5" />
    <circle cx="200" cy="620" r="5" />
  </g>

  <!-- Parcel dimension annotations -->
  <g fill="#475569" font-family="ui-monospace, SFMono-Regular, monospace" font-size="12" font-weight="500">
    <text x="600" y="109" text-anchor="middle">40.00 m — NORTH BOUNDARY</text>
    <text x="600" y="638" text-anchor="middle">40.00 m — SOUTH FRONTAGE</text>
    <text x="186" y="370" text-anchor="middle" transform="rotate(-90 186 370)">25.00 m</text>
    <text x="1016" y="370" text-anchor="middle" transform="rotate(90 1016 370)">25.00 m</text>
  </g>

  <!-- Existing mature trees on site perimeter -->
  <g stroke="#94a3b8" stroke-width="1.2" fill="#e2efe5" fill-opacity="0.8">
    <circle cx="242" cy="164" r="24" />
    <circle cx="242" cy="164" r="4" fill="#94a3b8" />
    <circle cx="944" cy="162" r="28" />
    <circle cx="944" cy="162" r="4" fill="#94a3b8" />
    <circle cx="956" cy="560" r="22" />
    <circle cx="956" cy="560" r="4" fill="#94a3b8" />
    <circle cx="238" cy="566" r="19" />
    <circle cx="238" cy="566" r="4" fill="#94a3b8" />
    <circle cx="62" cy="555" r="26" />
    <circle cx="62" cy="555" r="4" fill="#94a3b8" />
  </g>

  <!-- North Arrow (top-right corner) -->
  <g transform="translate(1115, 58)">
    <circle cx="0" cy="0" r="24" fill="#ffffff" stroke="#64748b" stroke-width="1.2" />
    <polygon points="0,-18 -6,6 0,2 6,6" fill="#334155" />
    <text x="0" y="-28" text-anchor="middle" fill="#334155" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11" font-weight="700">N</text>
  </g>

  <!-- Exact 20m Calibration Scale Bar (400 px wide = 20 m @ 20 px/m) -->
  <g transform="translate(200, 748)">
    <rect x="-12" y="-22" width="424" height="44" fill="#ffffff" fill-opacity="0.92" stroke="#cbd5e1" stroke-width="1" />
    <!-- Alternating 5 m blocks (100 px each) -->
    <rect x="0" y="0" width="100" height="8" fill="#334155" />
    <rect x="100" y="0" width="100" height="8" fill="#ffffff" stroke="#334155" stroke-width="1" />
    <rect x="200" y="0" width="100" height="8" fill="#334155" />
    <rect x="300" y="0" width="100" height="8" fill="#ffffff" stroke="#334155" stroke-width="1" />
    <g fill="#334155" font-family="ui-monospace, SFMono-Regular, monospace" font-size="10" font-weight="600">
      <text x="0" y="-6" text-anchor="middle">0</text>
      <text x="100" y="-6" text-anchor="middle">5m</text>
      <text x="200" y="-6" text-anchor="middle">10m</text>
      <text x="300" y="-6" text-anchor="middle">15m</text>
      <text x="400" y="-6" text-anchor="middle">20m</text>
    </g>
    <text x="200" y="18" text-anchor="middle" fill="#64748b" font-family="ui-sans-serif, system-ui, sans-serif" font-size="9" font-weight="600" letter-spacing="0.08em">GRAPHIC SCALE BAR · 20.00 m SPAN</text>
  </g>
</svg>
`.trim();

export const SAMPLE_SITE_MAP_DATA_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(SAMPLE_SVG)}`;
