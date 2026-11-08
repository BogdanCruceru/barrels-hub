'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { generatePin } = require('./launcher-pin.cjs');
test('PIN covers all four-digit values including leading zeroes', () => {
  assert.equal(generatePin((min, max) => { assert.equal(min, 0); assert.equal(max, 10000); return 0; }), '0000');
  assert.equal(generatePin(() => 9999), '9999');
  assert.match(generatePin(), /^\d{4}$/);
});
