/** How many rows the app says a list has, including any that are not loaded. */
export function appTotal(
  list: Element,
  row: Element | undefined,
  header: Element | undefined,
): number | undefined {
  const table = (row ?? list).closest('[aria-rowcount]');
  const rowCount = numberOf(table, 'aria-rowcount');
  // An app that does not know the total says -1.
  if (rowCount !== undefined) return rowCount > 0 ? rowCount - headerRows(row, header) : undefined;
  const setSize = numberOf(row, 'aria-setsize');
  return setSize && setSize > 0 ? setSize : undefined;
}

/** Headers count as rows in ARIA, but an app that numbers only its data rows leaves them out. */
export function headerRows(row: Element | undefined, header: Element | undefined): number {
  if (!header) return 0;
  return numberOf(header, 'aria-rowindex') ?? (row?.hasAttribute('aria-rowindex') ? 0 : 1);
}

export function numberOf(
  element: Element | null | undefined,
  attribute: string,
): number | undefined {
  const value = Number.parseInt(element?.getAttribute(attribute) ?? '', 10);
  return Number.isNaN(value) ? undefined : value;
}

export function isHeader(row: Element): boolean {
  if (row.parentElement?.tagName === 'THEAD') return true;
  const cells = [...row.children];
  return (
    cells.length > 0 &&
    cells.every((cell) => cell.tagName === 'TH' || cell.getAttribute('role') === 'columnheader')
  );
}
