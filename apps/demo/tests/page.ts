import html from '../index.html?raw';
import { mount } from '../src/app';
import { Store } from '../src/store';
import '../src/style.css';

/** Puts a fresh copy of the demo on the page. */
export function openDemo(view = 'home'): { store: Store; close: () => void } {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  document.body.replaceChildren(...parsed.body.children);
  history.replaceState(null, '', `#/${view}`);
  const store = new Store();
  const unmount = mount(document.body, store);
  return {
    store,
    close() {
      unmount();
      document.body.replaceChildren();
    },
  };
}
