import { test } from 'node:test';
import assert from 'node:assert/strict';
import { can, canOnDocument, maxRole } from './roles';

test('non-members can do nothing', () => {
  assert.equal(can(null, 'document:read'), false);
  assert.equal(can(undefined, 'workspace:read'), false);
});

test('viewer reads but cannot edit or comment', () => {
  assert.equal(can('viewer', 'document:read'), true);
  assert.equal(can('viewer', 'document:update'), false);
  assert.equal(can('viewer', 'document:comment'), false);
});

test('commenter can comment, not edit', () => {
  assert.equal(can('commenter', 'document:comment'), true);
  assert.equal(can('commenter', 'document:create'), false);
});

test('editor edits documents but cannot manage members', () => {
  assert.equal(can('editor', 'document:delete'), true);
  assert.equal(can('editor', 'members:manage'), false);
  assert.equal(can('editor', 'workspace:delete'), false);
});

test('owner can do everything', () => {
  assert.equal(can('owner', 'members:manage'), true);
  assert.equal(can('owner', 'workspace:delete'), true);
});

test('guests from a share link can never delete or share', () => {
  const guest = { role: 'editor', guest: true } as const;
  assert.equal(canOnDocument(guest, 'document:update'), true);
  assert.equal(canOnDocument(guest, 'document:read'), true);
  assert.equal(canOnDocument(guest, 'document:delete'), false);
  assert.equal(canOnDocument(guest, 'document:share'), false);
  assert.equal(canOnDocument({ role: 'viewer', guest: true }, 'document:update'), false);
  assert.equal(canOnDocument({ role: 'owner', guest: false }, 'document:share'), true);
  assert.equal(canOnDocument({ role: 'editor', guest: false }, 'document:share'), false);
  assert.equal(canOnDocument(null, 'document:read'), false);
});

test('maxRole keeps the stronger role', () => {
  assert.equal(maxRole('viewer', 'editor'), 'editor');
  assert.equal(maxRole(null, 'commenter'), 'commenter');
  assert.equal(maxRole('owner', null), 'owner');
});
