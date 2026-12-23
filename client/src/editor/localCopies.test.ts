import { expect, test } from 'vitest';
import { localCopyName } from './localCopies';

test('local copies are named per user and document, so logout can find and delete them', () => {
  expect(localCopyName('u1', 'd1')).toBe('atelier:u1:d1');
  expect(localCopyName('u1', 'd1')).not.toBe(localCopyName('u2', 'd1'));
});
