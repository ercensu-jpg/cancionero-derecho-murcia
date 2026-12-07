#!/usr/bin/env python3
"""Genera la encuesta «¿Qué quieres ensayar?» (voces / instrumentos).

    python3 tools/encuesta.py <salida_dir>

Produce:
  Encuesta_repertorio.gs   script de Google Apps Script: crea el formulario (4 cuadrículas de
                           casillas: voces / instrumentos) y la hoja de resultados con fórmulas.
  Encuesta_repertorio.txt  el mismo cuestionario en texto, para copiarlo a mano
                           (Google Forms, Microsoft Forms…).
"""
import json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
cat = json.load(open(os.path.join(ROOT, "private", "catalog.json"), encoding="utf-8"))
groups = [{"n": g["n"], "name": g["name"],
           "songs": [s["title"] for s in sorted([x for x in cat["songs"] if x["group"] == g["n"]], key=lambda x: x["pos"])]}
          for g in cat["groups"]]

INTRO = ("Marca las canciones que te gustaría ensayar y en qué necesitas ayuda: «Voces», «Instrumentos» o las dos. "
         "Deja en blanco las que no necesites ensayar.")

GS = r"""/**
 * Encuesta «¿Qué quieres ensayar?» · Tuna de Derecho de Murcia
 *
 * CÓMO USARLO (una sola vez):
 *  1. Abre https://script.google.com con tu cuenta de Google › «Nuevo proyecto».
 *  2. Borra el contenido, pega TODO este archivo y guarda (icono de disquete).
 *  3. Arriba, elige la función «crearEncuesta» y pulsa «Ejecutar».
 *     La primera vez Google pide permiso para crear formularios y hojas: acéptalo
 *     («Configuración avanzada › Ir a… (no seguro)» es normal en scripts propios).
 *  4. En «Registro de ejecución» aparecen tres enlaces: el formulario para enviar,
 *     el formulario para editar y la hoja de resultados (también quedan en tu Drive).
 *
 * Cada grupo es una cuadrícula: filas = canciones, columnas = «Voces» e «Instrumentos».
 * Marcar cualquiera de las dos = «quiero ensayarla». Se pueden marcar las dos.
 */
var GRUPOS = __GRUPOS__;
var INTRO = __INTRO__;
var COLUMNAS = ["Voces", "Instrumentos"];
var MAX_FILAS = 500;   // respuestas máximas contempladas en las fórmulas

function crearEncuesta() {
  var form = FormApp.create("¿Qué quieres ensayar? · Tuna de Derecho de Murcia");
  form.setDescription(INTRO + "\n\nSon 66 canciones en 4 bloques; un par de minutos.");
  form.setProgressBar(true);
  form.setCollectEmail(false);
  form.setConfirmationMessage("¡Gracias! Con todas las respuestas prepararemos los próximos ensayos.");
  form.addTextItem().setTitle("Nombre o mote").setHelpText("Para saber a quién ayudar y no contar dos veces la misma respuesta.").setRequired(true);

  var titulos = [];
  GRUPOS.forEach(function (g) {
    form.addPageBreakItem().setTitle("Grupo " + g.n + " · " + g.name).setHelpText(INTRO);
    form.addCheckboxGridItem().setTitle("Grupo " + g.n + " · " + g.name)
      .setHelpText("Marca solo las que quieras ensayar.").setRows(g.songs).setColumns(COLUMNAS);
    g.songs.forEach(function (t) { titulos.push({ grupo: g.n, titulo: t }); });
  });

  var ss = SpreadsheetApp.create("¿Qué quieres ensayar? · resultados");
  form.setDestination(FormApp.DestinationType.SPREADSHEET, ss.getId());
  SpreadsheetApp.flush();
  var resp = null;
  for (var intento = 0; intento < 10 && !resp; intento++) {
    resp = ss.getSheets().filter(function (s) { return !!s.getFormUrl(); })[0] || null;
    if (!resp) { Utilities.sleep(1500); SpreadsheetApp.flush(); }
  }
  if (!resp) throw new Error("No se encontró la hoja de respuestas; vuelve a ejecutar.");
  resp.setName("Respuestas");
  var res = ss.getSheets().filter(function (s) { return s.getName() !== "Respuestas"; })[0] || ss.insertSheet();
  res.setName("Resultados");
  construirResultados(ss, res, titulos);
  construirEnsayo(ss, titulos);
  ss.setActiveSheet(ss.getSheetByName("Próximo ensayo"));

  Logger.log("Formulario para ENVIAR: " + form.getPublishedUrl());
  Logger.log("Formulario para EDITAR: " + form.getEditUrl());
  Logger.log("Hoja de RESULTADOS: " + ss.getUrl());
}

function colLetra(n) {   // 1 -> A
  var s = "";
  while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

/* «Respuestas»: A = marca temporal, B = nombre y desde C una columna por canción (en el orden
   del formulario) con el texto marcado: «Voces», «Instrumentos» o «Voces, Instrumentos». */
function construirResultados(ss, sh, titulos) {
  var N = titulos.length, last = N + 1, nombres = "Respuestas!$B$2:$B$" + (MAX_FILAS + 1);
  var cab = ["Grupo", "Nº", "Canción", "Quieren ensayarla", "Ayuda con voces", "Ayuda con instrumentos",
             "Puesto en su grupo (1 = más pedida)", "Puesto global", "clave", "Piden voces", "Piden instrumentos"];
  sh.getRange(1, 1, 1, cab.length).setValues([cab]).setFontWeight("bold").setBackground("#B91E29").setFontColor("#FFFFFF");
  var filas = [], pos = {};
  titulos.forEach(function (t, i) {
    var r = i + 2, c = colLetra(3 + i), rng = "Respuestas!$" + c + "$2:$" + c + "$" + (MAX_FILAS + 1);
    pos[t.grupo] = (pos[t.grupo] || 0) + 1;
    filas.push([
      t.grupo, pos[t.grupo], t.titulo,
      "=COUNTA(" + rng + ")",
      "=COUNTIF(" + rng + ",\"*Voces*\")",
      "=COUNTIF(" + rng + ",\"*Instrumentos*\")",
      "=IF(D" + r + "=0,\"\",COUNTIFS($A$2:$A$" + last + ",A" + r + ",$D$2:$D$" + last + ",\">\"&D" + r + ")+COUNTIFS($A$2:A" + r + ",A" + r + ",$D$2:D" + r + ",D" + r + "))",
      "=IF(D" + r + "=0,\"\",COUNTIF($D$2:$D$" + last + ",\">\"&D" + r + ")+COUNTIF($D$2:D" + r + ",D" + r + "))",
      "=IF(D" + r + "=0,\"\",A" + r + "*100+G" + r + ")",
      "=ARRAYFORMULA(TEXTJOIN(\", \",TRUE,IF(ISNUMBER(SEARCH(\"Voces\"," + rng + "))," + nombres + ",\"\")))",
      "=ARRAYFORMULA(TEXTJOIN(\", \",TRUE,IF(ISNUMBER(SEARCH(\"Instrumentos\"," + rng + "))," + nombres + ",\"\")))"
    ]);
  });
  sh.getRange(2, 1, N, cab.length).setValues(filas);
  sh.hideColumns(9);
  sh.setFrozenRows(1);
  sh.setColumnWidth(3, 230); sh.setColumnWidth(10, 260); sh.setColumnWidth(11, 260);
  var colores = SpreadsheetApp.newConditionalFormatRule()
    .setGradientMinpointWithValue("#FFFFFF", SpreadsheetApp.InterpolationType.NUMBER, "0")
    .setGradientMaxpoint("#E67C73")
    .setRanges([sh.getRange(2, 4, N, 3)]).build();
  sh.setConditionalFormatRules([colores]);
}

/* Resumen para preparar ensayos. */
function construirEnsayo(ss, titulos) {
  var sh = ss.insertSheet("Próximo ensayo"), last = titulos.length + 1;
  var col = function (L) { return "Resultados!$" + L + "$2:$" + L + "$" + last; };
  var fila = function (busca, criterio) {
    return ["C", "A", "D", "E", "F"].map(function (L) { return "=IFERROR(INDEX(" + col(L) + ",MATCH(" + busca + "," + col(criterio) + ",0)),\"\")"; });
  };
  var cab = ["Canción", "Grupo", "Quieren ensayarla", "Ayuda con voces", "Ayuda con instrumentos"];
  var out = [["Las 10 canciones más pedidas", "", "", "", ""], cab];
  for (var k = 1; k <= 10; k++) out.push(fila(k, "H"));
  [1, 2, 3, 4].forEach(function (g) {
    out.push(["", "", "", "", ""]);
    out.push(["Grupo " + g + ": las 5 más pedidas", "", "", "", ""]);
    out.push(cab);
    for (var k2 = 1; k2 <= 5; k2++) out.push(fila(g * 100 + k2, "I"));
  });
  out.push(["", "", "", "", ""]);
  out.push(["Quién pide ayuda en cada canción: hoja «Resultados», columnas «Piden voces» y «Piden instrumentos».", "", "", "", ""]);
  sh.getRange(1, 1, out.length, 5).setValues(out);
  for (var r = 1; r <= out.length; r++) {
    var v = out[r - 1][0];
    if (typeof v === "string" && v.indexOf("más pedidas") >= 0) sh.getRange(r, 1, 1, 5).setFontWeight("bold").setFontSize(12).setBackground("#080808").setFontColor("#FFFFFF");
    if (v === "Canción") sh.getRange(r, 1, 1, 5).setFontWeight("bold").setBackground("#F2D0D2");
  }
  sh.setColumnWidth(1, 260);
}
"""


