/* Afinador: escucha por el micrófono y detecta la nota (algoritmo YIN) en el propio dispositivo, sin conexión.
 * Bandurria (1ª La 440 · La Mi Si Fa# Do# Sol#), laúd (las mismas, una octava más grave), guitarra, contrabajo y cromático.
 * Modo automático (reconoce la cuerda) o manual (escucha solo la elegida). La de referencia ajustable (438–445 Hz). */
(function () {
  "use strict";
  var KEY = "derechoMurcia.tuner";
  var ES = ["Do", "Do#", "Re", "Re#", "Mi", "Fa", "Fa#", "Sol", "Sol#", "La", "La#", "Si"];
  var EN = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  /* cuerdas de la 1ª a la última, en número MIDI (69 = La 440) */
  var INST = {
    bandurria: { name: "Bandurria", strings: [69, 64, 59, 54, 49, 44], min: 90, max: 1400, pairs: true },
    laud: { name: "Laúd", strings: [57, 52, 47, 42, 37, 32], min: 45, max: 700, pairs: true },
    guitarra: { name: "Guitarra", strings: [64, 59, 55, 50, 45, 40], min: 70, max: 1000 },
    contrabajo: { name: "Contrabajo", strings: [43, 38, 33, 28], min: 35, max: 300 },
    cromatico: { name: "Cromático (cualquier nota)", strings: [], min: 50, max: 1500 }
  };
  var $ = function (id) { return document.getElementById(id); };
  var st = (function () { try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (e) { return {}; } })();
  st.inst = INST[st.inst] ? st.inst : "bandurria"; st.ref = st.ref || 440; st.mode = st.mode || "auto"; st.str = st.str || 0;
  function save() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* nada */ } }
  var ctx = null, stream = null, an = null, buf = null, timer = 0, hist = [], toneOsc = null, onOpen = null;

  var freq = function (m) { return st.ref * Math.pow(2, (m - 69) / 12); };
  var nameOf = function (m) { var n = ((m % 12) + 12) % 12, o = Math.floor(m / 12) - 1; return { es: ES[n], en: EN[n], oct: o }; };

  /* YIN: frecuencia fundamental de la ventana (o 0 si no hay nota clara). */
  function yin(x, sr, fmin, fmax) {
    var W = Math.min(1024, Math.floor(x.length / 2)), tmin = Math.max(2, Math.floor(sr / fmax)), tmax = Math.min(x.length - W - 1, Math.ceil(sr / fmin));
    if (tmax <= tmin) return 0;
    var d = new Float32Array(tmax + 1), i, t, s, sum = 0;
    for (t = 1; t <= tmax; t++) { s = 0; for (i = 0; i < W; i++) { var df = x[i] - x[i + t]; s += df * df; } d[t] = s; }
    var cm = new Float32Array(tmax + 1); cm[0] = 1;
    for (t = 1; t <= tmax; t++) { sum += d[t]; cm[t] = sum ? d[t] * t / sum : 1; }
    var tau = -1;
    for (t = tmin; t <= tmax; t++) if (cm[t] < 0.12) { while (t + 1 <= tmax && cm[t + 1] < cm[t]) t++; tau = t; break; }
    if (tau < 0) return 0;
    var a = cm[tau - 1], b = cm[tau], c = tau + 1 <= tmax ? cm[tau + 1] : b, den = a + c - 2 * b;
    var better = den ? tau + (a - c) / (2 * den) : tau;
    yin.conf = b;   // 0 = nota muy clara; cerca de 0,12 = dudosa
    return sr / better;
  }
  /* Lectura estable: se descarta el golpe inicial (la cuerda suena más alta las primeras décimas), se toma la mediana
     de las últimas ~0,35 s, se suaviza el movimiento y el veredicto solo cambia cuando la lectura lleva un rato estable.
     Cuando la cuerda se apaga, se mantiene la última lectura buena unos segundos. */
  var ATTACK = 200, WIN = 350, HOLD = 2500;
  var lastRms = 0, onsetAt = 0, reads = [], smooth = null, lastGood = 0, verdict = "", vSince = 0, okSince = 0, target = null;
  function now() { return performance.now(); }
  function tick() {
    if (!an) return;
    an.getFloatTimeDomainData(buf);
    var rms = 0; for (var i = 0; i < buf.length; i++) rms += buf[i] * buf[i]; rms = Math.sqrt(rms / buf.length);
    var t = now(), I = INST[st.inst];
    if (rms > 0.006 && rms > lastRms * 1.8) { onsetAt = t; reads = []; }        // cuerda recién pulsada
    lastRms = lastRms * 0.6 + rms * 0.4;
    var f = 0;
    if (rms > 0.006 && t - onsetAt > ATTACK) { f = yin(buf, ctx.sampleRate, I.min, I.max); if (f && yin.conf > 0.1) f = 0; }
    if (f) {
      var midi = 69 + 12 * Math.log2(f / st.ref);
      reads.push({ t: t, m: midi });
    }
    reads = reads.filter(function (r) { return t - r.t <= WIN; });
    if (reads.length >= 3) {
      var ms = reads.map(function (r) { return r.m; }).sort(function (a, b) { return a - b; }), med = ms[Math.floor(ms.length / 2)];
      // fuera de la mediana: lecturas que se apartan más de 0,4 semitonos (octavas, ruido)
      var near = ms.filter(function (m) { return Math.abs(m - med) < 0.4; });
      var avg = near.reduce(function (a, b) { return a + b; }, 0) / near.length;
      if (smooth === null || Math.abs(avg - smooth) > 0.7) smooth = avg; else smooth += (avg - smooth) * 0.3;
      var sd = Math.sqrt(near.reduce(function (a, b) { return a + (b - avg) * (b - avg); }, 0) / near.length) * 100;
      lastGood = t;
      show(smooth, sd < 6 && near.length >= 4, false);
    } else if (smooth !== null && t - lastGood < HOLD) show(smooth, true, true);
    else { smooth = null; target = null; idle(rms); }
  }
  /* Qué nota se busca y a cuántos cents está (midi con decimales). */
  function judge(midi) {
    var I = INST[st.inst], tg;
    if (!I.strings.length) tg = Math.round(midi);
    else if (st.mode === "manual") {
      tg = I.strings[st.str] || I.strings[0];
      var c = (midi - tg) * 100;
      if (Math.abs(c) > 600) { var k = Math.round(c / 1200); if (k && Math.abs(c - k * 1200) < 100) midi -= k * 12; }   // armónico: misma nota en otra octava
    } else {
      tg = I.strings.reduce(function (a, b) { return Math.abs(b - midi) < Math.abs(a - midi) ? b : a; }, I.strings[0]);
      if (target !== null && I.strings.indexOf(target) >= 0 && Math.abs(midi - target) < 0.75) tg = target;   // no cambia de cuerda por un vaivén
    }
    target = tg;
    return { target: tg, cents: (midi - tg) * 100, idx: I.strings.indexOf(tg) };
  }
  function idle(rms) {
    $("tuHz").textContent = rms > 0.006 ? "Escuchando…" : "Toca una cuerda"; $("tuNeedle").style.left = "50%";
    $("tuDial").className = "tudial"; $("tuMsg").textContent = ""; $("tuMsg").className = "tumsg"; verdict = ""; marks(-1);
    window.Tuner._last = null;
  }
  function show(midi, stable, held) {
    var j = judge(midi), n = nameOf(j.target), c = Math.max(-50, Math.min(50, j.cents)), a = Math.abs(j.cents), t = now();
    // veredicto con histéresis: para entrar en verde, ±5 cents durante 0,3 s; para salir, más de ±8
    var v = verdict === "ok" ? (a <= 8 ? "ok" : a <= 15 ? "near" : "far") : (a <= 5 ? (okSince ? (t - okSince >= 300 ? "ok" : verdict || "near") : "near") : a <= 15 ? "near" : "far");
    okSince = a <= 5 ? (okSince || t) : 0;
    if (!stable && !held && verdict) v = verdict;                       // inestable: se mantiene el veredicto anterior
    if (v !== verdict) { verdict = v; vSince = t; }
    $("tuNote").innerHTML = n.es + "<small>" + n.en + n.oct + "</small>";
    $("tuHz").textContent = (st.ref * Math.pow(2, (midi - 69) / 12)).toFixed(1) + " Hz · " + (j.cents > 0 ? "+" : "") + Math.round(j.cents) + " cents" + (held ? " · última lectura" : "");
    $("tuNeedle").style.left = (50 + c) + "%";
    $("tuDial").className = "tudial " + (verdict || "near") + (held ? " held" : "");
    var msg = !stable && !held && !verdict ? "Escuchando…" : verdict === "ok" ? "✓ Afinada" :
      a > 50 ? (j.cents > 0 ? "Muy alta: afloja" : "Muy baja: aprieta") : j.cents > 0 ? "Alta: afloja un poco" : "Baja: aprieta un poco";
    $("tuMsg").textContent = msg; $("tuMsg").className = "tumsg " + (verdict || "");
    marks(j.idx);
    window.Tuner._last = { f: st.ref * Math.pow(2, (midi - 69) / 12), note: n.es + n.oct, cents: j.cents, idx: j.idx, state: verdict, stable: stable, held: held };
  }
  function marks(idx) { Array.prototype.forEach.call(document.querySelectorAll("#tuStrings button"), function (b, i) { b.classList.toggle("hit", i === idx); }); }
  function strings() {
    var I = INST[st.inst];
    $("tuStrings").innerHTML = I.strings.map(function (m, i) {
      var n = nameOf(m); return '<button type="button" data-i="' + i + '" aria-pressed="' + (st.mode === "manual" && st.str === i ? "true" : "false") + '"><small>' + (i + 1) + "ª</small>" + n.es + "<small>" + n.en + n.oct + "</small></button>";
    }).join("");
    $("tuStrings").style.gridTemplateColumns = "repeat(" + (I.strings.length === 6 ? 3 : Math.max(1, I.strings.length)) + ", minmax(0, 1fr))";
    $("tuStrings").hidden = !I.strings.length; $("tuModes").hidden = !I.strings.length;
    $("tuPairs").hidden = !I.pairs;
    Array.prototype.forEach.call(document.querySelectorAll("#tuStrings button"), function (b) {
      b.onclick = function () { st.str = +b.dataset.i; if (st.mode !== "manual") st.mode = "manual"; save(); ui(); if (toneOsc) tone(true); };
    });
  }
  function ui() {
    $("tuInst").value = st.inst; $("tuRef").textContent = st.ref + " Hz";
    $("tuAuto").setAttribute("aria-pressed", st.mode === "auto" ? "true" : "false");
    $("tuMan").setAttribute("aria-pressed", st.mode === "manual" ? "true" : "false");
    strings();
  }
  /* Nota de referencia: la cuerda elegida (o el La) suena 2,5 s. */
  function tone(restart) {
    if (toneOsc) { try { toneOsc.stop(); } catch (e) { /* ya parada */ } toneOsc = null; $("tuTone").setAttribute("aria-pressed", "false"); if (!restart) return; }
    var I = INST[st.inst], m = I.strings.length ? I.strings[st.str] || I.strings[0] : 69;
    if (!audio()) return;
    var o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
    o.type = "triangle"; o.frequency.value = freq(m);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.03); g.gain.setValueAtTime(0.35, t + 2.2); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.5);
    o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 2.55); toneOsc = o;
    $("tuTone").setAttribute("aria-pressed", "true");
    o.onended = function () { if (toneOsc === o) { toneOsc = null; $("tuTone").setAttribute("aria-pressed", "false"); } };
  }
  function audio() {
    if (!ctx) { var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; ctx = new AC(); }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }
  function start() {
    $("tuErr").textContent = "";
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { $("tuErr").textContent = "Este navegador no permite usar el micrófono."; return; }
    if (!audio()) { $("tuErr").textContent = "Este navegador no permite analizar sonido."; return; }
    try { if (navigator.audioSession) navigator.audioSession.type = "play-and-record"; } catch (e) { /* no admitido */ }
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }).then(function (s) {
      if ($("tuner").hidden) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
      stream = s; an = ctx.createAnalyser(); an.fftSize = 4096; buf = new Float32Array(an.fftSize);
      ctx.createMediaStreamSource(s).connect(an);
      clearInterval(timer); timer = setInterval(tick, 40);
      $("tuHz").textContent = "Toca una cuerda";
    }).catch(function (e) {
      $("tuErr").textContent = e && e.name === "NotAllowedError" ? "Sin permiso para el micrófono. Actívalo en los ajustes del navegador o del móvil y vuelve a abrir el afinador." : "No se pudo usar el micrófono.";
    });
  }
  function stop() {
    clearInterval(timer); timer = 0; hist = []; smooth = null; reads = [];
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; an = null;
    try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) { /* nada */ }
    if (toneOsc) tone();
  }
  function open() {
    if (onOpen) onOpen();
    $("tuner").hidden = false; document.body.classList.add("tuning"); ui(); smooth = null; reads = []; idle(0); start();
    $("tuClose").focus();
  }
  function close() { stop(); $("tuner").hidden = true; document.body.classList.remove("tuning"); }
  function bind() {
    var sel = $("tuInst");
    sel.innerHTML = Object.keys(INST).map(function (k) { return '<option value="' + k + '">' + INST[k].name + "</option>"; }).join("");
    sel.onchange = function () { st.inst = sel.value; st.str = 0; save(); reads = []; smooth = null; target = null; ui(); };
    $("tuAuto").onclick = function () { st.mode = "auto"; save(); ui(); };
    $("tuMan").onclick = function () { st.mode = "manual"; save(); ui(); };
    $("tuRefDown").onclick = function () { st.ref = Math.max(430, st.ref - 1); save(); ui(); };
    $("tuRefUp").onclick = function () { st.ref = Math.min(450, st.ref + 1); save(); ui(); };
    $("tuTone").onclick = function () { tone(); };
    $("tuClose").onclick = close;
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("tuner").hidden) close(); });
  }
  window.Tuner = { init: bind, open: open, close: close, isOpen: function () { return !$("tuner").hidden; }, onOpen: function (f) { onOpen = f; },
    _state: function () { return { inst: st.inst, ref: st.ref, mode: st.mode, str: st.str, listening: !!an, last: window.Tuner._last || null }; }, _yin: yin };
})();
