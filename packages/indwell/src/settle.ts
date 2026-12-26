const quietFor = 50;
/** Something that never stops changing, such as a clock, should not hold every step up for long. */
const maxNoise = 1000;
const maxBusy = 5000;

/** Runs something, then waits until the page has finished reacting to it. */
export async function settleAfter(run: () => unknown): Promise<void> {
  // Counted from the start, because pages can take a moment to react.
  let lastChange = performance.now();
  const observer = new MutationObserver(() => {
    lastChange = performance.now();
  });
  observer.observe(document, {
    attributes: true,
    characterData: true,
    childList: true,
    subtree: true,
  });
  const listening = new AbortController();
  const { signal } = listening;
  let link: HTMLAnchorElement | undefined;
  const noteLink = (event: MouseEvent) => {
    if (!event.defaultPrevented) link = linkInPage(event);
  };
  const followed = new Promise((resolve) => {
    addEventListener('hashchange', resolve, { signal });
    setTimeout(resolve, maxNoise);
  });
  addEventListener('click', noteLink, { signal });
  try {
    await run();
    // Some browsers follow a link a while after the click, and nothing changes until then.
    if (link) await followed;
    const start = performance.now();
    await nextFrame();
    await nextFrame();
    for (;;) {
      const now = performance.now();
      const isBusy = document.querySelector('[aria-busy="true"]') !== null;
      const isNoisy = now - lastChange < quietFor || isAnimating();
      if (now - start > (isBusy ? maxBusy : maxNoise) || !(isBusy || isNoisy)) return;
      await nextFrame();
    }
  } finally {
    observer.disconnect();
    listening.abort();
  }
}

/** The link that was clicked, if it goes to another place in this same page, like "#/cards". */
function linkInPage(event: MouseEvent): HTMLAnchorElement | undefined {
  const link = event.composedPath().find((element) => element instanceof HTMLAnchorElement);
  if (!link?.hash || link.hash === location.hash || link.hasAttribute('download')) return undefined;
  const isHere = link.href.split('#')[0] === location.href.split('#')[0];
  return isHere && (!link.target || link.target === '_self') ? link : undefined;
}

/** Whether something is moving that will stop, such as a dialog closing. */
export function isAnimating(around?: Element): boolean {
  return document.getAnimations().some(({ effect, playState }) => {
    if (playState !== 'running' || !(effect instanceof KeyframeEffect)) return false;
    if (around && !effect.target?.contains(around)) return false;
    return Number.isFinite(effect.getComputedTiming().endTime);
  });
}

/** Browsers stop drawing frames in background tabs, so a timer takes over there. */
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      resolve();
    };
    const frame = requestAnimationFrame(done);
    const timer = setTimeout(done, 100);
  });
}
