// A small Markdown renderer for the rules document. It covers what that
// document uses: headings, paragraphs, bullet and numbered lists, simple
// tables, and **bold**, *italic* and `code` inside text. Anything else comes
// out as plain text. The output is stable: same text in, same HTML out.

export function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderInline(text) {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])_([^_\s][^_]*)_(?=$|[\s).,;:!?])/g, '$1<em>$2</em>');
}

const HEADING = /^(#{1,3})\s+(.+?)\s*#*$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_RULE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

function isBlank(line) {
  return line.trim() === '';
}

function startsBlock(line) {
  return HEADING.test(line) || BULLET.test(line) || NUMBERED.test(line) || TABLE_ROW.test(line);
}

function tableCells(line) {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

// Cuts the document into blocks: { type: 'heading' | 'paragraph' | 'list' | 'table', ... }.
export function parseBlocks(markdown) {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (isBlank(line)) {
      index += 1;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading !== null) {
      blocks.push({ type: 'heading', level: heading[1].length, text: heading[2] });
      index += 1;
      continue;
    }
    if (TABLE_ROW.test(line) && index + 1 < lines.length && TABLE_RULE.test(lines[index + 1])) {
      const header = tableCells(line);
      const rows = [];
      index += 2;
      while (index < lines.length && TABLE_ROW.test(lines[index])) {
        rows.push(tableCells(lines[index]));
        index += 1;
      }
      blocks.push({ type: 'table', header, rows });
      continue;
    }
    if (BULLET.test(line) || NUMBERED.test(line)) {
      const ordered = !BULLET.test(line);
      const marker = ordered ? NUMBERED : BULLET;
      const items = [];
      while (index < lines.length && !isBlank(lines[index])) {
        const item = marker.exec(lines[index]);
        if (item !== null) {
          items.push(item[1]);
        } else if (/^\s+\S/.test(lines[index]) && items.length > 0) {
          // An indented line continues the item above it.
          items[items.length - 1] += ` ${lines[index].trim()}`;
        } else {
          break;
        }
        index += 1;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }
    const text = [line.trim()];
    index += 1;
    while (index < lines.length && !isBlank(lines[index]) && !startsBlock(lines[index])) {
      text.push(lines[index].trim());
      index += 1;
    }
    blocks.push({ type: 'paragraph', text: text.join(' ') });
  }
  return blocks;
}

function renderBlock(block) {
  if (block.type === 'heading') {
    return `<h${block.level}>${renderInline(block.text)}</h${block.level}>`;
  }
  if (block.type === 'list') {
    const tag = block.ordered ? 'ol' : 'ul';
    const items = block.items.map((item) => `<li>${renderInline(item)}</li>`);
    return [`<${tag}>`, ...items, `</${tag}>`].join('\n');
  }
  if (block.type === 'table') {
    const cells = (row, tag) => row.map((cell) => `<${tag}>${renderInline(cell)}</${tag}>`).join('');
    return [
      '<table>',
      '<thead>',
      `<tr>${cells(block.header, 'th')}</tr>`,
      '</thead>',
      '<tbody>',
      ...block.rows.map((row) => `<tr>${cells(row, 'td')}</tr>`),
      '</tbody>',
      '</table>',
    ].join('\n');
  }
  return `<p>${renderInline(block.text)}</p>`;
}

export function renderMarkdown(markdown) {
  return parseBlocks(markdown).map(renderBlock).join('\n');
}

// The text of the first top-level heading, which gives the card its title.
export function firstHeading(markdown) {
  const block = parseBlocks(markdown).find((entry) => entry.type === 'heading' && entry.level === 1);
  return block === undefined ? undefined : block.text;
}
