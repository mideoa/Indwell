import '../style.css';
import { createRoot } from 'react-dom/client';
import { Store } from '../store';
import { App } from './app';
import { radix } from './radix';

const root = document.querySelector('#root');
if (root) createRoot(root).render(<App kit={radix} store={new Store()} />);
