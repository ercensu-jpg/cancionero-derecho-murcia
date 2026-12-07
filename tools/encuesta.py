#!/usr/bin/env python3
"""Genera la encuesta de conocimiento del repertorio.

    python3 tools/encuesta.py <salida_dir>

Produce:
  Encuesta_repertorio.gs   script de Google Apps Script: crea el formulario (4 secciones,
                           66 escalas 1–10) y la hoja de resultados con fórmulas.
  Encuesta_repertorio.txt  el mismo cuestionario en texto, para copiarlo a mano
                           (Google Forms, Microsoft Forms…).
"""
import json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
cat = json.load(open(os.path.join(ROOT, "private", "catalog.json"), encoding="utf-8"))
groups = [{"n": g["n"], "name": g["name"],
           "songs": [s["title"] for s in sorted([x for x in cat["songs"] if x["group"] == g["n"]], key=lambda x: x["pos"])]}
          for g in cat["groups"]]

SCALE = ("1 = no la conozco · 4 = la reconozco pero no la sé · 7 = la sigo con el cancionero delante · "
         "10 = la toco y la canto sin mirar.")

GS = r"""/**
 * Encuesta de conocimiento del repertorio · Tuna de Derecho de Murcia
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
 * La hoja «Resultados» y «Próximo ensayo» se calculan solas a medida que llegan respuestas.
 */
var GRUPOS = __GRUPOS__;
var ESCALA = __ESCALA__;
var MAX_FILAS = 500;   // respuestas máximas contempladas en las fórmulas

function crearEncuesta() {
  var form = FormApp.create("Conocimiento del repertorio · Tuna de Derecho de Murcia");
  form.setDescription("Puntúa del 1 al 10 cuánto conoces cada canción. No hay respuestas buenas ni malas: " +
    "sirve para elegir qué ensayar.\n\n" + ESCALA + "\n\nSon 66 canciones en 4 bloques; unos 5 minutos.");
  form.setProgressBar(true);
  form.setCollectEmail(false);
  form.setConfirmationMessage("¡Gracias! Con todas las respuestas elegiremos las canciones de los próximos ensayos.");
  form.addTextItem().setTitle("Nombre o mote").setHelpText("Para no contar dos veces la misma respuesta.").setRequired(true);

  var titulos = [];
  GRUPOS.forEach(function (g) {
    form.addPageBreakItem().setTitle("Grupo " + g.n + " · " + g.name).setHelpText(ESCALA);
    g.songs.forEach(function (t) {
      form.addScaleItem().setTitle(t).setBounds(1, 10).setLabels("No la conozco", "La toco y canto sin mirar").setRequired(true);
      titulos.push({ grupo: g.n, titulo: t });
    });
  });

  var ss = SpreadsheetApp.create("Conocimiento del repertorio · resultados");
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

/* Una fila por canción. En «Respuestas» la columna A es la marca temporal, B el nombre
   y desde C las canciones en el mismo orden que el formulario. */
function construirResultados(ss, sh, titulos) {
  var N = titulos.length, last = N + 1, R = "$2:$" + last;
  var cab = ["Grupo", "Nº", "Canción", "Respuestas", "Media", "Mediana", "Nº con nota < 5", "% con nota < 5",
             "Puesto en su grupo (1 = menos conocida)", "Puesto global", "clave"];
  sh.getRange(1, 1, 1, cab.length).setValues([cab]).setFontWeight("bold").setBackground("#B91E29").setFontColor("#FFFFFF");
  var filas = [], pos = {};
  titulos.forEach(function (t, i) {
    var r = i + 2, c = colLetra(3 + i), rng = "Respuestas!$" + c + "$2:$" + c + "$" + (MAX_FILAS + 1);
    pos[t.grupo] = (pos[t.grupo] || 0) + 1;
    filas.push([
      t.grupo, pos[t.grupo], t.titulo,
      "=COUNT(" + rng + ")",
      "=IF(D" + r + "=0,\"\",ROUND(AVERAGE(" + rng + "),2))",
      "=IF(D" + r + "=0,\"\",MEDIAN(" + rng + "))",
      "=IF(D" + r + "=0,\"\",COUNTIF(" + rng + ",\"<5\"))",
      "=IF(D" + r + "=0,\"\",G" + r + "/D" + r + ")",
      "=IF(D" + r + "=0,\"\",COUNTIFS($A$2:$A$" + last + ",A" + r + ",$E$2:$E$" + last + ",\"<\"&E" + r + ")+COUNTIFS($A$2:A" + r + ",A" + r + ",$E$2:E" + r + ",E" + r + "))",
      "=IF(D" + r + "=0,\"\",RANK(E" + r + ",$E$2:$E$" + last + ",1)+COUNTIF($E$2:E" + r + ",E" + r + ")-1)",
      "=IF(D" + r + "=0,\"\",A" + r + "*100+I" + r + ")"
    ]);
  });
  sh.getRange(2, 1, N, cab.length).setValues(filas);
  sh.getRange(2, 8, N, 1).setNumberFormat("0%");
  sh.getRange(2, 5, N, 1).setNumberFormat("0.00");
  sh.hideColumns(11);
  sh.setFrozenRows(1);
  sh.setColumnWidth(3, 230);
  var colores = SpreadsheetApp.newConditionalFormatRule()
    .setGradientMinpointWithValue("#E67C73", SpreadsheetApp.InterpolationType.NUMBER, "1")
    .setGradientMidpointWithValue("#FFD666", SpreadsheetApp.InterpolationType.NUMBER, "5.5")
    .setGradientMaxpointWithValue("#57BB8A", SpreadsheetApp.InterpolationType.NUMBER, "10")
    .setRanges([sh.getRange(2, 5, N, 1)]).build();
  sh.setConditionalFormatRules([colores]);
}

/* Resumen para preparar ensayos: las 10 menos conocidas y las 5 menos conocidas de cada grupo. */
function construirEnsayo(ss, titulos) {
  var sh = ss.insertSheet("Próximo ensayo"), last = titulos.length + 1;
  var col = function (L) { return "Resultados!$" + L + "$2:$" + L + "$" + last; };
  var fila = function (busca, criterio) {
    return ["C", "A", "E", "H", "D"].map(function (L) { return "=IFERROR(INDEX(" + col(L) + ",MATCH(" + busca + "," + col(criterio) + ",0)),\"\")"; });
  };
  var cab = ["Canción", "Grupo", "Media", "% con nota < 5", "Respuestas"];
  var out = [["Las 10 canciones menos conocidas", "", "", "", ""], cab];
  for (var k = 1; k <= 10; k++) out.push(fila(k, "J"));
  [1, 2, 3, 4].forEach(function (g) {
    out.push(["", "", "", "", ""]);
    out.push(["Grupo " + g + ": las 5 menos conocidas", "", "", "", ""]);
    out.push(cab);
    for (var k2 = 1; k2 <= 5; k2++) out.push(fila(g * 100 + k2, "K"));
  });
  sh.getRange(1, 1, out.length, 5).setValues(out);
  for (var r = 1; r <= out.length; r++) {
    var v = out[r - 1][0];
    if (typeof v === "string" && (v.indexOf("menos conocidas") >= 0)) sh.getRange(r, 1, 1, 5).setFontWeight("bold").setFontSize(12).setBackground("#080808").setFontColor("#FFFFFF");
    if (v === "Canción") sh.getRange(r, 1, 1, 5).setFontWeight("bold").setBackground("#F2D0D2");
  }
  sh.getRange(1, 3, out.length, 1).setNumberFormat("0.00");
  sh.getRange(1, 4, out.length, 1).setNumberFormat("0%");
  sh.setColumnWidth(1, 260);
}
"""


