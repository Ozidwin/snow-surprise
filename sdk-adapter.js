/* RUN SDK adapter — verified against official docs 2026-12-17:
   https://series-1.gitbook.io/rundot-docs (Quick Start + Leaderboards).
   Real API: import RundotGameAPI from '@series-inc/rundot-game-sdk/api';
   await RundotGameAPI.initializeAsync() once before other calls;
   leaderboard.submitScore({score, duration}) — both required, duration
   in seconds; appStorage.setItem(key, value).
   This prototype has no bundler, so it uses a host-injected global if
   present and is a no-op otherwise. At deploy time, install the SDK
   package and import it, keeping these call shapes. Every call is
   wrapped: SDK calls can reject and must never crash the game. */
(function (root) {
  'use strict';
  var initPromise = null;
  function api() {
    try {
      if (typeof root.RundotGameAPI !== 'undefined' && root.RundotGameAPI) return root.RundotGameAPI;
    } catch (e) { /* ignore */ }
    return null;
  }
  function ensureInit() {
    var a = api();
    if (!a) return Promise.resolve(null);
    if (!initPromise) {
      initPromise = Promise.resolve()
        .then(function () { return a.initializeAsync && a.initializeAsync(); })
        .then(function () { return a; })
        .catch(function () { return null; });
    }
    return initPromise;
  }
  function safe(fn) {
    return ensureInit().then(function (a) {
      if (!a) return null;
      return Promise.resolve(fn(a)).catch(function () { return null; });
    });
  }
  root.RunSdk = {
    available: function () { return !!api(); },
    ready: function () { return ensureInit(); },
    submitScore: function (score, durationSeconds) {
      return safe(function (a) {
        return a.leaderboard && a.leaderboard.submitScore &&
          a.leaderboard.submitScore({
            score: Math.round(score),
            duration: Math.max(1, Math.round(durationSeconds || 90))
          });
      });
    },
    saveBest: function (score) {
      return safe(function (a) {
        return a.appStorage && a.appStorage.setItem &&
          a.appStorage.setItem('gauntlet-best', String(score));
      });
    },
    /* Player progress (streak + best) lives in appStorage, not
       localStorage: browser storage is blocked in RUN game iframes. */
    loadState: function () {
      return safe(function (a) {
        if (!a.appStorage || !a.appStorage.getItem) return null;
        return Promise.all([
          a.appStorage.getItem('gauntlet-streak'),
          a.appStorage.getItem('gauntlet-best')
        ]).then(function (vals) {
          var streak = null;
          try { streak = vals[0] ? JSON.parse(vals[0]) : null; } catch (e) { /* ignore */ }
          var best = parseInt(vals[1], 10);
          return { streak: streak, best: isFinite(best) ? best : 0 };
        });
      });
    },
    saveStreak: function (streakState) {
      return safe(function (a) {
        return a.appStorage && a.appStorage.setItem &&
          a.appStorage.setItem('gauntlet-streak', JSON.stringify(streakState));
      });
    }
  };
})(typeof self !== 'undefined' ? self : this);
