/* Pure logic for Snow Surprise: 90-Second Daily Gauntlet.
   RUN Winter Jam theme: "Snow Surprise" — something unexpected waiting
   in the snow. No DOM, no network; deterministic per daily seed. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GauntletLogic = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const RUN_SECONDS = 90;
  const MAX_HEARTS = 3;

  const THEME = {
    title: 'Snow Surprise',
    subtitle: '90-Second Daily Gauntlet',
    tagline: 'Something unexpected is buried in the snow. Dig it up — if you dare.',
    playerName: 'Snow Scout',
    collectName: 'snowflake',
    collectNamePlural: 'snowflakes',
    hazardName: 'snow gremlin',
    bonusName: 'golden gift',
    shieldName: 'ice shield',
    moundName: 'snow mound',
    palette: {
      bg: '#0b1d33', arena: '#dceefb', arenaDeep: '#b9d9f2',
      grid: 'rgba(70,130,190,0.16)',
      player: '#e4572e', playerHat: '#1d6fb8', scarf: '#ffd166',
      collect: '#1d8fd1', hazard: '#5b3a8e', hazardEye: '#ffffff',
      bonus: '#f2a007', shield: '#0aa27e', mound: '#ffffff',
      moundShade: '#a9cbe8', ice: 'rgba(140,205,245,0.55)',
      text: '#f4f9ff', ink: '#12314f'
    }
  };

  function hashString(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* Local calendar day key, e.g. 2026-12-18. Same key = same gauntlet. */
  function dayKey(date) {
    const d = date || new Date();
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function seedForDay(key) { return hashString('gauntlet:' + key); }

  /* Difficulty ramps across the 90 seconds. t in [0, RUN_SECONDS]. */
  function difficultyAt(t) {
    const f = Math.max(0, Math.min(1, t / RUN_SECONDS));
    return {
      hazardCount: 2 + Math.floor(f * 6),          // 2 -> 8 gremlins
      hazardSpeed: 62 + f * 78,                     // px/s in arena units
      spawnEvery: 1.15 - f * 0.45,                  // collectible cadence
      phase: f < 0.34 ? 1 : f < 0.72 ? 2 : 3
    };
  }

  /* ---- Snow Surprise: buried mounds -------------------------------------
     Every mound hides one seeded outcome. The daily bag guarantees a mix
     (gifts and gremlins both), shuffled by the daily seed, so everyone
     faces the same surprises in the same places on the same day — but
     nobody knows which mound is which until they dig. */
  const SURPRISE_BAG = [
    'gift', 'gift', 'gift',
    'freeze', 'freeze',
    'shield', 'shield',
    'heart',
    'ice', 'ice',
    'monster', 'monster'
  ];
  const SURPRISE_KINDS = ['gift', 'freeze', 'shield', 'heart', 'ice', 'monster'];

  /* Weighted roll -> outcome, for any ad-hoc surprise. Boundaries pinned
     by tests; the scheduled mounds use the shuffled bag instead. */
  function surpriseForRoll(roll) {
    const r = Math.max(0, Math.min(0.999999, roll));
    if (r < 0.25) return 'gift';
    if (r < 0.42) return 'freeze';
    if (r < 0.59) return 'shield';
    if (r < 0.67) return 'heart';
    if (r < 0.84) return 'ice';
    return 'monster';
  }

  /* Resolve one dug-up surprise into concrete effects. Pure: the caller
     applies points/heal/shield/freeze/spawns/ice to game state.
     ctx = { hearts, maxHearts } — a heart at full health converts to
     points so digging is never a total dud. */
  function resolveSurprise(kind, ctx) {
    const c = ctx || {};
    const hearts = typeof c.hearts === 'number' ? c.hearts : MAX_HEARTS;
    const maxHearts = typeof c.maxHearts === 'number' ? c.maxHearts : MAX_HEARTS;
    const base = {
      kind, points: 0, heal: 0, shield: false, freezeSeconds: 0,
      spawnMonsters: 0, icePatchSeconds: 0, comboReset: false, label: ''
    };
    switch (kind) {
      case 'gift':
        return Object.assign(base, { points: 75, label: '🎁 Gift cache! +75' });
      case 'freeze':
        return Object.assign(base, { points: 25, freezeSeconds: 3.5, label: '❄️ Deep freeze! Gremlins frozen' });
      case 'shield':
        return Object.assign(base, { points: 15, shield: true, label: '🛡️ Ice shield!' });
      case 'heart':
        if (hearts < maxHearts) return Object.assign(base, { points: 10, heal: 1, label: '♥ Warm cocoa! +1 heart' });
        return Object.assign(base, { points: 40, label: '♥ Warm cocoa! +40' });
      case 'ice':
        return Object.assign(base, { points: 10, icePatchSeconds: 8, label: '🧊 Slippery ice patch!' });
      case 'monster':
        return Object.assign(base, { spawnMonsters: 2, comboReset: true, label: '👹 Gremlins burst out!' });
      default:
        return Object.assign(base, { kind: 'gift', points: 75, label: '🎁 Gift cache! +75' });
    }
  }

  /* ---- Snow Surprise: weather phase events ------------------------------
     Two seeded storm events per run, each announced 3s ahead:
     - blizzard: wind shoves everyone sideways, gremlins slowed,
       visibility drops (whiteout streaks in the renderer).
     - avalanche: a snow wall sweeps down; the downhill push speeds
       everyone up and footing gets slippery.
     Windows are seeded inside fixed bands so phases never overlap and
     always land mid-run. */
  const PHASE_BANDS = [
    { kind: 'blizzard', earliest: 22, latest: 30, duration: 8 },
    { kind: 'avalanche', earliest: 50, latest: 58, duration: 7 },
    { kind: 'blizzard', earliest: 72, latest: 78, duration: 7 }
  ];
  const PHASE_WARN_SECONDS = 3;

  function createPhaseEvents(seed) {
    const rng = mulberry32(seed ^ 0x51ab3);
    return PHASE_BANDS.map((band, i) => {
      const start = round2(band.earliest + rng() * (band.latest - band.earliest));
      // Wind blows left or right, seeded; avalanche always pushes down.
      const dir = rng() < 0.5 ? -1 : 1;
      return {
        index: i, kind: band.kind, start,
        end: round2(start + band.duration),
        warnAt: round2(start - PHASE_WARN_SECONDS),
        duration: band.duration, dir
      };
    });
  }

  function phaseAt(phases, t) {
    for (const ph of phases || []) if (t >= ph.start && t < ph.end) return ph;
    return null;
  }

  /* The phase whose warning is showing at t (warnAt <= t < start). */
  function phaseWarningAt(phases, t) {
    for (const ph of phases || []) if (t >= ph.warnAt && t < ph.start) return ph;
    return null;
  }

  /* Movement modifiers for a weather phase (or calm when null).
     wind is in arena-widths/sec added to velocity; slide 0..1 is how
     little grip the player has (renderer/physics lerp factor). */
  function phaseModifiers(phase) {
    if (!phase) return { playerSpeedMul: 1, hazardSpeedMul: 1, windX: 0, windY: 0, slide: 0, visibility: 1 };
    if (phase.kind === 'blizzard') {
      return {
        playerSpeedMul: 0.92, hazardSpeedMul: 0.72,
        windX: 0.16 * (phase.dir || 1), windY: 0.02,
        slide: 0.25, visibility: 0.45
      };
    }
    // avalanche
    return {
      playerSpeedMul: 1.12, hazardSpeedMul: 1.18,
      windX: 0, windY: 0.14,
      slide: 0.55, visibility: 0.8
    };
  }

  /* Combined movement modifiers: weather + standing on an ice patch +
     gremlins frozen by a surprise. Single source of truth for physics,
     pinned by tests. */
  function movementModifiers(opts) {
    const o = opts || {};
    const m = phaseModifiers(o.phase || null);
    const out = {
      playerSpeedMul: m.playerSpeedMul,
      hazardSpeedMul: m.hazardSpeedMul,
      windX: m.windX, windY: m.windY,
      slide: m.slide, visibility: m.visibility,
      grip: 1 - m.slide
    };
    if (o.onIce) {
      out.playerSpeedMul *= 1.18;      // faster, but barely steerable
      out.slide = Math.max(out.slide, 0.85);
      out.grip = Math.round((1 - out.slide) * 1000) / 1000;
    }
    if (o.gremlinsFrozen) out.hazardSpeedMul = 0.04; // frozen solid
    return out;
  }

  /* Deterministic spawn schedule for a seed: identical for every player
     on the same day. Positions are normalized 0..1 arena coordinates.
     Mounds/phases use separate RNG streams so the original pickup and
     hazard schedules stay exactly as they were pre-theme. */
  function createSchedule(seed) {
    const rng = mulberry32(seed);
    const events = [];
    let t = 0.4;
    while (t < RUN_SECONDS - 1) {
      const roll = rng();
      const kind = roll < 0.07 ? 'bonus' : roll < 0.13 ? 'shield' : 'collect';
      events.push({ t: round2(t), kind, x: round3(0.08 + rng() * 0.84), y: round3(0.08 + rng() * 0.84) });
      t += difficultyAt(t).spawnEvery * (0.75 + rng() * 0.5);
    }
    // Hazard entry points, also seeded, released as difficulty grows.
    const hazards = [];
    for (let i = 0; i < 8; i++) {
      const edge = Math.floor(rng() * 4);
      const along = round3(rng());
      hazards.push({
        at: round2(i * 11 + rng() * 4),
        x: edge === 0 ? 0.02 : edge === 1 ? 0.98 : along,
        y: edge === 2 ? 0.02 : edge === 3 ? 0.98 : along,
        wobble: round3(rng() * Math.PI * 2)
      });
    }
    // Buried surprise mounds: shuffled bag, seeded times/places.
    const mrng = mulberry32(seed ^ 0x5eed5);
    const bag = SURPRISE_BAG.slice();
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(mrng() * (i + 1));
      const tmp = bag[i]; bag[i] = bag[j]; bag[j] = tmp;
    }
    const mounds = bag.map((outcome, i) => ({
      at: round2(3.5 + i * 6.8 + mrng() * 3),
      x: round3(0.1 + mrng() * 0.8),
      y: round3(0.1 + mrng() * 0.8),
      outcome
    }));
    const phases = createPhaseEvents(seed);
    return { seed, events, hazards, mounds, phases };
  }

  function round2(n) { return Math.round(n * 100) / 100; }
  function round3(n) { return Math.round(n * 1000) / 1000; }

  /* Scoring: collect 10 x combo multiplier, bonus 50, survival 2/s,
     flawless-ish finish bonus. Pure so tests can pin it. */
  function collectPoints(kind, combo) {
    if (kind === 'bonus') return 50;
    if (kind === 'shield') return 15;
    return 10 * Math.min(5, 1 + Math.floor(combo / 5));
  }

  function finalScore(run) {
    const survival = Math.floor(Math.min(run.secondsSurvived, RUN_SECONDS)) * 2;
    const finish = run.secondsSurvived >= RUN_SECONDS ? 100 : 0;
    const hearts = run.secondsSurvived >= RUN_SECONDS ? run.heartsLeft * 25 : 0;
    return run.pickupPoints + survival + finish + hearts;
  }

  function rating(score) {
    if (score >= 900) return 'Snow Surprise Legend';
    if (score >= 650) return 'Blizzard Ace';
    if (score >= 420) return 'Swift Snow Scout';
    if (score >= 220) return 'Warming Up';
    return 'First Footprints';
  }

  /* Streak: playing on consecutive local days grows it; a gap resets to 1;
     replaying the same day keeps it. state = {lastDay, streak, best} */
  function updateStreak(state, todayKey) {
    const s = state && typeof state === 'object' ? state : {};
    const prev = typeof s.streak === 'number' ? s.streak : 0;
    if (s.lastDay === todayKey) return { lastDay: todayKey, streak: Math.max(1, prev), best: Math.max(s.best || 0, prev) };
    const yesterday = dayKey(new Date(parseDay(todayKey).getTime() - 86400000));
    const streak = s.lastDay === yesterday ? prev + 1 : 1;
    return { lastDay: todayKey, streak, best: Math.max(s.best || 0, streak) };
  }

  function parseDay(key) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  /* Local leaderboard: seeded dummy rivals (same for everyone that day)
     merged with the player's best. Returns sorted top entries. */
  const RIVAL_NAMES = ['PixelFox', 'NoodleNinja', 'QuietComet', 'TurboTurtle', 'MangoByte', 'SleepyDragon', 'KopiRunner', 'VelvetViper'];
  function dailyRivals(seed) {
    const rng = mulberry32(seed ^ 0x9e3779b9);
    return RIVAL_NAMES.map((name) => ({ name, score: 180 + Math.floor(rng() * 720), you: false }));
  }

  function leaderboard(seed, playerBest) {
    const rows = dailyRivals(seed);
    if (typeof playerBest === 'number' && playerBest > 0) rows.push({ name: 'You', score: playerBest, you: true });
    return rows.sort((a, b) => b.score - a.score).slice(0, 8);
  }

  return {
    RUN_SECONDS, MAX_HEARTS, THEME, hashString, mulberry32, dayKey, seedForDay,
    difficultyAt, createSchedule, collectPoints, finalScore, rating,
    updateStreak, dailyRivals, leaderboard,
    SURPRISE_BAG, SURPRISE_KINDS, surpriseForRoll, resolveSurprise,
    PHASE_WARN_SECONDS, createPhaseEvents, phaseAt, phaseWarningAt,
    phaseModifiers, movementModifiers
  };
});
