#!/usr/bin/env python3
"""Importa el Word de corrección y genera los datos de las canciones.

    python3 tools/import_docx.py corregido.docx [--apply]

Sin --apply: escribe build/import/<id>.json y build/INFORME_IMPORTACION.md
(cambios frente a los datos actuales y avisos). Con --apply: además copia las
canciones a data/songs/ con revisión +1 y origen «word».

Reglas de lectura (ver portada del Word):
  - Párrafo «id: <id>» bajo cada título = inicio de canción.
  - Línea de acordes = párrafo todo en negrita cuyas palabras son acordes.
  - Si la sigue un párrafo de letra, cada acorde se ancla al carácter de la
    misma columna (los espacios iniciales del verso permiten acordes previos).
  - Otro párrafo en negrita = indicación (Introducción, [Instrumental]…).
  - Párrafo vacío = separación de estrofa.
"""
import json, os, re, sys, unicodedata, difflib
import docx
from docx.enum.text import WD_ALIGN_PARAGRAPH

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
from extract_pdf import is_chord, AUX_RE  # misma definición de acorde que la extracción

ID_RE = re.compile(r"^id:\s*([a-z0-9-]+)")
MONO = ("Courier New", "Courier")


def nfc(s):
    return unicodedata.normalize("NFC", s)


def para_runs(p):
    out = []
    for r in p.runs:
        t = nfc(r.text)
        if not t:
            continue
        out.append({"t": t, "b": bool(r.bold), "i": bool(r.italic), "font": r.font.name})
    return out


def read(path):
    d = docx.Document(path)
    songs, cur, warns = {}, None, []
    for p in d.paragraphs:
        text = nfc(p.text)
        m = ID_RE.match(text.strip())
        if m:
            cur = {"id": m.group(1), "paras": []}
            if cur["id"] in songs:
                warns.append("id repetido: %s" % cur["id"])
            songs[cur["id"]] = cur
            continue
        if cur is None or (p.style is not None and p.style.name.lower().startswith(("heading", "title", "título"))):
            continue
        runs = para_runs(p)
        if "\t" in text:
            warns.append("%s: tabulador en «%s» (sustituido por un espacio; revisa la alineación)" % (cur["id"], text.strip()[:40]))
            for r in runs: r["t"] = r["t"].replace("\t", " ")
        if p.alignment not in (None, WD_ALIGN_PARAGRAPH.LEFT) and text.strip():
            warns.append("%s: párrafo no alineado a la izquierda: «%s»" % (cur["id"], text.strip()[:40]))
        fonts = {r["font"] for r in runs if r["font"] and r["t"].strip()}
        if fonts - set(MONO):
            warns.append("%s: fuente distinta de Courier New (%s) en «%s»" % (cur["id"], ", ".join(sorted(fonts)), text.strip()[:40]))
        cur["paras"].append(runs)
    return songs, warns


def classify(runs):
    t = "".join(r["t"] for r in runs)
    if not t.strip():
        return "gap"
    allbold = all(r["b"] for r in runs if r["t"].strip())
    if allbold:
        toks = t.split()
        if any(is_chord(x) for x in toks) and all(is_chord(x) or AUX_RE.match(x) for x in toks):
            return "chd"
        return "ins"
    return "lyr"


def parts_of(runs):
    parts = []
    for r in runs:
        st = (r["b"], r["i"])
        if parts and (bool(parts[-1].get("b")), bool(parts[-1].get("it"))) == st:
            parts[-1]["t"] += r["t"]
        else:
            p = {"t": r["t"]}
            if r["b"]: p["b"] = 1
            if r["i"]: p["it"] = 1
            parts.append(p)
    return parts


def strip_runs(runs, lead):
    """Quita `lead` caracteres iniciales y los espacios finales."""
    out, skip = [], lead
    for r in runs:
        t = r["t"]
        if skip:
            k = min(skip, len(t)); t = t[k:]; skip -= k
        if t:
            out.append(dict(r, t=t))
    while out and out[-1]["t"].rstrip() != out[-1]["t"]:
        out[-1]["t"] = out[-1]["t"].rstrip()
        if not out[-1]["t"]: out.pop()
    return out


