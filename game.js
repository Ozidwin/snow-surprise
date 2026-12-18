/* Snow Surprise: 90-Second Daily Gauntlet — render + input.
   Pure rules (seed, surprises, weather phases, scoring) live in logic.js.
   Theme mechanic: buried snow mounds hide seeded surprises (gift / freeze /
   shield / cocoa heart / slippery ice / gremlin burst), and seeded
   blizzard + avalanche phase events change movement and hazards mid-run. */
(function () {
  'use strict';
  const L = window.GauntletLogic;
  const T = L.THEME, P = T.palette;
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const $ = (id) => document.getElementById(id);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---- player progress: in-memory, persisted via RUN appStorage ----
     Browser storage is blocked in RUN game iframes, so streak/best load
     asynchronously from the SDK adapter and save back through it. Outside
     RUN (local preview) progress simply lives for the session. */
  const today = L.dayKey();
  const seed = L.seedForDay(today);
  let streakState = { lastDay: null, streak: 0, best: 0 };
  let best = 0;
  if (window.RunSdk && RunSdk.loadState) {
    RunSdk.loadState().then((saved) => {
      if (!saved) return;
      if (saved.streak) streakState = saved.streak;
      if (saved.best > best) best = saved.best;
      if (state && state.mode === 'title') titleScreen();
      updateFoot();
    }).catch(() => { /* keep session defaults */ });
  }

  /* ---- audio (synthetic, lazy) ---- */
  let audio = null, muted = false;
  function beep(freq, dur, type, gain) {
    if (muted) return;
    try {
      if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(gain || 0.08, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
      o.connect(g).connect(audio.destination);
      o.start(); o.stop(audio.currentTime + dur);
    } catch (e) { /* no audio */ }
  }
  const sfx = {
    collect: () => beep(660 + Math.min(440, state.combo * 22), 0.09, 'sine', 0.07),
    bonus: () => { beep(880, 0.12, 'triangle', 0.09); setTimeout(() => beep(1320, 0.14, 'triangle', 0.09), 70); },
    shield: () => beep(440, 0.16, 'triangle', 0.08),
    hit: () => beep(140, 0.22, 'sawtooth', 0.1),
    dig: () => beep(300, 0.08, 'square', 0.05),
    gift: () => { [784, 988, 1319].forEach((f, i) => setTimeout(() => beep(f, 0.14, 'triangle', 0.09), i * 80)); },
    freeze: () => beep(1568, 0.3, 'sine', 0.08),
    monster: () => { beep(196, 0.25, 'sawtooth', 0.1); setTimeout(() => beep(147, 0.3, 'sawtooth', 0.1), 120); },
    ice: () => beep(1175, 0.18, 'sine', 0.06),
    warn: () => { beep(587, 0.14, 'square', 0.06); setTimeout(() => beep(587, 0.14, 'square', 0.06), 200); },
    end: () => { [523, 659, 784].forEach((f, i) => setTimeout(() => beep(f, 0.18, 'triangle', 0.09), i * 110)); }
  };

  /* ---- state ---- */
  let state = null;
  function freshState() {
    const sched = L.createSchedule(seed);
    return {
      mode: 'title', t: 0, pickupPoints: 0, combo: 0, bestCombo: 0,
      hearts: L.MAX_HEARTS, shield: false, invuln: 0, collected: 0,
      surprisesOpened: 0, freezeTimer: 0,
      player: { x: 0.5, y: 0.55, vx: 0, vy: 0, face: 1 },
      items: [], hazards: [], mounds: [], icePatches: [],
      particles: [], floaters: [], snowfall: makeSnowfall(),
      schedule: sched, nextEvent: 0, nextHazard: 0, nextMound: 0,
      activePhase: null, warnedPhase: -1, banner: '', bannerTimer: 0,
      shake: 0
    };
  }
  function makeSnowfall() {
    const flakes = [];
    for (let i = 0; i < 70; i++) {
      flakes.push({ x: Math.random(), y: Math.random(), s: 1 + Math.random() * 2.6, v: 0.02 + Math.random() * 0.05, drift: Math.random() * Math.PI * 2 });
    }
    return flakes;
  }
  state = freshState();

  /* ---- input ---- */
  const keys = {};
  let pointer = null;
  window.addEventListener('keydown', (e) => {
    keys[e.key.toLowerCase()] = true;
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(e.key.toLowerCase())) e.preventDefault();
    if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') togglePause();
    if (e.key === 'm' || e.key === 'M') toggleMute();
    if ((e.key === ' ' || e.key === 'Enter') && state.mode !== 'playing') mainAction();
  });
  window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
  function toArena(e) {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  }
  canvas.addEventListener('pointerdown', (e) => { pointer = toArena(e); canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { if (pointer) pointer = toArena(e); });
  ['pointerup', 'pointercancel'].forEach((ev) => canvas.addEventListener(ev, () => { pointer = null; }));

  /* ---- flow ---- */
  function showOverlay(title, html, btn, sub, boardHtml) {
    $('ov-title').textContent = title;
    $('ov-text').innerHTML = html;
    $('btn-main').textContent = btn;
    $('ov-sub').textContent = sub || '';
    $('ov-board').innerHTML = boardHtml || '';
    $('overlay').classList.remove('hidden');
  }
  function hideOverlay() { $('overlay').classList.add('hidden'); }

  function boardHtml() {
    const rows = L.leaderboard(seed, best).map((r, i) =>
      '<tr' + (r.you ? ' class="you"' : '') + '><td>' + (i + 1) + '. ' + r.name + '</td><td>' + r.score + '</td></tr>').join('');
    return '<table aria-label="Today\'s leaderboard">' + rows + '</table>';
  }

  function titleScreen() {
    state.mode = 'title';
    showOverlay('❄️ ' + T.title,
      '<b>' + T.subtitle + '</b><br>' + T.tagline + '<br><br>' +
      'Grab <b>' + T.collectNamePlural + '</b>, dodge the <b>' + T.hazardName + 's</b>, survive <b>90 seconds</b>. ' +
      'Drag / WASD / arrows to move.<br><br>' +
      '⛄ <b>Dig the snow mounds</b> — each hides a surprise: a 🎁 gift cache, a ❄️ freeze, ' +
      'an 🛡️ ice shield, ♥ cocoa… or 👹 gremlins and 🧊 slippery ice. ' +
      'Watch for <b>blizzards</b> and <b>avalanches</b> mid-run!<br>' +
      'Same snow, same surprises for everyone today.',
      "Start today's gauntlet",
      'Daily streak: ' + streakState.streak + ' day(s) · Best: ' + best,
      boardHtml());
    updateHud(); updateFoot();
  }

  function startRun() {
    state = freshState();
    state.mode = 'playing';
    streakState = L.updateStreak(streakState, today);
    if (window.RunSdk && RunSdk.saveStreak) RunSdk.saveStreak(streakState);
    hideOverlay(); updateFoot();
    announce('Gauntlet started. Survive 90 seconds. Dig snow mounds for surprises.');
    beep(523, 0.1, 'triangle', 0.08);
  }

  function endRun(survived) {
    state.mode = 'over';
    const score = L.finalScore({
      pickupPoints: state.pickupPoints,
      secondsSurvived: survived ? L.RUN_SECONDS : state.t,
      heartsLeft: state.hearts
    });
    const isBest = score > best;
    if (isBest) best = score;
    if (window.RunSdk) { RunSdk.submitScore(score, survived ? L.RUN_SECONDS : state.t); RunSdk.saveBest(best); }
    sfx.end();
    showOverlay(survived ? 'You survived the snow!' : 'The ' + T.hazardName + 's got you',
      '<b>' + score + ' points</b> — ' + L.rating(score) + (isBest ? ' · New personal best!' : '') +
      '<br>' + state.collected + ' ' + T.collectNamePlural + ' · ⛄ ' + state.surprisesOpened +
      ' surprises dug · best combo x' +
      Math.min(5, 1 + Math.floor(state.bestCombo / 5)) + ' · streak ' + streakState.streak + ' day(s)',
      'Run it again',
      'Tomorrow buries brand-new surprises. Keep the streak alive.',
      boardHtml());
    announce('Run over. Score ' + score + '.');
    updateFoot();
  }

  function togglePause() {
    if (state.mode === 'playing') {
      state.mode = 'paused';
      showOverlay('Paused', 'Take a breath. The ' + T.hazardName + 's are frozen solid too.', 'Keep running', '', '');
    } else if (state.mode === 'paused') {
      state.mode = 'playing'; hideOverlay();
    }
  }
  function toggleMute() {
    muted = !muted;
    $('btn-mute').textContent = muted ? '🔇' : '🔊';
    $('btn-mute').setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
  }
  function mainAction() {
    if (state.mode === 'paused') togglePause();
    else if (state.mode === 'title' || state.mode === 'over') startRun();
  }
  $('btn-main').addEventListener('click', mainAction);
  $('btn-pause').addEventListener('click', togglePause);
  $('btn-mute').addEventListener('click', toggleMute);

  function announce(msg) { $('live').textContent = msg; }
  function updateFoot() {
    $('foot-day').textContent = '❄️ Snow Surprise ' + today;
    $('foot-streak').textContent = '🔥 ' + streakState.streak + '-day streak';
    $('foot-best').textContent = 'Best ' + best;
  }
  function updateHud() {
    $('hud-time').textContent = Math.max(0, Math.ceil(L.RUN_SECONDS - state.t));
    $('hud-score').textContent = state.pickupPoints + Math.floor(state.t) * 2;
    $('hud-combo').textContent = 'x' + Math.min(5, 1 + Math.floor(state.combo / 5));
    $('hud-surprises').textContent = '⛄ ' + state.surprisesOpened;
    $('hud-hearts').textContent = '♥'.repeat(Math.max(0, state.hearts)) + '♡'.repeat(Math.max(0, L.MAX_HEARTS - state.hearts));
    const banner = $('banner');
    if (state.bannerTimer > 0 && state.banner) {
      banner.textContent = state.banner;
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }
  }
  function showBanner(text, seconds) {
    state.banner = text;
    state.bannerTimer = seconds || 2.4;
  }

  /* ---- surprises ---- */
  function digMound(mound) {
    const p = state.player;
    const fx = L.resolveSurprise(mound.outcome, { hearts: state.hearts, maxHearts: L.MAX_HEARTS });
    state.surprisesOpened++;
    state.pickupPoints += fx.points;
    if (fx.heal) state.hearts = Math.min(L.MAX_HEARTS, state.hearts + fx.heal);
    if (fx.shield) state.shield = true;
    if (fx.freezeSeconds) state.freezeTimer = Math.max(state.freezeTimer, fx.freezeSeconds);
    if (fx.icePatchSeconds) {
      state.icePatches.push({ x: mound.x, y: mound.y, r: 0.11, until: state.t + fx.icePatchSeconds });
    }
    if (fx.spawnMonsters) {
      for (let i = 0; i < fx.spawnMonsters; i++) {
        const a = (i / fx.spawnMonsters) * Math.PI * 2 + mound.x * 10;
        state.hazards.push({
          x: clamp(mound.x + Math.cos(a) * 0.09, 0.03, 0.97),
          y: clamp(mound.y + Math.sin(a) * 0.07, 0.03, 0.97),
          wobble: a, burst: true, ttl: 14
        });
      }
      state.shake = reduced ? 0 : 0.3;
    }
    if (fx.comboReset) state.combo = 0;
    else { state.combo++; state.bestCombo = Math.max(state.bestCombo, state.combo); }
    sfx.dig();
    if (sfx[fx.kind]) sfx[fx.kind]();
    showBanner(fx.label, 2.2);
    floater(mound.x, mound.y, fx.label, fx.kind === 'monster' ? P.hazard : P.ink);
    burst(mound.x, mound.y, fx.kind === 'monster' ? P.hazard : '#ffffff');
    announce(fx.label);
    void p;
  }

  /* ---- simulation ---- */
  const PLAYER_SPEED = 0.62; // arena widths per second
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function step(dt) {
    state.t += dt;
    if (state.t >= L.RUN_SECONDS) { endRun(true); return; }
    const diff = L.difficultyAt(state.t);

    // weather phases: warn, then blow
    const warn = L.phaseWarningAt(state.schedule.phases, state.t);
    if (warn && state.warnedPhase !== warn.index) {
      state.warnedPhase = warn.index;
      showBanner(warn.kind === 'blizzard' ? '🌨️ Blizzard incoming…' : '⚠️ Avalanche incoming…', L.PHASE_WARN_SECONDS);
      announce(warn.kind === 'blizzard' ? 'Blizzard incoming.' : 'Avalanche incoming.');
      sfx.warn();
    }
    const phase = L.phaseAt(state.schedule.phases, state.t);
    if (phase && state.activePhase !== phase) {
      state.activePhase = phase;
      showBanner(phase.kind === 'blizzard' ? '🌨️ BLIZZARD! Hold your ground!' : '🏔️ AVALANCHE! Ride it down!', 2.4);
      announce(phase.kind === 'blizzard' ? 'Blizzard!' : 'Avalanche!');
    } else if (!phase && state.activePhase) {
      state.activePhase = null;
      showBanner('☀️ The snow settles…', 1.6);
    }
    if (state.bannerTimer > 0) state.bannerTimer -= dt;
    if (state.freezeTimer > 0) state.freezeTimer -= dt;

    while (state.nextEvent < state.schedule.events.length &&
           state.schedule.events[state.nextEvent].t <= state.t) {
      const ev = state.schedule.events[state.nextEvent++];
      state.items.push({ kind: ev.kind, x: ev.x, y: ev.y, born: state.t });
    }
    while (state.nextMound < state.schedule.mounds.length &&
           state.schedule.mounds[state.nextMound].at <= state.t) {
      const m = state.schedule.mounds[state.nextMound++];
      state.mounds.push({ x: m.x, y: m.y, outcome: m.outcome, born: state.t });
    }
    while (state.nextHazard < state.schedule.hazards.length &&
           state.schedule.hazards[state.nextHazard].at <= state.t &&
           state.hazards.filter((h) => !h.burst).length < diff.hazardCount) {
      const h = state.schedule.hazards[state.nextHazard++];
      state.hazards.push({ x: h.x, y: h.y, wobble: h.wobble });
    }
    state.items = state.items.filter((it) => state.t - it.born < 9);
    state.mounds = state.mounds.filter((m) => state.t - m.born < 16);
    state.icePatches = state.icePatches.filter((ip) => state.t < ip.until);
    state.hazards = state.hazards.filter((h) => !h.burst || (h.ttl -= dt) > 0);

    // movement: desired velocity from input, grip decides how fast the
    // actual velocity follows (ice = slidey), weather adds wind drift.
    const p = state.player;
    const onIce = state.icePatches.some((ip) => dist(p, ip) < ip.r);
    const mods = L.movementModifiers({
      phase, onIce, gremlinsFrozen: state.freezeTimer > 0
    });
    let mx = 0, my = 0;
    if (keys['a'] || keys['arrowleft']) mx -= 1;
    if (keys['d'] || keys['arrowright']) mx += 1;
    if (keys['w'] || keys['arrowup']) my -= 1;
    if (keys['s'] || keys['arrowdown']) my += 1;
    let wantX = 0, wantY = 0;
    const speed = PLAYER_SPEED * mods.playerSpeedMul;
    if (mx || my) {
      const n = Math.hypot(mx, my);
      wantX = (mx / n) * speed;
      wantY = (my / n) * speed * 0.78;
    } else if (pointer) {
      const dx = pointer.x - p.x, dy = pointer.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.012) {
        const s = Math.min(speed, d * 4);
        wantX = (dx / d) * s; wantY = (dy / d) * s;
      }
    }
    const gripRate = 2.5 + mods.grip * 11; // per-second velocity lerp
    const k = Math.min(1, gripRate * dt);
    p.vx += (wantX - p.vx) * k;
    p.vy += (wantY - p.vy) * k;
    p.x += (p.vx + mods.windX) * dt;
    p.y += (p.vy + mods.windY) * dt;
    if (p.vx > 0.05) p.face = 1; else if (p.vx < -0.05) p.face = -1;
    p.x = clamp(p.x, 0.03, 0.97);
    p.y = clamp(p.y, 0.025, 0.975);

    // gremlins chase with a seeded wobble; frozen ones barely crawl,
    // weather shoves them too.
    const hs = (diff.hazardSpeed / 720) * mods.hazardSpeedMul;
    for (const h of state.hazards) {
      const dx = p.x - h.x, dy = (p.y - h.y) * 1.33;
      const d = Math.hypot(dx, dy) || 1;
      const wob = Math.sin(state.t * 2.2 + h.wobble) * 0.35;
      h.x += (((dx / d) + (-dy / d) * wob) * hs + mods.windX * 0.55) * dt;
      h.y += ((((dy / d) + (dx / d) * wob) * hs) / 1.33 + mods.windY * 0.55) * dt;
      h.x = clamp(h.x, 0.015, 0.985);
      h.y = clamp(h.y, 0.015, 0.985);
    }

    if (state.invuln > 0) state.invuln -= dt;

    // dig buried surprises
    for (let i = state.mounds.length - 1; i >= 0; i--) {
      if (dist(p, state.mounds[i]) < 0.055) {
        const mound = state.mounds.splice(i, 1)[0];
        digMound(mound);
      }
    }
    // pickups
    for (let i = state.items.length - 1; i >= 0; i--) {
      const it = state.items[i];
      if (dist(p, it) < 0.045) {
        state.items.splice(i, 1);
        const pts = L.collectPoints(it.kind, state.combo);
        state.pickupPoints += pts;
        state.collected++;
        state.combo++; state.bestCombo = Math.max(state.bestCombo, state.combo);
        if (it.kind === 'shield') { state.shield = true; sfx.shield(); }
        else if (it.kind === 'bonus') sfx.bonus(); else sfx.collect();
        floater(it.x, it.y, '+' + pts, it.kind === 'bonus' ? P.bonus : P.collect);
        burst(it.x, it.y, it.kind === 'shield' ? P.shield : P.collect);
      }
    }
    // gremlin hits (not while they are frozen solid)
    if (state.invuln <= 0 && state.freezeTimer <= 0) {
      for (const h of state.hazards) {
        if (dist(p, h) < 0.042) {
          state.combo = 0; state.invuln = 1.4; state.shake = reduced ? 0 : 0.35;
          if (state.shield) {
            state.shield = false; sfx.shield();
            floater(p.x, p.y, 'Ice shield saved you!', P.shield);
          } else {
            state.hearts--; sfx.hit();
            floater(p.x, p.y, '-1 ♥', P.hazard);
            announce(state.hearts + ' hearts left.');
            if (state.hearts <= 0) { endRun(false); return; }
          }
          break;
        }
      }
    }
    state.particles = state.particles.filter((pt) => (pt.life -= dt) > 0);
    for (const pt of state.particles) { pt.x += pt.vx * dt; pt.y += pt.vy * dt; }
    state.floaters = state.floaters.filter((f) => (f.life -= dt) > 0);
    if (state.shake > 0) state.shake -= dt;
    updateSnowfall(dt, mods);
    updateHud();
  }
  function updateSnowfall(dt, mods) {
    const wind = mods ? mods.windX : 0;
    const boost = state.activePhase ? 3.2 : 1;
    for (const f of state.snowfall) {
      f.y += f.v * boost * dt;
      f.x += (Math.sin(state.t * 1.4 + f.drift) * 0.012 + wind * 0.9) * dt;
      if (f.y > 1.02) { f.y = -0.02; f.x = Math.random(); }
      if (f.x > 1.02) f.x = -0.02; else if (f.x < -0.02) f.x = 1.02;
    }
  }
  function dist(a, b) { return Math.hypot(a.x - b.x, (a.y - b.y) * 1.33); }
  function floater(x, y, text, color) { state.floaters.push({ x, y, text, color, life: 1.1 }); }
  function burst(x, y, color) {
    if (reduced) return;
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2, s = 0.08 + Math.random() * 0.18;
      state.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.5, color });
    }
  }

  /* ---- render (procedural winter sprites) ---- */
  function drawSnowflake(x, y, r, color, rot) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0);
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, r / 5); ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      ctx.rotate(Math.PI / 3);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -r); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.62); ctx.lineTo(-r * 0.3, -r * 0.88);
      ctx.moveTo(0, -r * 0.62); ctx.lineTo(r * 0.3, -r * 0.88);
      ctx.stroke();
    }
    ctx.restore();
  }
  function drawGift(x, y, s) {
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = '#d90429';
    ctx.fillRect(-s / 2, -s / 3, s, s * 0.72);
    ctx.fillStyle = P.bonus;
    ctx.fillRect(-s * 0.09, -s / 3, s * 0.18, s * 0.72);
    ctx.fillRect(-s / 2, -s / 3, s, s * 0.16);
    ctx.strokeStyle = P.bonus; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(-s * 0.18, -s * 0.48, s * 0.16, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.arc(s * 0.18, -s * 0.48, s * 0.16, 0, 7); ctx.stroke();
    ctx.restore();
  }
  function drawMound(x, y, born) {
    const bob = reduced ? 0 : Math.sin(state.t * 3 + x * 0.05) * 2;
    ctx.save(); ctx.translate(x, y + bob * 0.3);
    ctx.fillStyle = P.moundShade;
    ctx.beginPath(); ctx.ellipse(0, 8, 34, 13, 0, 0, 7); ctx.fill();
    ctx.fillStyle = P.mound;
    ctx.beginPath(); ctx.ellipse(0, 4, 30, 19, Math.PI, 0); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-12, 2, 15, 11, Math.PI, 0); ctx.closePath(); ctx.fill();
    // a ribbon peeks out: something is buried here
    ctx.strokeStyle = '#d90429'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(6, -12); ctx.quadraticCurveTo(14, -22, 20, -16); ctx.stroke();
    ctx.fillStyle = P.ink;
    ctx.font = 'bold 17px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('?', 0, 8);
    void born;
    ctx.restore();
  }
  function drawGremlin(x, y, h) {
    const frozen = state.freezeTimer > 0;
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = frozen ? '#9fd4f2' : P.hazard;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + (reduced || frozen ? 0 : state.t * 2.4 + h.wobble);
      const r = i % 2 ? 12 : 20;
      const px = Math.cos(a) * r, py = Math.sin(a) * r;
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.closePath(); ctx.fill();
    // icy horns
    ctx.fillStyle = frozen ? '#dff3ff' : '#b8a6e8';
    ctx.beginPath();
    ctx.moveTo(-13, -12); ctx.lineTo(-19, -26); ctx.lineTo(-5, -17); ctx.closePath();
    ctx.moveTo(13, -12); ctx.lineTo(19, -26); ctx.lineTo(5, -17); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(-6, -3, 4.5, 0, 7); ctx.arc(6, -3, 4.5, 0, 7); ctx.fill();
    ctx.fillStyle = P.ink;
    if (frozen) {
      ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('×', -6, 1); ctx.fillText('×', 6, 1);
    } else {
      ctx.beginPath(); ctx.arc(-6, -3, 2.2, 0, 7); ctx.arc(6, -3, 2.2, 0, 7); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 8, 6, 1.15 * Math.PI, 1.85 * Math.PI); ctx.stroke();
    }
    if (frozen) drawSnowflake(0, -20, 8, '#ffffff', 0);
    ctx.restore();
  }
  function drawScout(x, y) {
    const p = state.player;
    ctx.save(); ctx.translate(x, y); ctx.scale(p.face, 1);
    if (state.shield) {
      ctx.strokeStyle = P.shield; ctx.lineWidth = 3;
      ctx.setLineDash([7, 6]);
      ctx.beginPath(); ctx.arc(0, 0, 30, 0, 7); ctx.stroke();
      ctx.setLineDash([]);
    }
    // coat body
    ctx.fillStyle = P.player;
    ctx.beginPath(); ctx.arc(0, 2, 18, 0, 7); ctx.fill();
    // face
    ctx.fillStyle = '#ffd9b3';
    ctx.beginPath(); ctx.arc(2, -4, 11, 0, 7); ctx.fill();
    ctx.fillStyle = P.ink;
    ctx.beginPath(); ctx.arc(6, -6, 2.2, 0, 7); ctx.fill();
    ctx.strokeStyle = P.ink; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(5, -1, 4.5, 0.1 * Math.PI, 0.7 * Math.PI); ctx.stroke();
    // winter hat + pompom
    ctx.fillStyle = P.playerHat;
    ctx.beginPath(); ctx.arc(2, -10, 11.5, Math.PI, 0); ctx.closePath(); ctx.fill();
    ctx.fillRect(-9.5, -12, 23, 5);
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(2, -22, 5, 0, 7); ctx.fill();
    // scarf trailing behind
    ctx.strokeStyle = P.scarf; ctx.lineWidth = 6; ctx.lineCap = 'round';
    const wave = reduced ? 0 : Math.sin(state.t * 7) * 3;
    ctx.beginPath();
    ctx.moveTo(-4, 5);
    ctx.quadraticCurveTo(-18, 2 + wave, -26, 8 + wave);
    ctx.stroke();
    ctx.restore();
  }

  function draw() {
    const W = canvas.width, H = canvas.height;
    ctx.save();
    if (state.shake > 0) ctx.translate((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10);
    // snowy arena with soft drifts
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, P.arena); grad.addColorStop(1, P.arenaDeep);
    ctx.fillStyle = grad; ctx.fillRect(-12, -12, W + 24, H + 24);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    for (let i = 0; i < 6; i++) {
      const dx = ((i * 173) % W), dy = ((i * 311) % H);
      ctx.beginPath(); ctx.ellipse(dx, dy, 130, 34, 0.2, 0, 7); ctx.fill();
    }
    ctx.strokeStyle = P.grid; ctx.lineWidth = 1;
    for (let i = 1; i < 8; i++) {
      ctx.beginPath(); ctx.moveTo((W / 8) * i, 0); ctx.lineTo((W / 8) * i, H); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, (H / 10) * i); ctx.lineTo(W, (H / 10) * i); ctx.stroke();
    }
    // avalanche wall sweeping down from the top
    if (state.activePhase && state.activePhase.kind === 'avalanche') {
      const ph = state.activePhase;
      const f = clamp((state.t - ph.start) / ph.duration, 0, 1);
      const wallY = f * (H + 160) - 80;
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath();
      ctx.moveTo(-12, -12); ctx.lineTo(W + 12, -12); ctx.lineTo(W + 12, wallY);
      for (let x = W; x >= 0; x -= 48) {
        ctx.quadraticCurveTo(x - 24, wallY + 42 + Math.sin(x * 0.05 + state.t * 6) * 10, x - 48, wallY);
      }
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(150,195,235,0.8)';
      ctx.font = 'bold 22px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('🏔️ AVALANCHE', W / 2, Math.max(30, wallY - 18));
    }
    // shrinking timer bar
    ctx.fillStyle = 'rgba(228,87,46,0.9)';
    ctx.fillRect(0, 0, W * Math.max(0, 1 - state.t / L.RUN_SECONDS), 5);

    // ice patches left by surprises
    for (const ip of state.icePatches) {
      const x = ip.x * W, y = ip.y * H;
      ctx.fillStyle = P.ice;
      ctx.beginPath(); ctx.ellipse(x, y, ip.r * W, ip.r * W * 0.72, 0.3, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - 34, y + 8); ctx.lineTo(x - 6, y - 4); ctx.lineTo(x + 22, y + 10);
      ctx.moveTo(x - 6, y - 4); ctx.lineTo(x + 4, y - 22);
      ctx.stroke();
    }
    // buried mounds
    for (const m of state.mounds) drawMound(m.x * W, m.y * H, m.born);
    // pickups
    for (const it of state.items) {
      const x = it.x * W, y = it.y * H;
      const pulse = reduced ? 1 : 1 + Math.sin(state.t * 6 + it.x * 20) * 0.12;
      if (it.kind === 'bonus') drawGift(x, y, 34 * pulse);
      else if (it.kind === 'shield') {
        ctx.fillStyle = 'rgba(10,162,126,0.18)';
        ctx.beginPath(); ctx.arc(x, y, 19 * pulse, 0, 7); ctx.fill();
        drawSnowflake(x, y, 15 * pulse, P.shield, reduced ? 0 : state.t * 1.5);
      } else {
        drawSnowflake(x, y, 13 * pulse, P.collect, reduced ? 0 : state.t * 2 + it.x * 9);
      }
    }
    for (const h of state.hazards) drawGremlin(h.x * W, h.y * H, h);
    const p = state.player;
    if (!(state.invuln > 0 && Math.floor(state.t * 10) % 2)) drawScout(p.x * W, p.y * H);
    for (const pt of state.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / 0.5);
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x * W - 3, pt.y * H - 3, 6, 6);
    }
    ctx.globalAlpha = 1;
    // ambient / blizzard snowfall on top
    const blizzard = state.activePhase && state.activePhase.kind === 'blizzard';
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    for (const f of state.snowfall) {
      ctx.beginPath(); ctx.arc(f.x * W, f.y * H, f.s * (blizzard ? 1.7 : 1), 0, 7); ctx.fill();
    }
    if (blizzard) {
      const dir = state.activePhase.dir || 1;
      ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      for (let i = 0; i < 26; i++) {
        const sx = ((i * 197 + state.t * 900 * dir) % (W + 160) + W + 160) % (W + 160) - 80;
        const sy = (i * 149) % H;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + 54 * dir, sy + 10); ctx.stroke();
      }
      ctx.fillStyle = 'rgba(220,238,251,0.28)';
      ctx.fillRect(-12, -12, W + 24, H + 24);
    }
    if (state.freezeTimer > 0) {
      ctx.fillStyle = P.ink;
      ctx.font = 'bold 19px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('❄️ Gremlins frozen ' + state.freezeTimer.toFixed(1) + 's', W / 2, 34);
    }
    ctx.font = 'bold 20px system-ui, sans-serif'; ctx.textAlign = 'center';
    for (const f of state.floaters) {
      ctx.globalAlpha = Math.min(1, f.life / 0.5);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x * W, f.y * H - (1.1 - f.life) * 44);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  /* ---- loop ---- */
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (state.mode === 'playing') step(dt);
    else if (!reduced) { state.t += 0; updateSnowfall(dt, null); }
    draw();
    requestAnimationFrame(frame);
  }
  if (window.RunSdk) RunSdk.ready();
  titleScreen();
  requestAnimationFrame(frame);
})();
