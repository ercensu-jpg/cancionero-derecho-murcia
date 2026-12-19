/* TunApp 2.0 · Dictado: botón 🎤 junto a un campo de texto que escribe lo que se dice (reconocimiento de voz del navegador).
   Si el navegador no lo permite, el botón no aparece (queda el 🎤 del teclado del móvil). */
(function () {
  "use strict";
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var cur = null;
  function stop() { if (cur) { try { cur.rec.stop(); } catch (e) { /* nada */ } } }
  function attach(input, opts) {
    if (!SR || !input || input.dataset.dict) return null;
    input.dataset.dict = "1";
    var b = document.createElement("button");
    b.type = "button"; b.className = "dictbtn"; b.setAttribute("aria-label", "Dictar"); b.title = "Dictar"; b.textContent = "🎤";
    if (opts && opts.host) opts.host.appendChild(b);
    else { var wrap = document.createElement("span"); wrap.className = "dictwrap" + (input.tagName === "TEXTAREA" ? " ta" : ""); input.parentNode.insertBefore(wrap, input); wrap.appendChild(input); wrap.appendChild(b); }
    b.addEventListener("click", function () {
      if (cur && cur.input === input) { stop(); return; }
      stop();
      var rec = new SR(), base = input.value, sep = base && !/\s$/.test(base) ? " " : "";
      rec.lang = "es-ES"; rec.interimResults = true; rec.continuous = input.tagName === "TEXTAREA"; rec.maxAlternatives = 1;
      cur = { rec: rec, input: input }; b.classList.add("on"); b.setAttribute("aria-label", "Parar el dictado");
      rec.onresult = function (e) {
        var txt = ""; for (var i = 0; i < e.results.length; i++) txt += e.results[i][0].transcript;
        input.value = (opts && opts.replace ? "" : base + sep) + txt.trim();
        input.dispatchEvent(new Event("input", { bubbles: true }));
      };
      rec.onerror = function (e) {
        if (opts && opts.toast) opts.toast(e.error === "not-allowed" || e.error === "service-not-allowed" ? "Sin permiso para el micrófono: usa el 🎤 del teclado." : e.error === "no-speech" ? "No se ha oído nada." : "No se pudo dictar: usa el 🎤 del teclado.");
      };
      rec.onend = function () { b.classList.remove("on"); b.setAttribute("aria-label", "Dictar"); if (cur && cur.rec === rec) cur = null; input.dispatchEvent(new Event("change", { bubbles: true })); };
      try { rec.start(); } catch (e) { rec.onend(); }
    });
    return b;
  }
  window.Dictado = { ok: !!SR, attach: attach, stop: stop };
})();