def tokens(line):
    return [(m.start(), m.group(0)) for m in re.finditer(r"\S+", line)]


def build_song(sid, paras):
    rows, k, n = [], 0, 0
    nid = lambda: "%s-%02d" % (sid, n)
    while k < len(paras):
        runs = paras[k]; kind = classify(runs); line = "".join(r["t"] for r in runs)
        if kind == "gap":
            if rows and rows[-1]["k"] != "gap": rows.append({"k": "gap"})
            k += 1; continue
        n += 1
        if kind == "chd":
            nxt = paras[k + 1] if k + 1 < len(paras) else None
            if nxt is not None and classify(nxt) == "lyr":
                lyr = "".join(r["t"] for r in nxt)
                lead = len(lyr) - len(lyr.lstrip(" "))
                lr = strip_runs(nxt, lead)
                text = "".join(r["t"] for r in lr)
                row = {"k": "verse", "id": nid(), "text": text, "src": {"word": True}, "chords": []}
                for col, tok in tokens(line):
                    if not is_chord(tok):
                        row.setdefault("chord_aux", []).append(tok); continue
                    i = col - lead
                    row["chords"].append({"c": tok, "i": i, "ch": text[i] if 0 <= i < len(text) else ""})
                parts = parts_of(lr)
                if len(parts) > 1 or parts[0].get("b") or parts[0].get("it"):
                    row["parts"] = parts
                rows.append(row); k += 2; continue
            rows.append({"k": "chords", "id": nid(), "text": line.strip(), "src": {"word": True},
                         "chords": [dict({"c": t, "col": c, "x": c * 6.0}, **({} if is_chord(t) else {"aux": True})) for c, t in tokens(line)]})
            k += 1; continue
        lr = strip_runs(runs, len(line) - len(line.lstrip(" ")) if kind == "lyr" else 0)
        text = "".join(r["t"] for r in lr)
        if kind == "ins":
            rows.append({"k": "instr", "id": nid(), "text": text, "parts": parts_of(lr), "src": {"word": True}})
        else:
            row = {"k": "verse", "id": nid(), "text": text, "src": {"word": True}, "chords": []}
            parts = parts_of(lr)
            if len(parts) > 1 or parts[0].get("b") or parts[0].get("it"):
                row["parts"] = parts
            rows.append(row)
        k += 1
    while rows and rows[-1]["k"] == "gap": rows.pop()
    return rows


def current(sid):
    for p in (os.path.join(ROOT, "private", "songs", sid + ".json"), os.path.join(ROOT, "private", "extract_all", sid + ".extract.json")):
        if os.path.exists(p):
            return json.load(open(p, encoding="utf-8"))
    return None


def normalize(rows):
    """Quita la sangría inicial de los versos (los espacios iniciales del PDF son maquetación)
    y desplaza los anclajes en consecuencia: misma posición visual, misma representación que el Word."""
    out = []
    for r in rows:
        t = r.get("text", "")
        if r["k"] == "verse" and t[:1] == " ":
            lead = len(t) - len(t.lstrip(" "))
            r = dict(r, text=t.lstrip(" "), chords=[dict(c, i=c["i"] - lead) if "i" in c else c for c in r.get("chords", [])])
            if r.get("parts"):
                ps, skip = [], lead
                for p in r["parts"]:
                    k = min(skip, len(p["t"])); skip -= k
                    if p["t"][k:]: ps.append(dict(p, t=p["t"][k:]))
                r["parts"] = ps if (len(ps) > 1 or ps[0].get("b") or ps[0].get("it")) else None
        out.append(r)
    return out


def sig(rows):
    out = []
    for r in rows:
        if r["k"] == "gap": continue
        out.append((r["k"], r.get("text", ""), tuple((c["c"], c.get("i"), c.get("o", 0)) for c in r.get("chords", []) if "i" in c)))
    return out


