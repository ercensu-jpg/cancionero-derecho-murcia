/* Afinador: escucha por el micrófono y detecta la nota (algoritmo YIN) en el propio dispositivo, sin conexión.
 * Bandurria (1ª La 440 · La Mi Si Fa# Do# Sol#), laúd (las mismas, una octava más grave), guitarra, contrabajo,
 * cuatro venezolano (1ª Si3 · Fa#4 · Re4 · La3) y cromático.
 * Modo automático (reconoce la cuerda) o manual (escucha solo la elegida). La de referencia ajustable (438–445 Hz).
 * Dos formas de mostrarse: incrustado en la pantalla de inicio (escucha solo al pulsar «Empezar a afinar») o como
 * ventana sobre una canción (empieza a escuchar al abrirse). Mientras escucha, la pantalla se mantiene encendida. */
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
    // cuatro venezolano: 1ª Si3, 2ª Fa#4, 3ª Re4, 4ª La3 (afinación re-entrante: la 1ª es más grave que la 2ª y la 3ª)
    cuatro: { name: "Cuatro venezolano", chip: "Cuatro", strings: [59, 66, 62, 57], min: 150, max: 1200 },
    cromatico: { name: "Cromático (cualquier nota)", chip: "Cromático", strings: [], min: 50, max: 1500 }
  };
  var $ = function (id) { return document.getElementById(id); };
  var st = (function () { try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (e) { return {}; } })();
  st.inst = INST[st.inst] ? st.inst : "bandurria"; st.ref = st.ref || 440; st.names = ["both", "es", "en"].indexOf(st.names) >= 0 ? st.names : "both"; st.mode = st.mode || "auto"; st.str = st.str || 0;
  function save() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* nada */ } }
  var ctx = null, stream = null, an = null, buf = null, timer = 0, hist = [], toneOsc = null, onOpen = null, embedded = false, home = null, wl = null, resumeAfterTone = false, lastIdx = -1;

  var freq = function (m) { return st.ref * Math.pow(2, (m - 69) / 12); };
  var nameOf = function (m) { var n = ((m % 12) + 12) % 12, o = Math.floor(m / 12) - 1; return { es: ES[n], en: EN[n], oct: o }; };
  /* Nombres de las notas según el ajuste: ambos (inglés grande, español pequeño), solo español o solo inglés. */
  function label(m) {
    var n = nameOf(m);
    return st.names === "es" ? { big: n.es, small: "" } : st.names === "en" ? { big: n.en, small: "" } : { big: n.en, small: n.es };
  }
  function needle(c) { $("tuNeedle").setAttribute("transform", "rotate(" + (Math.max(-50, Math.min(50, c)) * 1.2).toFixed(1) + " 120 100)"); }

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
    // octava por debajo: si a mitad de periodo también hay un mínimo claro, la nota real es esa (una octava más aguda)
    var h = Math.round(tau / 2), hb = -1;
    for (t = Math.max(tmin, h - 2); t <= Math.min(tmax - 1, h + 2); t++) if (hb < 0 || cm[t] < cm[hb]) hb = t;
    if (hb > 1 && cm[hb] < 0.2 && cm[hb] <= cm[hb - 1] && cm[hb] <= cm[hb + 1]) tau = hb;
    var a = cm[tau - 1], b = cm[tau], c = tau + 1 <= tmax ? cm[tau + 1] : b, den = a + c - 2 * b;
    var better = den ? tau + (a - c) / (2 * den) : tau;
    yin.conf = b;   // 0 = nota muy clara; cerca de 0,12 = dudosa
    return sr / better;
  }
  /* Lectura estable: se descarta el golpe inicial (la cuerda suena más alta las primeras décimas), se toma la mediana
     de las últimas ~0,35 s, se suaviza el movimiento y el veredicto solo cambia cuando la lectura lleva un rato estable.
     Cuando la cuerda se apaga, se mantiene la última lectura buena unos segundos. */
  var ATTACK = 200, WIN = 350, HOLD = 2500;
  var lastRms = 0, onsetAt = 0, reads = [], smooth = null, lastGood = 0, verdict = "", vSince = 0, okSince = 0, target = null, peak = 0, seen = false, good = null, settling = false;
  function now() { return performance.now(); }
  function tick() {
    if (!an) return;
    an.getFloatTimeDomainData(buf);
    var rms = 0; for (var i = 0; i < buf.length; i++) rms += buf[i] * buf[i]; rms = Math.sqrt(rms / buf.length);
    var t = now(), I = INST[st.inst];
    // umbral de «hay sonido» relativo al ruido de fondo: algunos Android con Chrome entregan el micrófono muy flojo (20 veces menos)
    lvHist.push({ t: t, r: rms }); while (lvHist.length && t - lvHist[0].t > 8000) lvHist.shift();
    var floor = lvHist.reduce(function (a, x) { return Math.min(a, x.r); }, 1);
    gate = Math.max(0.0002, Math.min(0.006, floor * 3));
    $("tuLvl").firstChild.style.width = Math.max(0, Math.min(100, Math.round((Math.log10(rms + 1e-9) + 4.5) * 30))) + "%";
    if (rms < 1e-7) {
      if (!silentSince) silentSince = t;
      else if (t - silentSince > 2500) {
        if (!rebuilt) { rebuild(); return; }
        $("tuErr").textContent = "No llega sonido del micrófono. Cierra otras apps que lo estén usando (grabadora, llamadas) y vuelve a pulsar «Empezar a afinar». Si sigue igual, revisa el permiso del micrófono del navegador.";
      }
    } else { silentSince = 0; if (/No llega sonido/.test($("tuErr").textContent)) $("tuErr").textContent = ""; }
    if (rms > gate && rms > lastRms * 1.8) { onsetAt = t; reads = []; peak = rms; seen = false; settling = false; }        // cuerda recién pulsada
    lastRms = lastRms * 0.6 + rms * 0.4; peak = Math.max(peak, rms);
    var f = 0;
    // cola de la nota (por debajo del 12 % del golpe): ahí domina un armónico y la lectura engaña; se mantiene la última buena
    if (rms > gate && rms > peak * 0.12 && t - onsetAt > ATTACK) { f = yin(buf, ctx.sampleRate, I.min, I.max); if (f && yin.conf > 0.1) f = 0; }
    if (f) {
      var midi = 69 + 12 * Math.log2(f / st.ref);
      // sin pulsar de nuevo, un salto a la octava, la quinta de la octava o la doble octava es un armónico de la misma cuerda
      if (seen && smooth !== null && [12, 19, 24, 28].some(function (k) { return Math.abs(midi - smooth - k) < 0.5; })) midi = null;
      if (midi !== null) reads.push({ t: t, m: midi });
    }
    reads = reads.filter(function (r) { return t - r.t <= WIN; });
    if (reads.length >= 3) {
      var ms = reads.map(function (r) { return r.m; }).sort(function (a, b) { return a - b; }), med = ms[Math.floor(ms.length / 2)];
      // fuera de la mediana: lecturas que se apartan más de 0,4 semitonos (octavas, ruido)
      var near = ms.filter(function (m) { return Math.abs(m - med) < 0.4; });
      var avg = near.reduce(function (a, b) { return a + b; }, 0) / near.length;
      if (smooth === null || Math.abs(avg - smooth) > 0.7) smooth = avg; else smooth += (avg - smooth) * 0.3;
      var sd = Math.sqrt(near.reduce(function (a, b) { return a + (b - avg) * (b - avg); }, 0) / near.length) * 100;
      var stable = sd < 6 && near.length >= 4;
      if (sd < 12 && near.length >= 4) seen = true;
      // pendiente (cents/s): justo después de un golpe fuerte la cuerda suena alta y va bajando; mientras baja, no se
      // aconseja aflojar (se avisa de que se está asentando)
      var nr = reads.filter(function (r) { return Math.abs(r.m - med) < 0.4; }), mt = 0, mm = 0, sxy = 0, sxx = 0;
      nr.forEach(function (r) { mt += r.t; mm += r.m; }); mt /= nr.length; mm /= nr.length;
      nr.forEach(function (r) { sxy += (r.t - mt) * (r.m - mm); sxx += (r.t - mt) * (r.t - mt); });
      var slope = sxx ? sxy / sxx * 100000 : 0;
      settling = t - onsetAt < 3000 && (settling ? slope < -1.5 : slope < -4);   // con histéresis, para que no parpadee
      // no se enseña nada hasta que la lectura se asienta (la voz o un ruido nunca llegan a asentarse)
      if (seen) { lastGood = t; good = smooth; show(smooth, stable, false); }
      else if (good !== null && t - lastGood < HOLD) show(good, true, true);
      else idle(rms);
    } else if (good !== null && t - lastGood < HOLD) show(good, true, true);
    else { smooth = null; good = null; target = null; idle(rms); }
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
    $("tuHz").textContent = rms > gate ? "Escuchando…" : "Toca una cuerda"; needle(0);
    $("tuNote").textContent = "—"; $("tuStr").textContent = "";
    $("tuDial").className = "tudial"; $("tuMsg").textContent = ""; $("tuMsg").className = "tumsg"; verdict = ""; marks(-1);
    window.Tuner._last = null;
  }
  function show(midi, stable, held) {
    var j = judge(midi), n = nameOf(j.target), c = Math.max(-50, Math.min(50, j.cents)), a = Math.abs(j.cents), t = now();
    // veredicto con histéresis: para entrar en verde, ±5 cents durante 0,3 s; para salir, más de ±8
    var v = verdict === "ok" ? (a <= 8 ? "ok" : a <= 15 ? "near" : "far") : (a <= 5 ? (okSince ? (t - okSince >= 300 ? "ok" : verdict || "near") : "near") : a <= 15 ? "near" : "far");
    okSince = a <= 5 ? (okSince || t) : 0;
    if (!stable && !held && verdict && a <= 15) v = verdict;            // inestable pero cerca: se mantiene el veredicto anterior
    if (settling && !held && j.cents > 0 && v !== "ok") v = "settle";    // bajando tras el golpe: aún no se juzga
    if (v !== verdict) { verdict = v; vSince = t; }
    var lb = label(j.target);
    $("tuNote").innerHTML = lb.big + (lb.small ? "<small>" + lb.small + "</small>" : "");
    $("tuStr").textContent = j.idx >= 0 ? (j.idx + 1) + "ª cuerda" : n.en + n.oct;
    $("tuHz").textContent = (st.ref * Math.pow(2, (midi - 69) / 12)).toFixed(1).replace(".", ",") + " Hz · " + n.es + " " + n.en + n.oct + " · " + (j.cents > 0 ? "+" : "") + Math.round(j.cents) + " cents" + (held ? " · última lectura" : "");
    needle(c);
    $("tuDial").className = "tudial " + (verdict || "near") + (held ? " held" : "");
    var cs = (j.cents > 0 ? "+" : "") + Math.round(j.cents) + " cents";
    var msg = !stable && !held && !verdict ? "Escuchando…" : verdict === "ok" ? "Afinada · " + cs : verdict === "settle" ? "Asentándose…" :
      a > 50 ? (j.cents > 0 ? "Muy alta: afloja" : "Muy baja: aprieta") : j.cents > 0 ? "Alta: afloja un poco" : "Baja: aprieta un poco";
    $("tuMsg").textContent = msg; $("tuMsg").className = "tumsg " + (verdict || "");
    marks(j.idx); if (j.idx >= 0 && j.idx !== lastIdx) { lastIdx = j.idx; toneLabel(); }
    window.Tuner._last = { f: st.ref * Math.pow(2, (midi - 69) / 12), note: n.es + n.oct, cents: j.cents, idx: j.idx, state: verdict, stable: stable, held: held };
  }
  function marks(idx) { Array.prototype.forEach.call(document.querySelectorAll("#tuStrings button"), function (b, i) { b.classList.toggle("hit", i === idx); }); }
  function strings() {
    var I = INST[st.inst];
    $("tuStrings").innerHTML = I.strings.map(function (m, i) {
      var lb = label(m), n = nameOf(m);
      return '<div class="tuscol"><span class="tuses">' + (lb.small || "&nbsp;") + '</span><button type="button" data-i="' + i + '" aria-pressed="' + (st.mode === "manual" && st.str === i ? "true" : "false") +
        '" aria-label="' + (i + 1) + "ª cuerda, " + n.es + " (" + n.en + n.oct + ')"><b>' + lb.big + "</b><small>" + (i + 1) + "ª</small></button></div>";
    }).join("");
    var nS = I.strings.length; $("tuStrings").style.gridTemplateColumns = "repeat(" + (nS === 6 && !embedded ? 3 : Math.max(1, nS)) + ", minmax(0, 1fr))";
    $("tuStrings").hidden = !I.strings.length; $("tuModes").hidden = !I.strings.length;
    $("tuPairs").hidden = !I.pairs;
    $("tuStrings").classList.toggle("noses", st.names !== "both");
    Array.prototype.forEach.call(document.querySelectorAll("#tuStrings button"), function (b) {
      b.onclick = function () { st.str = +b.dataset.i; if (st.mode !== "manual") st.mode = "manual"; save(); ui(); if (toneOsc) tone(true); };
    });
  }
  function chips() {
    $("tuChips").innerHTML = Object.keys(INST).map(function (k) {
      return '<button type="button" data-k="' + k + '" aria-pressed="' + (k === st.inst ? "true" : "false") + '">' + (INST[k].chip || INST[k].name) + "</button>";
    }).join("");
    Array.prototype.forEach.call(document.querySelectorAll("#tuChips button"), function (b) {
      b.onclick = function () { $("tuInst").value = b.dataset.k; $("tuInst").onchange(); };
    });
  }
  /* Qué cuerda suena con «Oír»: la elegida en manual; en automático, la última detectada (o la 1ª). */
  function toneMidi() {
    var I = INST[st.inst];
    if (!I.strings.length) return { m: 69, i: -1 };
    var i = st.mode === "manual" ? st.str : (lastIdx >= 0 && lastIdx < I.strings.length ? lastIdx : st.str);
    return { m: I.strings[i] || I.strings[0], i: I.strings[i] ? i : 0 };
  }
  function toneLabel() {
    var t = toneMidi(), n = nameOf(t.m);
    $("tuTone").textContent = toneOsc ? "■ Parar la nota" : "♪ Oír " + (st.names === "en" ? n.en : n.es) + (t.i >= 0 ? " (" + (t.i + 1) + "ª)" : "");
  }
  function ui() {
    $("tuInst").value = st.inst; chips(); toneLabel(); liveUI(); $("tuRef").textContent = st.ref + " Hz";
    $("tuAuto").setAttribute("aria-pressed", st.mode === "auto" ? "true" : "false");
    $("tuMan").setAttribute("aria-pressed", st.mode === "manual" ? "true" : "false");
    strings();
  }
  /* Nota de referencia: la cuerda elegida (o el La) suena 2,5 s por el altavoz. Mientras suena no se escucha el
     micrófono (si no, el afinador se oiría a sí mismo): se apaga y vuelve a encenderse al terminar la nota. En el
     iPhone, con el micrófono abierto el sonido sale por el auricular; al cerrarlo, sale por el altavoz. */
  function tone(restart) {
    if (toneOsc) { var old = toneOsc; toneOsc = null; try { old.stop(); } catch (e) { /* ya parada */ } $("tuTone").setAttribute("aria-pressed", "false"); toneLabel(); toneDone(); if (!restart) return; }
    var m = toneMidi().m;
    if (!audio()) return;
    if (an) { resumeAfterTone = true; release(); idle(0); }
    try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) { /* no admitido */ }
    var o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
    o.type = "triangle"; o.frequency.value = freq(m);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.45, t + 0.03); g.gain.setValueAtTime(0.45, t + 2.2); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.5);
    o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 2.55); toneOsc = o;
    $("tuTone").setAttribute("aria-pressed", "true"); toneLabel();
    if (resumeAfterTone) { $("tuHz").textContent = "Sonando la nota de referencia…"; liveUI(); }
    o.onended = function () { if (toneOsc === o) { toneOsc = null; $("tuTone").setAttribute("aria-pressed", "false"); toneLabel(); toneDone(); } };
  }
  function toneDone() { if (resumeAfterTone) { resumeAfterTone = false; if (!$("tuner").hidden) start(); } }
  function audio() {
    if (!ctx) { var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; ctx = new AC(); }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }
  function start() {
    $("tuErr").textContent = "";
    if (an || toneOsc) return;
    if (onOpen) onOpen();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { $("tuErr").textContent = "Este navegador no permite usar el micrófono."; return; }
    if (!audio()) { $("tuErr").textContent = "Este navegador no permite analizar sonido."; return; }
    try { if (navigator.audioSession) navigator.audioSession.type = "play-and-record"; } catch (e) { /* no admitido */ }
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }).then(function (s) {
      if ($("tuner").hidden) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
      stream = s; silentSince = 0; rebuilt = false; lvHist = []; gate = 0.006;
      // Chrome en Android: el procesador de audio puede quedarse en pausa al abrir el micrófono; se reanuda antes de escuchar
      var go = function () {
        if (stream !== s) return;
        connect();
        clearInterval(timer); timer = setInterval(tick, 40);
        $("tuHz").textContent = "Toca una cuerda"; liveUI(); awake(true);
      };
      if (ctx.state !== "running") ctx.resume().then(go, go); else go();
    }).catch(function (e) {
      $("tuErr").textContent = e && e.name === "NotAllowedError" ? "Sin permiso para el micrófono. Actívalo en los ajustes del navegador o del móvil y vuelve a abrir el afinador." : "No se pudo usar el micrófono.";
    });
  }
  function connect() { an = ctx.createAnalyser(); an.fftSize = 4096; buf = new Float32Array(an.fftSize); ctx.createMediaStreamSource(stream).connect(an); }
  /* Si del micrófono solo llegan ceros (pasa en algunos Android con Chrome), se rehace el procesador de audio una vez;
     si sigue igual, se avisa en vez de quedarse esperando. */
  var silentSince = 0, rebuilt = false, lvHist = [], gate = 0.006;
  function rebuild() {
    rebuilt = true; silentSince = 0;
    var old = ctx; ctx = null; try { old.close(); } catch (e) { /* nada */ }
    if (!audio()) return;
    var go = function () { if (stream) connect(); };
    if (ctx.state !== "running") ctx.resume().then(go, go); else go();
  }
  /* Suelta el micrófono (sin tocar la nota de referencia). */
  function release() {
    clearInterval(timer); timer = 0; hist = []; smooth = null; good = null; reads = [];
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; an = null;
    if ($("tuLvl")) $("tuLvl").firstChild.style.width = "0";
    try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) { /* nada */ }
    awake(false); liveUI();
  }
  function stop() {
    resumeAfterTone = false; release();
    if (toneOsc) tone();
    idle(0); $("tuHz").textContent = embedded ? "Pulsa «Empezar a afinar»" : "Toca una cuerda";
  }
  function listening() { return !!an || resumeAfterTone; }
  function liveUI() {
    var on = listening();
    $("tuStart").setAttribute("aria-pressed", on ? "true" : "false");
    $("tuStart").lastChild.textContent = on ? "Parar" : "Empezar a afinar";
    $("tuStart").classList.toggle("on", on);
    $("tuLive").hidden = !on;
    $("tuner").classList.toggle("listening", on);
  }
  /* Pantalla encendida mientras se escucha. */
  function awake(on) {
    if (!on) { if (wl) { wl.release().catch(function () {}); wl = null; } return; }
    if (wl || !("wakeLock" in navigator) || document.visibilityState !== "visible") return;
    navigator.wakeLock.request("screen").then(function (l) {
      if (!an) { l.release(); return; }
      wl = l; l.addEventListener("release", function () { if (wl === l) wl = null; });
    }).catch(function () { /* no se pudo */ });
  }
  /* Como ventana sobre una canción: empieza a escuchar en el acto. */
  function open() {
    if (onOpen) onOpen();
    var el = $("tuner");
    if (embedded) { stop(); embedded = false; el.classList.remove("embedded"); if (home) home.parentNode.insertBefore(el, home); }
    el.hidden = false; document.body.classList.add("tuning"); ui(); smooth = null; good = null; reads = []; idle(0); start();
    $("tuClose").focus();
  }
  function close() { stop(); $("tuner").hidden = true; document.body.classList.remove("tuning"); }
  /* Incrustado en la pantalla de inicio: no escucha hasta pulsar «Empezar a afinar». */
  function embed(slot) {
    var el = $("tuner");
    if (!home) { home = document.createComment("afinador"); el.parentNode.insertBefore(home, el); }
    if (!embedded) { if (!el.hidden) stop(); }
    embedded = true; el.classList.add("embedded"); slot.appendChild(el);
    document.body.classList.remove("tuning"); el.hidden = false; ui(); stop();
  }
  /* Al salir de la pantalla de inicio: deja de escuchar. */
  function leave() { if (embedded) { stop(); } }
  function bind() {
    var sel = $("tuInst");
    sel.innerHTML = Object.keys(INST).map(function (k) { return '<option value="' + k + '">' + INST[k].name + "</option>"; }).join("");
    sel.onchange = function () { st.inst = sel.value; st.str = 0; lastIdx = -1; save(); reads = []; smooth = null; good = null; target = null; ui(); };
    $("tuAuto").onclick = function () { st.mode = "auto"; save(); ui(); };
    $("tuMan").onclick = function () { st.mode = "manual"; save(); ui(); };
    $("tuRefDown").onclick = function () { st.ref = Math.max(430, st.ref - 1); save(); ui(); };
    $("tuRefUp").onclick = function () { st.ref = Math.min(450, st.ref + 1); save(); ui(); };
    $("tuTone").onclick = function () { tone(); };
    $("tuStart").onclick = function () { if (listening()) stop(); else { idle(0); start(); } };
    $("tuClose").onclick = close;
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("tuner").hidden && !embedded) close(); });
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden" && listening()) { stop(); $("tuHz").textContent = "Se dejó de escuchar al salir de la app"; }
    });
  }
  function setNames(v) { if (["both", "es", "en"].indexOf(v) < 0) return; st.names = v; save(); ui(); }
  window.Tuner = { init: bind, open: open, close: close, embed: embed, leave: leave, stop: stop, setNames: setNames, names: function () { return st.names; },
    isOpen: function () { return !$("tuner").hidden && !embedded; }, onOpen: function (f) { onOpen = f; },
    _state: function () { return { inst: st.inst, ref: st.ref, mode: st.mode, str: st.str, listening: !!an, embedded: embedded, tone: !!toneOsc, awake: !!wl, last: window.Tuner._last || null }; }, _yin: yin };
})();
