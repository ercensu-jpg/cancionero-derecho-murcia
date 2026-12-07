// Construye el Word de corrección a partir de build/word_model.json
// node tools/make_docx.js build/word_model.json salida.docx
const fs = require("fs");
const d = require("docx");
const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, PageBreak, Footer, PageNumber, LevelFormat, BorderStyle } = d;

const model = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const MONO = "Courier New", SZ = 20; // 10 pt
const ui = (t, o = {}) => new TextRun({ text: t, font: "Arial", size: 21, ...o });
const P = (children, o = {}) => new Paragraph({ children, spacing: { before: 0, after: 100 }, ...o });
const bullet = (children) => new Paragraph({ children, numbering: { reference: "b", level: 0 }, spacing: { after: 60 } });
const ex = (t, bold) => new Paragraph({ children: [new TextRun({ text: t, font: MONO, size: SZ, bold: !!bold })],
  spacing: { before: 0, after: 0 }, indent: { left: 567 }, keepNext: true });

const intro = [
  new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun("Cancionero Tuna de Derecho de Murcia")] }),
  P([ui("Documento de corrección de acordes · generado desde la versión 0.6.0 · uso interno", { color: "666666" })]),
  new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun("Cómo corregir")] }),
  P([ui("Cada canción reproduce la letra y los acordes del PDF original, ahora alineados a la izquierda en letra de ancho fijo: cada carácter ocupa exactamente una columna. El acorde va sobre el carácter que está justo debajo de su primera letra.")]),
  ex("        LA        Si7", true), ex("Yo soy un hombre sincero"),
  P([ui("Aquí el LA cae sobre la «h» de «hombre» y el Si7 sobre la «c» de «sincero».", { italics: true })], { spacing: { before: 80, after: 160 } }),
  bullet([ui("Mueve un acorde añadiendo o borrando "), ui("espacios", { bold: true }), ui(" a su izquierda en la línea de acordes. No uses tabuladores.")]),
  bullet([ui("La línea de acordes va "), ui("en negrita", { bold: true }), ui(" y justo encima de su verso, sin líneas vacías entre ambas. Si añades una línea de acordes nueva, ponla también en negrita.")]),
  bullet([ui("Para poner un acorde "), ui("antes", { bold: true }), ui(" de que empiece el verso, añade espacios al principio del verso y coloca el acorde encima.")]),
  bullet([ui("No cambies la fuente (Courier New) ni centres los párrafos: se descolocarían las columnas. Puedes ampliar el zoom para trabajar.")]),
  bullet([ui("Puedes corregir también la letra, los símbolos de los acordes o las indicaciones. Todos los cambios se listarán al importar para que los revises antes de aplicarlos.")]),
  bullet([ui("No borres ni modifiques las líneas grises «id: …» bajo cada título: identifican la canción.")]),
  bullet([ui("Recomendado: desactiva la autocorrección de Word (Archivo › Opciones › Revisión › Opciones de Autocorrección) para que no cambie comillas, mayúsculas ni guiones.")]),
  new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun("Marcas de ayuda")] }),
  bullet([new TextRun({ text: "MI", font: MONO, size: SZ, bold: true, highlight: "yellow" }), ui("  Amarillo: en el original este acorde estaba entre dos letras (medio carácter), sobre un espacio o fuera del verso. Se ha colocado en la letra de la izquierda: comprueba si es correcto.")]),
  bullet([new TextRun({ text: "SOLRe7SOL", font: MONO, size: SZ, bold: true, highlight: "cyan" }), ui("  Turquesa: acordes pegados o que no cabían en su columna, o líneas en negrita que mezclan acordes con comas o punteos y por eso no se pueden anclar. Sepáralos con espacios y colócalos sobre su carácter; los punteos (0-6…) pueden ir en una línea aparte.")]),
  P([ui("Las marcas son solo una ayuda: puedes dejarlas o quitarlas, se ignoran al importar.")]),
  new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun("Al terminar")] }),
  P([ui("Envíame el Word corregido. Lo convertiré automáticamente en los datos de la aplicación, te enviaré el informe de cambios detectados y, tras tu visto bueno, sustituiré las fichas actuales.")]),
  P([ui("Equivalencias ya confirmadas: lam = La menor, rem = Re menor. Digitaciones de los 12 acordes del piloto: confirmadas.", { color: "666666" })]),
];

const body = [];
for (const s of model.songs) {
  body.push(new Paragraph({ children: [new PageBreak()] }));
  body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(s.title.toUpperCase())] }));
  body.push(new Paragraph({ children: [new TextRun({ text: `id: ${s.id} · original pág. ${s.pages.join("-")} · ${s.review} acordes marcados`, font: "Arial", size: 15, color: "8A8A8A" })],
    spacing: { before: 0, after: 200 } }));
  s.paras.forEach((p, i) => {
    if (p.k === "gap") { body.push(new Paragraph({ children: [new TextRun({ text: "", font: MONO, size: SZ })], spacing: { before: 0, after: 0 } })); return; }
    const runs = p.runs.map(r => new TextRun({ text: r.t, font: MONO, size: SZ, bold: p.k === "chd" || p.k === "ins" ? true : !!r.b,
      italics: !!r.i, ...(r.hl ? { highlight: r.hl } : {}) }));
    body.push(new Paragraph({ children: runs, spacing: { before: 0, after: 0, line: 240 }, alignment: AlignmentType.LEFT,
      keepNext: p.k === "chd", keepLines: true }));
  });
}

const doc = new Document({
  creator: "Cancionero Derecho Murcia", title: "Cancionero · corrección de acordes",
  styles: {
    default: { document: { run: { font: "Arial", size: 21 } } },
    paragraphStyles: [
      { id: "Title", name: "Title", basedOn: "Normal", run: { font: "Arial", size: 36, bold: true, color: "B91E29" }, paragraph: { spacing: { before: 0, after: 120 } } },
      { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: "Arial", size: 28, bold: true, color: "000000" }, paragraph: { spacing: { before: 0, after: 40 }, keepNext: true, outlineLevel: 0 } },
      { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: "Arial", size: 24, bold: true, color: "B91E29" }, paragraph: { spacing: { before: 200, after: 80 }, keepNext: true, outlineLevel: 1 } },
    ],
  },
  numbering: { config: [{ reference: "b", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 260 } } } }] }] },
  sections: [{
    properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 850, bottom: 850, left: 850, right: 850 } } },
    footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ children: ["Uso interno · pág. ", PageNumber.CURRENT], font: "Arial", size: 14, color: "8A8A8A" })] })] }) },
    children: [...intro, ...body],
  }],
});
Packer.toBuffer(doc).then(b => { fs.writeFileSync(process.argv[3], b); console.log("OK", process.argv[3], b.length); });
