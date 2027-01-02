const test = require('node:test');
const assert = require('node:assert/strict');
const Geo = require('../public/js/geometry');
const { provinces } = require('../public/data/gabon.json');

const ring = [
  [0.39, 9.45],
  [0.4, 9.45],
  [0.4, 9.46],
  [0.39, 9.46]
];

test('accepts a valid sector inside its province', () => {
  assert.equal(Geo.check({
    level: 'secteur',
    name: 'SD-001',
    province: 'estuaire',
    ring
  }, [], provinces), null);
});

test('rejects self-intersecting and overlapping zones', () => {
  const twisted = [ring[0], ring[2], ring[1], ring[3]];
  assert.match(Geo.check({
    level: 'secteur',
    name: 'SD-002',
    province: 'estuaire',
    ring: twisted
  }, [], provinces), /croise/);
  assert.match(Geo.check({
    level: 'secteur',
    name: 'SD-002',
    province: 'estuaire',
    ring
  }, [{ id: 'existing', type: 'zone', status: 'valide', data: {
    level: 'secteur',
    name: 'SD-001',
    province: 'estuaire',
    ring
  } }], provinces), /Chevauchement/);
});