def diff_song(old, new):
    a, b = sig(normalize(old["rows"])), sig(new)
    lines, same_half = [], [0]
    sm = difflib.SequenceMatcher(a=[x[1] for x in a], b=[x[1] for x in b], autojunk=False)
    for op, i1, i2, j1, j2 in sm.get_opcodes():
        if op == "equal":
            for x, y in zip(a[i1:i2], b[j1:j2]):
                if x[2] != y[2] and [(c, i) for c, i, o in x[2]] == [(c, i) for c, i, o in y[2]]:
                    same_half[0] += sum(1 for c, i, o in x[2] if o)   # sin tocar: el ½ queda en la letra de la izquierda
                elif x[2] != y[2]:
                    fa = ", ".join("%s@%d%s" % (c, i, "½" if o else "") for c, i, o in x[2]) or "—"
                    fb = ", ".join("%s@%d" % (c, i) for c, i, o in y[2]) or "—"
                    lines.append("- acordes en «%s»: %s → **%s**" % (y[1][:50], fa, fb))
        else:
            for x in a[i1:i2]: lines.append("- quitado: «%s»" % x[1][:60])
            for y in b[j1:j2]: lines.append("- añadido/cambiado: «%s»" % y[1][:60])
    if same_half[0]:
        lines.append("- %d acordes de medio carácter sin mover: quedan sobre la letra de la izquierda (posición del Word)." % same_half[0])
    return lines


def main():
    src, apply = sys.argv[1], "--apply" in sys.argv
    cat = {s["id"]: s for s in json.load(open(os.path.join(ROOT, "private", "catalog.json"), encoding="utf-8"))["songs"]}
    al = json.load(open(os.path.join(ROOT, "private", "chords.json"), encoding="utf-8"))["aliases"]
    songs, warns = read(src)
    outdir = os.path.join(ROOT, "private", "build", "import"); os.makedirs(outdir, exist_ok=True)
    rep = ["# Informe de importación del Word", "", "Archivo: `%s`" % os.path.basename(src), ""]
    missing = [s for s in cat if s not in songs]
    unknown = [s for s in songs if s not in cat]
    rep += ["Canciones leídas: **%d** de 66." % len([s for s in songs if s in cat])]
    if missing: rep.append("Faltan: " + ", ".join(missing))
    if unknown: rep.append("Ids desconocidos (ignorados): " + ", ".join(unknown))
    nchg, nsyms = 0, set()
    body = []
    for sid in sorted(songs, key=lambda s: cat.get(s, {}).get("num", 999)):
        if sid not in cat: continue
        rows = build_song(sid, songs[sid]["paras"])
        for r in rows:
            for c in r.get("chords", []): nsyms.add(c["c"])
            if r.get("chord_aux"): warns.append("%s: marcas no reconocidas como acordes en «%s»: %s" % (sid, r["text"][:40], " ".join(r["chord_aux"])))
        old = current(sid)
        rev = (old or {}).get("revision", 0) + 1
        new = {"id": sid, "title": cat[sid]["title"], "source": {"pdf": "Cancionero Tuna de Derecho(2).pdf", "pages": cat[sid]["pages"], "word": os.path.basename(src)},
               "revision": rev, "status": "corregido-word", "validated": True,
               "notes": "Acordes colocados por el responsable en el Word de corrección.", "rows": rows}
        json.dump(new, open(os.path.join(outdir, sid + ".json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        ch = diff_song(old, rows) if old else ["- canción nueva"]
        nchg += len(ch)
        if ch: body += ["## %s" % cat[sid]["title"], ""] + ch + [""]
        if apply:
            json.dump(new, open(os.path.join(ROOT, "private", "songs", sid + ".json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    unk = sorted(s for s in nsyms if s not in al)
    rep += ["Cambios detectados: **%d**." % nchg, "", "## Avisos", ""] + (["- " + w for w in warns] or ["- ninguno"]) + [""]
    rep += ["## Símbolos sin digitación asignada (%d)" % len(unk), "", ", ".join("`%s`" % s for s in unk) or "ninguno", "", "# Cambios por canción", ""] + body
    open(os.path.join(ROOT, "private", "build", "INFORME_IMPORTACION.md"), "w", encoding="utf-8").write("\n".join(rep) + "\n")
    print("OK canciones=%d cambios=%d avisos=%d aplicado=%s" % (len(songs), nchg, len(warns), apply))


if __name__ == "__main__":
    main()
