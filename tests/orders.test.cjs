const test = require('node:test'); const assert = require('node:assert');
const o = require('../.test-build/orders.js');
const BTC = { instId: 'BTC-USDT-SWAP', tickSz: '0.1', lotSz: '0.01', minSz: '0.01', ctVal: '0.01' };
const sum = (l) => l.reduce((a, x) => a + Number(x.sz), 0);

test('long grid sits below base, sizes add up to total', () => {
  const g = o.gridOrders({ base: 50000, side: 'long', nearPct: 1, farPct: 2, count: 5, totalContracts: 10, priceDist: 'equal', sizeDist: 'equal', inst: BTC });
  assert.deepStrictEqual(g.map(x => x.px), ['49500.0', '49375.0', '49250.0', '49125.0', '49000.0']);
  assert.strictEqual(Math.round(sum(g) * 100) / 100, 10);
});
test('short grid sits above base', () => {
  const g = o.gridOrders({ base: 50000, side: 'short', nearPct: 1, farPct: 2, count: 2, totalContracts: 1, priceDist: 'equal', sizeDist: 'equal', inst: BTC });
  assert.deepStrictEqual(g, [{ px: '50500.0', sz: '0.50' }, { px: '51000.0', sz: '0.50' }]);
});
test('far-heavy sizes grow outward, far-dense prices bunch at far end', () => {
  const g = o.gridOrders({ base: 50000, side: 'long', nearPct: 1, farPct: 3, count: 4, totalContracts: 4, priceDist: 'far', sizeDist: 'far', inst: BTC });
  const sz = g.map(x => +x.sz); assert.ok(sz[0] < sz[3], JSON.stringify(sz));
  const px = g.map(x => +x.px); assert.ok((px[2] - px[3]) < (px[0] - px[1]), JSON.stringify(px));
  assert.strictEqual(Math.round(sum(g) * 100), 400);
});
test('orders below minSz are dropped', () => {
  const g = o.gridOrders({ base: 50000, side: 'long', nearPct: 1, farPct: 2, count: 5, totalContracts: 0.03, priceDist: 'equal', sizeDist: 'equal', inst: BTC });
  assert.ok(g.every(x => +x.sz >= 0.01)); assert.strictEqual(Math.round(sum(g) * 100), 3);
});
test('tp/sl percent flips for short', () => {
  assert.deepStrictEqual(o.tpslPrices('long', 100, { mode: 'pct', value: '2' }, { mode: 'pct', value: '1' }, '0.1'), { tp: '102.0', sl: '99.0' });
  assert.deepStrictEqual(o.tpslPrices('short', 100, { mode: 'pct', value: '2' }, { mode: 'price', value: '101' }, '0.1'), { tp: '98.0', sl: '101' });
  assert.deepStrictEqual(o.tpslPrices('long', 100, { mode: 'pct', value: '' }, { mode: 'pct', value: '0' }, '0.1'), { tp: undefined, sl: undefined });
});
test('close order: hedge uses posSide, net uses reduceOnly', () => {
  const base = { instId: 'X', ordType: 'market', sz: '1', mgnMode: 'cross' };
  assert.deepStrictEqual(o.closeOrder({ ...base, side: 'long', posMode: 'long_short_mode' }), { instId: 'X', tdMode: 'cross', side: 'sell', ordType: 'market', sz: '1', posSide: 'long' });
  assert.deepStrictEqual(o.closeOrder({ ...base, side: 'short', posMode: 'net_mode' }), { instId: 'X', tdMode: 'cross', side: 'buy', ordType: 'market', sz: '1', reduceOnly: true });
});
test('open order attaches tp/sl', () => {
  const b = o.openOrder({ instId: 'X', ordType: 'limit', px: '100', sz: '1', mgnMode: 'cross', posMode: 'net_mode', side: 'short', tpsl: { tp: '98' } });
  assert.deepStrictEqual(b, { instId: 'X', tdMode: 'cross', side: 'sell', ordType: 'limit', sz: '1', px: '100', attachAlgoOrds: [{ tpTriggerPx: '98', tpOrdPx: '-1' }] });
});
test('coin to contracts floors to lot', () => {
  assert.strictEqual(o.coinToContracts(0.0567, BTC), '5.67');
  assert.strictEqual(o.coinToContracts(0.00009, BTC), '0.00');
});
