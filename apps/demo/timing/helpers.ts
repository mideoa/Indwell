/** A dashboard like the one in the plan's measurements, with about 13 elements in each row. */
export function dashboard(rows: number): string {
  const row = (i: number) => `<tr><td><input type="checkbox" aria-label="Select ${i}"></td>
    <td><a href="#${i}">Invoice ${i}</a></td><td><span>Customer ${i}</span></td>
    <td><b>$${i}.00</b></td><td><span>Paid</span></td><td><button>Edit</button></td></tr>`;
  const links = ['Home', 'Invoices', 'Settings'].map((name) => `<a href="#">${name}</a> `);
  const body = Array.from({ length: rows }, (_, i) => row(i));
  return `<header><button>Menu</button><input aria-label="Search"></header>
    <nav>${links.join('')}</nav>
    <main><h1>Invoices</h1><table><tbody>${body.join('')}</tbody></table></main>`;
}

/** Many separate parts instead of rows, so there is nothing to skip in bulk. */
export function loose(count: number): string {
  return Array.from({ length: count }, (_, i) => `<div>Text ${i} <b>bold</b></div>`).join('');
}

/** Average time per run. Browsers round their clocks, so many runs are timed together. */
export function time(run: () => void, before: () => void = () => {}): number {
  const runs = 40;
  const samples: number[] = [];
  for (let sample = 0; sample < 7; sample++) {
    const start = performance.now();
    for (let i = 0; i < runs; i++) {
      before();
      run();
    }
    samples.push((performance.now() - start) / runs);
  }
  return samples.sort((a, b) => a - b)[3] as number;
}

export function show(html: string): void {
  document.body.innerHTML = html;
}

export function ms(value: number): string {
  return `${value.toFixed(2)} ms`;
}
