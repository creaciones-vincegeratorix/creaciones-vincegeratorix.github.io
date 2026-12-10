/* engine.js — Intérprete del guion compilado (IR) de Ceniza y Corona.

El estado completo de la partida es JSON plano: una pila de tramas
{b: bloque, i: contador, scope: parámetros del label} + el store de variables +
las capas visibles. De ahí salen gratis el guardado/cargado y el rollback
(«Atrás» e «Ir a esta línea» del historial), por copia del estado.

Equivale a Ren'Py en lo que el guion usa: labels con parámetros de ámbito
dinámico, call/return con valor en _return, jump, if/elif/else, while, menús con
condición, escena/sprites con transiciones, $ python (ya traducido a JS) y las
llamadas de BGM/galería al entrar en cada label de escena.
*/
(function () {
  "use strict";
  const VN = window.VN;
  const M = window.VN_MANIFEST;
  const STORY = window.VN_STORY;

  const blocks = [];           // {stmts, type: 'label'|'block'|'while', label?, cond?}
  const exprCache = new Map();
  const stmtCache = new Map();

  let store = {};
  let frames = [];
  let log = [];                // snapshots (rollback), el último = línea actual
  let seq = 0;
  let hist = [];               // historial de la sesión
  let historySeen = new Set(); // deduplicación del log persistente
  let running = false;
  let lastAutoScene = null;

  function compileExpr(js) {
    let fn = exprCache.get(js);
    if (!fn) {
      fn = new Function("L", "S", "RT", "T", "return (" + js + ");");
      exprCache.set(js, fn);
    }
    return fn;
  }
  function compileStmt(js) {
    let fn = stmtCache.get(js);
    if (!fn) {
      fn = new Function("L", "S", "RT", "T", js);
      stmtCache.set(js, fn);
    }
    return fn;
  }

  // ------------------------------------------------------------ registros
  function registerBlock(stmts, type, extra) {
    const id = blocks.length;
    blocks.push(Object.assign({ stmts, type }, extra || {}));
    Object.defineProperty(stmts, "__bid", { value: id, enumerable: false });
    return id;
  }

  function registerBody(stmts) {
    for (const st of stmts) {
      if (st.op === "if") {
        for (const br of st.branches) {
          registerBlock(br.body, "block");
          registerBody(br.body);
        }
      } else if (st.op === "while") {
        registerBlock(st.body, "while", { js: st.js });
        registerBody(st.body);
      } else if (st.op === "menu") {
        if (st.pre && st.pre.length) registerBlock(st.pre, "block");
        for (const ch of st.choices) {
          registerBlock(ch.body, "block");
          registerBody(ch.body);
        }
      }
    }
  }

  // ------------------------------------------------------------- variables
  function L(name) {
    for (let i = frames.length - 1; i >= 0; i--) {
      const scope = frames[i].scope;
      if (scope && Object.prototype.hasOwnProperty.call(scope, name)) return scope[name];
    }
    return store[name];
  }
  function S(name, value) {
    for (let i = frames.length - 1; i >= 0; i--) {
      const scope = frames[i].scope;
      if (scope && Object.prototype.hasOwnProperty.call(scope, name)) {
        scope[name] = value;
        return;
      }
    }
    store[name] = value;
  }

  const API = {
    resetFlags() {
      Object.assign(store, JSON.parse(JSON.stringify(M.defaults || {})));
    },
    historyReset() { historySeen = new Set(); },
  };

  const RT = {
    L, S,
    evalExpr(js) { return compileExpr(js)(L, S, API, VN.T); },
    exec(js) { return compileStmt(js)(L, S, API, VN.T); },
    get store() { return store; },
    get hist() { return hist; },
    get running() { return running; },
    get sceneKey() { return RT._sceneKey || null; },
    set sceneKey(v) { RT._sceneKey = v; },
    _sceneKey: null,
  };

  function topFrame() { return frames[frames.length - 1]; }

  function currentLabel() {
    for (let i = frames.length - 1; i >= 0; i--) {
      const blk = blocks[frames[i].b];
      if (blk.type === "label") return blk.label;
    }
    return null;
  }

  // -------------------------------------------------------------- persistent
  function savePersistent() { VN.db.set("persistent", VN.persist); }

  function recordFg(char) {
    if (!VN.app.atMainMenu && VN.persist.showFg && RT.sceneKey) {
      const list = VN.persist.seenFgs[RT.sceneKey] || (VN.persist.seenFgs[RT.sceneKey] = []);
      if (!list.includes(char)) { list.push(char); savePersistent(); }
    }
  }
  RT.recordFg = recordFg;

  function markSeen(id) {
    if (!id) return;
    if (!VN.persist.seenIds[id]) {
      VN.persist.seenIds[id] = 1;
      savePersistent();
    }
  }

  function recordHistory(st, snapSeq) {
    const entry = { seq: snapSeq, c: st.c || null, n: st.n || null, t: st.t, center: st.center ? 1 : 0 };
    hist.push(entry);
    const key = (st.id || "") + "|" + st.t;
    if (!historySeen.has(key)) {
      historySeen.add(key);
      VN.persist.historyLog.push({ c: entry.c, n: entry.n, t: entry.t, center: entry.center });
      const max = M.historyMax || 1000;
      if (VN.persist.historyLog.length > max) {
        VN.persist.historyLog.splice(0, VN.persist.historyLog.length - max);
      }
      savePersistent();
    }
  }

  // --------------------------------------------------------------- snapshots
  function snapshot() {
    const snap = {
      seq: ++seq,
      frames: frames.map((f) => ({ b: f.b, i: f.i, scope: Object.assign({}, f.scope) })),
      store: Object.assign({}, store),
      layers: VN.stage.serialize(),
      label: currentLabel(),
    };
    log.push(snap);
    if (log.length > 250) log.shift();
    maybeAutosave(snap);
    return snap;
  }

  function maybeAutosave(snap) {
    const scene = store.vn_current_scene;
    if (scene && M.scenes[scene] && scene !== lastAutoScene) {
      lastAutoScene = scene;
      VN.app.autosave(snap);
    }
  }

  function restore(snap) {
    frames = snap.frames.map((f) => ({ b: f.b, i: f.i, scope: Object.assign({}, f.scope) }));
    store = Object.assign({}, snap.store);
    RT._sceneKey = snap.store.vn_current_scene || RT._sceneKey;
    VN.stage.restore(snap.layers);
  }

  function rollback() {
    if (log.length < 2) return false;
    const target = log[log.length - 2];
    log.pop();
    hist = hist.filter((h) => h.seq < target.seq);
    restore(target);
    VN.ui.closeTransient();
    resume();
    return true;
  }

  function rollbackTo(snapSeq) {
    const idx = log.findIndex((s) => s.seq === snapSeq);
    if (idx < 0) return false;
    const target = log[idx];
    log.length = idx;
    hist = hist.filter((h) => h.seq < snapSeq);
    restore(target);
    VN.ui.closeTransient();
    resume();
    return true;
  }
  RT.canRollbackTo = (snapSeq) => log.some((s) => s.seq === snapSeq);

  // -------------------------------------------------------------- guardado
  function saveData(snap) {
    const source = snap || log[log.length - 1];
    if (!source) return null;
    return {
      frames: source.frames,
      store: source.store,
      layers: source.layers,
      label: source.label,
      hist: hist.slice(-80).map((h) => ({ c: h.c, n: h.n, t: h.t, center: h.center })),
      saveName: store.save_name || "",
      time: Date.now(),
      thumb: VN.stage.capture(364, 170),
    };
  }

  function loadData(data) {
    if (!data) return false;
    frames = data.frames.map((f) => ({ b: f.b, i: f.i, scope: Object.assign({}, f.scope) }));
    store = Object.assign({}, data.store);
    hist = (data.hist || []).map((h) => Object.assign({ seq: 0 }, h));
    log = [];
    lastAutoScene = store.vn_current_scene || null;
    RT._sceneKey = store.vn_current_scene || null;
    VN.stage.restore(data.layers);
    running = true;
    resume();
    return true;
  }

  // --------------------------------------------------------------- ejecución
  function onEnterLabel(name) {
    if (M.sceneBgm[name]) VN.audio.playScene(name);
    if (M.scenes[name]) {
      RT._sceneKey = name;
      if (!VN.persist.seenScenes[name]) {
        VN.persist.seenScenes[name] = 1;
        savePersistent();
      }
    }
  }

  function callLabel(name, argExprs) {
    const lab = STORY.labels[name];
    if (!lab) throw new Error("label inexistente: " + name);
    const scope = {};
    (lab.params || []).forEach((p, idx) => {
      scope[p] = idx < argExprs.length ? RT.evalExpr(argExprs[idx]) : RT.evalExpr(lab.defaults[idx]);
    });
    const bid = STORY.bodyIds[name];
    frames.push({ b: bid, i: 0, scope });
    onEnterLabel(name);
  }

  function doReturn(value) {
    while (frames.length && blocks[topFrame().b].type !== "label") frames.pop();
    if (frames.length) frames.pop();
    store._return = value;
  }

  function resume() {
    if (!running) return;
    let guard = 0;
    while (running) {
      if (++guard > 200000) throw new Error("demasiados pasos sin interacción");
      if (!frames.length) { running = false; VN.app.toMainMenu(); return; }
      const f = topFrame();
      const blk = blocks[f.b];
      if (f.i >= blk.stmts.length) {
        if (blk.type === "while") {
          if (RT.evalExpr(blk.js)) { f.i = 0; continue; }
          frames.pop();
          continue;
        }
        if (blk.type === "label") { frames.pop(); store._return = null; continue; }
        frames.pop();
        continue;
      }
      const st = blk.stmts[f.i];
      switch (st.op) {
        case "py": f.i++; RT.exec(st.js); continue;
        case "scene": f.i++; VN.stage.setScene(st.bg, st.with, () => resume()); return;
        case "show": f.i++; VN.stage.show(st.tag, st.fg, st.at, st.with, () => resume()); return;
        case "hide": f.i++; VN.stage.hide(st.tag, st.with, () => resume()); return;
        case "if": {
          f.i++;
          for (const br of st.branches) {
            if (!br.js || RT.evalExpr(br.js)) {
              frames.push({ b: br.body.__bid, i: 0, scope: {} });
              break;
            }
          }
          continue;
        }
        case "while": {
          f.i++;
          if (RT.evalExpr(st.js)) frames.push({ b: st.body.__bid, i: 0, scope: {} });
          continue;
        }
        case "call": f.i++; callLabel(st.label, st.args || []); continue;
        case "jump": {
          while (frames.length && blocks[topFrame().b].type !== "label") frames.pop();
          if (frames.length) frames.pop();
          callLabel(st.label, []);
          continue;
        }
        case "return": {
          f.i++;
          doReturn(st.js ? RT.evalExpr(st.js) : null);
          continue;
        }
        case "pause": {
          f.i++;
          snapshot();
          VN.ui.pause(st.sec, () => resume());
          return;
        }
        case "video": {
          f.i++;
          snapshot();
          const vid = RT.evalExpr(st.js);
          VN.ui.video(vid, () => resume());
          return;
        }
        case "say": {
          const snap = snapshot();
          recordHistory(st, snap.seq);
          // Se marca como vista después de mostrarla: la interfaz necesita saber
          // si era nueva para la preferencia «Texto no visto» al omitir.
          VN.ui.say(st, () => { topFrame().i++; resume(); });
          markSeen(st.id);
          return;
        }
        case "menu": {
          if (!f._pre) {
            f._pre = true;
            if (st.pre && st.pre.length) {
              // El título/diálogo previo es una línea normal (con su propio
              // punto de rollback); al terminar vuelve aquí y salen las opciones.
              frames.push({ b: st.pre.__bid, i: 0, scope: {} });
              continue;
            }
          }
          snapshot();
          VN.ui.menu(st, (choice) => {
            topFrame().i++;
            frames.push({ b: choice.body.__bid, i: 0, scope: {} });
            resume();
          });
          return;
        }
        case "fin": {
          snapshot();
          VN.ui.fin();
          return;
        }
        default:
          throw new Error("op desconocida: " + st.op);
      }
    }
  }

  RT.rollback = rollback;
  RT.rollbackTo = rollbackTo;
  RT.saveData = saveData;
  RT.loadData = loadData;
  RT.resume = resume;
  RT.snapshotNow = snapshot;
  RT.currentLabel = currentLabel;

  RT.newGame = function () {
    store = {};
    API.resetFlags();
    store._return = null;
    store.save_name = "";
    frames = [];
    log = [];
    hist = [];
    historySeen = new Set();
    lastAutoScene = null;
    RT._sceneKey = null;
    running = true;
    callLabel(M.start || "start", []);
    resume();
  };

  RT.stop = function () {
    running = false;
    frames = [];
    log = [];
    hist = [];
  };

  RT.init = function () {
    for (const name of STORY.order) {
      const lab = STORY.labels[name];
      registerBlock(lab.body, "label", { label: name });
      registerBody(lab.body);
    }
    STORY.bodyIds = {};
    for (const name of STORY.order) STORY.bodyIds[name] = STORY.labels[name].body.__bid;
  };

  VN.rt = RT;
})();
