import assert from 'node:assert/strict';
import { test } from 'node:test';
import { firstHeading, parseBlocks, renderInline, renderMarkdown } from '../src/card/markdown.mjs';

test('headings, paragraphs and lists become blocks', () => {
  const blocks = parseBlocks(
    '# Title\n\nOne line\nand the next.\n\n- first\n- second\n  continued\n\n1. one\n2. two\n',
  );
  assert.deepEqual(blocks, [
    { type: 'heading', level: 1, text: 'Title' },
    { type: 'paragraph', text: 'One line and the next.' },
    { type: 'list', ordered: false, items: ['first', 'second continued'] },
    { type: 'list', ordered: true, items: ['one', 'two'] },
  ]);
});

test('a table needs a header and a rule line', () => {
  const html = renderMarkdown('| Tool | Days |\n| --- | --- |\n| Saw | 14 |\n| Drill | 7 |\n');
  assert.match(html, /<thead>\n<tr><th>Tool<\/th><th>Days<\/th><\/tr>\n<\/thead>/);
  assert.match(html, /<tr><td>Drill<\/td><td>7<\/td><\/tr>/);
});

test('inline marks are rendered and text is escaped', () => {
  assert.equal(
    renderInline('a **bold** and *soft* `code`'),
    'a <strong>bold</strong> and <em>soft</em> <code>code</code>',
  );
  assert.equal(renderInline('5 < 7 & "so on"'), '5 &lt; 7 &amp; &quot;so on&quot;');
  assert.equal(renderInline('2 * 3 * 4'), '2 * 3 * 4');
});

test('the rendering is stable and the first heading gives the title', () => {
  const text = '# House rules\n\n## Borrowing\n\n- Up to 5 tools.\n';
  assert.equal(renderMarkdown(text), renderMarkdown(text));
  assert.equal(
    renderMarkdown(text),
    '<h1>House rules</h1>\n<h2>Borrowing</h2>\n<ul>\n<li>Up to 5 tools.</li>\n</ul>',
  );
  assert.equal(firstHeading(text), 'House rules');
  assert.equal(firstHeading('no heading here'), undefined);
});
