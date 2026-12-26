const quietFor = 50;
/** Something that never stops changing, such as a clock, should not hold every step up for long. */
const maxNoise = 1000;
const maxBusy = 5000;

/** Runs something, then waits until the page has finished reacting to it. */
export async function settleAfter(run: () => void): Promise<void> {
  // Counted from the start, because some browsers follow a link a little after the click.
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
  const start = performance.now();
  try {
    run();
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
  }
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
