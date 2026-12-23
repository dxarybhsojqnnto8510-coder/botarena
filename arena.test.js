'use strict';
const assert = require('node:assert');
const BA = require('../game/arena.js');

let passed = 0;
function check(name, fn) { fn(); passed++; console.log('ok -', name); }

check('order sequence: exactly 30, size 1-5, cap 8-28, cost=size*3', () => {
  for (const seed of ['arena-42', 'x', 'league-2026', '123']) {
    const orders = BA.generateOrders(seed);
    assert.strictEqual(orders.length, 30);
    for (const o of orders) {
      assert.ok(Number.isInteger(o.size) && o.size >= 1 && o.size <= 5, JSON.stringify(o));
      assert.ok(Number.isInteger(o.cap) && o.cap >= 8 && o.cap <= 28, JSON.stringify(o));
      assert.strictEqual(o.cost, o.size * 3);
    }
  }
});

check('match: two legs, same orders, seats swapped', () => {
  const log = BA.playMatch('arena-42', 'taktik', 'sprint');
  assert.strictEqual(log.legs.length, 2);
  assert.deepStrictEqual(log.legs[0].seats, ['taktik', 'sprint']);
  assert.deepStrictEqual(log.legs[1].seats, ['sprint', 'taktik']);
  for (const leg of log.legs) {
    assert.strictEqual(leg.events.length, 30);
    leg.events.forEach((e, i) => {
      assert.strictEqual(e.size, log.orders[i].size);
      assert.strictEqual(e.cap, log.orders[i].cap);
    });
  }
});

check('rules: validity, lowest bid wins, tie=Seat A, capacity & score accounting', () => {
  let ties = 0;
  for (const seed of ['arena-42', 's1', 's2', 's3', 's4', 's5', 'compare-7']) {
    for (const [a, b] of [['sprint', 'marge'], ['taktik', 'zufall-fix'], ['marge', 'taktik']]) {
      const log = BA.playMatch(seed, a, b);
      for (const leg of log.legs) {
        const cap = [24, 24], score = [0, 0];
        for (const e of leg.events) {
          const valid = e.bids.map((bid, s) =>
            Number.isInteger(bid) && bid > e.cost && bid <= e.cap && cap[s] >= e.size);
          let expected = null;
          if (valid[0] && valid[1]) {
            expected = e.bids[0] <= e.bids[1] ? 0 : 1;
            if (e.bids[0] === e.bids[1]) { ties++; assert.strictEqual(e.winnerSeat, 0); }
          } else if (valid[0] || valid[1]) expected = valid[0] ? 0 : 1;
          assert.strictEqual(e.winnerSeat, expected, JSON.stringify(e));
          if (expected !== null) {
            assert.strictEqual(e.gained, e.bids[expected] - e.cost);
            cap[expected] -= e.size; score[expected] += e.gained;
          } else assert.strictEqual(e.gained, 0);
          assert.deepStrictEqual(e.capacityAfter, cap);
          assert.deepStrictEqual(e.scoreAfter, score);
          assert.ok(cap[0] >= 0 && cap[1] >= 0);
        }
        assert.deepStrictEqual(leg.score, score);
      }
      // Totals = sum over both legs; winner = higher total or draw.
      assert.strictEqual(log.totals[a], log.legs[0].score[0] + log.legs[1].score[1]);
      assert.strictEqual(log.totals[b], log.legs[0].score[1] + log.legs[1].score[0]);
      const expectedWinner = log.totals[a] > log.totals[b] ? a : log.totals[b] > log.totals[a] ? b : null;
      assert.strictEqual(log.winnerBotId, expectedWinner);
    }
  }
  assert.ok(ties > 0, 'expected at least one tie to exercise Seat A priority, got ' + ties);
  console.log('   (tie events exercised:', ties + ')');
});

check('determinism: same seed+bots => identical log & hash; different seed differs', () => {
  const l1 = BA.playMatch('arena-42', 'taktik', 'zufall-fix');
  const l2 = BA.playMatch('arena-42', 'taktik', 'zufall-fix');
  assert.strictEqual(JSON.stringify(l1), JSON.stringify(l2));
  assert.strictEqual(l1.hash, l2.hash);
  assert.match(l1.hash, /^[0-9a-f]{16}$/);
  const l3 = BA.playMatch('arena-43', 'taktik', 'zufall-fix');
  assert.notStrictEqual(l3.hash, l1.hash);
});

check('at least 4 built-in deterministic bots', () => {
  assert.ok(BA.BOTS.length >= 4);
  assert.deepStrictEqual(BA.BOTS.map(b => b.id), ['sprint', 'marge', 'taktik', 'zufall-fix']);
});

check('leaderboard: round robin both seats, W/D/L, points=3W+D, avg score', () => {
  const league = BA.leaderboard('league-2026');
  assert.strictEqual(league.matches.length, 6); // C(4,2), each a 2-leg both-seats match
  assert.strictEqual(league.rows.length, 4);
  for (const r of league.rows) {
    assert.strictEqual(r.played, 3);
    assert.strictEqual(r.won + r.drawn + r.lost, 3);
    assert.strictEqual(r.points, r.won * 3 + r.drawn);
    assert.ok(Math.abs(r.avgScore - r.scoreFor / 3) < 1e-9);
  }
  for (let i = 1; i < league.rows.length; i++) {
    assert.ok(league.rows[i - 1].points >= league.rows[i].points, 'sorted by points');
  }
  console.log('   standings:', league.rows.map(r => `${r.name} ${r.points}pts avg ${r.avgScore.toFixed(1)}`).join(' | '));
});

check('version comparison: same 3 opponents, same seed, changed orders listed', () => {
  const cmp = BA.compareVersions('compare-7', 'taktik-v1', 'taktik', ['sprint', 'marge', 'zufall-fix']);
  assert.strictEqual(cmp.results.length, 3);
  for (const r of cmp.results) {
    assert.strictEqual(r.scoreDelta, r.y.totals['taktik'] - r.x.totals['taktik-v1']);
    assert.ok(Array.isArray(r.changedOrders));
    for (const c of r.changedOrders) assert.ok(c.leg === 0 || c.leg === 1);
    console.log(`   vs ${r.opponentId}: v1=${r.x.totals['taktik-v1']} v2=${r.y.totals['taktik']} Δ=${r.scoreDelta} changed=${r.changedOrders.length}`);
  }
});

console.log(`\nAll ${passed} checks passed.`);
