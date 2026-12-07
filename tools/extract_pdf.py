#!/usr/bin/env python3
"""Extrae letra y acordes del PDF original del cancionero.

Uso:  python3 tools/extract_pdf.py <pdf> <catalogo.json> <id1,id2,...> <dir_salida>

Para cada canción indicada (por id estable) lee sus páginas, reconstruye los
renglones con las coordenadas reales de cada glifo y ancla cada acorde al
carácter del verso situado bajo el borde izquierdo de su primer glifo.

Convención de anclaje (documentada en docs/ANCLAJE.md):
  i  índice 0-based del carácter en `text` (código Unicode, NFC).
     i < 0  -> |i| espacios antes del primer carácter del verso.
     i >= len(text) -> posición tras el final (i - len + 1 espacios).
  o  0 o 0.5: fracción de carácter. 0.5 = en el PDF el acorde empieza en la
     mitad del carácter i (efecto del centrado de líneas de distinta paridad).
  ch carácter esperado en text[i] ('' si fuera del verso).
  x,y coordenadas de origen (pt) del primer glifo del acorde en la página.
  d  desviación medida en caracteres respecto a la rejilla (control).
  r  True si requiere revisión humana; n = motivo.

No se corrige, transporta ni completa nada: el texto es literal.
"""
import json, re, sys, unicodedata, statistics
from collections import defaultdict
import pdfplumber

# Raíces españolas + alteraciones + sufijos vistos en el original.
CHORD_RE = re.compile(
    r"^(do|re|mi|fa|sol|la|si)(#|b|ß)?[a-zA-Zº°ª0-9#+/\-]*$", re.I)
# Tokens de un renglón de acordes que no son acordes pero se admiten.
AUX_RE = re.compile(r"^(\(\d+\)|\(n\)|x\d+|\(bis\)|\(tris\)|\[|\]|,|\.|-)$", re.I)


def is_chord(tok):
    t = tok.strip("()[],.")
    t = re.sub(r"\)?(\((\d+|n)\))+$", "", t).strip("()[],.")   # p. ej. «Lam)(3)», «Si7)(n)»
    return bool(t) and bool(CHORD_RE.match(t))


def norm(s):
    return unicodedata.normalize("NFC", s)


def page_lines(page):
    """Agrupa glifos en renglones por 'top' (tolerancia 1.5 pt)."""
    chars = [c for c in page.chars]
    chars.sort(key=lambda c: (round(c["top"], 1), c["x0"]))
    groups = []
    for c in chars:
        for g in groups:
            if abs(g["top"] - c["top"]) < 1.5:
                g["chars"].append(c)
                break
        else:
            groups.append({"top": c["top"], "chars": [c]})
    out = []
    for g in groups:
        cs = sorted(g["chars"], key=lambda c: c["x0"])
        text = norm("".join(c["text"] for c in cs))
        out.append({"top": g["top"], "chars": cs, "text": text})
    out.sort(key=lambda l: l["top"])
    return out


def style_of(c):
    f = c["fontname"].lower()
    return ("b" if "bold" in f else "") + ("i" if "italic" in f or "oblique" in f else "")


def classify(line):
    """header | footer | title | blank | chords | bold | text"""
    t = line["text"].strip()
    if not t:
        return "blank"
    fonts = {c["fontname"] for c in line["chars"] if c["text"].strip()}
    if any("TimesNewRoman" in f for f in fonts) and line["top"] < 95:
        return "title"
    if t.startswith("TUNA DE DERECHO DE MURCIA") and line["top"] < 45:
        return "header"
    if t == "TOPO" and line["top"] > 770:
        return "footer"
    styles = {style_of(c) for c in line["chars"] if c["text"].strip()}
    if styles and all("b" in s for s in styles):     # negrita (con o sin cursiva)
        toks = t.split()
        if toks and all(is_chord(x) or AUX_RE.match(x) for x in toks) and any(is_chord(x) for x in toks):
            return "chords"
        return "bold"
    return "text"


def words_of(line):
    """Tokens con x del primer glifo."""
    toks, cur = [], None
    for c in line["chars"]:
        if c["text"].isspace():
            if cur:
                toks.append(cur); cur = None
            continue
        if cur and c["x0"] - cur["x1"] > 1.0:
            toks.append(cur); cur = None
        if not cur:
            cur = {"t": "", "x0": c["x0"], "x1": c["x1"], "top": c["top"]}
        cur["t"] += c["text"]; cur["x1"] = c["x1"]
    if cur:
        toks.append(cur)
    return toks


def parts_of(line):
    """Segmenta un renglón por estilo; marca acordes en línea."""
    cs = line["chars"]
    # quitar espacios finales
    while cs and cs[-1]["text"].isspace():
        cs = cs[:-1]
    segs = []
    for c in cs:
        st = style_of(c) if c["text"].strip() else (segs[-1]["s"] if segs else "")
        if segs and segs[-1]["s"] == st:
            segs[-1]["t"] += c["text"]
        else:
            segs.append({"t": c["text"], "s": st})
    out = []
    for s in segs:
        p = {"t": norm(s["t"])}
        if "b" in s["s"]: p["b"] = 1
        if "i" in s["s"]: p["it"] = 1
        out.append(p)
    return out


