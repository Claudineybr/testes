#!/usr/bin/env python3
"""Deixa os HTMLs importados do repo rede com a autoria/SEO do site próprio.

O repo rede entrega páginas com canonical/hreflang para redetoons.cards, o
beacon da Cloudflare de outra conta e links "voltar" para fora do site. Este
script:
  - garante um canonical próprio em TODA página (cria se não existir e troca
    qualquer canonical externo pelo domínio do site);
  - remove hreflang para redetoons.cards e o beacon da Cloudflare;
  - aponta o link "voltar" (class="back") e qualquer href para redetoons.cards
    para a raiz do site;
  - completa rel="noopener noreferrer" em target="_blank" e alt que faltam.

Uso: python3 .github/scripts/corrigir_htmls.py --aplicar
"""
import re
import sys
from pathlib import Path

SITE = "https://testes-f1t.pages.dev"
IGNORAR = {"index.html", "serie.html", "404.html"}

# Qualquer <link rel="canonical" ...> (atributos em qualquer ordem).
RE_CANON_ANY = re.compile(r'<link\b[^>]*\brel\s*=\s*["\']canonical["\'][^>]*>', re.I)
RE_HREFLANG = re.compile(
    r'[ \t]*<link\b[^>]*\brel\s*=\s*["\']alternate["\'][^>]*\bhreflang\s*=\s*["\'][^"\']+["\'][^>]*>\s*\n?',
    re.I,
)
RE_CF = re.compile(r'[ \t]*<script[^>]*static\.cloudflareinsights\.com[^>]*>\s*</script>\s*\n?', re.I)
RE_BACK_A = re.compile(r'<a\b[^>]*\bclass\s*=\s*["\'][^"\']*\bback\b[^"\']*["\'][^>]*>', re.I)
RE_HREF_RED = re.compile(r'(<a\b[^>]*\bhref\s*=\s*)["\']https://redetoons\.cards[^"\']*["\']', re.I)
RE_A = re.compile(r'<a\b[^>]*>', re.I)
RE_IMG = re.compile(r'<img\b[^>]*>', re.I)
RE_LD_NAME = re.compile(r'"name"\s*:\s*"((?:[^"\\]|\\.)*)"')
RE_HEAD_END = re.compile(r'</head>', re.I)


def limpar_nome(raw):
    nome = raw.replace('\\"', '"').replace("\\/", "/")
    nome = re.sub(r"\s*[-–—|]\s*🍿?Clau\s*$", "", nome, flags=re.I)
    nome = re.sub(r"\s*[-–—]\s*S\d+E\d+.*$", "", nome, flags=re.I)
    return nome.strip() or "Capa do título"


def canonico(stem):
    return f'<link rel="canonical" href="{SITE}/{stem}">'


def processar(p):
    texto = p.read_text(encoding="utf-8", errors="replace")
    original = texto
    stem = p.stem
    stats = {"canon": 0, "hreflang": 0, "cf": 0, "back": 0, "rel": 0, "alt": 0}
    link = canonico(stem)

    if RE_CANON_ANY.search(texto):
        texto, n = RE_CANON_ANY.subn(link, texto)
        stats["canon"] += n
    elif RE_HEAD_END.search(texto):
        texto = RE_HEAD_END.sub(link + "\n</head>", texto, count=1)
        stats["canon"] += 1

    texto, n = RE_HREFLANG.subn("", texto); stats["hreflang"] += n
    texto, n = RE_CF.subn("", texto); stats["cf"] += n

    def ajustar_back(m):
        tag = m.group(0)
        novo = re.sub(r'(\bhref\s*=\s*)["\'][^"\']*["\']', r'\1"/"', tag, count=1, flags=re.I)
        if novo == tag:
            novo = tag[:-1].rstrip() + ' href="/">'
        stats["back"] += 1
        return novo

    texto = RE_BACK_A.sub(ajustar_back, texto)
    texto, n = RE_HREF_RED.subn(r'\1"/"', texto); stats["back"] += n

    def ajustar_a(m):
        tag = m.group(0)
        if re.search(r'target\s*=\s*"_blank"', tag, re.I) and not re.search(r"\brel\s*=", tag, re.I):
            stats["rel"] += 1
            return tag[:-1].rstrip() + ' rel="noopener noreferrer">'
        return tag

    texto = RE_A.sub(ajustar_a, texto)

    m = RE_LD_NAME.search(texto)
    alt_txt = limpar_nome(m.group(1)) if m else ""
    if not alt_txt:
        mt = re.search(r"<title>(.*?)</title>", texto, re.S | re.I)
        alt_txt = limpar_nome(mt.group(1)) if mt else "Capa do título"
    alt_esc = (alt_txt.replace("&", "&amp;").replace('"', "&quot;")
               .replace("<", "&lt;").replace(">", "&gt;"))

    def ajustar_img(m):
        tag = m.group(0)
        if re.search(r"\balt\s*=", tag, re.I):
            return tag
        stats["alt"] += 1
        return tag[:-1].rstrip() + f' alt="{alt_esc}">'

    texto = RE_IMG.sub(ajustar_img, texto)
    return texto, stats, texto != original


def main():
    aplicar = "--aplicar" in sys.argv
    arquivos = sorted(p for p in Path(".").glob("*.html") if p.name not in IGNORAR)
    total = {"arquivos": 0, "canon": 0, "hreflang": 0, "cf": 0, "back": 0, "rel": 0, "alt": 0}
    for p in arquivos:
        try:
            novo, stats, mudou = processar(p)
        except Exception as e:
            print(f"ERRO {p}: {e}")
            continue
        if mudou:
            total["arquivos"] += 1
            for k in stats:
                total[k] += stats[k]
            if aplicar:
                p.write_text(novo, encoding="utf-8")
    print(("APLICADO" if aplicar else "DRY-RUN"), total)


if __name__ == "__main__":
    main()
