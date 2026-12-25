/* Metrónomo: sonido generado en el propio dispositivo (Web Audio), programado con antelación para que sea preciso.
 * Tempo, compás con acento, «Marcar» (tocar al ritmo), pulso visual, volumen propio y cuenta de entrada antes del audio.
 * Recuerda el tempo de cada canción en este dispositivo; si no hay, usa el tempo de referencia que ponga el administrador. */
(function () {
  "use strict";
  var KEY = "derechoMurcia.metro";
  var $ = function (id) { return document.getElementById(id); };
  var ctx = null, gain = null, on = false, bpm = 90, beats = 4, vol = 0.7, next = 0, beat = 0, timer = 0, song = "", taps = [], countCb = null, countLeft = 0;
  function mem() { try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (e) { return {}; } }
  function save(patch) { try { var m = mem(); Object.keys(patch).forEach(function (k) { m[k] = patch[k]; }); localStorage.setItem(KEY, JSON.stringify(m)); } catch (e) { /* nada */ } }
  /* 2.1.4 · En el iPhone el sonido generado al momento (Web Audio) queda mudo si no suena otro audio, y al reactivarse soltaba
     de golpe los clics atrasados (el «trémolo»). Allí el metrónomo es ahora un AUDIO de verdad: la app fabrica una pista de
     clics con el tempo, el compás y el volumen elegidos y la reproduce en bucle, como una canción. En el resto, Web Audio. */
  var TRACK = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var trk = null, trkRaf = 0, trkLast = -1, trkMine = false, trkGen = 0, trkT = 0, trkR = 0, SIL = null;
  function wav(pcm, sr) {   // pcm: Int16Array
    var n = pcm.length, ab = new ArrayBuffer(44 + n * 2), v = new DataView(ab);
    var w = function (o, t) { for (var i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
    w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true);
    new Int16Array(ab, 44, n).set(pcm);
    return URL.createObjectURL(new Blob([ab], { type: "audio/wav" }));
  }
  function silent() {
    if (SIL) return SIL;
    var sr = 8000, n = 800, ab = new ArrayBuffer(44 + n * 2), v = new DataView(ab), w = function (o, t) { for (var i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
    w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true);
    return (SIL = URL.createObjectURL(new Blob([ab], { type: "audio/wav" })));
  }
  /* Pista: se fabrica UN compás (o los golpes de la cuenta) con el volumen incluido (el iPhone no deja cambiar el volumen de un audio)
     y se copia «reps» veces; así es inmediato y todos los compases duran exactamente lo mismo. */
  function render(n, reps) {
    var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext; if (!OAC) return Promise.reject(new Error("sin OfflineAudioContext"));
    var sr = 44100, step = 60 / bpm, len = Math.round(n * step * sr), oc = new OAC(1, len, sr), g = oc.createGain(); g.gain.value = vol; g.connect(oc.destination);
    for (var k = 0; k < n; k++) {
      var t = k * step + 0.002, strong = beats > 1 && k % beats === 0, mid = beats === 6 && k % 6 === 3, o = oc.createOscillator(), e = oc.createGain();
      o.type = "square"; o.frequency.value = strong ? 1760 : mid ? 1320 : 990;
      e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(strong ? 0.9 : 0.55, t + 0.002); e.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      o.connect(e); e.connect(g); o.start(t); o.stop(t + 0.06);
    }
    var r = oc.startRendering();
    return (r && r.then ? r : new Promise(function (res) { oc.oncomplete = function (ev) { res(ev.renderedBuffer); }; })).then(function (buf) {
      var d = buf.getChannelData(0), one = new Int16Array(d.length), i;
      for (i = 0; i < d.length; i++) { var x = Math.max(-1, Math.min(1, d[i])); one[i] = x < 0 ? x * 0x8000 : x * 0x7fff; }
      reps = reps || 1; var all = new Int16Array(one.length * reps);
      for (i = 0; i < reps; i++) all.set(one, i * one.length);
      return wav(all, sr);
    });
  }
  function trkEl() {
    if (trk) return trk;
    trk = document.createElement("audio"); trk.id = "mtTrack"; trk.setAttribute("playsinline", ""); trk.preload = "auto"; trk.loop = true; trk.hidden = true;
    document.body.appendChild(trk);
    trk.addEventListener("pause", function () { if (on && !trkMine) { on = false; trkStopFlash(); ui(); } });   // lo ha parado el sistema
    trk.addEventListener("play", function () { if (!trkRaf) trkRaf = requestAnimationFrame(trkFlash); });
    return trk;
  }
  function note(t) { var m = $("mtMsg"); if (!m) return; m.textContent = t || ""; m.hidden = !t; }
  /* 2.1.6 · Luz en el instante del clic: se enciende de golpe (máximo brillo al sonar) y se apaga suavemente.
     Con la pista (iPhone) se calcula por adelantado cuándo llega el siguiente golpe, porque la posición del audio
     solo se lee a saltos; antes la luz salía unas 50 ms tarde. */
  function lit(strong) {
    var el = $("mtDot"); if (!el) return;
    el.className = "mtdot " + (strong ? "on strong" : "on");
    clearTimeout(lit.t); lit.t = setTimeout(function () { el.className = "mtdot"; }, 70);
  }
  var trkCT = -1, trkPerf = 0, trkNext = -1, trkTO = 0;
  function trkFlash() {
    if (!trk || trk.paused) { trkRaf = 0; return; }
    var now = performance.now(), ct = trk.currentTime, step = 60 / bpm, dur = trk.duration || 0;
    if (ct !== trkCT) { trkCT = ct; trkPerf = now; }
    var est = trkCT + (now - trkPerf) / 1000;                       // posición estimada entre lecturas
    if (dur && est >= dur) est -= dur;
    var cur = Math.floor(est / step + 1e-6);
    if (trkLast < 0) { trkLast = cur; trkNext = cur + 1; if (est - cur * step < 0.06) lit(beats > 1 && cur % beats === 0); }
    var n = Math.floor(est / step) + 1, tb = n * step, wait = tb - est;
    if (n !== trkNext && wait > 0.02) trkNext = n;                    // tras dar la vuelta al bucle
    if (wait <= 0.05 && n === trkNext) {                              // el golpe llega en menos de 50 ms: se programa exacto
      trkNext = n + 1; var strong = beats > 1 && n % beats === 0;
      clearTimeout(trkTO); trkTO = setTimeout(function () { lit(strong); }, Math.max(0, wait * 1000 - 4));
    }
    trkRaf = requestAnimationFrame(trkFlash);
  }
  function trkStopFlash() { cancelAnimationFrame(trkRaf); clearTimeout(trkTO); trkRaf = 0; trkLast = -1; trkCT = -1; trkNext = -1; }
  /* 2.1.5 · Como en el reproductor de canciones: la pista se fabrica ANTES (al abrir el metrónomo y al cambiar tempo, compás o volumen)
     y el toque en ▶ solo la arranca, en el mismo instante del toque (el iPhone bloquea lo que se arranca más tarde). */
  var trkKey = "", trkReady = null;
  function prepare() {
    if (!TRACK) return Promise.resolve(false);
    var key = bpm + "/" + beats + "/" + vol;
    if (key === trkKey && trkReady) return trkReady;
    trkKey = key; var gen = ++trkGen;
    trkReady = render(beats, 16).then(function (u) {
      if (gen !== trkGen) { URL.revokeObjectURL(u); return false; }
      var el = trkEl(), was = on && !el.paused, old = el.dataset.u;
      trkMine = true; el.dataset.u = u; el.src = u; el.loop = true; try { el.load(); } catch (e) { /* nada */ } trkLast = -1; trkCT = -1; trkNext = -1;
      if (old) setTimeout(function () { URL.revokeObjectURL(old); }, 3000);
      if (was) { var p = el.play(); if (p && p.catch) p.catch(function (e) { on = false; ui(); note("El iPhone no ha dejado seguir el metrónomo (" + (e && e.name || "error") + "). Toca ♩ ▶ otra vez."); }); }
      trkMine = false; return true;
    }).catch(function (e) { trkKey = ""; note("No se pudo preparar el metrónomo (" + (e && e.message || "error") + ")."); return false; });
    return trkReady;
  }
  /* Dentro del toque: arrancar ya la pista preparada (sin esperar a nada). */
  function trkGo() {
    var el = trkEl(); note("");
    if (!el.dataset.u) { note("Preparando el metrónomo… toca ♩ ▶ otra vez en un momento."); prepare(); return false; }
    try { el.currentTime = 0; } catch (e) { /* nada */ }
    trkLast = -1; trkCT = -1; trkNext = -1;
    var p = el.play();
    if (p && p.catch) p.catch(function (e) { on = false; trkStopFlash(); ui(); note("El iPhone no ha dejado sonar el metrónomo (" + (e && e.name || "error") + "). Prueba a tocar ♩ ▶ otra vez."); });
    if (!trkRaf) trkRaf = requestAnimationFrame(trkFlash);
    return true;
  }
  function trkStop() { trkMine = true; if (trk) { try { trk.pause(); } catch (e) { /* nada */ } } trkMine = false; trkStopFlash(); clearTimeout(trkT); }
  function trkRedo() { if (!TRACK) return; clearTimeout(trkR); trkR = setTimeout(prepare, 200); }   // cambio de tempo, compás o volumen
  function audio() {
    try { if (navigator.audioSession && navigator.audioSession.type !== "play-and-record") navigator.audioSession.type = "playback"; } catch (e) { /* no admitido */ }
    if (ctx && ctx.state === "closed") ctx = null;
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
      ctx = new AC(); gain = ctx.createGain(); gain.gain.value = vol; gain.connect(ctx.destination);
    }
    if (ctx.state !== "running") { try { ctx.resume(); } catch (e) { /* nada */ } }
    return ctx;
  }
  function click(t, strong, mid) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "square"; o.frequency.value = strong ? 1760 : mid ? 1320 : 990;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(strong ? 0.9 : 0.55, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    o.connect(g); g.connect(gain); o.start(t); o.stop(t + 0.06);
  }
  function flash(t, strong) {   // el sonido sale con el retardo de salida del dispositivo: la luz, igual
    var lat = (ctx.outputLatency || ctx.baseLatency || 0), d = Math.max(0, (t + lat - ctx.currentTime) * 1000);
    setTimeout(function () { lit(strong); }, d);
  }
  function schedule() {
    if (next < ctx.currentTime - 0.03) next = ctx.currentTime + 0.05;   // 2.1.4: tras una pausa del sistema no se sueltan de golpe los golpes atrasados
    while (next < ctx.currentTime + 0.12) {
      var strong = beats > 1 && beat % beats === 0, mid = beats === 6 && beat % 6 === 3;
      if (on || countLeft > 0) { click(next, strong, mid); flash(next, strong); }
      if (countLeft > 0) {
        countLeft--;
        if (countLeft === 0) { var cb = countCb, at = next + 60 / bpm; countCb = null; setTimeout(function () { if (cb) cb(); }, Math.max(0, (at - ctx.currentTime) * 1000 - 15)); if (!on) { stopTimer(); return; } }
      }
      next += 60 / bpm; beat++;
    }
  }
  function startTimer() { if (!audio()) return false; next = ctx.currentTime + 0.08; beat = 0; clearInterval(timer); timer = setInterval(schedule, 25); schedule(); return true; }
  function stopTimer() { clearInterval(timer); timer = 0; }
  function ui() {
    if (!$("metro")) return;
    $("mtPlay").textContent = on ? "♩ ■" : "♩ ▶"; $("mtPlay").setAttribute("aria-label", on ? "Parar metrónomo" : "Arrancar metrónomo");
    $("mtPlay").setAttribute("aria-pressed", on ? "true" : "false");
    if (document.activeElement !== $("mtBpm")) $("mtBpm").value = String(bpm);
    $("mtBeats").value = String(beats); $("mtVol").value = String(Math.round(vol * 100));
    $("mtCount").checked = !!mem().count;
  }
  function setBpm(v, keep) {
    bpm = Math.max(30, Math.min(240, Math.round(v) || bpm));
    if (song && !keep) { var o = {}; o["t:" + song] = bpm; save(o); }
    trkRedo(); ui();
  }
  function toggle(v) {
    on = v === undefined ? !on : !!v;
    if (TRACK) {
      if (on) { if (!trkGo()) on = false; }
      else trkStop();
      ui(); return;
    }
    if (on) { if (!timer && !startTimer()) on = false; } else if (!countLeft) stopTimer();
    ui();
  }
  function show(v) {
    $("metro").hidden = !v; if (v) prepare();
    if (!v) toggle(false);
    save({ open: !!v }); ui();
    if (window.Metro.onLayout) window.Metro.onLayout();
  }
  function bind() {
    $("mtPlay").onclick = function () { toggle(); };
    $("mtDown").onclick = function () { setBpm(bpm - 2); };
    $("mtUp").onclick = function () { setBpm(bpm + 2); };
    $("mtBpm").addEventListener("change", function () { setBpm(+$("mtBpm").value); });
    $("mtBeats").onchange = function () { beats = +$("mtBeats").value; save({ beats: beats }); beat = 0; trkRedo(); };
    $("mtVol").addEventListener("input", function () { vol = $("mtVol").value / 100; if (gain) gain.gain.value = vol; save({ vol: vol }); trkRedo(); });
    $("mtCount").onchange = function () { save({ count: $("mtCount").checked }); };
    $("mtClose").onclick = function () { show(false); };
    /* 2.0 · Marcar el tempo tocando: responde al tocar (no al soltar), usa la mediana de los últimos toques y empieza de nuevo tras 2,5 s sin tocar. */
    var tapLbl = "👆 Toca el ritmo";
    $("mtTap").textContent = tapLbl;
    $("mtTap").addEventListener("pointerdown", function (e) {
      e.preventDefault();
      var t = performance.now(); if (taps.length && t - taps[taps.length - 1] > 2500) taps = [];
      taps.push(t); if (taps.length > 8) taps.shift();
      if (taps.length >= 3) {
        var d = []; for (var k = 1; k < taps.length; k++) d.push(taps[k] - taps[k - 1]);
        d.sort(function (a, b) { return a - b; }); setBpm(60000 / d[Math.floor(d.length / 2)]);
      }
      var b = $("mtTap"); b.classList.add("hit"); setTimeout(function () { b.classList.remove("hit"); }, 90);
      b.textContent = taps.length >= 3 ? "✓ " + bpm + " · sigue tocando" : "Toca otra vez (" + taps.length + ")";
      clearTimeout(bind.tt); bind.tt = setTimeout(function () { taps = []; $("mtTap").textContent = tapLbl; }, 2500);
    });
    $("mtTap").onclick = function (e) { e.preventDefault(); };
    var m = mem(); beats = m.beats || 4; vol = m.vol === undefined ? 0.7 : m.vol;
    ui();
  }
  window.Metro = {
    init: bind,
    /* Canción abierta: tempo guardado en este dispositivo, si no el de referencia, si no el último usado. */
    song: function (id, ref) { song = id || ""; var m = mem(); setBpm(m["t:" + song] || ref || m.last || 90, true); if (this.isOpen()) prepare(); },
    prepare: function () { return prepare(); },
    open: function () { show(true); },
    close: function () { show(false); },
    isOpen: function () { return $("metro") && !$("metro").hidden; },
    stop: function () { toggle(false); },
    /* Cuenta de entrada: un compás (mínimo 2 golpes) y luego cb. Si el metrónomo está cerrado o la cuenta desactivada, cb al momento. */
    countIn: function (cb) {
      if (!this.isOpen() || !mem().count) { cb(); return; }
      if (TRACK) {   // iPhone: la cuenta es el primer compás de la pista preparada; luego se para y arranca el audio
        if (on || !trk || !trk.dataset.u) { cb(); return; }
        countCb = cb; countLeft = Math.max(2, beats === 6 ? 6 : beats);
        if (!trkGo()) { countCb = null; countLeft = 0; cb(); return; }
        var ms = countLeft * 60000 / bpm;
        clearTimeout(trkT); trkT = setTimeout(function () { var c = countCb; countCb = null; countLeft = 0; if (!on) trkStop(); if (c) c(); }, ms - 15);
        return;
      }
      if (!audio()) { cb(); return; }
      countLeft = Math.max(2, beats === 6 ? 6 : beats); countCb = cb;
      if (!timer) startTimer(); else { beat = 0; }
    },
    cancelCountIn: function () { if (!countCb) return; countCb = null; countLeft = 0; if (TRACK) { clearTimeout(trkT); if (!on) trkStop(); } else if (!on) stopTimer(); },   // 2.1.1: pausa durante la cuenta
    _track: function () { return trk; },
    _ctx: function () { return ctx; },
    _state: function () { return { on: on, bpm: bpm, beats: beats, vol: vol, open: this.isOpen(), ctx: ctx ? ctx.state : null, keep: TRACK ? !!trk && !trk.paused : null, ready: TRACK ? !!(trk && trk.dataset.u) : null, via: TRACK ? "pista" : "directo" }; }
  };
})();