def main():
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    gs = GS.replace("__GRUPOS__", json.dumps(groups, ensure_ascii=False, indent=1)).replace("__INTRO__", json.dumps(INTRO, ensure_ascii=False))
    open(os.path.join(out, "Encuesta_repertorio.gs"), "w", encoding="utf-8").write(gs)
    L = ["ENCUESTA · ¿QUÉ QUIERES ENSAYAR? · TUNA DE DERECHO DE MURCIA", "", "Descripción: " + INTRO, "",
         "Pregunta inicial (respuesta corta, obligatoria): Nombre o mote", "",
         "Una pregunta por grupo, tipo «Cuadrícula de casillas» (no obligatoria): filas = canciones; columnas = «Voces» e «Instrumentos».", ""]
    for g in groups:
        L += ["— SECCIÓN: Grupo %d · %s (%d canciones) —" % (g["n"], g["name"], len(g["songs"])),
              "Pregunta: Grupo %d · %s  ·  Columnas: Voces | Instrumentos" % (g["n"], g["name"])] + ["   [ ] [ ]  %s" % t for t in g["songs"]] + [""]
    open(os.path.join(out, "Encuesta_repertorio.txt"), "w", encoding="utf-8").write("\n".join(L))
    print("OK", out, sum(len(g["songs"]) for g in groups), "canciones")


if __name__ == "__main__":
    main()
