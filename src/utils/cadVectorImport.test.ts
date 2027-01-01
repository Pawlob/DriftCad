import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getCadFileExtension,
  isCadVectorFile,
  parseDxfTextToBasemap,
} from './cadVectorImport';

const SAMPLE_MM_DXF = `0
SECTION
2
HEADER
9
$INSUNITS
70
4
0
ENDSEC
0
SECTION
2
TABLES
0
TABLE
2
LAYER
70
2
0
LAYER
2
A-WALL
70
0
62
7
6
CONTINUOUS
0
LAYER
2
A-HIDDEN
70
1
62
1
6
CONTINUOUS
0
ENDTAB
0
ENDSEC
0
SECTION
2
BLOCKS
0
BLOCK
2
DOOR_BLK
70
0
10
0
20
0
30
0
0
LINE
8
0
10
0
20
0
30
0
11
900
21
0
31
0
0
ARC
8
0
10
0
20
0
30
0
40
900
50
0
51
90
0
ENDBLK
0
ENDSEC
0
SECTION
2
ENTITIES
0
LWPOLYLINE
8
A-WALL
90
4
70
1
10
0
20
0
10
20000
20
0
10
20000
20
10000
10
0
20
10000
0
LINE
8
A-HIDDEN
10
0
20
0
30
0
11
999999
21
999999
31
0
0
CIRCLE
8
A-WALL
62
5
10
10000
20
5000
30
0
40
1500
0
INSERT
8
A-WALL
2
DOOR_BLK
10
2000
20
0
30
0
41
1
42
1
50
90
0
TEXT
8
A-WALL
10
10000
20
5000
30
0
40
400
1
Lobby <Main> & Entry
72
1
11
10000
21
5000
31
0
0
ENDSEC
0
EOF
`;

test('detects .dxf and .dwg file extensions case-insensitively', () => {
  assert.equal(getCadFileExtension('SitePlan.DXF'), 'dxf');
  assert.equal(getCadFileExtension('survey.dwg'), 'dwg');
  assert.equal(getCadFileExtension('plan.png'), null);
  assert.equal(isCadVectorFile({ name: 'floor.DWG' }), true);
  assert.equal(isCadVectorFile({ name: 'photo.jpg' }), false);
});

test('parses millimeter DXF with blocks, circles, hidden layer skipping, and unit scaling', () => {
  const result = parseDxfTextToBasemap(SAMPLE_MM_DXF, 'site.dxf');
  assert.equal(result.sourceFormat, 'dxf');
  assert.equal(result.unitLabel, 'mm');
  assert.equal(result.isCalibrated, true);
  // 20m × 10m building with 2.5% margin → ~21m × 11m (far from 999m hidden layer outlier!)
  assert.ok(
    result.worldWidthM > 20 && result.worldWidthM < 23,
    `Expected ~21m world width, got ${result.worldWidthM}`
  );
  assert.ok(
    result.worldHeightM > 10 && result.worldHeightM < 13,
    `Expected ~11m world height, got ${result.worldHeightM}`
  );
  assert.ok(result.pixelsPerMeter > 80 && result.pixelsPerMeter < 140);
  assert.ok(result.entityCount >= 4);
  assert.equal(result.layerCount, 1);

  // Decode SVG data URL and verify safe XML escaping + contrast-adapted charcoal stroke
  assert.ok(result.src.startsWith('data:image/svg+xml;charset=utf-8,'));
  const svg = decodeURIComponent(result.src.replace('data:image/svg+xml;charset=utf-8,', ''));
  assert.ok(svg.includes('<svg '));
  assert.ok(svg.includes(`width="${result.naturalWidth}"`));
  assert.ok(svg.includes(`height="${result.naturalHeight}"`));
  // ACI 7 white/foreground adapted to crisp drafting charcoal
  assert.ok(svg.includes('stroke="#1e293b"'));
  // ACI 5 blue circle preserved
  assert.ok(svg.includes('stroke="#2563eb"'));
  // Text properly XML escaped
  assert.ok(svg.includes('Lobby &lt;Main&gt; &amp; Entry'));
  assert.ok(!svg.includes('Lobby <Main>'));
});

test('handles unitless DXF gracefully without marking scale calibrated', () => {
  const unitlessDxf = `0
SECTION
2
ENTITIES
0
LINE
8
0
10
0
20
0
30
0
11
120
21
60
31
0
0
ENDSEC
0
EOF
`;
  const res = parseDxfTextToBasemap(unitlessDxf, 'sketch.dxf');
  assert.equal(res.isCalibrated, false);
  assert.equal(res.unitLabel, 'unitless');
  assert.equal(res.entityCount, 1);
  assert.ok(res.worldWidthM > 50 && res.worldWidthM <= 62);
});
