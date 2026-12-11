import { test } from 'node:test';
import assert from 'node:assert/strict';
import { can } from './roles';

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