def main():
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    gs = GS.replace("__GRUPOS__", json.dumps(groups, ensure_ascii=False, indent=1)).replace("__ESCALA__", json.dumps(SCALE, ensure_ascii=False))
    open(os.path.join(out, "Encuesta_repertorio.gs"), "w", encoding="utf-8").write(gs)
    L = ["ENCUESTA · CONOCIMIENTO DEL REPERTORIO · TUNA DE DERECHO DE MURCIA", "",
         "Descripción: Puntúa del 1 al 10 cuánto conoces cada canción. No hay respuestas buenas ni malas: sirve para elegir qué ensayar.",
         SCALE, "", "Pregunta inicial (respuesta corta, obligatoria): Nombre o mote", "",
         "Todas las canciones: escala lineal 1–10, obligatoria. Etiquetas: 1 = «No la conozco», 10 = «La toco y canto sin mirar».", ""]
    for g in groups:
        L += ["— SECCIÓN: Grupo %d · %s (%d canciones) —" % (g["n"], g["name"], len(g["songs"]))] + ["%2d. %s" % (i + 1, t) for i, t in enumerate(g["songs"])] + [""]
    open(os.path.join(out, "Encuesta_repertorio.txt"), "w", encoding="utf-8").write("\n".join(L))
    print("OK", out, sum(len(g["songs"]) for g in groups), "canciones")


if __name__ == "__main__":
    main()
