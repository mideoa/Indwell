const secretAutocomplete = new Set([
  'cc-csc',
  'cc-number',
  'current-password',
  'new-password',
  'one-time-code',
]);

/** Fields that were password fields when first seen stay secret, even after a "show password" click. */
const seenPasswords = new WeakSet<Element>();

/** Parts the app keeps out of reach, such as the panel a person talks to the model in. */
export const hidden = '[data-indwell-hidden]';

/** Whether an element's value or text must never be read back. */
export function isSecret(element: Element): boolean {
  if (element instanceof HTMLInputElement) {
    if (element.type === 'password') seenPasswords.add(element);
    if (seenPasswords.has(element)) return true;
    const autocomplete = element.getAttribute('autocomplete');
    if (autocomplete?.split(/\s+/).some((token) => secretAutocomplete.has(token.toLowerCase()))) {
      return true;
    }
  }
  return element.closest('[data-indwell-secret]') !== null;
}
