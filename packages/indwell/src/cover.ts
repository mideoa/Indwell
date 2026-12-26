/**
 * Something that covers the whole screen, like the dimmed layer behind a dialog. Nothing under it
 * can be clicked, even if the page never says so.
 */
export class Cover {
  readonly #layer: Element;
  readonly #known = new Map<Element, boolean | undefined>();

  constructor(layer: Element) {
    this.#layer = layer;
  }

  /** Whether an element is under the cover. Undefined if it can't be told, but its content might. */
  hides(element: Element): boolean | undefined {
    if (this.#layer.contains(element)) return false;
    if (this.#known.has(element)) return this.#known.get(element);
    const parent = parentOf(element);
    // Ordinary content is always drawn under a positioned layer, so only other layers need testing.
    let hidden = parent && element !== document.body ? this.hides(parent) : true;
    if (!element.contains(this.#layer) && (hidden === undefined || isLayer(element))) {
      hidden = this.#test(element, hidden);
    }
    this.#known.set(element, hidden);
    return hidden;
  }

  #test(element: Element, otherwise: boolean | undefined): boolean | undefined {
    const box = element.getBoundingClientRect();
    const left = Math.max(box.left, 0);
    const right = Math.min(box.right, innerWidth);
    const top = Math.max(box.top, 0);
    const bottom = Math.min(box.bottom, innerHeight);
    if (left >= right || top >= bottom) return otherwise;
    const letsClicksThrough = getComputedStyle(element).pointerEvents === 'none';
    for (const hit of document.elementsFromPoint((left + right) / 2, (top + bottom) / 2)) {
      // Something that lets clicks through is never hit, but what is in it can be.
      if (this.#layer.contains(hit)) return letsClicksThrough ? undefined : true;
      if (element.contains(hit) && !hasLayerBetween(hit, element)) return false;
    }
    return undefined;
  }
}

/** Finds what covers the screen, if anything, by checking what is on top in two corners. */
export function findCover(): Cover | undefined {
  const { clientWidth: width, clientHeight: height } = document.documentElement;
  for (const [x, y] of [
    [2, 2],
    [width - 3, height - 3],
  ] as const) {
    let layer = document.elementFromPoint(x, y);
    while (layer && layer !== document.body && !coversScreen(layer, width, height)) {
      layer = parentOf(layer);
    }
    if (layer && layer !== document.body && !isBackground(layer)) return new Cover(layer);
  }
  return undefined;
}

function coversScreen(element: Element, width: number, height: number): boolean {
  const { position } = getComputedStyle(element);
  if (position !== 'fixed' && position !== 'absolute') return false;
  const box = element.getBoundingClientRect();
  return box.left <= 1 && box.top <= 1 && box.right >= width - 1 && box.bottom >= height - 1;
}

/** Whether a layer is drawn under ordinary content, like a full-screen picture. */
function isBackground(layer: Element): boolean {
  for (let element: Element | null = layer; element; element = parentOf(element)) {
    if (Number(getComputedStyle(element).zIndex) < 0) return true;
  }
  return false;
}

function isLayer(element: Element): boolean {
  const { position, transform, zIndex } = getComputedStyle(element);
  return position !== 'static' || transform !== 'none' || zIndex !== 'auto';
}

function hasLayerBetween(inner: Element, outer: Element): boolean {
  for (let element = inner; element !== outer; element = parentOf(element) as Element) {
    if (isLayer(element)) return true;
  }
  return false;
}

export function parentOf(element: Element): Element | null {
  return element.parentElement ?? (element.getRootNode() as ShadowRoot).host ?? null;
}
