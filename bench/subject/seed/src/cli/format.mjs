// Plain-text output for the command line: aligned tables and small helpers.

export function table(headers, rows) {
  if (rows.length === 0) return '(none)';
  const cells = rows.map((row) => row.map((cell) => (cell === null ? '-' : String(cell))));
  const widths = headers.map((header, column) =>
    Math.max(header.length, ...cells.map((row) => row[column].length)),
  );
  const line = (row) =>
    row
      .map((cell, column) => cell.padEnd(widths[column]))
      .join('  ')
      .trimEnd();
  return [line(headers), ...cells.map(line)].join('\n');
}

export function count(number, one, many) {
  return `${number} ${number === 1 ? one : many}`;
}

export function json(value) {
  return JSON.stringify(value, null, 2);
}
