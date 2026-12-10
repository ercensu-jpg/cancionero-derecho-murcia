/* Motor musical: fichas HTML con acordes anclados, diagramas SVG y formato de texto
 * de edición. Sin dependencias; usable en navegador (window.Render) y en Node (module.exports).
 *
 * Anclaje: el acorde va dentro de <span class="k"> que envuelve el carácter del verso;
 * CSS lo coloca en el borde izquierdo del carácter realmente renderizado (o en su mitad si o=0.5).
 */
(function (root) {
  "use strict";
  var CHORD_RE = /^(do|re|mi|fa|sol|la|si)(#|b|ß)?[a-zA-Zº°ª0-9#+\/\-]*$/i;
  function isChord(tok) {
    var t = String(tok).replace(/^[()\[\],.:]+|[()\[\],.:]+$/g, "");
    t = t.replace(/\)?(\((\d+|n)\))+$/, "").replace(/^[()\[\],.]+|[()\[\],.]+$/g, "");
    return !!t && CHORD_RE.test(t);
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function core(t) { return t.replace(/^[()\[\],.:]+|[()\[\],.:]+$/g, ""); }

  /* ------------------------------------------------------------ símbolos y acordes */
  function songSymbols(song) {
    var out = [];
    song.rows.forEach(function (r) {
      if (r.k === "instr" || r.k === "verse") (r.parts || []).forEach(function (p) {
        if (p.b) p.t.split(/\s+/).forEach(function (t) { if (t && isChord(t)) out.push(core(t)); });
      });
      if (r.k === "verse" || r.k === "chords") (r.chords || []).forEach(function (c) { if (!c.aux && isChord(c.c)) out.push(c.c); });
    });
    return out;
  }
  function chordIds(song, db) {
    var ids = [];
    songSymbols(song).forEach(function (s) {
      var k = s.replace(/^[(\[]+|[)\],.]+$/g, "");          // «(MI», «[Lam», «MI,» -> símbolo limpio
      var a = db.aliases[k] || db.aliases[s], id = a ? a.id : k;
      if (ids.indexOf(id) < 0) ids.push(id);
    });
    return ids;
  }
  function difficulty(ids, db) {
    if (!ids.length) return "pendiente";
    var barres = ids.filter(function (c) { return db.chords[c] && db.chords[c].barre; }).length;
    var special = ids.filter(function (c) { return !db.chords[c] || !db.chords[c].frets; }).length;
    if (special) return "media";
    if (ids.length <= 6 && !barres) return "muy baja";
    if (ids.length <= 9 && barres <= 2) return "baja";
    return "media";
  }

  /* ------------------------------------------------------------ diagramas */
  function diagramSVG(ch) {
    if (!ch || !ch.frets) return '<div class="dg-pending" role="img" aria-label="Digitación por confirmar">Digitación<br>por confirmar</div>';
    var fr = ch.frets, fi = ch.fingers || "", nums = [], i, k;
    for (i = 0; i < 6; i++) if ("x0".indexOf(fr[i]) < 0) nums.push(+fr[i]);
    var base = nums.length && Math.max.apply(null, nums) > 4 ? Math.min.apply(null, nums) : 1;
    var bar = ch.barre; if (bar && bar.fret < base) base = bar.fret;
    var X0 = 15, DX = 9, NUT = 30, FH = 13, sx = function (j) { return X0 + j * DX; };
    var o = ['<svg class="dg" viewBox="0 0 75 104" role="img" aria-label="' + esc((ch.name || ch.id) + ": cuerdas 6 a 1 " + fr.split("").join(" ")) + '">'];
    if (base === 1) {
      o.push('<path class="dg-pala" d="M' + (sx(0) - 4) + ' ' + NUT + ' L' + (sx(0) - 1) + ' 9 Q' + (sx(0) - 1) + ' 3 ' + (sx(0) + 5) + ' 3 L' + (sx(5) - 5) + ' 3 Q' + (sx(5) + 1) + ' 3 ' + (sx(5) + 1) + ' 9 L' + (sx(5) + 4) + ' ' + NUT + ' Z"/>');
      for (k = 0; k < 3; k++) {
        o.push('<rect class="dg-peg" x="' + (sx(0) - 7.2 + k * 0.8).toFixed(1) + '" y="' + (9 + k * 6.5) + '" width="4.5" height="3.2" rx="1.2"/>');
        o.push('<rect class="dg-peg" x="' + (sx(5) + 2.7 - k * 0.8).toFixed(1) + '" y="' + (9 + k * 6.5) + '" width="4.5" height="3.2" rx="1.2"/>');
      }
      o.push('<line class="dg-nut" x1="' + (sx(0) - 0.8) + '" y1="' + NUT + '" x2="' + (sx(5) + 0.8) + '" y2="' + NUT + '"/>');
    } else o.push('<line class="dg-fret" x1="' + sx(0) + '" y1="' + NUT + '" x2="' + sx(5) + '" y2="' + NUT + '"/>');
    for (k = 1; k < 5; k++) o.push('<line class="dg-fret" x1="' + sx(0) + '" y1="' + (NUT + k * FH) + '" x2="' + sx(5) + '" y2="' + (NUT + k * FH) + '"/>');
    for (k = 0; k < 4; k++) o.push('<text class="dg-fno" x="3.5" y="' + (NUT + k * FH + FH / 2 + 2.6) + '">' + (base + k) + "</text>");
    for (i = 0; i < 6; i++) {
      o.push('<line class="dg-str" x1="' + sx(i) + '" y1="' + NUT + '" x2="' + sx(i) + '" y2="' + (NUT + 4 * FH) + '"/>');
      o.push('<text class="dg-sno" x="' + sx(i) + '" y="101">' + (6 - i) + "</text>");
      if (fr[i] === "0") o.push('<circle class="dg-open" cx="' + sx(i) + '" cy="' + (NUT - 5) + '" r="2.6"/>');
      else if (fr[i] === "x") o.push('<path class="dg-x" d="M' + (sx(i) - 2.3) + " " + (NUT - 7.3) + ' l4.6 4.6 m0 -4.6 l-4.6 4.6"/>');
    }
    if (bar) {
      var a = 6 - bar.from, b = 6 - bar.to, y = NUT + (bar.fret - base + 0.5) * FH;
      o.push('<rect class="dg-barre" x="' + (sx(a) - 4) + '" y="' + (y - 4) + '" width="' + (sx(b) - sx(a) + 8) + '" height="8" rx="4"/>');
    }
    for (i = 0; i < 6; i++) {
      if ("x0".indexOf(fr[i]) >= 0) continue;
      var f = +fr[i];
      if (bar && f === bar.fret && 6 - bar.from <= i && i <= 6 - bar.to && fi[i] === "1") continue;
      var yy = NUT + (f - base + 0.5) * FH;
      o.push('<circle class="dg-dot" cx="' + sx(i) + '" cy="' + yy + '" r="4.4"/>');
      if (fi[i] && "x0".indexOf(fi[i]) < 0) o.push('<text class="dg-fn" x="' + sx(i) + '" y="' + (yy + 2.6) + '">' + fi[i] + "</text>");
    }
    o.push("</svg>");
    return o.join("");
  }
  /* Nombre en notación inglesa: Lam -> Am, Sol7 -> G7, Do#m -> C#m. */
  var EN = { do: "C", re: "D", mi: "E", fa: "F", sol: "G", la: "A", si: "B" };
  function english(id) {
    var m = /^(do|re|mi|fa|sol|la|si)(#|b)?(.*)$/i.exec(id || "");
    return m ? EN[m[1].toLowerCase()] + (m[2] || "") + m[3] : "";
  }
  function diagramCard(cid, ch, isNew) {
    var pend = !ch || !ch.frets;
    return '<figure class="card' + (isNew ? " new" : "") + (pend ? " pend" : "") + '" data-chord="' + esc(cid) + '" tabindex="0" title="' + esc((ch && ch.name) || cid) + '">' +
      "<figcaption><span class=\"cn\"><b>" + esc(cid) + "</b>" + (isNew ? '<i class="nw">nuevo</i>' : "") + '</span><span class="en">' + esc(english(cid)) + "</span></figcaption>" + diagramSVG(ch) + "</figure>";
  }

  /* ------------------------------------------------------------ versos */
  function charStyles(row) {
    var n = row.text.length, st = new Array(n).fill(""), role = new Array(n).fill(""), pos = 0;
    (row.parts || []).forEach(function (p) {
      var s = (p.b ? "b" : "") + (p.it ? "i" : ""), j;
      for (j = 0; j < p.t.length; j++) if (pos + j < n) st[pos + j] = s;
      if (p.b && row.k === "verse") {
        var re = /\S+/g, m;
        while ((m = re.exec(p.t))) {
          var r = isChord(m[0]) ? "ic" : "mk";
          for (j = m.index; j < m.index + m[0].length; j++) if (pos + j < n) role[pos + j] = r;
        }
      }
      pos += p.t.length;
    });
    return { st: st, role: role };
  }
  function anchorSpan(ch, cs) {
    var half = cs.some(function (c) { return c.o; }), rv = cs.some(function (c) { return c.r; });
    return '<span class="k' + (half ? " h" : "") + (rv ? " rv" : "") + '">' + cs.map(function (c) {
      return '<b class="c' + (c.aux ? " ax" : "") + '" data-c="' + esc(c.c) + '" data-i="' + c.i + '"' + (c.r ? ' data-rv="1"' : "") + ">" + esc(c.c) + "</b>";
    }).join("") + (ch === " " ? " " : esc(ch)) + "</span>";
  }
  function renderLine(row) {
    var text = row.text, A = {}, keys = [];
    (row.chords || []).forEach(function (c) { if (c.i === undefined) return; (A[c.i] = A[c.i] || []).push(c); });
    keys = Object.keys(A).map(Number);
    var cs = charStyles(row), out = [], i;
    var pre = keys.filter(function (k) { return k < 0; }).sort(function (a, b) { return a - b; });
    if (pre.length) {
      var seq = "";
      for (i = 1; i <= -pre[0]; i++) seq += A[-i] ? anchorSpan(" ", A[-i]) : " ";
      out.push('<span class="pre" aria-hidden="true">' + seq + "</span>");
    }
    var key = null, buf = [];
    var flush = function () {
      if (!buf.length) return;
      var inner = buf.join(""), s = key.split("|")[0], r = key.split("|")[1];
      if (r) inner = '<span class="' + r + '">' + inner + "</span>";
      if (s.indexOf("i") >= 0) inner = "<em>" + inner + "</em>";
      if (s.indexOf("b") >= 0) inner = "<strong>" + inner + "</strong>";
      out.push(inner); buf = [];
    };
    for (i = 0; i < text.length; i++) {
      var k2 = cs.st[i] + "|" + cs.role[i];
      if (k2 !== key) { flush(); key = k2; }
      buf.push(A[i] ? anchorSpan(text[i], A[i]) : esc(text[i]));
    }
    flush();
    var post = keys.filter(function (k) { return k >= text.length; });
    if (post.length) {
      var mx = Math.max.apply(null, post), s2 = "";
      for (i = text.length; i <= mx; i++) s2 += A[i] ? anchorSpan(" ", A[i]) : " ";
      out.push('<span class="post">' + s2 + "</span>");
    }
    return out.join("");
  }
  function renderRow(r) {
    var data = ' data-r="' + esc(r.id || "") + '"';
    if (r.k === "instr") return '<p class="v in"' + data + ">" + (r.parts || [{ t: r.text, b: 1 }]).map(function (p) {
      var t = esc(p.t); if (p.it) t = "<em>" + t + "</em>"; return p.b ? "<strong>" + t + "</strong>" : t; }).join("") + "</p>";
    if (r.k === "chords") return '<p class="v co"' + data + "><strong>" + esc(r.text) + "</strong></p>";
    var has = (r.chords || []).some(function (c) { return c.i !== undefined; });
    return '<p class="v' + (has ? " hc" : "") + '"' + data + ">" + (renderLine(r) || "&nbsp;") + "</p>";
  }
  function renderSong(song, meta, db, fresh) {
    var ids = chordIds(song, db);
    var cards = ids.map(function (c) { return diagramCard(c, db.chords[c], fresh.indexOf(c) >= 0); }).join("");
    var st = [], cur = [];
    song.rows.forEach(function (r) { if (r.k === "gap") { if (cur.length) { st.push(cur); cur = []; } } else cur.push(renderRow(r)); });
    if (cur.length) st.push(cur);
    var nrev = 0, nanc = 0;
    song.rows.forEach(function (r) { (r.chords || []).forEach(function (c) { if (c.i !== undefined) nanc++; if (c.r) nrev++; }); });
    return '<article class="sheet" data-song="' + esc(song.id) + '" lang="es">' +
      '<h2 class="stitle">' + esc(meta.title) + "</h2>" +
      '<p class="smeta">Grupo ' + meta.group + " · nº " + pad(meta.pos) + " · itinerario " + pad(meta.seq || meta.order) + "/" + (meta.total || 66) + (meta.pages && meta.pages.length ? " · pág. " + meta.pages.join(", ") + " del original" : "") + "</p>" +
      '<div class="dgrow" role="list" aria-label="Diagramas de acordes">' + cards + "</div>" +
      '<p class="legend">○ al aire · × no tocar · 1–4 dedos · <span class="nwl">nuevo</span> = acorde nuevo en el itinerario</p>' +
      '<p class="singnote">Modo cantante: solo letra.</p>' +
      '<div class="lyr">' + st.map(function (s) { return '<div class="st">' + s.join("") + "</div>"; }).join("") + "</div>" +
      '<p class="sfoot">' + (song.validated ? "Revisada" : "Pendiente de validación musical") + " · rev. " + (song.revision || 1) + " · " + nanc + " acordes anclados" + (nrev ? ", " + nrev + " por revisar" : "") + ".</p></article>";
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }

  /* ------------------------------------------------------------ formato de texto (edición del administrador)
   * Columna 0 = tipo de línea:  «|» acordes · « » letra · «!» indicación · línea vacía = separación de estrofa.
   * En letra e indicaciones: **negrita** y __cursiva__. Los acordes van sobre la columna del carácter.
   */
  function marked(parts, text) {
    if (!parts || !parts.length) return { raw: text, map: text.split("").map(function (_, i) { return i; }) };
    var raw = "", map = [], ti = 0;
    parts.forEach(function (p) {
      var o = (p.b ? "**" : "") + (p.it ? "__" : ""), c = (p.it ? "__" : "") + (p.b ? "**" : "");
      raw += o;
      for (var j = 0; j < p.t.length; j++) { map.push(raw.length); raw += p.t[j]; ti++; }
      raw += c;
    });
    return { raw: raw, map: map };
  }
  function toText(song) {
    var L = [];
    song.rows.forEach(function (r) {
      if (r.k === "gap") { L.push(""); return; }
      if (r.k === "instr") { L.push("!" + marked(r.parts, r.text).raw.replace(/^\*\*(.*)\*\*$/, "$1")); return; }
      if (r.k === "chords") {
        var x0 = r.chords.length ? (r.chords[0].col !== undefined ? r.chords[0].col : r.chords[0].x / 6) : 0, line = "", w = 0;
        r.chords.forEach(function (c) {
          var col = Math.max(line.length ? line.length + 1 : 0, Math.round((c.col !== undefined ? c.col : c.x / 6) - x0));
          line += " ".repeat(Math.max(0, col - line.length)) + c.c;
        });
        L.push("|" + (line || r.text)); return;
      }
      var cs = (r.chords || []).filter(function (c) { return c.i !== undefined; }).sort(function (a, b) { return a.i - b.i; });
      var lead = cs.length ? Math.max(0, -cs[0].i) : 0, m = marked(r.parts, r.text);
      if (cs.length) {
        var cl = "";
        cs.forEach(function (c) {
          var col = c.i < 0 ? lead + c.i : c.i < r.text.length ? lead + m.map[c.i] : lead + m.raw.length + (c.i - r.text.length);
          col = Math.max(col, cl.length ? cl.length + 1 : 0);
          cl += " ".repeat(col - cl.length) + c.c;
        });
        L.push("|" + cl);
      }
      L.push(" " + " ".repeat(lead) + m.raw);
    });
    return L.join("\n");
  }
  function parseMarked(raw) {               // -> {text, parts, col2idx(col)}
    var parts = [], text = "", b = false, it = false, idxAtRaw = [], i = 0;
    var push = function (ch) { var last = parts[parts.length - 1]; if (last && !!last.b === b && !!last.it === it) last.t += ch; else { var p = { t: ch }; if (b) p.b = 1; if (it) p.it = 1; parts.push(p); } text += ch; };
    while (i < raw.length) {
      if (raw.substr(i, 2) === "**") { b = !b; idxAtRaw.push(text.length, text.length); i += 2; continue; }
      if (raw.substr(i, 2) === "__") { it = !it; idxAtRaw.push(text.length, text.length); i += 2; continue; }
      idxAtRaw.push(text.length); push(raw[i]); i++;
    }
    return { text: text, parts: parts, idx: function (col) { return col < raw.length ? idxAtRaw[col] : text.length + (col - raw.length); } };
  }
  function trimParts(parts, lead) {
    var out = [], skip = lead;
    parts.forEach(function (p) { var k = Math.min(skip, p.t.length); skip -= k; if (p.t.slice(k)) out.push(Object.assign({}, p, { t: p.t.slice(k) })); });
    while (out.length && /\s$/.test(out[out.length - 1].t)) { out[out.length - 1].t = out[out.length - 1].t.replace(/\s+$/, ""); if (!out[out.length - 1].t) out.pop(); }
    return out;
  }
  function fromText(txt, sid) {
    var lines = txt.replace(/\r/g, "").replace(/\t/g, " ").split("\n"), rows = [], warns = [], n = 0, k = 0;
    var id = function () { n++; return sid + "-" + pad(n); };
    var lyr = function (line) { if (line[0] === " ") return line.slice(1); if (line[0] !== "|" && line[0] !== "!") { warns.push("Línea sin marca de columna (se toma como letra): «" + line.slice(0, 30) + "»"); return line; } return null; };
    var tokens = function (s) { var out = [], re = /\S+/g, m; while ((m = re.exec(s))) out.push([m.index, m[0]]); return out; };
    while (k < lines.length) {
      var line = lines[k];
      if (!line.trim()) { if (rows.length && rows[rows.length - 1].k !== "gap") rows.push({ k: "gap" }); k++; continue; }
      if (line[0] === "!") {
        var pm = parseMarked(line.slice(1).replace(/\s+$/, ""));
        rows.push({ k: "instr", id: id(), text: pm.text, parts: pm.parts.map(function (p) { return Object.assign({ b: 1 }, p); }) }); k++; continue;
      }
      if (line[0] === "|") {
        var cl = line.slice(1), next = lines[k + 1];
        var body = next !== undefined && next.trim() && next[0] !== "|" && next[0] !== "!" ? lyr(next) : null;
        if (body !== null) {
          var pmv = parseMarked(body.replace(/\s+$/, "")), lead = pmv.text.length - pmv.text.replace(/^ +/, "").length;
          var text = pmv.text.slice(lead);
          var row = { k: "verse", id: id(), text: text, chords: [] };
          tokens(cl).forEach(function (t) {
            var i = pmv.idx(t[0]) - lead, c = { c: t[1], i: i, ch: i >= 0 && i < text.length ? text[i] : "" };
            if (!isChord(t[1])) { c.aux = true; warns.push("«" + t[1] + "» no parece un acorde (se muestra tal cual)"); }
            row.chords.push(c);
          });
          var parts = trimParts(pmv.parts, lead);
          if (parts.length > 1 || (parts[0] && (parts[0].b || parts[0].it))) row.parts = parts;
          rows.push(row); k += 2; continue;
        }
        rows.push({ k: "chords", id: id(), text: cl.trim(), chords: tokens(cl).map(function (t) { var c = { c: t[1], col: t[0], x: t[0] * 6 }; if (!isChord(t[1])) c.aux = true; return c; }) });
        k++; continue;
      }
      var b2 = lyr(line), pm2 = parseMarked(b2.replace(/\s+$/, "")), ld = pm2.text.length - pm2.text.replace(/^ +/, "").length;
      var r2 = { k: "verse", id: id(), text: pm2.text.slice(ld), chords: [] }, p2 = trimParts(pm2.parts, ld);
      if (p2.length > 1 || (p2[0] && (p2[0].b || p2[0].it))) r2.parts = p2;
      rows.push(r2); k++;
    }
    while (rows.length && rows[rows.length - 1].k === "gap") rows.pop();
    return { rows: rows, warns: warns };
  }

  var api = { isChord: isChord, songSymbols: songSymbols, chordIds: chordIds, difficulty: difficulty, diagramSVG: diagramSVG,
    diagramCard: diagramCard, english: english, renderSong: renderSong, renderLine: renderLine, toText: toText, fromText: fromText, esc: esc };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Render = api;
})(this);
