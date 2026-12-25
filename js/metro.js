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
  /* 2.1.2 · En el iPhone, el sonido generado (Web Audio) puede quedar mudo o «interrumpido» si no hay otro audio sonando:
     por eso solo se oía el metrónomo con un audio en marcha. Ahora: sesión de audio de reproducción, reanudar el contexto
     si no está en marcha (también «interrupted»), y en iPhone/iPad un audio silencioso en bucle mientras suena el metrónomo,
     que mantiene abierta la salida de sonido (también con el interruptor de silencio). */
  var IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var keep = null;
  function silentURL() {
    var sr = 8000, n = sr / 2, b = new ArrayBuffer(44 + n * 2), v = new DataView(b), w = function (o, t) { for (var i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
    w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true);
    return URL.createObjectURL(new Blob([b], { type: "audio/wav" }));
  }
  function keepAlive(onoff) {
    if (!IOS) return;
    try {
      if (onoff) {
        if (!keep) { keep = document.createElement("audio"); keep.id = "mtKeep"; keep.loop = true; keep.setAttribute("playsinline", ""); keep.preload = "auto"; keep.src = silentURL(); keep.volume = 0.01; }
        var p = keep.play(); if (p && p.catch) p.catch(function () { /* sin gesto: el metrónomo suena igual si ya hay salida */ });
      } else if (keep) keep.pause();
    } catch (e) { /* nada */ }
  }
  function audio() {
    try { if (navigator.audioSession && navigator.audioSession.type !== "play-and-record") navigator.audioSession.type = "playback"; } catch (e) { /* no admitido */ }   // que suene con el iPhone en silencio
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
  function flash(t, strong) {
    var d = Math.max(0, (t - ctx.currentTime) * 1000);
    setTimeout(function () { var el = $("mtDot"); if (!el) return; el.className = "mtdot " + (strong ? "on strong" : "on"); setTimeout(function () { el.className = "mtdot"; }, 110); }, d);
  }
  function schedule() {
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
  function startTimer() { if (!audio()) return false; keepAlive(true); next = ctx.currentTime + 0.08; beat = 0; clearInterval(timer); timer = setInterval(schedule, 25); schedule(); return true; }
  function stopTimer() { clearInterval(timer); timer = 0; keepAlive(false); }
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
    ui();
  }
  function toggle(v) {
    on = v === undefined ? !on : !!v;
    if (on) { if (!timer && !startTimer()) on = false; } else if (!countLeft) stopTimer();
    ui();
  }
  function show(v) {
    $("metro").hidden = !v;
    if (!v) toggle(false);
    save({ open: !!v }); ui();
    if (window.Metro.onLayout) window.Metro.onLayout();
  }
  function bind() {
    $("mtPlay").onclick = function () { toggle(); };
    $("mtDown").onclick = function () { setBpm(bpm - 2); };
    $("mtUp").onclick = function () { setBpm(bpm + 2); };
    $("mtBpm").addEventListener("change", function () { setBpm(+$("mtBpm").value); });
    $("mtBeats").onchange = function () { beats = +$("mtBeats").value; save({ beats: beats }); beat = 0; };
    $("mtVol").addEventListener("input", function () { vol = $("mtVol").value / 100; if (gain) gain.gain.value = vol; save({ vol: vol }); });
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
    song: function (id, ref) { song = id || ""; var m = mem(); setBpm(m["t:" + song] || ref || m.last || 90, true); },
    open: function () { show(true); },
    close: function () { show(false); },
    isOpen: function () { return $("metro") && !$("metro").hidden; },
    stop: function () { toggle(false); },
    /* Cuenta de entrada: un compás (mínimo 2 golpes) y luego cb. Si el metrónomo está cerrado o la cuenta desactivada, cb al momento. */
    countIn: function (cb) {
      if (!this.isOpen() || !mem().count) { cb(); return; }
      if (!audio()) { cb(); return; }
      countLeft = Math.max(2, beats === 6 ? 6 : beats); countCb = cb;
      if (!timer) startTimer(); else { beat = 0; }
    },
    cancelCountIn: function () { if (!countCb) return; countCb = null; countLeft = 0; if (!on) stopTimer(); },   // 2.1.1: pausa durante la cuenta
    _state: function () { return { on: on, bpm: bpm, beats: beats, vol: vol, open: this.isOpen(), ctx: ctx ? ctx.state : null, keep: !!keep && !keep.paused }; }
  };
})();
