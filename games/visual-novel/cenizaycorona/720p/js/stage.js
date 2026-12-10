/* stage.js — Escenario 1280x720: fondos con fundido, sprites FG y vídeo.

Las imágenes se resuelven con el conjunto activo y la cadena de respaldo del
juego (nanobanana -> minimax -> qwen-v1 -> qwen-v2 -> qwen-v3), exactamente como
imagenes.rpy. Los sprites FG respetan la preferencia «Mostrar personajes»
(desactivada por defecto) y se registran para la galería cuando se muestran.
*/
(function () {
  "use strict";
  const VN = window.VN;
  const M = window.VN_MANIFEST;

  let stage, bgA, bgB, fadeEl, spritesEl, videoLayer, videoEl, loadingEl;
  let bgKey = null;             // clave de escena actual (null = negro)
  let curBg = null;             // <img> que está visible (o la última usada)
  let sprites = {};             // tag -> {char, at, el}
  let videoDone = null;
  let loadingTimer = null;

  // Indicador de carga: sólo se muestra si la imagen tarda más de 180 ms.
  function loadingOn() {
    if (!loadingTimer) {
      loadingTimer = setTimeout(() => { loadingEl.hidden = false; }, 180);
    }
  }
  function loadingOff() {
    if (loadingTimer) { clearTimeout(loadingTimer); loadingTimer = null; }
    if (loadingEl) loadingEl.hidden = true;
  }

  function activeSet() {
    const wanted = VN.persist.imageSet;
    return M.imageSets.includes(wanted) ? wanted : M.defaultImageSet;
  }

  function chain() {
    const first = activeSet();
    return [first].concat(M.fallbackOrder.filter((s) => s !== first));
  }

  function resolve(map) {
    for (const set of chain()) if (map && map[set]) return map[set];
    return null;
  }

  const Stage = {
    activeSet,
    chain,

    resolveScene(key) {
      const scene = M.scenes[key];
      return scene ? resolve(scene.img) : null;
    },
    resolveThumb(key) {
      const scene = M.scenes[key];
      return scene ? resolve(scene.thumb) : null;
    },
    resolveFg(char) {
      const fg = M.fg[char];
      return fg ? resolve(fg.img) : null;
    },
    setOf(url, map) {
      for (const [set, path] of Object.entries(map || {})) if (path === url) return set;
      return null;
    },

    init() {
      stage = VN.$("#stage");
      bgA = VN.$("#bg-a");
      bgB = VN.$("#bg-b");
      fadeEl = VN.$("#bg-fade");
      spritesEl = VN.$("#sprites");
      videoLayer = VN.$("#video-layer");
      videoEl = VN.$("#video");
      loadingEl = VN.$("#loading");
      curBg = bgA;
      this.resize();
      window.addEventListener("resize", () => this.resize());
      window.addEventListener("orientationchange", () => setTimeout(() => this.resize(), 150));
      videoEl.addEventListener("ended", () => this.stopVideo(true));
      videoEl.addEventListener("error", () => this.stopVideo(true));
      videoEl.addEventListener("stalled", () => {
        // Si el vídeo no llega a arrancar, no bloquear la partida.
        if (videoEl.readyState === 0 && videoEl.networkState === 3) this.stopVideo(true);
      });
      videoLayer.addEventListener("click", (ev) => { ev.stopPropagation(); this.stopVideo(true); });
    },

    resize() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const s = Math.min(w / M.width, h / M.height);
      stage.style.transform = "scale(" + s + ")";
      stage.style.left = Math.round((w - M.width * s) / 2) + "px";
      stage.style.top = Math.round((h - M.height * s) / 2) + "px";
    },

    transitionsOff() { return !!(VN.prefs && VN.prefs.noTransitions); },

    // ------------------------------------------------------------ fondos
    setScene(key, transition, done) {
      done = done || function () {};
      bgKey = key || null;
      const url = key ? this.resolveScene(key) : null;
      const target = curBg === bgA ? bgB : bgA;
      const previous = curBg;

      const apply = () => {
        loadingOff();
        if (url) target.setAttribute("src", url);
        else target.removeAttribute("src");
        target.classList.toggle("visible", !!url);
        target.style.opacity = "";
        if (previous && previous !== target) previous.classList.remove("visible");
        curBg = target;
      };
      const finish = () => { done(); };

      const load = (cb) => {
        if (!url) return cb();
        loadingOn();
        const img = new Image();
        let called = false;
        const fire = () => { if (!called) { called = true; cb(); } };
        img.onload = fire;
        img.onerror = fire;
        img.src = url;
        setTimeout(fire, 6000);
      };

      if (!transition || this.transitionsOff()) { load(() => { apply(); finish(); }); return; }

      if (transition === "fade") {
        // Ren'Py: fade a negro, cambio de escena y fundido de vuelta.
        fadeEl.className = "out";
        setTimeout(() => {
          load(() => {
            apply();
            fadeEl.className = "in";
            setTimeout(finish, 420);
          });
        }, 400);
      } else {
        // dissolve: el nuevo fondo aparece por encima del anterior.
        load(() => {
          if (previous && previous !== target && url) {
            target.style.zIndex = 2;
            previous.style.zIndex = 1;
          }
          target.style.opacity = 0;
          apply();
          target.classList.toggle("visible", !!url);
          void target.offsetWidth;
          target.style.opacity = "";
          setTimeout(() => {
            if (previous) { previous.style.zIndex = ""; previous.classList.remove("visible"); }
            target.style.zIndex = "";
            finish();
          }, 520);
        });
      }
    },

    // ------------------------------------------------------------ sprites
    show(tag, char, at, transition, done) {
      done = done || function () {};
      if (sprites[tag]) this.hide(tag, null, () => {}, true);
      const entry = { char, at, el: null };
      sprites[tag] = entry;
      if (VN.persist.showFg) {
        const url = this.resolveFg(char);
        if (url) {
          const wrap = VN.el("div", { class: "sprite pos-" + at });
          wrap.appendChild(VN.el("img", { attrs: { src: url, alt: "" } }));
          entry.el = wrap;
          if (transition && !this.transitionsOff()) {
            wrap.style.opacity = 0;
            void wrap.offsetWidth;
            wrap.style.opacity = "";
          }
          spritesEl.appendChild(wrap);
          VN.rt.recordFg(char);
        }
      }
      setTimeout(done, transition && !this.transitionsOff() ? 500 : 0);
    },

    hide(tag, transition, done, instant) {
      done = done || function () {};
      const entry = sprites[tag];
      if (!entry) { done(); return; }
      delete sprites[tag];
      if (entry.el) {
        const el = entry.el;
        if (transition && !this.transitionsOff() && !instant) {
          el.classList.add("fading");
          setTimeout(() => el.remove(), 500);
        } else el.remove();
      }
      if (instant) { done(); return; }
      setTimeout(done, transition && !this.transitionsOff() ? 500 : 0);
    },

    clearSprites() {
      sprites = {};
      VN.clear(spritesEl);
    },

    refreshImages() {
      // Cambio de conjunto de imágenes: se aplica al momento, sin transición.
      if (bgKey) {
        const url = this.resolveScene(bgKey);
        if (url) curBg.setAttribute("src", url);
        curBg.classList.toggle("visible", !!url);
      }
      for (const entry of Object.values(sprites)) {
        if (!entry.el) continue;
        const url = this.resolveFg(entry.char);
        entry.el.style.display = url ? "" : "none";
        if (url) entry.el.querySelector("img").setAttribute("src", url);
      }
    },

    serialize() {
      return {
        bg: bgKey,
        sprites: Object.entries(sprites).map(([tag, s]) => ({ tag, char: s.char, at: s.at })),
      };
    },

    restore(layers) {
      if (!layers) return;
      this.clearSprites();
      this.setScene(layers.bg, null, () => {});
      for (const s of layers.sprites || []) this.show(s.tag, s.char, s.at, null, () => {});
    },

    capture(w, h) {
      // Miniatura para las ranuras de guardado. En file:// Chrome protege el
      // canvas: en ese caso se devuelve null y la ranura usa un panel oscuro.
      try {
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, w, h);
        if (bgKey && curBg && curBg.complete && curBg.naturalWidth) {
          const scale = Math.max(w / curBg.naturalWidth, h / curBg.naturalHeight);
          const dw = curBg.naturalWidth * scale;
          const dh = curBg.naturalHeight * scale;
          ctx.drawImage(curBg, (w - dw) / 2, (h - dh) / 2, dw, dh);
        }
        for (const s of Object.values(sprites)) {
          const img = s.el && s.el.querySelector("img");
          if (img && img.complete && img.naturalWidth) {
            const dh = h * 0.9;
            const dw = img.naturalWidth * (dh / img.naturalHeight);
            ctx.drawImage(img, (w - dw) / 2, h - dh, dw, dh);
          }
        }
        return canvas.toDataURL("image/jpeg", 0.72);
      } catch (e) {
        return null;
      }
    },

    // -------------------------------------------------------------- vídeo
    playVideo(id, opts) {
      opts = opts || {};
      const sources = M.videos[id] || [];
      let url = null;
      for (const src of sources) {
        const ext = src.split(".").pop();
        const mime = ext === "webm" ? 'video/webm; codecs="vp9, opus"' : "video/mp4";
        let ok = "";
        try { ok = videoEl.canPlayType(mime); } catch (e) { ok = ""; }
        if (ok) { url = src; break; }
      }
      if (!url) { if (opts.onDone) opts.onDone(); return false; }
      VN.audio.stop(0.4);
      videoDone = opts.onDone || null;
      VN.$("#video-hint").textContent = opts.hint || "";
      videoLayer.hidden = false;
      videoEl.src = url;
      videoEl.currentTime = 0;
      const p = videoEl.play();
      if (p && p.catch) p.catch(() => { this.stopVideo(true); });
      return true;
    },

    stopVideo(fire) {
      if (videoLayer.hidden) return;
      videoLayer.hidden = true;
      try { videoEl.pause(); } catch (e) { /* noop */ }
      videoEl.removeAttribute("src");
      videoEl.load();
      const done = videoDone;
      videoDone = null;
      if (fire && done) done();
    },

    get videoPlaying() { return !videoLayer.hidden; },
  };

  VN.stage = Stage;
})();
