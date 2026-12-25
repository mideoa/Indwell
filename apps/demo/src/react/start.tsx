import '../style.css';
import { createRoot } from 'react-dom/client';
import { Store } from '../store';
import { App } from './app';
import type { Kit } from './kit';

export function start(kit: Kit): void {
  const root = document.querySelector('#root');
  if (root) createRoot(root).render(<App kit={kit} store={new Store()} />);
}
