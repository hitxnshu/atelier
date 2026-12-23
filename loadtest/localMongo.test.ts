import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isLocalMongo } from './localMongo';

test('only a database on this machine is accepted', () => {
  for (const uri of [
    'mongodb://127.0.0.1:27017/atelier',
    'mongodb://localhost/atelier',
    'mongodb://localhost:27017,127.0.0.1:27018/atelier?replicaSet=rs',
    'mongodb://[::1]:27017/atelier',
  ])
    assert.equal(isLocalMongo(uri), true, uri);
  for (const uri of [
    '',
    'mongodb+srv://cluster0.example.mongodb.net/atelier',
    'mongodb://localhost:27017,prod-shard.example.net:27017/atelier',
    'mongodb://localhost:pw@prod.example.net/atelier',
    'mongodb://user:pw@localhost:27017/atelier',
    'mongodb://localhost.example.net/atelier',
    'mongodb://127.0.0.1.example.net/atelier',
  ])
    assert.equal(isLocalMongo(uri), false, uri);
});
