import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect } from 'vitest';
import html from '../index.html?raw';
import { mount } from '../src/app';
import { App } from '../src/react/app';
import type { Kit } from '../src/react/kit';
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

/** Puts a fresh copy of a React version of the demo on the page. */
export async function openReactDemo(
  kit: Kit,
  view = 'home',
): Promise<{ store: Store; close: () => void }> {
  const container = document.createElement('div');
  document.body.replaceChildren(container);
  history.replaceState(null, '', `#/${view}`);
  const store = new Store();
  const root = createRoot(container);
  root.render(createElement(App, { kit, store }));
  await expect.poll(() => container.querySelector('h1')).not.toBeNull();
  return {
    store,
    close() {
      root.unmount();
      document.body.replaceChildren();
    },
  };
}
