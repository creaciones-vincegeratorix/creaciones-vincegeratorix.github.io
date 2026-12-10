/* util.js — Helpers de DOM, almacenamiento local y formato. Sin dependencias. */
(function () {
  "use strict";
  const VN = (window.VN = window.VN || {});

  VN.$ = (sel, root) => (root || document).querySelector(sel);

  /** Crea un elemento: el("div", {class:"x", text:"…", on:{click:fn}}, hijos…) */
  VN.el = function (tag, props, ...children) {
    const node = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v == null) continue;
        if (k === "class") node.className = v;
        else if (k === "text") node.textContent = v;
        else if (k === "html") node.innerHTML = v;
        else if (k === "style" && typeof v === "object") Object.assign(node.style, v);
        else if (k === "on") for (const [ev, fn] of Object.entries(v)) node.addEventListener(ev, fn);
        else if (k === "attrs") for (const [a, val] of Object.entries(v)) node.setAttribute(a, val);
        else node[k] = v;
      }
    }
    for (const child of children.flat()) {
      if (child == null) continue;
      node.append(child.nodeType ? child : document.createTextNode(String(child)));
    }
    return node;
  };

  VN.clear = (node) => { while (node.firstChild) node.removeChild(node.firstChild); return node; };
  VN.clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---------------------------------------------------------------- storage
  // localStorage si está disponible; si no (modo privado, file:// restringido),
  // se sigue jugando con un almacén en memoria y un aviso.
  const memory = new Map();
  let persistentStore = null;
  let storageWarned = false;
  try {
    const probe = "__vn_probe__";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    persistentStore = window.localStorage;
  } catch (e) {
    persistentStore = null;
  }

  const PREFIX = "vnweb:" + ((window.VN_MANIFEST && VN_MANIFEST.id) || "vn") + ":";

  VN.db = {
    available: !!persistentStore,
    get(key, fallback) {
      try {
        if (persistentStore) {
          const raw = persistentStore.getItem(PREFIX + key);
          return raw === null ? fallback : JSON.parse(raw);
        }
      } catch (e) { /* cae a memoria */ }
      return memory.has(key) ? memory.get(key) : fallback;
    },
    set(key, value) {
      memory.set(key, value);
      if (!persistentStore) return true;
      try {
        persistentStore.setItem(PREFIX + key, JSON.stringify(value));
        return true;
      } catch (e) {
        if (!storageWarned) {
          storageWarned = true;
          console.warn("No se pudo guardar en localStorage:", e);
        }
        return false;
      }
    },
    del(key) {
      memory.delete(key);
      if (persistentStore) {
        try { persistentStore.removeItem(PREFIX + key); } catch (e) { /* noop */ }
      }
    },
    keys(prefix) {
      const out = [];
      if (persistentStore) {
        for (let i = 0; i < persistentStore.length; i++) {
          const k = persistentStore.key(i);
          if (k && k.startsWith(PREFIX + prefix)) out.push(k.slice(PREFIX.length));
        }
      }
      for (const k of memory.keys()) if (k.startsWith(prefix)) out.push(k);
      return out;
    },
  };

  const LOCALES = { es: "es-ES", en: "en-GB", ja: "ja-JP" };
  VN.formatTime = function (timestamp) {
    const locale = LOCALES[VN.lang] || LOCALES.es;
    try {
      return new Date(timestamp).toLocaleString(locale, {
        weekday: "long", day: "2-digit", month: "long", year: "numeric",
        hour: "2-digit", minute: "2-digit",
      });
    } catch (e) {
      return new Date(timestamp).toLocaleString();
    }
  };

  VN.isTouch = () => window.matchMedia("(pointer: coarse)").matches;
})();
