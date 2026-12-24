import { useVirtualizer, useWindowVirtualizer } from '@tanstack/react-virtual';
import { type ReactElement, type ReactNode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Grid, List, type RowComponentProps } from 'react-window';

const box = { height: 400, width: 500, overflow: 'auto' } as const;

/** The first example in TanStack Virtual's docs: plain divs, with nothing to say they are rows. */
export function TanStackDivs({ count, header }: { count: number; header?: boolean }): ReactNode {
  const parent = useRef<HTMLDivElement>(null);
  const virtual = useVirtualizer({
    count,
    getScrollElement: () => parent.current,
    estimateSize: () => 35,
  });
  return (
    <div id="list" ref={parent} style={box}>
      {header && <div style={{ position: 'sticky', top: 0, zIndex: 1 }}>Invoice name</div>}
      <div style={{ height: virtual.getTotalSize(), width: '100%', position: 'relative' }}>
        {virtual.getVirtualItems().map((item) => (
          <div
            key={item.key}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              height: item.size,
              transform: `translateY(${item.start}px)`,
            }}
          >
            Invoice {item.index + 1} <button type="button">Edit</button>
          </div>
        ))}
      </div>
    </div>
  );
}

/** A table with a header, rows of different heights, and the row numbers ARIA asks for. */
export function TanStackTable({ count }: { count: number }): ReactNode {
  const parent = useRef<HTMLDivElement>(null);
  const virtual = useVirtualizer({
    count,
    getScrollElement: () => parent.current,
    estimateSize: () => 30,
  });
  return (
    <div ref={parent} style={box}>
      <table id="list" aria-rowcount={count + 1} style={{ display: 'grid' }}>
        <thead style={{ display: 'grid', position: 'sticky', top: 0 }}>
          <tr aria-rowindex={1}>
            <th>Name</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody style={{ display: 'grid', height: virtual.getTotalSize(), position: 'relative' }}>
          {virtual.getVirtualItems().map((item) => (
            <tr
              key={item.key}
              ref={virtual.measureElement}
              data-index={item.index}
              aria-rowindex={item.index + 2}
              style={{ position: 'absolute', transform: `translateY(${item.start}px)` }}
            >
              <td style={{ height: 30 + (item.index % 3) * 20 }}>Invoice {item.index + 1}</td>
              <td>
                <button type="button">Edit</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Fetches 20 more rows when the last one loaded comes into view. */
export function TanStackInfinite({ last }: { last: number }): ReactNode {
  const parent = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(20);
  const virtual = useVirtualizer({
    count,
    getScrollElement: () => parent.current,
    estimateSize: () => 35,
  });
  const items = virtual.getVirtualItems();
  const atEnd = items.at(-1)?.index === count - 1;
  useEffect(() => {
    if (!atEnd || count >= last) return;
    const timer = setTimeout(() => setCount(count + 20), 60);
    return () => clearTimeout(timer);
  }, [atEnd, count, last]);
  return (
    <div ref={parent} style={box}>
      <ul id="list" style={{ height: virtual.getTotalSize(), position: 'relative' }}>
        {items.map((item) => (
          <li key={item.key} style={{ position: 'absolute', top: item.start, height: item.size }}>
            Invoice {item.index + 1}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Scrolls with the whole page. */
export function TanStackWindow({ count }: { count: number }): ReactNode {
  const virtual = useWindowVirtualizer({ count, estimateSize: () => 35 });
  return (
    <ul id="list" style={{ height: virtual.getTotalSize(), position: 'relative' }}>
      {virtual.getVirtualItems().map((item) => (
        <li key={item.key} style={{ position: 'absolute', top: item.start, height: item.size }}>
          Invoice {item.index + 1}
        </li>
      ))}
    </ul>
  );
}

function Row({ ariaAttributes, index, style }: RowComponentProps): ReactElement {
  return (
    <div {...ariaAttributes} style={style}>
      Invoice {index + 1} <button type="button">Edit</button>
    </div>
  );
}

function PlainRow({ index, style }: RowComponentProps): ReactElement {
  return <div style={style}>Invoice {index + 1}</div>;
}

/** With `plain`, the row leaves out the attributes react-window asks it to add. */
export function WindowList({ count, plain }: { count: number; plain?: boolean }): ReactNode {
  return (
    <List
      id="list"
      rowComponent={plain ? PlainRow : Row}
      rowCount={count}
      rowHeight={35}
      rowProps={{}}
      style={{ height: 400, width: 500 }}
    />
  );
}

export function WindowGrid({ count }: { count: number }): ReactNode {
  return (
    <Grid
      id="list"
      cellComponent={({ ariaAttributes, columnIndex, rowIndex, style }) => (
        <div {...ariaAttributes} style={style}>
          {columnIndex === 0 ? `Invoice ${rowIndex + 1}` : `Column ${columnIndex}`}
        </div>
      )}
      cellProps={{}}
      columnCount={3}
      columnWidth={120}
      rowCount={count}
      rowHeight={35}
      style={{ height: 400, width: 500 }}
    />
  );
}

/** Draws something on an empty page, and returns a function that removes it. */
export function show(node: ReactNode): () => void {
  const container = document.createElement('div');
  document.body.replaceChildren(container);
  const root = createRoot(container);
  root.render(node);
  return () => {
    root.unmount();
    container.remove();
  };
}
