/* i18n.js — Idiomas, traducción por cadena exacta y etiquetas de texto Ren'Py.

La traducción funciona como en el juego: la cadena española cruda (con sus
etiquetas {i}, {size=…} y escapes) es la clave de la tabla del idioma. Si falta
una entrada se muestra el español.

Las tablas en/ja se cargan bajo demanda con <script src="data/i18n-xx.js">, así
que también funcionan abriendo index.html desde el disco (sin fetch ni CORS).
*/
(function () {
  "use strict";
  const VN = window.VN;
  const M = window.VN_MANIFEST;

  VN.lang = "es";
  VN.tables = { en: null, ja: null };
  VN.loadingLang = {};

  // Textos propios de la versión web (controles y créditos), que no existen en
  // game/tl porque la interfaz de Ren'Py describe otro motor. Se traducen aquí.
  VN.OVERRIDES = {
    en: {
      "Intro o clic — Avanzar el diálogo.\nEspacio — Avanzar.\nCtrl — Omitir (mantener).\nRueda arriba / RePág — Rebobinar.\nEsc / Clic derecho — Menú de juego.\nh — Ocultar la interfaz.":
        "Enter or click — Advance dialogue.\nSpace — Advance.\nCtrl — Skip (hold).\nWheel up / PageUp — Roll back.\nEsc / Right click — Game menu.\nh — Hide the interface.",
      "Clic izquierdo — Avanzar.\nRueda — Rebobinar / avanzar.\nClic derecho — Menú de juego.":
        "Left click — Advance.\nWheel — Roll back / advance.\nRight click — Game menu.",
      "Tocar la pantalla — Avanzar.\nDeslizar abajo — Menú de juego.":
        "Tap the screen — Advance.\nSwipe down — Game menu.",
      "Versión web de la novela visual, generada desde el proyecto Ren'Py con un motor web propio y sin dependencias.":
        "Web version of the visual novel, generated from the Ren'Py project with a purpose-built, dependency-free web engine.",
      "Tipografía: Noto Sans JP (SIL Open Font License), subconjunto para web.":
        "Typeface: Noto Sans JP (SIL Open Font License), subsetted for the web.",
      "¿Guardar la partida en este espacio? Se sobrescribirá la partida anterior.":
        "Save the game in this slot? The previous save will be overwritten.",
      "¿Borrar esta partida guardada?": "Delete this saved game?",
      "No se pudo guardar: el almacenamiento del navegador está lleno o no está disponible.":
        "Could not save: browser storage is full or unavailable.",
    },
    ja: {
      "Intro o clic — Avanzar el diálogo.\nEspacio — Avanzar.\nCtrl — Omitir (mantener).\nRueda arriba / RePág — Rebobinar.\nEsc / Clic derecho — Menú de juego.\nh — Ocultar la interfaz.":
        "Enter／クリック — テキストを進める。\nSpace — 進める。\nCtrl — スキップ（押し続ける）。\nホイール上／PageUp — ロールバック。\nEsc／右クリック — ゲームメニュー。\nh — インターフェースを隠す。",
      "Clic izquierdo — Avanzar.\nRueda — Rebobinar / avanzar.\nClic derecho — Menú de juego.":
        "左クリック — 進める。\nホイール — ロールバック／進める。\n右クリック — ゲームメニュー。",
      "Tocar la pantalla — Avanzar.\nDeslizar abajo — Menú de juego.":
        "画面をタップ — 進める。\n下にスワイプ — ゲームメニュー。",
      "Versión web de la novela visual, generada desde el proyecto Ren'Py con un motor web propio y sin dependencias.":
        "Ren'Py プロジェクトから独自の Web エンジンで生成したビジュアルノベルの Web 版。外部ライブラリは使用していません。",
      "Tipografía: Noto Sans JP (SIL Open Font License), subconjunto para web.":
        "書体：Noto Sans JP（SIL Open Font License）、Web 用サブセット。",
      "¿Guardar la partida en este espacio? Se sobrescribirá la partida anterior.":
        "このスロットにセーブしますか？以前のセーブデータは上書きされます。",
      "¿Borrar esta partida guardada?": "このセーブデータを削除しますか？",
      "No se pudo guardar: el almacenamiento del navegador está lleno o no está disponible.":
        "保存できませんでした：ブラウザのストレージがいっぱいか、利用できません。",
    },
  };

  /** Traducción de una cadena cruda (equivalente a _() de Ren'Py). */
  function T(raw) {
    if (raw == null) return raw;
    if (VN.lang === "es") return raw;
    const over = VN.OVERRIDES[VN.lang];
    if (over && Object.prototype.hasOwnProperty.call(over, raw)) return over[raw];
    const table = VN.tables[VN.lang];
    if (table && Object.prototype.hasOwnProperty.call(table, raw)) return table[raw];
    return raw;
  }
  VN.T = T;
  window.T = T; // las expresiones compiladas del guion llaman a T(…)

  function loadLang(code) {
    if (code === "es" || VN.tables[code]) return Promise.resolve();
    if (VN.loadingLang[code]) return VN.loadingLang[code];
    VN.loadingLang[code] = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "data/i18n-" + code + ".js";
      s.charset = "utf-8";
      s.onload = () => {
        VN.tables[code] = window["VN_I18N_" + code.toUpperCase()] || {};
        resolve();
      };
      s.onerror = () => reject(new Error("no se pudo cargar data/i18n-" + code + ".js"));
      document.head.appendChild(s);
    });
    return VN.loadingLang[code];
  }

  VN.setLang = function (code) {
    return loadLang(code).then(() => {
      VN.lang = code;
      document.documentElement.lang = code;
      document.body.classList.toggle("lang-ja", code === "ja");
      document.documentElement.classList.toggle("lang-ja", code === "ja");
      document.title = T(M.title);
      const rotate = document.querySelector("#rotate-hint .rotate-text");
      if (rotate) {
        const chosen = !(VN.persist && VN.persist.languageChosen === false);
        rotate.textContent = !chosen
          ? "Gira el dispositivo para jugar\nRotate your device to play\n遊ぶには端末を横向きにしてください"
          : { es: "Gira el dispositivo para jugar", en: "Rotate your device to play",
              ja: "遊ぶには端末を横向きにしてください" }[code];
      }
    });
  };

  // ------------------------------------------------------------ texto Ren'Py
  function unescape(raw) {
    let out = "";
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i];
      if (c === "\\" && i + 1 < raw.length) {
        const n = raw[i + 1];
        out += n === "n" ? "\n" : n;
        i++;
      } else out += c;
    }
    return out;
  }

  function escHtml(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  /** `[var]`, `[var!t]`, `[config.name!t]` → valor interpolado. */
  function interpolate(text) {
    return text.replace(/\[\[|\[([A-Za-z_][\w.]*)(![a-z]+)?\]/g, (m, name, flag) => {
      if (m === "[[") return "[";
      let value;
      if (name === "config.name") value = T(M.title);
      else if (name === "config.version") value = M.version;
      else if (VN.rt) value = VN.rt.L(name);
      if (value == null) value = "";
      if (flag === "!t") value = T(String(value));
      return String(value);
    });
  }

  /** Texto crudo Ren'Py → HTML seguro (etiquetas {i},{b},{size=}, {#…}, \n). */
  VN.textToHtml = function (raw, opts) {
    let s = unescape(String(raw == null ? "" : raw));
    const out = [];
    let buf = "";
    const stack = [];
    const flush = () => {
      if (!buf) return;
      out.push(escHtml(opts && opts.noInterpolate ? buf : interpolate(buf)).replace(/\n/g, "<br>"));
      buf = "";
    };
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === "{") {
        const end = s.indexOf("}", i);
        if (end === -1) { buf += c; continue; }
        const tag = s.slice(i + 1, end);
        i = end;
        if (tag === "{") { buf += "{"; continue; }
        if (tag.startsWith("#")) continue;             // {#…}: desambiguador de traducción
        // En el historial Ren'Py filtra las etiquetas (gui.history_allow_tags):
        // sólo se conserva la cursiva, no los tamaños ni la negrita.
        const hist = opts && opts.history;
        if (tag === "i" || (tag === "b" && !hist)) { flush(); out.push("<" + tag + ">"); stack.push(tag); continue; }
        if ((tag === "/i" || tag === "/b") && (tag === "/i" || !hist)) {
          flush(); out.push("</" + tag.slice(1) + ">"); stack.pop(); continue;
        }
        const size = tag.match(/^size=(\d+(?:\.\d+)?)$/);
        if (size && !hist) {
          flush();
          out.push('<span style="font-size:' + size[1] + 'px">');
          stack.push("span");
          continue;
        }
        if (tag === "/size") {
          if (!hist) { flush(); out.push("</span>"); stack.pop(); }
          continue;
        }
        // Otras etiquetas no usadas por el guion: se ignoran sin romper el texto.
        continue;
      }
      if (c === "}") { // "}}" literal
        if (s[i + 1] === "}") { buf += "}"; i++; continue; }
      }
      buf += c;
    }
    flush();
    return out.join("");
  };

  /** Versión en texto plano (historial y títulos), sin etiquetas. */
  VN.textToPlain = function (raw) {
    const tmp = document.createElement("div");
    tmp.innerHTML = VN.textToHtml(raw);
    return tmp.textContent || "";
  };
})();
