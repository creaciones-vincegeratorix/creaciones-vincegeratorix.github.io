/* app.js — Arranque, entrada (teclado/ratón/táctil), guardado y vídeo promo. */
(function () {
  "use strict";
  const VN = window.VN;
  const M = window.VN_MANIFEST;
  const T = VN.T;

  const DEFAULT_PREFS = {
    textCps: 40, autoTime: 30, musicVolume: 0.8, musicMute: false, muteAll: false,
    skipUnseen: false, skipAfterChoices: false, noTransitions: false, lang: "es",
  };
  const DEFAULT_PERSIST = {
    languageChosen: false, imageSet: M.defaultImageSet, showFg: false,
    seenScenes: {}, seenFgs: {}, historyLog: [], seenIds: {}, quickSlot: 0, autoSlot: 0,
  };

  const App = {
    atMainMenu: true,
    lastActivity: Date.now(),
    promoFailed: false,

    resetIdle() { App.lastActivity = Date.now(); },
    savePrefs() { VN.db.set("prefs", VN.prefs); },

    setLang(code, first) {
      VN.setLang(code).then(() => {
        VN.prefs.lang = code;
        App.savePrefs();
        VN.persist.languageChosen = true;
        VN.db.set("persistent", VN.persist);
        if (first) VN.ui.mainMenu();
        else VN.ui.refresh();
      }).catch((err) => {
        console.error(err);
        VN.ui.toast("data/i18n-" + code + ".js");
      });
    },

    startGame() {
      App.atMainMenu = false;
      VN.stage.clearSprites();
      VN.ui.showGame();
      VN.rt.newGame();
    },

    toMainMenu() {
      App.atMainMenu = true;
      VN.rt.stop();
      VN.stage.stopVideo(false);
      VN.ui.mainMenu();
    },

    // ------------------------------------------------------------ guardado
    getSave(key) { return VN.db.get("save:" + key, null); },

    saveSlot(key) {
      const data = VN.rt.saveData();
      if (!data) return;
      if (!VN.db.set("save:" + key, data)) {
        VN.ui.toast(T("No se pudo guardar: el almacenamiento del navegador está lleno o no está disponible."));
      }
      if (VN.ui.screen) VN.ui.openMenu(VN.ui.screen);
    },

    loadSlot(key) {
      const data = App.getSave(key);
      if (!data) return;
      App.atMainMenu = false;
      VN.ui.showGame();
      VN.ui.closeTransient();
      VN.rt.loadData(data);
    },

    deleteSave(key) { VN.db.del("save:" + key); },

    quickSave() {
      VN.persist.quickSlot = (VN.persist.quickSlot % 4) + 1;
      const key = "quick:" + VN.persist.quickSlot;
      const data = VN.rt.saveData();
      if (!data) return;
      if (VN.db.set("save:" + key, data)) {
        VN.db.set("persistent", VN.persist);
        VN.ui.toast(T("G.Guardar") + " ✓", 1600);
      } else {
        VN.ui.toast(T("No se pudo guardar: el almacenamiento del navegador está lleno o no está disponible."));
      }
    },

    quickLoad() {
      let best = null;
      let bestTime = 0;
      for (let i = 1; i <= 4; i++) {
        const data = App.getSave("quick:" + i);
        if (data && data.time > bestTime) { best = data; bestTime = data.time; }
      }
      if (best) App.loadSlot(findQuickKey(bestTime));
    },

    autosave(snap) {
      VN.persist.autoSlot = (VN.persist.autoSlot % 4) + 1;
      const data = VN.rt.saveData(snap);
      if (data) VN.db.set("save:auto:" + VN.persist.autoSlot, data);
    },
  };

  function findQuickKey(time) {
    for (let i = 1; i <= 4; i++) {
      const data = App.getSave("quick:" + i);
      if (data && data.time === time) return "quick:" + i;
    }
    return "quick:1";
  }

  // ---------------------------------------------------------------- entrada
  function isUiEvent(ev) {
    return !!(ev.target.closest && ev.target.closest("button, input, a, select, textarea, .slot"));
  }

  function bindInput() {
    const stage = VN.$("#stage");

    stage.addEventListener("click", (ev) => {
      App.resetIdle();
      VN.audio.unlock();
      if (isUiEvent(ev)) return;
      if (!VN.$("#modal-layer").hidden) return;
      if (VN.stage.videoPlaying) { VN.stage.stopVideo(true); return; }
      if (VN.ui.screen || App.atMainMenu) return;
      VN.ui.advance();
    });

    stage.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      App.resetIdle();
      if (!VN.$("#modal-layer").hidden) return;
      if (VN.ui.viewer) { VN.ui.viewer = null; VN.ui.openMenu("gallery"); return; }
      if (VN.ui.screen) VN.ui.closeMenu();
      else if (!App.atMainMenu) VN.ui.openMenu("save");
    });

    stage.addEventListener("wheel", (ev) => {
      if (VN.ui.screen || App.atMainMenu) return;
      ev.preventDefault();
      if (ev.deltaY < 0) VN.rt.rollback();
      else VN.ui.advance();
    }, { passive: false });

    document.addEventListener("keydown", (ev) => {
      VN.audio.unlock();
      App.resetIdle();
      const modalOpen = !VN.$("#modal-layer").hidden;

      if (ev.key === "Control") {
        if (!ev.repeat) VN.ui.skipKey(true);
        ev.preventDefault();
        return;
      }
      if (modalOpen) {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          const yes = VN.$("#confirm-yes");
          if (yes) yes.click();
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          VN.ui.closeConfirm(false);
        }
        return;
      }
      switch (ev.key) {
        case "Enter":
        case " ":
          ev.preventDefault();
          if (VN.stage.videoPlaying) VN.stage.stopVideo(true);
          else if (!VN.ui.screen && !App.atMainMenu) VN.ui.advance();
          break;
        case "Escape":
          ev.preventDefault();
          if (VN.stage.videoPlaying) VN.stage.stopVideo(true);
          else if (VN.ui.viewer) { VN.ui.viewer = null; VN.ui.openMenu("gallery"); }
          else if (VN.ui.screen) VN.ui.closeMenu();
          else if (!App.atMainMenu) VN.ui.openMenu("save");
          break;
        case "PageUp":
          ev.preventDefault();
          if (!App.atMainMenu && !VN.ui.screen) VN.rt.rollback();
          break;
        case "h":
        case "H":
          stage.classList.toggle("hide-ui");
          break;
        default:
          break;
      }
    });

    document.addEventListener("keyup", (ev) => {
      if (ev.key === "Control") VN.ui.skipKey(false);
    });

    // Táctil: deslizar hacia abajo abre el menú de juego.
    let touchY = null;
    stage.addEventListener("touchstart", (ev) => {
      App.resetIdle();
      VN.audio.unlock();
      touchY = ev.touches[0] ? ev.touches[0].clientY : null;
    }, { passive: true });
    stage.addEventListener("touchend", (ev) => {
      if (touchY == null) return;
      const end = ev.changedTouches[0] ? ev.changedTouches[0].clientY : touchY;
      if (end - touchY > 90 && !App.atMainMenu && !VN.ui.screen) VN.ui.openMenu("save");
      touchY = null;
    }, { passive: true });

    document.addEventListener("fullscreenchange", () => {
      if (VN.ui.screen === "preferences") VN.ui.openMenu("preferences");
    });
  }

  // --------------------------------------------------------- vídeo del menú
  function checkIdle() {
    if (!App.atMainMenu || VN.ui.screen || VN.stage.videoPlaying || App.promoFailed) return;
    if (document.hidden) return;
    if (!M.videos || !M.videos.vid_00_promo_16x9) return;
    if (Date.now() - App.lastActivity < 15000) return;
    App.resetIdle();
    const ok = VN.stage.playVideo("vid_00_promo_16x9", {
      hint: T("Pulsa o haz clic para volver al menú"),
      onDone() { VN.audio.playMenu(); App.resetIdle(); },
    });
    if (!ok) App.promoFailed = true;
  }

  // ------------------------------------------------------------------ arranque
  function boot() {
    VN.prefs = Object.assign({}, DEFAULT_PREFS, VN.db.get("prefs", {}));
    VN.persist = Object.assign({}, DEFAULT_PERSIST, VN.db.get("persistent", {}));
    for (const key of ["seenScenes", "seenFgs", "seenIds"]) {
      if (!VN.persist[key] || typeof VN.persist[key] !== "object") VN.persist[key] = {};
    }
    if (!Array.isArray(VN.persist.historyLog)) VN.persist.historyLog = [];
    if (!M.imageSets.includes(VN.persist.imageSet)) VN.persist.imageSet = M.defaultImageSet;

    VN.stage.init();
    VN.ui.init();
    VN.rt.init();
    bindInput();
    setInterval(checkIdle, 1000);

    VN.setLang(VN.prefs.lang || "es").then(() => {
      const bootLayer = VN.$("#boot-layer");
      if (bootLayer) bootLayer.remove();
      if (!VN.persist.languageChosen) VN.ui.languageSelect();
      else VN.ui.mainMenu();
    }).catch((err) => {
      console.error(err);
      const bootLayer = VN.$("#boot-layer");
      if (bootLayer) bootLayer.remove();
      VN.ui.mainMenu();
    });
  }

  VN.app = App;
  boot();
})();
