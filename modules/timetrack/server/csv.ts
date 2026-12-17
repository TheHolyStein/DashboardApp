/** One CSV cell: a text starting with = + - @ (or tab/CR) is prefixed with a quote (spreadsheet formula injection); quoted when needed. */
export function csvCell(value: string | number): string {
  let s = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export function csvLine(cells: Array<string | number>): string {
  return cells.map(csvCell).join(',');
}