def chord_tokens_in_text(text):
    return [t.strip("()[],.") for t in text.split() if is_chord(t)]


def anchor(ch_tok, lyric, page_no):
    cs = lyric["chars"]
    text = lyric["text"].rstrip()
    # Avance real entre glifos (no la anchura de caja, que es 5,98 frente a 6,00).
    adv = [b["x0"] - a["x0"] for a, b in zip(cs, cs[1:]) if b["x0"] > a["x0"]]
    cw = statistics.median(adv) if adv else (cs[0]["x1"] - cs[0]["x0"])
    x0 = cs[0]["x0"]
    pos = (ch_tok["x0"] - x0) / cw
    fl = int(pos // 1)
    r = pos - fl
    a = {"c": ch_tok["t"], "x": round(ch_tok["x0"], 2), "y": round(ch_tok["top"], 1)}
    notes = []
    if r < 0.2:
        i, o, d = fl, 0, r
    elif r > 0.8:
        i, o, d = fl + 1, 0, r - 1
    else:
        i, o, d = fl, 0.5, r - 0.5
        notes.append("medio carácter: entre «%s» y «%s»" % (
            text[fl] if 0 <= fl < len(text) else "∅",
            text[fl + 1] if 0 <= fl + 1 < len(text) else "∅"))
    a["i"] = i
    a["ch"] = text[i] if 0 <= i < len(text) else ""
    if o: a["o"] = o
    a["d"] = round(d, 2)
    if i < 0:
        notes.append("antes del inicio del verso (%d)" % i)
    elif i >= len(text):
        notes.append("después del final del verso (+%d)" % (i - len(text) + 1))
    elif text[i] == " ":
        notes.append("sobre espacio")
    if notes:
        a["r"] = True
        a["n"] = "; ".join(notes)
    return a


def extract_song(pdf, song):
    rows, title_found = [], None
    pages = song["pages"]
    for pno in pages:
        lines = page_lines(pdf.pages[pno - 1])
        kinds = [classify(l) for l in lines]
        k = 0
        while k < len(lines):
            l, kind = lines[k], kinds[k]
            if kind in ("header", "footer"):
                k += 1; continue
            if kind == "title":
                title_found = l["text"].strip(); k += 1; continue
            if kind == "blank":
                if rows and rows[-1]["k"] != "gap":
                    rows.append({"k": "gap"})
                k += 1; continue
            src = {"p": pno, "y": round(l["top"], 1)}
            if kind == "chords":
                # siguiente renglón no vacío
                j = k + 1
                while j < len(lines) and kinds[j] == "blank":
                    j += 1
                if j < len(lines) and kinds[j] in ("text", "bold") and lines[j]["top"] - l["top"] < 16:
                    lyr = lines[j]
                    text = lyr["text"].rstrip()
                    row = {"k": "verse", "text": text, "src": {"p": pno, "y": round(lyr["top"], 1)},
                           "chords": [anchor(t, lyr, pno) for t in words_of(l) if is_chord(t["t"])]}
                    aux = [t["t"] for t in words_of(l) if not is_chord(t["t"])]
                    if aux:
                        row["chord_aux"] = aux
                        row.setdefault("review", []).append("renglón de acordes con marcas: " + " ".join(aux))
                    parts = parts_of(lyr)
                    if len(parts) > 1 or parts[0].get("b") or parts[0].get("it"):
                        row["parts"] = parts
                    rows.append(row)
                    k = j + 1; continue
                rows.append({"k": "chords", "text": l["text"].strip(), "src": src,
                             "chords": [dict({"c": t["t"], "x": round(t["x0"], 2)}, **({} if is_chord(t["t"]) else {"aux": True}))
                                        for t in words_of(l)]})
                k += 1; continue
            parts = parts_of(l)
            text = "".join(p["t"] for p in parts)
            if kind == "bold":
                rows.append({"k": "instr", "text": text, "parts": parts, "src": src})
            else:
                row = {"k": "verse", "text": text, "src": src, "chords": []}
                if len(parts) > 1 or parts[0].get("b") or parts[0].get("it"):
                    row["parts"] = parts
                rows.append(row)
            k += 1
    while rows and rows[-1]["k"] == "gap":
        rows.pop()
    while rows and rows[0]["k"] == "gap":
        rows.pop(0)
    return title_found, rows


def main():
    pdf_path, cat_path, ids, outdir = sys.argv[1], sys.argv[2], sys.argv[3].split(","), sys.argv[4]
    cat = json.load(open(cat_path, encoding="utf-8"))
    pdf = pdfplumber.open(pdf_path)
    for s in cat["songs"]:
        if s["id"] not in ids:
            continue
        title, rows = extract_song(pdf, s)
        n = 0
        for r in rows:
            if r["k"] != "gap":
                n += 1
                r["id"] = "%s-%02d" % (s["id"], n)
        out = {"id": s["id"], "title": s["title"], "pdf_title": title,
               "source": {"pdf": "Cancionero Tuna de Derecho(2).pdf", "pages": s["pages"]},
               "rows": rows}
        json.dump(out, open("%s/%s.extract.json" % (outdir, s["id"]), "w", encoding="utf-8"),
                  ensure_ascii=False, indent=1)
        print(s["id"], title, len(rows), "renglones")


if __name__ == "__main__":
    main()
