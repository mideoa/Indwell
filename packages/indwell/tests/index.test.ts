import { expect, test } from 'vitest';
import { version } from '../src/index';

test('the package loads in the browser', () => {
  expect(version).toBe('0.0.0');
});
