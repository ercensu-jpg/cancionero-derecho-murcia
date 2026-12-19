/* Importar una canción desde un archivo (solo administrador): PDF, Word (.docx), texto o imagen.
 *
 * Devuelve el texto en el formato del editor (columna 0: "|" acordes, " " letra, "!" indicación; línea vacía = estrofa)
 * para revisarlo antes de guardar. No corrige nada: lo dudoso se avisa.
 *   - PDF con texto: posiciones reales de cada letra y cada acorde (lo más fiable).
 *   - Word / texto: columnas tal cual (exactas si se escribió con letra de ancho fijo, tipo Courier).
 *   - Imagen o PDF escaneado: reconocimiento de texto (OCR) en el propio dispositivo; los acordes salen aproximados.
 */
(function () {
  "use strict";
  var base = function (p) { return new URL(p, document.baseURI).href; };
  var MONO = /courier|consolas|mono|menlo|monaco|lucida console|andale|fixed|typewriter/i;

  /* ---------------------------------------------------------------- clasificación de líneas */
  function toks(s) { var out = [], re = /\S+/g, m; while ((m = re.exec(s))) out.push({ i: m.index, t: m[0] }); return out; }
  /* 2.0.3 · Notación inglesa (G, Am, D7, F#m, Bb, A5dis, D/A, G/C/D): se reconoce en las líneas de acordes y se pasa a la
     española (Sol, Lam, Re7, Fa#m, Sib, La5dis, Re/La, Sol/Do/Re). Solo cambia el nombre de la nota; el resto del acorde se copia tal cual. */
  var EN = { A: "La", B: "Si", C: "Do", D: "Re", E: "Mi", F: "Fa", G: "Sol" };
  var EN_SEG = /^([A-G])(#|b)?([a-z0-9#+\-º°]*)$/;
  function isEnChord(t) { var p = t.split("/"); return p.length <= 4 && p.every(function (x) { return EN_SEG.test(x); }); }
  function toES(t) { if (Render.isChord(t) || !isEnChord(t)) return t; return t.split("/").map(function (x) { var m = EN_SEG.exec(x); return EN[m[1]] + (m[2] || "") + m[3]; }).join("/"); }
  var sawEN = false;
  function anyChord(t) { return Render.isChord(t) || isEnChord(t); }
  function isChordTok(t) { return anyChord(t) || /^\(?\d+\)?$/.test(t) || /^[-–|/x×]+$/i.test(t) || /^\(?bis\)?$/i.test(t); }
  /* "acordes", "etiqueta" (Intro: Lam Mi7…) o "letra" */
  function kind(s) {
    var t = toks(s); if (!t.length) return "vacía";
    var real = t.filter(function (x) { return anyChord(x.t); }).length;
    if (real && t.every(function (x) { return isChordTok(x.t); })) { if (t.some(function (x) { return !Render.isChord(x.t) && isEnChord(x.t); })) sawEN = true; return "acordes"; }
    if (t.length > 1 && /[:.]$/.test(t[0].t) && !anyChord(t[0].t) && t.slice(1).every(function (x) { return isChordTok(x.t); }) && t.slice(1).some(function (x) { return anyChord(x.t); })) return "etiqueta";
    return "letra";
  }
  /* Texto en columnas (Word, .txt) -> formato del editor */
  function fromColumns(lines, warns) {
    var out = [];
    lines.forEach(function (l) {
      l = l.replace(/\s+$/, "");
      var k = kind(l);
      if (k === "vacía") { if (out.length && out[out.length - 1] !== "") out.push(""); }
      else if (k === "acordes") { var cl0 = ""; toks(l).forEach(function (t) { var c = Math.max(t.i, cl0.length ? cl0.length + 1 : 0); cl0 += " ".repeat(c - cl0.length) + toES(t.t); }); out.push("|" + cl0); }
      else if (k === "etiqueta") out.push("!" + l.trim().replace(/\S+/g, toES));
      else out.push(" " + l);
    });
    while (out.length && out[out.length - 1] === "") out.pop();
    while (out.length && out[0] === "") out.shift();
    if (!out.some(function (l) { return l[0] === "|"; })) warns.push("No se ha encontrado ninguna línea de acordes.");
    return out.join("\n");
  }

  /* ---------------------------------------------------------------- líneas con posiciones (PDF, OCR) */
  var ctx = null;
  function measure(str, size) {
    if (!ctx) ctx = document.createElement("canvas").getContext("2d");
    ctx.font = Math.max(4, size) + "px Arial, Helvetica, sans-serif";
    var xs = [], acc = 0;
    for (var i = 0; i < str.length; i++) { xs.push(acc); acc += ctx.measureText(str[i]).width; }
    return { xs: xs, w: acc };
  }
  /* items: {s, x, y, w, h} (y = arriba de la línea, h = alto de letra) -> líneas {str, xs[], xe, y, h} */
  function buildLines(items) {
    items = items.filter(function (it) { return it.s; }).sort(function (a, b) { return a.y - b.y || a.x - b.x; });
    var rows = [];
    items.forEach(function (it) {
      var r = rows[rows.length - 1];
      if (r && Math.abs(it.y - r.y) < Math.max(r.h, it.h) * 0.45) r.items.push(it); else rows.push({ y: it.y, h: it.h, items: [it] });
    });
    return rows.map(function (r) {
      r.items.sort(function (a, b) { return a.x - b.x; });
      var str = "", xs = [], end = null, sizes = [];
      r.items.forEach(function (it) {
        var m = it.mono ? { xs: it.s.split("").map(function (c, i) { return i * it.w / it.s.length; }), w: it.w } : measure(it.s, it.h), k = m.w ? it.w / m.w : 1;
        if (end !== null && it.x - end > it.h * 0.18 && str[str.length - 1] !== " " && it.s[0] !== " ") {
          // hueco entre trozos sin espacio escrito: tantos espacios como quepan (mín. 1)
          var sp = 1;   // la posición de los acordes sale de la x de cada letra, no del número de espacios
          for (var j = 0; j < sp; j++) { xs.push(end + (it.x - end) * j / sp); str += " "; }
        }
        for (var i = 0; i < it.s.length; i++) { xs.push(it.x + m.xs[i] * k); str += it.s[i]; }
        end = it.x + it.w; sizes.push(it.h);
      });
      return { str: str, xs: xs, xe: end, y: r.y, h: Math.max.apply(null, sizes) };
    }).filter(function (l) { return l.str.trim(); }).map(function (l) {   // sin espacios al principio ni al final
      var a0 = l.str.length - l.str.replace(/^\s+/, "").length, b0 = l.str.replace(/\s+$/, "").length;
      return { str: l.str.slice(a0, b0), xs: l.xs.slice(a0, b0), xe: b0 < l.str.length ? l.xs[b0] : l.xe, y: l.y, h: l.h };
    });
  }
  function charW(lines) {
    var ws = [];
    lines.forEach(function (l) { if (l.str.length > 3) ws.push((l.xe - l.xs[0]) / l.str.length); });
    ws.sort(function (a, b) { return a - b; });
    return ws.length ? ws[Math.floor(ws.length / 2)] : 6;
  }
  /* Líneas con posiciones -> formato del editor. Cada acorde va sobre el carácter de la letra más cercano a su x. */
  function fromPositions(lines, warns) {
    if (!lines.length) return "";
    var cw = charW(lines), gaps = [], out = [];
    for (var g = 1; g < lines.length; g++) gaps.push(lines[g].y - lines[g - 1].y);
    var sorted = gaps.slice().sort(function (a, b) { return a - b; }), step = sorted.length ? sorted[Math.floor(sorted.length * 0.3)] : 12;
    var minX = Math.min.apply(null, lines.map(function (l) { return l.xs[0]; }));
    var col = function (l, x) { return Math.round((x - minX) / cw); };
    var placeOn = function (ch, ly) {   // acordes sobre la letra: columnas relativas al texto de la línea de letra
      var tk = toks(ch.str), cols = tk.map(function (t) {
        var x = ch.xs[t.i], best = 0;
        if (x < ly.xs[0] - cw * 0.6) return -Math.round((ly.xs[0] - x) / cw);
        if (x > ly.xe + cw * 0.4) return ly.str.length + Math.round((x - ly.xe) / cw);
        // el carácter sobre el que empieza el acorde (si cae entre dos, el de la izquierda, como en el cancionero)
        for (var i = 0; i < ly.xs.length; i++) if (ly.xs[i] <= x + cw * 0.3) best = i;
        return best;
      });
      var lead = Math.max(0, -Math.min.apply(null, cols.concat([0]))), cl = "";
      tk.forEach(function (t, n) { var c = Math.max(cols[n] + lead, cl.length ? cl.length + 1 : 0); cl += " ".repeat(c - cl.length) + toES(t.t); });
      return ["|" + cl, " " + " ".repeat(lead) + ly.str];
    };
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i], k = kind(l.str), prev = lines[i - 1];
      if (prev && l.y - prev.y > step * 1.6 && out.length && out[out.length - 1] !== "") out.push("");
      if (k === "acordes") {
        var nx = lines[i + 1];
        if (nx && kind(nx.str) === "letra" && nx.y - l.y < step * 1.35) { out.push.apply(out, placeOn(l, nx)); i++; continue; }
        var tk = toks(l.str), cl = "";
        tk.forEach(function (t) { var c = Math.max(col(l, l.xs[t.i]), cl.length ? cl.length + 1 : 0); cl += " ".repeat(c - cl.length) + toES(t.t); });
        out.push("|" + cl); continue;
      }
      if (k === "etiqueta") { out.push("!" + l.str.trim().replace(/\S+/g, toES)); continue; }
      out.push(" " + l.str.trim());
    }
    while (out.length && out[out.length - 1] === "") out.pop();
    if (!out.some(function (s) { return s[0] === "|"; })) warns.push("No se ha encontrado ninguna línea de acordes.");
    return out.join("\n");
  }
  /* El título suele ser la primera línea, en letra más grande. */
  function takeTitle(lines) {
    if (lines.length < 3) return "";
    var hs = lines.map(function (l) { return l.h; }).sort(function (a, b) { return a - b; }), med = hs[Math.floor(hs.length / 2)];
    if (lines[0].h > med * 1.25 && kind(lines[0].str) === "letra") return lines.shift().str.trim();
    return "";
  }

  /* ---------------------------------------------------------------- PDF */
  var pdfLib = null;
  function pdfjs() {
    if (!pdfLib) { pdfLib = import(base("vendor/pdfjs/pdf.min.mjs")).then(function (lib) { lib.GlobalWorkerOptions.workerSrc = base("vendor/pdfjs/pdf.worker.min.mjs"); return lib; }); pdfLib.catch(function () { pdfLib = null; }); }
    return pdfLib;
  }
  function fromPDF(buf, progress, warns) {
    return pdfjs().then(function (lib) {
      return lib.getDocument({ data: new Uint8Array(buf), cMapUrl: base("vendor/pdfjs/cmaps/"), cMapPacked: true, standardFontDataUrl: base("vendor/pdfjs/standard_fonts/"), isEvalSupported: false }).promise;
    }).then(function (doc) {
      if (doc.numPages > 6) warns.push("El PDF tiene " + doc.numPages + " páginas: se leen solo las 6 primeras.");
      var texts = [], title = "", scanned = 0, n = Math.min(doc.numPages, 6), p = 1;
      var next = function () {
        if (p > n) return;
        progress("Leyendo página " + p + " de " + n + "…");
        return doc.getPage(p).then(function (pg) {
          return pg.getTextContent().then(function (tc) {
            var vp = pg.getViewport({ scale: 1 }), items = tc.items.filter(function (it) { return it.str; }).map(function (it) {
              var h = Math.hypot(it.transform[2], it.transform[3]) || Math.hypot(it.transform[0], it.transform[1]) || 10;
              var st = tc.styles[it.fontName] || {};
              return { s: it.str, x: it.transform[4], y: vp.height - it.transform[5] - h, w: it.width, h: h, mono: st.fontFamily === "monospace" || MONO.test(it.fontName + " " + (st.fontFamily || "")) };
            });
            if (items.length < 3) { scanned++; return ocrPage(pg, progress).then(function (t) { if (t.title && !title) title = t.title; texts.push(t.text); }); }
            var lines = buildLines(items);
            if (p === 1) title = takeTitle(lines);
            texts.push(fromPositions(lines, warns));
          });
        }).then(function () { p++; return next(); });
      };
      return Promise.resolve(next()).then(function () {
        if (scanned) warns.push("PDF escaneado (sin texto): se ha leído como imagen; revisa letra y acordes con cuidado.");
        return { text: texts.filter(Boolean).join("\n\n"), title: title, method: scanned ? "ocr" : "pdf" };
      });
    });
  }
  function ocrPage(pg, progress) {
    var vp = pg.getViewport({ scale: 2.5 }), cv = document.createElement("canvas");
    cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
    var g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
    return pg.render({ canvasContext: g, viewport: vp }).promise.then(function () { return ocr(cv, progress, []); });
  }

  /* ---------------------------------------------------------------- Word (.docx) */
  function inflate(u8) {
    if (typeof DecompressionStream === "undefined") return Promise.reject(new Error("Este navegador no puede abrir archivos Word. Guárdalo como PDF."));
    var ds = new DecompressionStream("deflate-raw"), w = ds.writable.getWriter();
    w.write(u8); w.close();
    return new Response(ds.readable).arrayBuffer();
  }
  function unzip(buf, name) {
    var u8 = new Uint8Array(buf), dv = new DataView(buf), e = u8.length - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) return Promise.reject(new Error("El archivo no es un Word (.docx) válido."));
    var count = dv.getUint16(e + 10, true), off = dv.getUint32(e + 16, true), td = new TextDecoder();
    for (var n = 0; n < count; n++) {
      var method = dv.getUint16(off + 10, true), csize = dv.getUint32(off + 20, true), nlen = dv.getUint16(off + 28, true),
        xlen = dv.getUint16(off + 30, true), clen = dv.getUint16(off + 32, true), loc = dv.getUint32(off + 42, true);
      var fname = td.decode(u8.subarray(off + 46, off + 46 + nlen));
      if (fname === name) {
        var start = loc + 30 + dv.getUint16(loc + 26, true) + dv.getUint16(loc + 28, true), data = u8.subarray(start, start + csize);
        return method === 0 ? Promise.resolve(data.slice().buffer) : inflate(data);
      }
      off += 46 + nlen + xlen + clen;
    }
    return Promise.reject(new Error("El archivo no es un Word (.docx) válido."));
  }
  function fromDOCX(buf, warns) {
    return Promise.all([unzip(buf, "word/document.xml"), unzip(buf, "word/styles.xml").catch(function () { return null; })]).then(function (r) {
      var td = new TextDecoder(), W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
      var doc = new DOMParser().parseFromString(td.decode(r[0]), "application/xml"), fonts = {};
      if (r[1]) { var st = new DOMParser().parseFromString(td.decode(r[1]), "application/xml"), df = st.getElementsByTagNameNS(W, "rFonts")[0]; if (df) fonts[df.getAttributeNS(W, "ascii") || ""] = 1; }
      var lines = [], title = "";
      Array.prototype.forEach.call(doc.getElementsByTagNameNS(W, "p"), function (p, pi) {
        var cur = "";
        var walk = function (el) {
          Array.prototype.forEach.call(el.childNodes, function (c) {
            if (c.nodeType !== 1) return;
            if (c.localName === "t") cur += c.textContent;
            else if (c.localName === "tab") cur += " ".repeat(8 - (cur.length % 8));
            else if (c.localName === "br" || c.localName === "cr") { lines.push(cur); cur = ""; }
            else if (c.localName === "rFonts") fonts[c.getAttributeNS(W, "ascii") || c.getAttributeNS(W, "hAnsi") || ""] = 1;
            else if (c.localName !== "pPr" || c.getElementsByTagNameNS(W, "rFonts").length) walk(c);
          });
        };
        walk(p);
        var style = p.getElementsByTagNameNS(W, "pStyle")[0];
        if (!title && pi < 3 && style && /title|t[ií]tulo|heading|ttulo/i.test(style.getAttributeNS(W, "val")) && cur.trim()) { title = cur.trim(); return; }
        lines.push(cur);
      });
      var names = Object.keys(fonts).filter(Boolean);
      if (!names.some(function (f) { return MONO.test(f); })) warns.push("El Word no usa letra de ancho fijo" + (names.length ? " (" + names.slice(0, 3).join(", ") + ")" : "") + ": la posición de los acordes es aproximada. Revísala en la vista previa.");
      if (/\t/.test(td.decode(r[0])) || doc.getElementsByTagNameNS(W, "tab").length) warns.push("Hay tabulaciones: se han convertido en espacios; revisa la posición de los acordes.");
      return { text: fromColumns(lines, warns), title: title, method: "docx" };
    });
  }

  /* ---------------------------------------------------------------- imagen (OCR) */
  var tess = null;
  function tesseract() {
    if (tess) return tess;
    tess = new Promise(function (res, rej) {
      if (window.Tesseract) return res(window.Tesseract);
      var s = document.createElement("script"); s.src = base("vendor/tesseract/tesseract.min.js");
      s.onload = function () { res(window.Tesseract); }; s.onerror = function () { tess = null; rej(new Error("No se pudo cargar el lector de imágenes (¿sin conexión?).")); };
      document.head.appendChild(s);
    });
    return tess;
  }
  function ocr(img, progress, warns) {
    progress("Preparando el lector de imágenes (la primera vez tarda un poco)…");
    return tesseract().then(function (T) {
      return T.createWorker("spa", 1, {
        workerPath: base("vendor/tesseract/worker.min.js"), corePath: base("vendor/tesseract/"), langPath: base("vendor/tesseract/lang/"),
        workerBlobURL: false, gzip: true,
        logger: function (m) { if (m.status === "recognizing text") progress("Leyendo la imagen… " + Math.round(m.progress * 100) + " %"); }
      });
    }).then(function (w) {
      return w.setParameters({ preserve_interword_spaces: "1", tessedit_pageseg_mode: "6" }).then(function () { return w.recognize(img); })
        .then(function (r) { return w.terminate().then(function () { return r; }); }, function (e) { w.terminate(); throw e; });
    }).then(function (r) {
      var items = [];
      (r.data.words || []).forEach(function (wd) {
        if (!wd.text || wd.confidence < 25) return;
        var b = wd.bbox; items.push({ s: wd.text, x: b.x0, y: b.y0, w: b.x1 - b.x0, h: Math.max(8, (wd.line && wd.line.bbox ? wd.line.bbox.y1 - wd.line.bbox.y0 : b.y1 - b.y0)) });
      });
      var lines = buildLines(items), title = takeTitle(lines);
      warns.push("Leído desde imagen: revisa toda la letra y, sobre todo, la posición de cada acorde.");
      return { text: fromPositions(lines, warns), title: title, method: "ocr" };
    });
  }
  function loadImage(file) {
    return new Promise(function (res, rej) {
      var u = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        var s = Math.min(1, 3000 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement("canvas");
        c.width = Math.round(im.naturalWidth * s); c.height = Math.round(im.naturalHeight * s);
        var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(u); res(c);
      };
      im.onerror = function () { URL.revokeObjectURL(u); rej(new Error("No se pudo abrir la imagen en este dispositivo. Guárdala como JPG o PNG.")); };
      im.src = u;
    });
  }

  /* ---------------------------------------------------------------- entrada */
  function fromFile(file, progress) {
    progress = progress || function () {};
    var warns = [], name = file.name || "", ext = (name.split(".").pop() || "").toLowerCase();
    var done = function (r) {
      r.warns = warns;
      // cabecera del cancionero y título en mayúsculas al principio
      var L = r.text.split("\n"), plain = function (l) { return l.slice(1).trim(); };
      while (L.length && (!plain(L[0]) || /^tuna de derecho de murcia$/i.test(plain(L[0]).replace(/\s+/g, " ")))) L.shift();
      if (L.length > 2 && L[0][0] === " " && plain(L[0]).length < 60 && !/[a-zñáéíóú]/.test(plain(L[0])) && /[A-ZÑ]{3}/.test(plain(L[0])) && !plain(L[1])) {
        var tt = plain(L.shift()).replace(/\s+/g, " ").toLowerCase(); if (!r.title) r.title = tt.charAt(0).toUpperCase() + tt.slice(1);
        while (L.length && !plain(L[0])) L.shift();
      }
      r.text = L.join("\n");
      if (!r.title) r.title = name.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").trim();
      if (sawEN) warns.push("Acordes en notación inglesa (G, Am, D…): se han pasado a la española (Sol, Lam, Re…). Revisa los acordes poco habituales.");
      var unknown = [];
      r.text.split("\n").forEach(function (l) { if (l[0] === "|") toks(l.slice(1)).forEach(function (t) { if (!isChordTok(t.t) && unknown.indexOf(t.t) < 0) unknown.push(t.t); }); });
      if (unknown.length) warns.push("No parecen acordes: " + unknown.slice(0, 8).join(", "));
      return r;
    };
    if (ext === "pdf" || file.type === "application/pdf") return file.arrayBuffer().then(function (b) { return fromPDF(b, progress, warns); }).then(done);
    if (ext === "docx") return file.arrayBuffer().then(function (b) { return fromDOCX(b, warns); }).then(done);
    if (ext === "doc") return Promise.reject(new Error("Los Word antiguos (.doc) no se pueden leer: guárdalo como .docx o PDF."));
    if (ext === "txt" || /^text\//.test(file.type)) return file.text().then(function (t) {
      warns.push("Texto plano: los acordes se colocan por columnas, tal como están escritos.");
      return { text: fromColumns(t.replace(/\r/g, "").replace(/\t/g, "        ").split("\n"), warns), title: "", method: "txt" };
    }).then(done);
    if (/^image\//.test(file.type) || /^(jpe?g|png|webp|heic|heif|gif|bmp)$/.test(ext)) return loadImage(file).then(function (c) { return ocr(c, progress, warns); }).then(done);
    return Promise.reject(new Error("Formato no admitido. Usa PDF, Word (.docx), texto o una foto."));
  }

  window.SongImport = { fromFile: function (f, p) { sawEN = false; return fromFile(f, p); }, _kind: kind, _fromColumns: fromColumns, _toES: toES };
})();
