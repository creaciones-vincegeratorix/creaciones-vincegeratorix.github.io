/* audio.js — Música de fondo con fundidos (equivalente al canal "music").

Ren'Py usa renpy.music.play(…, fadeout, fadein, loop=True, if_changed=True).
Aquí hay dos <audio> alternados con rampas de volumen, y selección de la fuente
según lo que el navegador pueda reproducir (Opus; AAC si se generó el respaldo).
*/
(function () {
  "use strict";
  const VN = window.VN;
  const M = window.VN_MANIFEST;
  const canPlay = {};

  function pickSource(id) {
    const entry = M.bgm[id];
    if (!entry || !entry.src || !entry.src.length) return null;
    const probe = document.createElement("audio");
    for (const src of entry.src) {
      const ext = src.split(".").pop();
      const mime = ext === "opus" ? 'audio/ogg; codecs="opus"'
        : ext === "webm" ? 'audio/webm; codecs="opus"'
        : ext === "m4a" ? "audio/mp4" : "";
      if (!mime) continue;
      if (!(mime in canPlay)) {
        try { canPlay[mime] = probe.canPlayType(mime); } catch (e) { canPlay[mime] = ""; }
      }
      if (canPlay[mime]) return src;
    }
    return null;
  }

  const A = {
    cur: null,       // <audio> activo
    curId: null,
    unlocked: false,

    volume() {
      const p = VN.prefs || {};
      return p.muteAll || p.musicMute ? 0 : (p.musicVolume == null ? 0.8 : p.musicVolume);
    },

    ramp(audio, target, secs, onDone) {
      if (!audio) return;
      if (audio.__ramp) cancelAnimationFrame(audio.__ramp);
      const start = audio.volume;
      if (secs <= 0 || start === target) {
        audio.volume = target;
        if (onDone) onDone();
        return;
      }
      const t0 = performance.now();
      const step = (now) => {
        const k = Math.min(1, (now - t0) / (secs * 1000));
        try { audio.volume = VN.clamp(start + (target - start) * k, 0, 1); } catch (e) { /* noop */ }
        if (k < 1) audio.__ramp = requestAnimationFrame(step);
        else { audio.__ramp = null; if (onDone) onDone(); }
      };
      audio.__ramp = requestAnimationFrame(step);
    },

    refreshVolume() {
      if (this.cur) this.ramp(this.cur, this.volume(), 0.15);
    },

    play(id, opts) {
      opts = opts || {};
      const fadeOut = opts.fadeOut == null ? M.fade : opts.fadeOut;
      const fadeIn = opts.fadeIn == null ? M.fade : opts.fadeIn;
      if (!id) return;
      if (id === this.curId && !opts.force) return;   // if_changed=True
      const url = pickSource(id);
      if (!url) return;                               // sin formato reproducible
      const previous = this.cur;
      if (previous) {
        this.ramp(previous, 0, fadeOut, () => { previous.pause(); previous.src = ""; });
      }
      const audio = new Audio(url);
      audio.loop = true;
      audio.preload = "auto";
      audio.volume = 0;
      this.cur = audio;
      this.curId = id;
      const start = () => {
        const p = audio.play();
        if (p && p.catch) p.catch(() => { /* se reintenta en el primer gesto */ });
      };
      start();
      this.ramp(audio, this.volume(), fadeIn);
    },

    stop(fadeOut) {
      const previous = this.cur;
      this.cur = null;
      this.curId = null;
      if (previous) this.ramp(previous, 0, fadeOut == null ? 0.4 : fadeOut, () => {
        previous.pause(); previous.src = "";
      });
    },

    /** Los navegadores sólo dejan sonar audio tras un gesto del usuario. */
    unlock() {
      this.unlocked = true;
      if (this.cur && this.cur.paused && this.cur.src) {
        const p = this.cur.play();
        if (p && p.catch) p.catch(() => {});
      }
    },

    playMenu() {
      this.play(M.bgmMenu, { fadeOut: 0.6, fadeIn: 0.8 });
    },
    playScene(key) {
      const track = M.sceneBgm[key];
      if (track) this.play(track, { fadeOut: M.fade, fadeIn: M.fade });
    },
    playChoice() {
      this.play(M.bgmChoice, { fadeOut: M.fadeMenu, fadeIn: M.fade });
    },
    restoreScene() {
      const key = VN.rt && VN.rt.sceneKey;
      if (VN.app && VN.app.atMainMenu) this.playMenu();
      else if (key) this.playScene(key);
    },
    playRoom(id) {
      this.play(id, { fadeOut: 0.25, fadeIn: 0.25, force: true });
    },
  };

  VN.audio = A;
})();
