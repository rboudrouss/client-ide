import { isInert } from '../web/src/notebook/inert.js';

const notebook = (...cells) => JSON.stringify({ cells });
const code = (...outputs) => ({ cell_type: 'code', source: ['<b>'], outputs });
const markdown = (...source) => ({ cell_type: 'markdown', source });
const EXPECTED = [
  [notebook(), true],
  [notebook(code(), markdown('# A *title*, 1 < 2\n', '![plot](plot.png)')), true],
  [notebook(code({ output_type: 'stream', text: ['<script>'] }, { data: { 'text/plain': '<a>', 'image/png': 'AAAA' } })), true],
  [notebook(code({ data: { 'text/plain': 'a', 'text/html': '<script>steal()</script>' } })), false],
  [notebook(code({ data: { 'image/svg+xml': '<svg onload="steal()"/>' } })), false],
  [notebook(code({ data: { 'application/javascript': 'steal()' } })), false],
  [notebook(markdown('<img src=x ', 'onerror="steal()">')), false],
  [notebook(markdown('<', 'img src=x onerror="steal()">')), false],
  [notebook(markdown('[here](javascript:steal())')), false],
  [notebook({ cell_type: 'raw', source: '<script>steal()</script>' }), false],
  [notebook({ ...markdown('a'), attachments: { 'a.svg': {} } }), false],
  ['not JSON', false],
];
const wrong = EXPECTED.filter(([content, expected]) => isInert(content) !== expected);
wrong.forEach(([content]) => console.log(`FAIL ${content}`));
console.log(`${wrong.length ? 'FAIL' : 'ok  '} notebooks opened without a question: ${wrong.length} wrong of ${EXPECTED.length}`);
process.exit(wrong.length ? 1 : 0);
