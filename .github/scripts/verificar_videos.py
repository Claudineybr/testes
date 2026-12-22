#!/usr/bin/env python3
"""Confere os links de vídeo do catálogo (catalogo/videos.json).

Testa cada URL com um GET parcial (Range: bytes=0-102399, ~100 KB) e grava um relatório
JSON com os links que falharam. Sempre sai com código 0: o relatório vai para o resumo
e para o artefato do run, sem falhar o fluxo nem mandar aviso por email.

Uso: python3 .github/scripts/verificar_videos.py [--limite N] [--workers N] [--json arquivo]
"""
import argparse
import concurrent.futures
import json
import os
import sys
import time
import urllib.error
import urllib.request

VIDEOS = "catalogo/videos.json"
# Links já sabidos como quebrados (aguardando link novo). Eles continuam no relatório,
# mas não fazem o fluxo falhar de novo todo dia. Só link novo quebrado gera falha.
CONHECIDOS = ".github/videos_quebrados_conhecidos.json"
UA = "Mozilla/5.0 (compatible; ClauFlixVideoCheck/1.0)"
TIMEOUT = 30

# Tamanho do pedaço baixado de cada vídeo para conferir se ele responde.
# 1 KB era pouco: alguns servidores devolvem os primeiros bytes e falham depois.
TAMANHO_PEDACO = 100 * 1024  # 100 KB


def verificar(url):
    """Devolve (ok, motivo). Tenta duas vezes em falha de rede."""
    motivo = "falhou"
    for tentativa in range(2):
        req = urllib.request.Request(url, headers={
            "User-Agent": UA,
            "Range": f"bytes=0-{TAMANHO_PEDACO - 1}",
            "Referer": "https://testes-f1t.pages.dev/",
        }, method="GET")
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
                tipo = (r.headers.get("Content-Type") or "").lower()
                if r.status in (200, 206) and "text/html" not in tipo:
                    return True, ""
                return False, f"{r.status} {tipo or 'sem tipo'}"
        except urllib.error.HTTPError as erro:
            motivo = f"HTTP {erro.code}"
            if erro.code in (403, 429) and tentativa == 0:
                time.sleep(2)
                continue
            return False, motivo
        except Exception as erro:  # timeout, DNS, conexão recusada...
            motivo = type(erro).__name__
            if tentativa == 0:
                time.sleep(2)
    return False, motivo


def ler_conhecidos():
    try:
        with open(CONHECIDOS, encoding="utf-8") as f:
            dados = json.load(f)
        return set(dados) if isinstance(dados, dict) else set(dados)
    except Exception:
        return set()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limite", type=int, default=0, help="0 = todos")
    ap.add_argument("--workers", type=int, default=24)
    ap.add_argument("--json", default="videos_quebrados.json")
    ap.add_argument("--md", default="videos_quebrados.md")
    args = ap.parse_args()

    with open(VIDEOS, encoding="utf-8") as f:
        dados = json.load(f)
    itens = list(dados.items())
    if args.limite > 0:
        itens = itens[:args.limite]

    # Uma URL pode servir vários títulos: testa cada URL uma vez só.
    por_url = {}
    for link, url in itens:
        por_url.setdefault(url, []).append(link)

    resultados = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
        futuros = {pool.submit(verificar, url): url for url in por_url}
        for n, fut in enumerate(concurrent.futures.as_completed(futuros), 1):
            url = futuros[fut]
            ok, motivo = fut.result()
            if not ok:
                resultados[url] = motivo
            if n % 500 == 0:
                print(f"{n}/{len(por_url)} conferidos, {len(resultados)} URLs com problema", flush=True)

    quebrados = {}
    for url, motivo in resultados.items():
        for link in por_url[url]:
            quebrados[link] = {"url": url, "motivo": motivo}

    conhecidos = ler_conhecidos()
    novos = {l: i for l, i in quebrados.items() if l not in conhecidos}
    antigos = {l: i for l, i in quebrados.items() if l in conhecidos}

    relatorio = {
        "quando": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "total": len(itens),
        "urls": len(por_url),
        "quebrados": len(quebrados),
        "novos": len(novos),
        "conhecidos": len(antigos),
        "itens": quebrados,
        "itens_novos": novos,
    }
    with open(args.json, "w", encoding="utf-8") as f:
        json.dump(relatorio, f, ensure_ascii=False, indent=1)

    linhas = [
        f"## Vídeos quebrados: {len(quebrados)} de {len(itens)} ({len(novos)} novos)",
        "",
        f"Conferido em {relatorio['quando']} ({len(por_url)} URLs distintas, GET parcial de {TAMANHO_PEDACO // 1024} KB).",
        "",
    ]
    if novos:
        linhas += ["### Novos (precisam de link novo)", "", "| Título (link) | Motivo | URL |", "|---|---|---|"]
        for link, info in list(novos.items())[:200]:
            linhas.append(f"| `{link}` | {info['motivo']} | {info['url']} |")
        if len(novos) > 200:
            linhas.append("")
            linhas.append(f"… e mais {len(novos) - 200} títulos (veja o arquivo JSON do run).")
        linhas.append("")
    if antigos:
        linhas += ["### Já conhecidos (aguardando link novo)", "", "| Título (link) | Motivo | URL |", "|---|---|---|"]
        for link, info in list(antigos.items())[:200]:
            linhas.append(f"| `{link}` | {info['motivo']} | {info['url']} |")
        linhas.append("")
    if not quebrados:
        linhas.append("Todos os links responderam corretamente. ✅")
    md = "\n".join(linhas) + "\n"
    with open(args.md, "w", encoding="utf-8") as f:
        f.write(md)

    resumo = f"Vídeos quebrados: {len(quebrados)} de {len(itens)} ({len(novos)} novos, {len(antigos)} já conhecidos)."
    print(resumo)
    if quebrados:
        for link, info in list(quebrados.items())[:20]:
            print(f"::warning title=Vídeo quebrado::{link} — {info['motivo']}")
    passo = os.environ.get("GITHUB_STEP_SUMMARY")
    if passo:
        with open(passo, "a", encoding="utf-8") as f:
            f.write(md)
    return 0


if __name__ == "__main__":
    sys.exit(main())
