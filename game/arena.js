/*
 * BotArena core engine — deterministic, dependency-free.
 * Works in the browser (window.BotArena) and in Node (module.exports),
 * so the page and the test suite run exactly the same logic.
 *
 * Rules (bounty spec):
 *  - A duel is exactly 30 delivery orders.
 *  - Each order needs 1-5 capacity units; its price cap is 8-28 cents.
 *  - Each bot starts a leg with 24 capacity units.
 *  - Per order both bots see: order size, price cap, own remaining
 *    capacity (plus order index / orders remaining / own score).
 *    Each submits a hidden integer bid (cents) or passes.
 *  - A bid is valid iff: integer, strictly above cost
 *    (3 cents per capacity unit), not above the price cap, and the
 *    bot still has enough capacity for the order.
 *  - The lowest valid bid wins; ties go to the fixed seat priority
 *    (seat 0 / "Seat A" wins ties). The winner spends the capacity
 *    and scores bid - cost.
 *  - The same order sequence is played twice with seats swapped;
 *    higher total score wins the match, equal totals are a draw.
 *  - Deterministic: same seed + same bots => identical match log.
 */
(function (global) {
  'use strict';

  var ORDERS_PER_LEG = 30;
  var START_CAPACITY = 24;
  var COST_PER_UNIT = 3;
  var MIN_SIZE = 1, MAX_SIZE = 5;
  var MIN_CAP = 8, MAX_CAP = 28;

  /* ---------- deterministic PRNG + hashing ---------- */

  // FNV-1a 32-bit over a string -> unsigned int. Used for seed
  // derivation and for the short log hash shown in the UI.
  function fnv1a(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  function hashHex(str) {
    // Two FNV passes with different salts -> 16 hex chars, stable.
    var a = fnv1a(str).toString(16).padStart(8, '0');
    var b = fnv1a('botarena:' + str).toString(16).padStart(8, '0');
    return a + b;
  }

  // mulberry32: small fast seeded PRNG, returns floats in [0,1).
  function mulberry32(seedInt) {
    var a = seedInt >>> 0;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function rngFor(seed, stream) {
    return mulberry32(fnv1a(String(seed) + '|' + stream));
  }

  /* ---------- order sequence ---------- */

  function generateOrders(seed) {
    var rng = rngFor(seed, 'orders');
    var orders = [];
    for (var i = 0; i < ORDERS_PER_LEG; i++) {
      var size = MIN_SIZE + Math.floor(rng() * (MAX_SIZE - MIN_SIZE + 1));
      var cap = MIN_CAP + Math.floor(rng() * (MAX_CAP - MIN_CAP + 1));
      orders.push({ index: i, size: size, cap: cap, cost: size * COST_PER_UNIT });
    }
    return orders;
  }

  /* ---------- bots ----------
   * Bot interface: { id, name, tagline, decide(state, rng) }
   *   state = { orderIndex, ordersRemaining (incl. current),
   *             size, cap, cost, costPerUnit,
   *             ownCapacity, ownScore, seat }
   *   rng   = deterministic PRNG stream for this bot in this leg
   *   returns an integer bid in cents, or null to pass.
   * Bots must be pure functions of (state, rng) to stay deterministic.
   */

  function clampBid(bid, state) {
    if (bid === null || bid === undefined) return null;
    bid = Math.round(bid);
    if (bid <= state.cost || bid > state.cap) return null;
    if (state.ownCapacity < state.size) return null;
    return bid;
  }

  var Sprint = {
    id: 'sprint', name: 'Sprint', tagline: 'Low price, grab volume: always bids cost + 1.',
    decide: function (s) { return clampBid(s.cost + 1, s); }
  };

  var Marge = {
    id: 'marge', name: 'Marge', tagline: 'Protects margin: only plays when the cap leaves real profit.',
    decide: function (s) {
      var want = s.cost + Math.max(4, s.size * 2);
      if (s.cap < s.cost + 4) return null; // margin too thin, pass
      return clampBid(Math.min(s.cap, want), s);
    }
  };

  // Taktik v1: fixed small markup, ignores context (baseline version).
  var TaktikV1 = {
    id: 'taktik-v1', name: 'Taktik v1', tagline: 'Baseline version: fixed cost + 2 markup.',
    decide: function (s) { return clampBid(s.cost + 2, s); }
  };

  // Taktik v2: adapts markup to remaining capacity vs remaining orders.
  var Taktik = {
    id: 'taktik', name: 'Taktik', tagline: 'Adaptive: prices by remaining capacity vs remaining orders.',
    decide: function (s) {
      if (s.ownCapacity < s.size) return null;
      var headroom = s.cap - s.cost;
      if (headroom < 1) return null;
      // Expected capacity demand left if it played every order.
      var scarcity = s.ownCapacity / Math.max(1, s.ordersRemaining * 3);
      var markup;
      if (scarcity > 1.1) markup = 1;                    // capacity to burn: bid low
      else if (scarcity > 0.7) markup = 2;
      else if (scarcity > 0.45) markup = 3;
      else markup = 5;                                   // scarce: only worth it at a price
      // Late game with capacity left: spend it.
      if (s.ordersRemaining <= 4 && s.ownCapacity >= s.size) markup = 1;
      // Big orders eat capacity: charge more when capacity is tight.
      if (s.size >= 4 && scarcity <= 0.7) markup += 2;
      if (markup > headroom) {
        // Cannot get the margin it wants; take thin orders only if
        // capacity is plentiful or the game is nearly over.
        if (scarcity > 1.1 || s.ordersRemaining <= 3) markup = headroom;
        else return null;
      }
      return clampBid(s.cost + markup, s);
    }
  };

  var ZufallFix = {
    id: 'zufall-fix', name: 'Zufall-fix', tagline: 'Seeded pseudo-random markups (deterministic per seed).',
    decide: function (s, rng) {
      var headroom = s.cap - s.cost;
      if (headroom < 1 || s.ownCapacity < s.size) return null;
      if (rng() < 0.15) return null; // sometimes sits out
      var markup = 1 + Math.floor(rng() * Math.min(6, headroom));
      return clampBid(s.cost + markup, s);
    }
  };

  var BOTS = [Sprint, Marge, Taktik, ZufallFix];
  var BOT_BY_ID = {};
  BOTS.concat([TaktikV1]).forEach(function (b) { BOT_BY_ID[b.id] = b; });

  function getBot(id) {
    var bot = BOT_BY_ID[id];
    if (!bot) throw new Error('Unknown bot id: ' + id);
    return bot;
  }

  /* ---------- duel engine ---------- */

  function isValidBid(bid, order, capacity) {
    return Number.isInteger(bid) && bid > order.cost && bid <= order.cap && capacity >= order.size;
  }

  function invalidReason(bid, order, capacity) {
    if (bid === null || bid === undefined) return 'pass';
    if (!Number.isInteger(bid)) return 'not an integer';
    if (bid <= order.cost) return 'not above cost (' + order.cost + '¢)';
    if (bid > order.cap) return 'above price cap (' + order.cap + '¢)';
    if (capacity < order.size) return 'not enough capacity';
    return null;
  }

  // One leg: seatBots[0] sits in Seat A (tie priority), seatBots[1] in Seat B.
  function playLeg(seed, legIndex, seatBots, orders) {
    var capacity = [START_CAPACITY, START_CAPACITY];
    var score = [0, 0];
    var rngs = seatBots.map(function (bot, seat) {
      return rngFor(seed, 'bot:' + bot.id + ':leg:' + legIndex + ':seat:' + seat);
    });
    var events = orders.map(function (order) {
      var bids = seatBots.map(function (bot, seat) {
        var state = {
          orderIndex: order.index,
          ordersRemaining: ORDERS_PER_LEG - order.index,
          size: order.size, cap: order.cap, cost: order.cost,
          costPerUnit: COST_PER_UNIT,
          ownCapacity: capacity[seat], ownScore: score[seat], seat: seat
        };
        var raw = bot.decide(state, rngs[seat]);
        return (raw === undefined) ? null : raw;
      });
      var valid = bids.map(function (bid, seat) { return isValidBid(bid, order, capacity[seat]); });
      var winnerSeat = null, reason;
      if (valid[0] && valid[1]) {
        if (bids[0] < bids[1]) { winnerSeat = 0; reason = 'lowest valid bid'; }
        else if (bids[1] < bids[0]) { winnerSeat = 1; reason = 'lowest valid bid'; }
        else { winnerSeat = 0; reason = 'tie — Seat A priority'; }
      } else if (valid[0] || valid[1]) {
        winnerSeat = valid[0] ? 0 : 1;
        reason = 'only valid bid';
      } else {
        reason = 'no valid bid — order unfilled';
      }
      var gained = 0;
      if (winnerSeat !== null) {
        gained = bids[winnerSeat] - order.cost;
        capacity[winnerSeat] -= order.size;
        score[winnerSeat] += gained;
      }
      return {
        leg: legIndex, orderIndex: order.index,
        size: order.size, cap: order.cap, cost: order.cost,
        bids: bids,
        bidNotes: bids.map(function (bid, seat) {
          return valid[seat] ? 'valid' : invalidReason(bid, order, capacity[seat] + (winnerSeat === seat ? order.size : 0));
        }),
        winnerSeat: winnerSeat,
        winnerBotId: winnerSeat === null ? null : seatBots[winnerSeat].id,
        reason: reason, gained: gained,
        capacityAfter: capacity.slice(), scoreAfter: score.slice()
      };
    });
    return {
      leg: legIndex,
      seats: seatBots.map(function (b) { return b.id; }),
      events: events, score: score.slice(), capacityLeft: capacity.slice()
    };
  }

  // Full match: same 30 orders twice, seats swapped in leg 2.
  function playMatch(seed, botAId, botBId) {
    seed = String(seed);
    var botA = getBot(botAId), botB = getBot(botBId);
    var orders = generateOrders(seed);
    var leg1 = playLeg(seed, 0, [botA, botB], orders);
    var leg2 = playLeg(seed, 1, [botB, botA], orders);
    // Totals per bot (not per seat).
    var totals = {};
    totals[botAId] = leg1.score[0] + leg2.score[1];
    totals[botBId] = (totals[botBId] || 0) + leg1.score[1] + leg2.score[0];
    if (botAId === botBId) totals[botAId] = leg1.score[0] + leg1.score[1] + leg2.score[0] + leg2.score[1];
    var winnerBotId = null;
    if (botAId !== botBId) {
      if (totals[botAId] > totals[botBId]) winnerBotId = botAId;
      else if (totals[botBId] > totals[botAId]) winnerBotId = botBId;
    }
    var log = {
      game: 'BotArena', version: 1, seed: seed,
      bots: [botAId, botBId], orders: orders,
      legs: [leg1, leg2], totals: totals, winnerBotId: winnerBotId
    };
    log.hash = hashHex(JSON.stringify([log.seed, log.bots, log.legs, log.totals]));
    return log;
  }

  /* ---------- leaderboard: round robin, both seats ---------- */

  function leaderboard(seed) {
    seed = String(seed || 'league-2026');
    var table = {};
    BOTS.forEach(function (b) {
      table[b.id] = { botId: b.id, name: b.name, played: 0, won: 0, drawn: 0, lost: 0, points: 0, scoreFor: 0, scoreAgainst: 0 };
    });
    var matches = [];
    for (var i = 0; i < BOTS.length; i++) {
      for (var j = i + 1; j < BOTS.length; j++) {
        var a = BOTS[i], b = BOTS[j];
        // Each pairing plays a full match (both seat assignments).
        var log = playMatch(seed + ':' + a.id + '-vs-' + b.id, a.id, b.id);
        matches.push({ a: a.id, b: b.id, totals: log.totals, winnerBotId: log.winnerBotId, hash: log.hash, seed: log.seed });
        [a, b].forEach(function (bot) {
          var row = table[bot.id], other = bot === a ? b : a;
          row.played++;
          row.scoreFor += log.totals[bot.id];
          row.scoreAgainst += log.totals[other.id];
          if (log.winnerBotId === bot.id) { row.won++; row.points += 3; }
          else if (log.winnerBotId === null) { row.drawn++; row.points += 1; }
          else row.lost++;
        });
      }
    }
    var rows = Object.keys(table).map(function (id) {
      var r = table[id];
      r.avgScore = r.played ? r.scoreFor / r.played : 0;
      return r;
    }).sort(function (x, y) {
      return y.points - x.points || y.avgScore - x.avgScore || x.name.localeCompare(y.name);
    });
    return { seed: seed, rows: rows, matches: matches };
  }

  /* ---------- version comparison ---------- */

  // Version X and Y face the same opponents on the same seed;
  // report per-opponent totals and every order whose outcome changed.
  function compareVersions(seed, versionXId, versionYId, opponentIds) {
    seed = String(seed);
    var results = opponentIds.map(function (oppId) {
      var logX = playMatch(seed, versionXId, oppId);
      var logY = playMatch(seed, versionYId, oppId);
      var changed = [];
      for (var leg = 0; leg < 2; leg++) {
        for (var k = 0; k < ORDERS_PER_LEG; k++) {
          var ex = logX.legs[leg].events[k], ey = logY.legs[leg].events[k];
          // Normalise winner: 'version' | 'opponent' | null
          function norm(e, versionId) {
            if (e.winnerBotId === null) return null;
            return e.winnerBotId === versionId ? 'version' : 'opponent';
          }
          var wx = norm(ex, versionXId), wy = norm(ey, versionYId);
          if (wx !== wy || ex.gained !== ey.gained) {
            changed.push({
              leg: leg, orderIndex: k, size: ex.size, cap: ex.cap, cost: ex.cost,
              x: { winner: wx, gained: ex.gained, bids: ex.bids },
              y: { winner: wy, gained: ey.gained, bids: ey.bids }
            });
          }
        }
      }
      return {
        opponentId: oppId,
        x: { totals: logX.totals, winnerBotId: logX.winnerBotId, hash: logX.hash },
        y: { totals: logY.totals, winnerBotId: logY.winnerBotId, hash: logY.hash },
        scoreDelta: logY.totals[versionYId] - logX.totals[versionXId],
        changedOrders: changed
      };
    });
    return { seed: seed, versionXId: versionXId, versionYId: versionYId, results: results };
  }

  var api = {
    ORDERS_PER_LEG: ORDERS_PER_LEG, START_CAPACITY: START_CAPACITY,
    COST_PER_UNIT: COST_PER_UNIT,
    BOTS: BOTS, BOT_BY_ID: BOT_BY_ID, getBot: getBot,
    generateOrders: generateOrders, playMatch: playMatch,
    leaderboard: leaderboard, compareVersions: compareVersions,
    isValidBid: isValidBid, hashHex: hashHex, rngFor: rngFor
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.BotArena = api;
})(typeof window !== 'undefined' ? window : globalThis);
