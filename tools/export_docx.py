#!/usr/bin/env python3
"""Exporta el cancionero a un modelo de párrafos para el Word de corrección.

    python3 tools/export_docx.py > build/word_model.json
    node tools/make_docx.js build/word_model.json out.docx

Formato del Word (lo lee tools/import_docx.py):
  - Courier New 10 pt, alineación izquierda: 1 carácter = 1 columna.
  - Línea de acordes en NEGRITA justo encima de su verso; la columna del
    primer carácter de cada acorde = carácter del verso sobre el que va.
  - Un verso puede empezar con espacios para poder colocar acordes antes de él.
  - Resaltado amarillo: en el original el acorde estaba entre dos letras,
    sobre un espacio o fuera del verso. Turquesa: acordes pegados o que no
    cabían en su columna. El resaltado es solo una ayuda: se ignora al importar.
"""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from extract_pdf import is_chord

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOTS = re.compile(r"(?:SOL|Sol|sol|DO|Do|do|RE|Re|re|MI|Mi|mi|FA|Fa|fa|LA|La|la|SI|Si|si)")


def glued(tok):
    """Detecta símbolos pegados como «SOLRe7SOL»: dos o más raíces que empiezan en mayúscula."""
    core, n, pos = tok.strip("()[],."), 0, 0
    while pos < len(core):
        m = ROOTS.match(core, pos)
        if m and core[pos].isupper():
            n += 1; pos = m.end()
        else:
            pos += 1
    return n >= 2


def runs_from_parts(row, lead=0):
    out = [{"t": " " * lead}] if lead else []
    for p in row.get("parts") or [{"t": row["text"]}]:
        r = {"t": p["t"]}
        if p.get("b"): r["b"] = 1
        if p.get("it"): r["i"] = 1
        out.append(r)
    return out


def verse_paras(row):
    cs = sorted([c for c in row.get("chords", []) if "i" in c], key=lambda c: c["i"])
    if not cs:
        runs = runs_from_parts(row)
        toks = row["text"].split()
        nch = sum(1 for t in toks if is_chord(t))
        if nch >= 2 and nch * 2 >= len(toks):      # línea de acordes que el original no tiene toda en negrita
            for x in runs:
                if x["t"].strip(): x["hl"] = "cyan"
        return [{"k": "lyr", "runs": runs}]
    lead = max(0, -cs[0]["i"])
    runs, w, minc = [], 0, 0              # w = columnas escritas; minc = primera columna libre (deja un espacio)
    for c in cs:
        col = lead + c["i"]
        hl = "yellow" if c.get("r") else None
        if col < minc:                      # no cabe en su columna exacta
            col, hl = minc, "cyan"
        if glued(c["c"]):
            hl = "cyan"
        if col > w:
            runs.append({"t": " " * (col - w), "b": 1})
        runs.append({"t": c["c"], "b": 1, "hl": hl} if hl else {"t": c["c"], "b": 1})
        w = col + len(c["c"]); minc = w + 1
    return [{"k": "chd", "runs": runs}, {"k": "lyr", "runs": runs_from_parts(row, lead)}]


def chords_row_para(row):
    cs = sorted(row["chords"], key=lambda c: c["x"])
    if not cs:
        return {"k": "chd", "runs": [{"t": row["text"], "b": 1}]}
    x0, runs, w, minc = cs[0]["x"], [], 0, 0
    for c in cs:
        col = max(minc, round((c["x"] - x0) / 6.0))
        if col > w: runs.append({"t": " " * (col - w), "b": 1})
        runs.append({"t": c["c"], "b": 1, "hl": "cyan"} if glued(c["c"]) else {"t": c["c"], "b": 1})
        w = col + len(c["c"]); minc = w + 1   # incluye marcas (2), (n)… que no son acordes
    return {"k": "chd", "runs": runs}


def main():
    cat = json.load(open(os.path.join(ROOT, "private", "catalog.json"), encoding="utf-8"))
    songs = []
    for m in sorted(cat["songs"], key=lambda s: s["num"]):         # orden del PDF original
        p = os.path.join(ROOT, "private", "songs", m["id"] + ".json")
        if not os.path.exists(p):
            p = os.path.join(ROOT, "private", "extract_all", m["id"] + ".extract.json")
        s = json.load(open(p, encoding="utf-8"))
        paras = []
        for r in s["rows"]:
            if r["k"] == "gap": paras.append({"k": "gap"})
            elif r["k"] == "instr":
                runs = runs_from_parts(r)
                toks = r["text"].split()
                if sum(1 for t in toks if is_chord(t)) >= 2 and not r["text"].lstrip().lower().startswith(("introduc", "intoduc", "música", "musica")):
                    for x in runs: x["hl"] = "cyan"       # parece línea de acordes pero no se puede leer como tal
                paras.append({"k": "ins", "runs": runs})
            elif r["k"] == "chords": paras.append(chords_row_para(r))
            else: paras += verse_paras(r)
        nrev = sum(1 for r in s["rows"] for c in r.get("chords", []) if c.get("r"))
        songs.append({"id": m["id"], "title": m["title"], "pages": m["pages"], "group": m["group"], "pos": m["pos"],
                      "num": m["num"], "review": nrev, "paras": paras})
    json.dump({"songs": songs}, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
