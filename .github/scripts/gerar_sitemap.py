#!/usr/bin/env python3
"""Gera o sitemap.xml com as rotas realmente publicadas.

As fichas de título (ex.: 473768.html) não são publicadas no Cloudflare Pages:
respondem 404. Por isso o sitemap lista apenas a home, que é a única rota
estável e indexável. As antigas partes sitemap-N.xml apontavam para essas
fichas inexistentes e foram removidas.

Uso: python3 .github/scripts/gerar_sitemap.py
"""
import os
from pathlib import Path

BASE = os.environ.get("SITE_URL", "https://testes-f1t.pages.dev").rstrip("/")
RAIZ = Path(__file__).resolve().parents[2]


def main():
    corpo = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        f"  <url><loc>{BASE}/</loc></url>",
        "</urlset>",
    ]
    (RAIZ / "sitemap.xml").write_text("\n".join(corpo) + "\n", encoding="utf-8")

    # Limpa partes de execuções anteriores (apontavam para fichas que dão 404).
    for antigo in RAIZ.glob("sitemap-*.xml"):
        antigo.unlink()

    print(f"sitemap.xml: 1 URL ({BASE}/)")


if __name__ == "__main__":
    main()
