/* ui.js — Pantallas de Ceniza y Corona (versión web).

Replica screens.rpy y las pantallas de scripts/: selector de idioma, menú
principal (con vídeo promocional), diálogo con menú rápido, decisiones,
guardar/cargar, preferencias, historial, galería, sala de música, acerca de,
ayuda y confirmaciones. Las cadenas se traducen con T() como en el juego.
*/
(function () {
  "use strict";
  const VN = window.VN;
  const M = window.VN_MANIFEST;
  const el = VN.el;
  const T = VN.T;

  let textbox, whoEl, whatEl, nextMarker, choicesEl, quickEl, screenLayer, modalLayer,
    centeredLayer, centeredText, skipEl, toastLayer, stageEl;

  const UI = {
    mode: "boot",          // 'lang' | 'main' | 'game'
    screen: null,          // pantalla de menú abierta
    current: null,         // interacción en curso
    skip: false,
    auto: false,
    skipHeld: false,
    page: 1,
    galleryArc: "0",
    musicArc: "all",
    viewer: null,
  };

  // Interpolación de plantillas de interfaz: [var] y [var!t].
  function fill(raw, vars) {
    const scope = Object.assign({
      "config.name": T(M.title), "config.version": M.version,
    }, vars || {});
    return T(raw).replace(/\[([\w.]+)(!t)?\]/g, (m, key, flag) => {
      let v = scope[key];
      if (v == null) return m;
      return flag ? T(String(v)) : String(v);
    });
  }

  function textNodesHtml(raw, history) {
    return VN.textToHtml(raw, history ? { history: true } : undefined);
  }

  // ------------------------------------------------------------------ typing
  function makeTyper(container, html, cps, onComplete) {
    container.innerHTML = html;
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const parts = [];
    let n;
    while ((n = walker.nextNode())) parts.push({ node: n, full: n.nodeValue });
    const total = parts.reduce((a, p) => a + p.full.length, 0);
    let shown = 0, done = false, raf = null, last = 0;

    function render(upto) {
      let budget = upto;
      for (const p of parts) {
        if (budget >= p.full.length) { p.node.nodeValue = p.full; budget -= p.full.length; }
        else { p.node.nodeValue = p.full.slice(0, Math.max(0, budget)); budget = 0; }
      }
    }
    function complete() {
      if (done) return;
      done = true;
      if (raf) cancelAnimationFrame(raf);
      render(total);
      if (onComplete) onComplete();
    }
    if (cps <= 0 || total === 0) {
      complete();
      return { complete, get done() { return true; }, length: total };
    }
    render(0);
    function tick(now) {
      if (done) return;
      if (!last) last = now;
      shown += ((now - last) / 1000) * cps;
      last = now;
      if (shown >= total) { complete(); return; }
      render(Math.floor(shown));
      raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);
    return { complete, get done() { return done; }, length: total };
  }

  // ------------------------------------------------------------ interacción
  function finishCurrent() {
    const cur = UI.current;
    if (!cur) return;
    UI.current = null;
    if (cur.done) cur.done();
  }

  function scheduleAdvance(ms) {
    cancelAdvance();
    UI._advTimer = setTimeout(() => { UI._advTimer = null; UI.advance(); }, ms);
  }
  function cancelAdvance() {
    if (UI._advTimer) { clearTimeout(UI._advTimer); UI._advTimer = null; }
  }

  UI.advance = function () {
    if (modalLayer && !modalLayer.hidden) return;
    const cur = UI.current;
    if (!cur) return;
    if (cur.type === "say") {
      if (cur.typer && !cur.typer.done) cur.typer.complete();
      else finishCurrent();
    } else if (cur.type === "pause") {
      if (cur.timer) clearTimeout(cur.timer);
      finishCurrent();
    } else if (cur.type === "video") {
      VN.stage.stopVideo(true);
    }
  };

  UI.closeTransient = function () {
    cancelAdvance();
    UI.current = null;
    centeredLayer.hidden = true;
    textbox.hidden = true;
    choicesEl.hidden = true;
  };

  // ------------------------------------------------------------------ diálogo
  UI.say = function (st, done) {
    UI.closeTransient();
    const seenBefore = !!(st.id && VN.persist.seenIds[st.id]);
    const cur = { type: "say", st, done, typer: null };
    UI.current = cur;

    const raw = T(st.t);
    const html = textNodesHtml(raw);

    if (st.center) {
      textbox.hidden = true;
      choicesEl.hidden = true;
      centeredLayer.hidden = false;
      VN.clear(centeredText);
      // Las tarjetas de capítulo separan título y subtítulo con una línea dorada.
      centeredText.innerHTML = html.split("<br><br>").join('<span class="card-divider" aria-hidden="true"></span>');
      nextMarker.hidden = true;
      // Las tarjetas de capítulo aparecen con un fundido (sin máquina de escribir).
      cur.typer = { complete() {}, done: true, length: 0 };
    } else {
      centeredLayer.hidden = true;
      textbox.hidden = false;
      choicesEl.hidden = true;
      const ch = st.c ? M.characters[st.c] : null;
      const name = ch ? T(ch.name) : (st.n ? T(st.n) : null);
      if (name) {
        whoEl.hidden = false;
        whoEl.textContent = name;
        whoEl.style.color = (ch && ch.color) || "#ffffff";
      } else whoEl.hidden = true;
      whatEl.style.fontStyle = ch && ch.italic ? "italic" : "";
      nextMarker.hidden = true;
      const cps = (UI.skip || UI.skipHeld) ? 0 : (VN.prefs.textCps == null ? 40 : VN.prefs.textCps);
      cur.typer = makeTyper(whatEl, html, cps, () => {
        nextMarker.hidden = false;
        onTextShown(cur, seenBefore);
      });
    }
    quickEl.hidden = false;
    renderQuick();
  };

  function onTextShown(cur, seenBefore) {
    if (UI.current !== cur) return;
    if (UI.skip || UI.skipHeld) {
      // «Texto no visto»: la omisión se detiene en las líneas nuevas.
      if (VN.prefs.skipUnseen && !seenBefore) return;
      scheduleAdvance(140);
    } else if (UI.auto) {
      const len = cur.typer ? cur.typer.length : 0;
      const perChar = (VN.prefs.autoTime == null ? 30 : VN.prefs.autoTime) / 2;
      scheduleAdvance(VN.clamp(900 + len * perChar, 900, 20000));
    }
  }

  UI.menu = function (st, done) {
    UI.closeTransient();
    textbox.hidden = true;
    centeredLayer.hidden = true;
    UI.current = { type: "menu", st, done };
    VN.audio.playChoice();
    VN.clear(choicesEl);
    choicesEl.hidden = false;
    let index = 0;
    for (const ch of st.choices) {
      if (ch.js && !VN.rt.evalExpr(ch.js)) continue;
      const btn = el("button", {
        class: "choice-btn",
        html: textNodesHtml(T(ch.t)),
        style: { animationDelay: (index * 0.05) + "s" },
        on: {
          click: (ev) => {
            ev.stopPropagation();
            VN.audio.restoreScene();
            choicesEl.hidden = true;
            if (!VN.prefs.skipAfterChoices) UI.skip = false;
            UI.current = null;
            done(ch);
          },
        },
      });
      choicesEl.appendChild(btn);
      index++;
    }
    quickEl.hidden = false;
    renderQuick();
  };

  UI.pause = function (sec, done) {
    const cur = { type: "pause", done, timer: null };
    UI.current = cur;
    if (UI.skip || UI.skipHeld) { finishCurrent(); return; }
    cur.timer = setTimeout(() => finishCurrent(), sec * 1000);
  };

  UI.video = function (id, done) {
    UI.closeTransient();
    quickEl.hidden = true;
    UI.current = { type: "video", done };
    const ok = VN.stage.playVideo(id, {
      hint: T("Omitir") + " ▸",
      onDone: () => { UI.current = null; done(); },
    });
    if (!ok) { UI.current = null; done(); }
  };

  UI.fin = function () {
    UI.closeTransient();
    quickEl.hidden = true;
    UI.current = { type: "fin" };
    const wrap = el("div", { class: "fin-nav" },
      el("button", {
        class: "btn", text: T("Volver al inicio"),
        on: { click: (ev) => { ev.stopPropagation(); VN.app.toMainMenu(); } },
      }));
    wrap.id = "fin-nav";
    const old = VN.$("#fin-nav");
    if (old) old.remove();
    VN.$("#dialog-layer").appendChild(wrap);
  };

  // -------------------------------------------------------------- menú rápido
  function quickButton(label, action, selected) {
    return el("button", {
      class: "quick-btn" + (selected ? " selected" : ""), text: label,
      on: { click: (ev) => { ev.stopPropagation(); action(); } },
    });
  }

  function renderQuick() {
    VN.clear(quickEl);
    quickEl.append(
      quickButton(T("Atrás"), () => VN.rt.rollback()),
      quickButton(T("Historial"), () => UI.openMenu("history")),
      quickButton(T("Omitir"), () => { UI.skip = !UI.skip; renderQuick(); updateSkipIndicator(); UI.kick(); }, UI.skip),
      quickButton(T("Auto"), () => { UI.auto = !UI.auto; renderQuick(); UI.kick(); }, UI.auto),
      quickButton(T("Guardar"), () => UI.openMenu("save")),
      quickButton(T("G.Cargar"), () => VN.app.quickLoad()),
      quickButton(T("G.Guardar"), () => VN.app.quickSave()),
      quickButton(T("Preferencias"), () => UI.openMenu("preferences")),
      quickButton(T("Volver al inicio"), () => confirmToMain()),
    );
    updateSkipIndicator();
  }

  function updateSkipIndicator() {
    const on = UI.skip || UI.skipHeld;
    skipEl.hidden = !on || UI.mode !== "game";
    skipEl.textContent = T("Omitiendo");
  }
  UI.updateSkipIndicator = updateSkipIndicator;

  /** Reacciona al activar Omitir/Auto con la línea ya en pantalla. */
  UI.kick = function () {
    const cur = UI.current;
    if (!cur || cur.type !== "say") return;
    if (UI.skip || UI.skipHeld) {
      if (cur.typer && !cur.typer.done) cur.typer.complete();
      else scheduleAdvance(60);
    } else if (UI.auto && cur.typer && cur.typer.done) scheduleAdvance(400);
  };

  UI.skipKey = function (down) {
    UI.skipHeld = down;
    updateSkipIndicator();
    const cur = UI.current;
    if (down) {
      if (cur && cur.type === "say") {
        if (cur.typer && !cur.typer.done) cur.typer.complete();
        else scheduleAdvance(60);
      }
    } else cancelAdvance();
  };

  function confirmToMain() {
    UI.confirm(T("¿Volver al inicio? Se perderá el progreso no guardado."), () => VN.app.toMainMenu());
  }

  // ------------------------------------------------------------------ screens
  function navItems() {
    if (VN.app.atMainMenu) {
      return [
        { label: T("Comenzar"), action: () => VN.app.startGame() },
        { label: T("Cargar"), screen: "load" },
        { label: T("Galería"), screen: "gallery" },
        { label: T("Música"), screen: "music" },
        { label: T("Historial"), screen: "history" },
        { label: T("Preferencias"), screen: "preferences" },
        { label: T("Acerca de"), screen: "about" },
        { label: T("Ayuda"), screen: "help" },
      ];
    }
    return [
      { label: T("Historial"), screen: "history" },
      { label: T("Guardar"), screen: "save" },
      { label: T("Cargar"), screen: "load" },
      { label: T("Galería"), screen: "gallery" },
      { label: T("Música"), screen: "music" },
      { label: T("Preferencias"), screen: "preferences" },
      { label: T("Volver al inicio"), action: confirmToMain },
    ];
  }

  function navButtons(forMainMenu) {
    return navItems().map((item) => el("button", {
      class: "nav-btn" + (item.screen && item.screen === UI.screen ? " selected" : ""),
      text: item.label,
      on: {
        click: (ev) => {
          ev.stopPropagation();
          if (item.action) item.action();
          else UI.openMenu(item.screen);
        },
      },
    }));
  }

  UI.languageSelect = function () {
    UI.mode = "lang";
    VN.rt.stop();
    screenLayer.hidden = false;
    screenLayer.classList.remove("transparent");
    VN.clear(screenLayer);
    const wrap = el("div", { class: "lang-select" },
      el("div", {
        class: "lang-title",
        text: "Elige tu idioma\nChoose your language\n言語を選択してください",
      }),
      el("div", { class: "lang-buttons" },
        ...[["Español", "es"], ["English", "en"], ["日本語", "ja"]].map(([label, code]) =>
          el("button", {
            class: "btn", text: label,
            on: { click: () => { VN.app.setLang(code, true); } },
          }))),
      el("div", {
        class: "lang-note",
        text: "Puedes cambiarlo después en Preferencias\nYou can change it later in Preferences\nあとで「設定」から変更できます",
      }));
    screenLayer.appendChild(wrap);
  };

  UI.mainMenu = function () {
    UI.closeTransient();
    UI.mode = "main";
    UI.screen = null;
    UI.viewer = null;
    quickEl.hidden = true;
    skipEl.hidden = true;
    const finNav = VN.$("#fin-nav");
    if (finNav) finNav.remove();
    screenLayer.hidden = false;
    screenLayer.classList.remove("transparent");
    VN.clear(screenLayer);
    const root = el("div", { class: "mm-root", style: { position: "absolute", inset: "0" } });
    if (M.menuBg) root.appendChild(el("img", { class: "mm-bg", attrs: { src: M.menuBg, alt: "" } }));
    root.appendChild(el("div", { class: "mm-shade" }));
    root.appendChild(el("div", { class: "mm-title", text: T(M.title) }));
    root.appendChild(el("div", { class: "mm-version", text: M.version + " · " + M.build }));
    const nav = el("div", { class: "mm-nav" }, ...navButtons(true));
    root.appendChild(nav);
    screenLayer.appendChild(root);
    VN.audio.playMenu();
    VN.app.resetIdle();
  };

  UI.showGame = function () {
    UI.mode = "game";
    UI.screen = null;
    screenLayer.hidden = true;
    VN.clear(screenLayer);
    const finNav = VN.$("#fin-nav");
    if (finNav) finNav.remove();
  };

  UI.openMenu = function (name) {
    UI.screen = name;
    renderScreen();
  };

  UI.closeMenu = function () {
    UI.viewer = null;
    if (VN.audio.curId && M.bgm[VN.audio.curId] && UI.screen === "music") VN.audio.restoreScene();
    UI.screen = null;
    if (UI.mode === "main") UI.mainMenu();
    else {
      screenLayer.hidden = true;
      VN.clear(screenLayer);
      quickEl.hidden = false;
      renderQuick();
    }
  };

  function gameMenu(title, content, scroll) {
    const frame = el("div", { class: "gm-frame" });
    if (scroll) {
      const sc = el("div", { class: "scroll" }, content);
      frame.appendChild(sc);
      frame.__scroll = sc;
    } else frame.appendChild(content);
    const root = el("div", { style: { position: "absolute", inset: "0" } },
      el("div", { class: "gm-title", text: title }),
      el("button", {
        class: "btn gm-return", text: T("Volver"),
        on: { click: (ev) => { ev.stopPropagation(); UI.closeMenu(); } },
      }),
      el("div", { class: "gm-body" },
        el("div", { class: "gm-nav" }, ...navButtons(false)),
        frame));
    return root;
  }

  function renderScreen() {
    screenLayer.hidden = false;
    screenLayer.classList.remove("transparent");
    VN.clear(screenLayer);
    const name = UI.screen;
    if (name === "save") screenLayer.appendChild(renderFileSlots(true));
    else if (name === "load") screenLayer.appendChild(renderFileSlots(false));
    else if (name === "preferences") screenLayer.appendChild(renderPreferences());
    else if (name === "history") screenLayer.appendChild(renderHistory());
    else if (name === "gallery") screenLayer.appendChild(renderGallery());
    else if (name === "music") screenLayer.appendChild(renderMusic());
    else if (name === "about") screenLayer.appendChild(renderAbout());
    else if (name === "help") screenLayer.appendChild(renderHelp());
  }

  // ---------------------------------------------------------- guardar/cargar
  function pageName(page) {
    if (page === "auto") return T("Automática");
    if (page === "quick") return T("Rápidos");
    return T("Página {}").replace("{}", String(page));
  }

  function renderFileSlots(isSave) {
    const title = isSave ? T("Guardar") : T("Cargar");
    const page = UI.page;
    const grid = el("div", { class: "slots-grid" });
    for (let i = 1; i <= 4; i++) grid.appendChild(renderSlot(isSave, page, i));
    const content = el("div", { class: "vbox" },
      el("div", { class: "slots-pages" },
        el("button", {
          class: "btn small", text: "‹",
          on: { click: () => { UI.page = typeof page === "number" ? Math.max(1, page - 1) : 20; renderScreen(); } },
        }),
        el("div", { class: "slots-page-name", text: pageName(page) }),
        el("button", { class: "btn small", text: T("Auto"), on: { click: () => { UI.page = "auto"; renderScreen(); } } }),
        el("button", { class: "btn small", text: T("Rápidos"), on: { click: () => { UI.page = "quick"; renderScreen(); } } }),
        el("button", {
          class: "btn small", text: "›",
          on: { click: () => { UI.page = typeof page === "number" ? page + 1 : 1; renderScreen(); } },
        })),
      grid);
    return gameMenu(title, content, false);
  }

  function renderSlot(isSave, page, index) {
    const key = page + ":" + index;
    const data = VN.app.getSave(key);
    const children = [];
    if (data && data.thumb) children.push(el("img", { attrs: { src: data.thumb, alt: "" } }));
    else children.push(el("div", { class: "slot-empty-art", text: data ? "▣" : "+" }));
    children.push(el("div", { class: "slot-time", text: data ? VN.formatTime(data.time) : "" }));
    children.push(el("div", { class: "slot-name", text: data ? (data.saveName || "") : "" }));

    const slot = el("button", {
      class: "slot",
      on: {
        click: (ev) => {
          ev.stopPropagation();
          if (isSave) {
            if (data) {
              UI.confirm(T("¿Guardar la partida en este espacio? Se sobrescribirá la partida anterior."),
                () => VN.app.saveSlot(key));
            } else VN.app.saveSlot(key);
          } else if (data) VN.app.loadSlot(key);
        },
      },
    }, ...children);
    if (data) {
      slot.appendChild(el("button", {
        class: "slot-del", text: "✕", attrs: { title: "✕" },
        on: {
          click: (ev) => {
            ev.stopPropagation();
            UI.confirm(T("¿Borrar esta partida guardada?"), () => { VN.app.deleteSave(key); renderScreen(); });
          },
        },
      }));
    }
    return slot;
  }

  // ------------------------------------------------------------ preferencias
  function radioButton(label, selected, action, id) {
    return el("button", {
      class: "btn small" + (selected ? " selected" : ""), text: label,
      attrs: id ? { id } : {},
      on: { click: (ev) => { ev.stopPropagation(); action(); } },
    });
  }

  function slider(value, max, action) {
    return el("input", {
      attrs: { type: "range", min: "0", max: String(max), step: "1", value: String(Math.round(value)) },
      on: { input: (ev) => action(Number(ev.target.value)) },
    });
  }

  function imageSetStatus() {
    const set = VN.stage.activeSet();
    const label = M.setLabels[set] || set;
    let directScenes = 0, totalScenes = 0, directFg = 0, totalFg = 0;
    for (const key of Object.keys(M.scenes)) {
      const sc = M.scenes[key];
      if (sc.img[set]) { directScenes++; totalScenes++; }
      else if (VN.stage.resolveScene(key)) totalScenes++;
    }
    for (const char of Object.keys(M.fg)) {
      const f = M.fg[char];
      if (f.img[set]) { directFg++; totalFg++; }
      else if (VN.stage.resolveFg(char)) totalFg++;
    }
    if (directScenes === 0 && directFg === 0) {
      return fill("Conjunto activo: [label] — sin renders propios (respaldo activo: [total_scenes] escenas y [total_fg] personajes).",
        { label, total_scenes: totalScenes, total_fg: totalFg });
    }
    return fill("Conjunto activo: [label] — [direct_scenes] escenas y [direct_fg] personajes propios (con respaldo: [total_scenes] escenas y [total_fg] personajes).",
      { label, direct_scenes: directScenes, direct_fg: directFg, total_scenes: totalScenes, total_fg: totalFg });
  }

  function renderPreferences() {
    const p = VN.prefs;
    const content = el("div", { class: "vbox" },
      el("div", { class: "pref-label", text: T("Idioma") }),
      el("div", { class: "hbox" },
        radioButton("Español", VN.lang === "es", () => VN.app.setLang("es"), "pref_lang_es"),
        radioButton("English", VN.lang === "en", () => VN.app.setLang("en"), "pref_lang_en"),
        radioButton("日本語", VN.lang === "ja", () => VN.app.setLang("ja"), "pref_lang_ja")),

      el("div", { class: "pref-label", text: T("Personajes") }),
      radioButton(T("Mostrar personajes") + (p.showFg ? "  ✓" : ""), p.showFg, () => {
        VN.persist.showFg = !VN.persist.showFg;
        VN.db.set("persistent", VN.persist);
        VN.stage.refreshImages();
        renderScreen();
      }, "pref_show_fg"),

      el("div", { class: "pref-label", text: T("Conjunto de imágenes") }),
      el("div", { class: "hbox" }, ...M.imageSets.map((set) =>
        radioButton(T(M.setLabels[set] || set), VN.stage.activeSet() === set, () => {
          VN.persist.imageSet = set;
          VN.db.set("persistent", VN.persist);
          VN.stage.refreshImages();
          renderScreen();
        }, "pref_" + set.replace("-", "_")))),
      el("div", { class: "pref-note", text: imageSetStatus() }),

      el("div", { class: "pref-label", text: T("Pantalla") }),
      el("div", { class: "hbox" },
        radioButton(T("Ventana"), !document.fullscreenElement, () => {
          if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
          renderScreen();
        }),
        radioButton(T("Pantalla completa"), !!document.fullscreenElement, () => {
          const elRoot = document.documentElement;
          if (elRoot.requestFullscreen) elRoot.requestFullscreen().catch(() => {});
          renderScreen();
        })),

      el("div", { class: "pref-label", text: T("Omitir") }),
      el("div", { class: "hbox" },
        radioButton(T("Texto no visto") + (p.skipUnseen ? "  ✓" : ""), p.skipUnseen, () => { p.skipUnseen = !p.skipUnseen; VN.app.savePrefs(); renderScreen(); }),
        radioButton(T("Continuar tras las elecciones") + (p.skipAfterChoices ? "  ✓" : ""), p.skipAfterChoices,
          () => { p.skipAfterChoices = !p.skipAfterChoices; VN.app.savePrefs(); renderScreen(); }),
        radioButton(T("Ignorar transiciones") + (p.noTransitions ? "  ✓" : ""), p.noTransitions,
          () => { p.noTransitions = !p.noTransitions; VN.app.savePrefs(); renderScreen(); })),

      el("div", { class: "hbox" },
        el("div", { class: "vbox" },
          el("div", { class: "pref-label", text: T("Velocidad del texto") }),
          slider(p.textCps == null ? 40 : p.textCps, 120, (v) => { p.textCps = v; VN.app.savePrefs(); })),
        el("div", { class: "vbox" },
          el("div", { class: "pref-label", text: T("Auto-avance") }),
          slider(p.autoTime == null ? 30 : p.autoTime, 100, (v) => { p.autoTime = v; VN.app.savePrefs(); }))),

      el("div", { class: "pref-label", text: T("Audio") }),
      el("div", { class: "hbox" },
        el("span", { class: "pref-text", text: T("Música") }),
        slider(Math.round((p.musicVolume == null ? 0.8 : p.musicVolume) * 100), 100,
          (v) => { p.musicVolume = v / 100; VN.app.savePrefs(); VN.audio.refreshVolume(); }),
        radioButton(T("Silenciar") + (p.musicMute ? "  ✓" : ""), p.musicMute,
          () => { p.musicMute = !p.musicMute; VN.app.savePrefs(); VN.audio.refreshVolume(); renderScreen(); })),
      radioButton(T("Silenciar todo") + (p.muteAll ? "  ✓" : ""), p.muteAll,
        () => { p.muteAll = !p.muteAll; VN.app.savePrefs(); VN.audio.refreshVolume(); renderScreen(); }));
    return gameMenu(T("Preferencias"), content, true);
  }

  // --------------------------------------------------------------- historial
  function historyRow(entry, jumpable) {
    const ch = entry.c ? M.characters[entry.c] : null;
    const name = ch ? T(ch.name) : (entry.n ? T(entry.n) : null);
    const row = el("div", { class: "hist-row" });
    if (name) row.appendChild(el("div", { class: "hist-who", text: name, style: { color: (ch && ch.color) || "#ffffff" } }));
    row.appendChild(el("div", { class: "hist-what", html: textNodesHtml(T(entry.t), true) }));
    if (jumpable) {
      const can = entry.seq > 0 && VN.rt.canRollbackTo(entry.seq);
      row.appendChild(el("button", {
        class: "hist-jump", text: T("Ir a esta línea"), disabled: !can,
        on: {
          click: (ev) => {
            ev.stopPropagation();
            if (VN.rt.rollbackTo(entry.seq)) { UI.screen = null; UI.showGame(); quickEl.hidden = false; renderQuick(); }
          },
        },
      }));
    }
    return row;
  }

  function renderHistory() {
    const inGame = !VN.app.atMainMenu;
    const entries = inGame ? VN.rt.hist : (VN.persist.historyLog || []);
    const content = el("div", { class: "vbox" });
    if (!entries.length) content.appendChild(el("div", { class: "pref-text", text: T("El historial está vacío.") }));
    for (const entry of entries) content.appendChild(historyRow(entry, inGame));
    if (!inGame && entries.length) {
      content.appendChild(el("button", {
        class: "btn small", text: T("Borrar historial"),
        on: {
          click: () => UI.confirm(T("¿Borrar el historial guardado?"), () => {
            VN.persist.historyLog = [];
            VN.db.set("persistent", VN.persist);
            renderScreen();
          }),
        },
      }));
    }
    const menu = gameMenu(T("Historial"), content, true);
    // El historial se abre ya desplazado al final (yinitial 1.0 en Ren'Py).
    requestAnimationFrame(() => {
      const sc = menu.querySelector(".scroll");
      if (sc) sc.scrollTop = sc.scrollHeight;
    });
    return menu;
  }

  // ---------------------------------------------------------------- galería
  function scenesOfArc(arc) {
    return Object.keys(M.scenes).filter((k) => M.scenes[k].arc === arc);
  }
  function unlocked(arc) {
    return scenesOfArc(arc).filter((k) => VN.persist.seenScenes[k]);
  }
  function shortTitle(key) {
    const full = T(M.scenes[key].title);
    return full.includes(" · ") ? full.split(" · ").slice(1).join(" · ") : full;
  }

  function renderGallery() {
    const totalSeen = Object.keys(M.scenes).filter((k) => VN.persist.seenScenes[k]).length;
    const content = el("div", { class: "vbox" },
      el("div", {
        class: "gallery-count",
        text: fill("Escenas desbloqueadas en partida: [_total_seen] / [_total_all]",
          { _total_seen: totalSeen, _total_all: Object.keys(M.scenes).length }),
      }),
      el("div", { class: "hbox" }, ...M.galleryArcs.map(([arc, label]) => {
        const all = scenesOfArc(arc).length;
        const seen = unlocked(arc).length;
        return radioButton(`${T(label)} (${seen}/${all})`, UI.galleryArc === arc,
          () => { UI.galleryArc = arc; renderScreen(); });
      })));

    const grid = el("div", { class: "gallery-grid" });
    for (const key of scenesOfArc(UI.galleryArc)) {
      const seen = !!VN.persist.seenScenes[key];
      const cardChildren = [];
      if (seen) {
        const thumb = VN.stage.resolveThumb(key);
        if (thumb) cardChildren.push(el("img", { class: "thumb", attrs: { src: thumb, alt: "", loading: "lazy" } }));
        else cardChildren.push(el("div", { class: "thumb", text: T("Sin render disponible") }));
        cardChildren.push(el("div", { class: "gtitle", text: shortTitle(key) }));
      } else {
        cardChildren.push(el("div", { class: "thumb", text: "???" }));
        cardChildren.push(el("div", { class: "locked", text: T("Escena bloqueada") }));
      }
      grid.appendChild(el("button", {
        class: "gcard", disabled: !seen,
        on: { click: (ev) => { ev.stopPropagation(); if (seen) openViewer(key, UI.galleryArc); } },
      }, ...cardChildren));
    }
    const wrap = el("div", { class: "vbox", style: { flex: "1", minHeight: "0" } }, content,
      el("div", { class: "scroll" }, grid));
    return gameMenu(T("Galería"), wrap, false);
  }

  function viewerEntries(sceneKey) {
    const scene = M.scenes[sceneKey];
    const entries = [];
    const seenPaths = new Set();
    for (const set of VN.stage.chain()) {
      const path = scene.img[set];
      if (path && !seenPaths.has(path)) {
        seenPaths.add(path);
        entries.push({ src: path, label: M.setLabels[set] || set, fg: false });
      }
    }
    const fgs = (VN.persist.seenFgs[sceneKey] || []);
    for (const char of fgs) {
      const url = VN.stage.resolveFg(char);
      if (!url) continue;
      const set = VN.stage.setOf(url, M.fg[char] && M.fg[char].img) || VN.stage.activeSet();
      const cname = T(M.fg[char].name);
      entries.push({ src: url, label: `${cname} (${M.setLabels[set] || set})`, fg: true });
    }
    return entries;
  }

  function openViewer(sceneKey, arc) {
    UI.viewer = { sceneKey, arc, index: 0, hud: true };
    renderViewer();
  }

  function adjacentScene(delta) {
    const v = UI.viewer;
    const list = unlocked(v.arc);
    if (!list.length) return v.sceneKey;
    const idx = list.indexOf(v.sceneKey);
    if (idx < 0) return list[0];
    return list[(idx + delta + list.length) % list.length];
  }

  function renderViewer() {
    const old = VN.$(".gview", screenLayer);
    if (old) old.remove();
    const v = UI.viewer;
    if (!v) return;
    const entries = viewerEntries(v.sceneKey);
    const count = entries.length;
    if (v.index >= count) v.index = 0;
    const current = entries[v.index];

    const main = el("div", {
      class: "gview-main",
      on: { click: (ev) => { ev.stopPropagation(); v.hud = !v.hud; renderViewer(); } },
    });
    if (current) main.appendChild(el("img", { attrs: { src: current.src, alt: "" } }));
    else main.appendChild(el("div", { class: "pref-text", style: { padding: "40px", textAlign: "center" }, text: T("Esta escena aún no tiene imágenes renderizadas.") }));

    const root = el("div", { class: "gview" }, main);
    if (v.hud) {
      root.prepend(el("div", { class: "gview-hud top" },
        el("div", {},
          el("div", { class: "gview-title", text: T(M.scenes[v.sceneKey].title) }),
          count ? el("div", { class: "gview-sub", text: `${current.label}  (${v.index + 1}/${count})` }) : null),
        el("button", {
          class: "btn small", text: T("Cerrar"),
          on: { click: (ev) => { ev.stopPropagation(); UI.viewer = null; renderScreen(); } },
        })));

      const bottom = el("div", { class: "gview-hud bottom" });
      if (count > 1) {
        bottom.appendChild(el("div", { class: "hbox" }, ...entries.map((e, i) =>
          radioButton(e.label, i === v.index, () => { v.index = i; renderViewer(); }))));
      }
      const nav = el("div", { class: "hbox" });
      if (unlocked(v.arc).length > 1) {
        nav.appendChild(el("button", {
          class: "btn tiny", text: T("Escena anterior"),
          on: { click: (ev) => { ev.stopPropagation(); v.sceneKey = adjacentScene(-1); v.index = 0; renderViewer(); } },
        }));
      }
      if (count > 1) {
        nav.appendChild(el("button", {
          class: "btn tiny", text: T("< Imagen"),
          on: { click: (ev) => { ev.stopPropagation(); v.index = (v.index - 1 + count) % count; renderViewer(); } },
        }));
        nav.appendChild(el("button", {
          class: "btn tiny", text: T("Imagen >"),
          on: { click: (ev) => { ev.stopPropagation(); v.index = (v.index + 1) % count; renderViewer(); } },
        }));
      }
      if (unlocked(v.arc).length > 1) {
        nav.appendChild(el("button", {
          class: "btn tiny", text: T("Escena siguiente"),
          on: { click: (ev) => { ev.stopPropagation(); v.sceneKey = adjacentScene(1); v.index = 0; renderViewer(); } },
        }));
      }
      bottom.appendChild(nav);
      root.appendChild(bottom);
    }
    screenLayer.appendChild(root);
  }

  // ------------------------------------------------------------- sala música
  function renderMusic() {
    const cur = VN.audio.curId;
    const tracks = M.bgmOrder.filter((id) => UI.musicArc === "all" || M.bgm[id].arc === UI.musicArc);
    const nowTitle = cur && M.bgm[cur] ? T(M.bgm[cur].title) : null;
    const content = el("div", { class: "vbox" },
      el("div", { class: "bgm-now" },
        el("div", {},
          el("div", { class: "pref-note", text: T("Reproduciendo") }),
          nowTitle
            ? el("div", { class: "bgm-now-title" }, nowTitle + " ", el("span", { class: "eq" }, el("i"), el("i"), el("i")))
            : el("div", { class: "bgm-now-idle", text: T("Selecciona una pista para escuchar") })),
        el("div", { class: "hbox" },
          el("button", { class: "btn small", text: "‹", on: { click: () => stepTrack(-1, tracks) } }),
          el("button", {
            class: "btn small", text: T("Detener"), disabled: !cur,
            on: { click: () => { VN.audio.stop(0.3); renderScreen(); } },
          }),
          el("button", { class: "btn small", text: "›", on: { click: () => stepTrack(1, tracks) } }))),
      el("div", { class: "hbox" }, ...M.bgmArcs.map(([arc, label]) =>
        radioButton(T(label), UI.musicArc === arc, () => { UI.musicArc = arc; renderScreen(); }))));

    const list = el("div", { class: "vbox" });
    tracks.forEach((id, i) => {
      const entry = M.bgm[id];
      const available = entry.src && entry.src.length;
      const playing = cur === id;
      list.appendChild(el("button", {
        class: "bgm-track" + (playing ? " playing" : ""), disabled: !available,
        on: {
          click: () => { VN.audio.playRoom(id); renderScreen(); },
        },
      },
        el("span", { class: "bgm-num", text: String(i + 1).padStart(2, "0") }),
        el("span", { class: "bgm-title", text: T(entry.title) }),
        playing ? el("span", { class: "bgm-playing", text: T("En curso") }) : null));
    });
    const wrap = el("div", { class: "vbox", style: { flex: "1", minHeight: "0" } }, content,
      el("div", { class: "scroll" }, list));
    return gameMenu(T("Música"), wrap, false);
  }

  function stepTrack(delta, tracks) {
    const playable = tracks.filter((id) => M.bgm[id].src && M.bgm[id].src.length);
    if (!playable.length) return;
    const cur = VN.audio.curId;
    const idx = playable.indexOf(cur);
    const next = idx < 0 ? (delta >= 0 ? 0 : playable.length - 1)
      : (idx + delta + playable.length) % playable.length;
    VN.audio.playRoom(playable[next]);
    renderScreen();
  }

  // -------------------------------------------------------------- acerca/ayuda
  function renderAbout() {
    const content = el("div", { class: "vbox" },
      el("div", { class: "pref-label", text: fill("[config.name!t] — versión [config.version]") + " · " + M.build }),
      el("div", { class: "help-text", text: T("Novela visual isekai oscura con múltiples finales. Compatible con conjuntos de imágenes generados por Nano Banana, MiniMax y Qwen (v1-v3) con respaldo automático.") }),
      el("div", { class: "help-text", text: T("Versión web de la novela visual, generada desde el proyecto Ren'Py con un motor web propio y sin dependencias.") }),
      el("div", { class: "help-text", text: T("Tipografía: Noto Sans JP (SIL Open Font License), subconjunto para web.") }));
    return gameMenu(T("Acerca de"), content, true);
  }

  function renderHelp() {
    const content = el("div", { class: "vbox" },
      el("div", { class: "pref-label", text: T("Controles del teclado") }),
      el("div", { class: "help-text", text: T("Intro o clic — Avanzar el diálogo.\nEspacio — Avanzar.\nCtrl — Omitir (mantener).\nRueda arriba / RePág — Rebobinar.\nEsc / Clic derecho — Menú de juego.\nh — Ocultar la interfaz.") }),
      el("div", { class: "pref-label", text: T("Controles del ratón") }),
      el("div", { class: "help-text", text: T("Clic izquierdo — Avanzar.\nRueda — Rebobinar / avanzar.\nClic derecho — Menú de juego.") }),
      el("div", { class: "pref-label", text: T("Controles táctiles") }),
      el("div", { class: "help-text", text: T("Tocar la pantalla — Avanzar.\nDeslizar abajo — Menú de juego.") }));
    return gameMenu(T("Ayuda"), content, true);
  }

  // ------------------------------------------------------------ confirmación
  UI.confirm = function (message, onYes, onNo) {
    VN.clear(modalLayer);
    modalLayer.hidden = false;
    const close = () => { modalLayer.hidden = true; VN.clear(modalLayer); };
    const frame = el("div", { class: "confirm-frame" },
      el("div", { class: "confirm-text", text: message }),
      el("div", { class: "confirm-buttons" },
        el("button", {
          class: "btn", text: T("Sí"), attrs: { id: "confirm-yes" },
          on: { click: (ev) => { ev.stopPropagation(); close(); if (onYes) onYes(); } },
        }),
        el("button", {
          class: "btn", text: T("No"), attrs: { id: "confirm-no" },
          on: { click: (ev) => { ev.stopPropagation(); close(); if (onNo) onNo(); } },
        })));
    modalLayer.appendChild(frame);
    modalLayer.onclick = (ev) => { if (ev.target === modalLayer) { close(); if (onNo) onNo(); } };
    UI._confirmClose = close;
    UI._confirmNo = onNo;
  };

  UI.closeConfirm = function (accept) {
    if (modalLayer.hidden) return false;
    const close = UI._confirmClose;
    const onNo = UI._confirmNo;
    if (close) close();
    if (!accept && onNo) onNo();
    return true;
  };

  UI.toast = function (message, ms) {
    const node = el("div", { class: "toast", text: message });
    toastLayer.appendChild(node);
    setTimeout(() => node.remove(), ms || 3500);
  };

  UI.refresh = function () {
    // Tras cambiar idioma o conjunto de imágenes.
    if (UI.mode === "lang") { UI.languageSelect(); return; }
    if (UI.screen === "music") VN.audio.restoreScene();
    if (UI.mode === "main" && !UI.screen) { UI.mainMenu(); return; }
    if (UI.screen) { renderScreen(); if (UI.viewer) renderViewer(); }
    if (UI.current && UI.current.type === "say") {
      const st = UI.current.st;
      const html = textNodesHtml(T(st.t));
      if (st.center) {
        centeredText.innerHTML = html.split("<br><br>").join('<span class="card-divider" aria-hidden="true"></span>');
      } else {
        if (UI.current.typer) UI.current.typer.complete();
        whatEl.innerHTML = html;
        const ch = st.c ? M.characters[st.c] : null;
        const name = ch ? T(ch.name) : (st.n ? T(st.n) : null);
        whoEl.textContent = name || "";
        whoEl.hidden = !name;
      }
    }
    if (UI.current && UI.current.type === "menu") {
      const cur = UI.current;
      UI.menu(cur.st, cur.done);
    }
    if (UI.mode === "game") renderQuick();
  };

  UI.init = function () {
    textbox = VN.$("#textbox");
    whoEl = VN.$("#who");
    whatEl = VN.$("#what");
    nextMarker = VN.$("#next-marker");
    choicesEl = VN.$("#choices");
    quickEl = VN.$("#quick");
    screenLayer = VN.$("#screen-layer");
    modalLayer = VN.$("#modal-layer");
    centeredLayer = VN.$("#centered-layer");
    centeredText = VN.$("#centered-text");
    skipEl = VN.$("#skip-indicator");
    toastLayer = VN.$("#toast-layer");
    stageEl = VN.$("#stage");
  };

  VN.ui = UI;
})();
