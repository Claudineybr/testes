#!/usr/bin/env python3
"""Descobre a qualidade (resolução) de cada vídeo sem baixar o filme inteiro.

Como funciona:
  * lê os .html da raiz e pega o `contentUrl` (o .mp4) de cada título;
  * com poucas requisições HTTP Range, lê o índice do MP4 (átomos `moov`/`trak`)
    e o cabeçalho `tkhd` da faixa de vídeo, que guarda a largura e a altura;
  * grava `qualidades.json` (arquivo .html -> qualidade) e um cache retomável.

Para não fazer 170 mil leituras, os episódios são amostrados: mede o primeiro
episódio de cada temporada de cada série. O `gerar_home.py` usa essa medida
para os outros episódios da mesma temporada. Com `--todos-episodios` mede cada
arquivo (bem mais demorado).

Uso:
  python3 .github/scripts/detectar_qualidade.py --workers 48
  python3 .github/scripts/detectar_qualidade.py --amostra 20      # teste rápido
  python3 .github/scripts/detectar_qualidade.py --limite 2000     # em lotes
  python3 .github/scripts/detectar_qualidade.py --refazer         # ignora o cache

O cache é `_qualidade_videos.json`: rodar de novo continua de onde parou.
"""

import argparse
import glob
import json
import os
import re
import struct
import sys
import threading
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/124 Safari/537.36")
RX_VIDEO = re.compile(r'"contentUrl"\s*:\s*"([^"]+)"', re.I)
RX_DATASRC = re.compile(r'data-src="([^"]+)"', re.I)
RX_EP = re.compile(r"^(.+?)(?:s(\d+)e(\d+)|_t(?:p)?(\d+)e(?:p)?(\d+)|_(\d+)x(\d+))$", re.I)
SAIDA = "qualidades.json"
CACHE = "_qualidade_videos.json"
TRAVA = threading.Lock()

# Tamanho do primeiro pedaço lido de cada vídeo (cobre ftyp/free/moov de MP4 "faststart").
PEDACO_INICIAL = 128 * 1024
# Tamanho lido do começo do moov e de cada trak (tkhd + hdlr cabem com folga).
PEDACO_MOOV = 32 * 1024


def baixar(url, inicio, fim, tentativas=3):
    """Baixa [inicio, fim] (inclusive) e o tamanho total, se o servidor informar."""
    limite = fim - inicio + 1
    for i in range(tentativas):
        try:
            req = urllib.request.Request(url, headers={
                "User-Agent": UA,
                "Range": f"bytes={inicio}-{fim}",
                "Accept": "*/*",
            })
            with urllib.request.urlopen(req, timeout=45) as r:
                dados = r.read(limite)
                total = 0
                faixa = r.headers.get("Content-Range") or ""
                m = re.search(r"/(\d+)$", faixa)
                if m:
                    total = int(m.group(1))
                elif r.status == 200:
                    total = int(r.headers.get("Content-Length") or 0)
                return dados, total
        except Exception:
            if i == tentativas - 1:
                raise
            time.sleep(1.0 * (i + 1))
    return b"", 0


def cabecalho(dados, off):
    """(size, type, hdr) do átomo que começa em off dentro de `dados`."""
    if off + 8 > len(dados):
        return None, None, 8
    size = struct.unpack(">I", dados[off:off + 4])[0]
    typ = dados[off + 4:off + 8]
    hdr = 8
    if size == 1:
        if off + 16 > len(dados):
            return None, typ, 16
        size = struct.unpack(">Q", dados[off + 8:off + 16])[0]
        hdr = 16
    elif size == 0:
        size = len(dados) - off
    return size, typ, hdr


def atomos(dados, start, end):
    off = start
    while off + 8 <= end:
        size, typ, hdr = cabecalho(dados, off)
        if not size or not typ or size < hdr:
            break
        yield off, size, typ, hdr
        off += size


def ler_tkhd(dados, off, size, hdr):
    """Largura e altura do tkhd (16.16 fixo nos últimos 8 bytes do átomo)."""
    if size - hdr < 8:
        return None
    p = off + size - 8
    if p + 8 > len(dados):
        return None
    largura, altura = struct.unpack(">II", dados[p:p + 8])
    return largura / 65536.0, altura / 65536.0


def medidas_do_trak(dados, off, size, hdr):
    """(tipo, largura, altura) lendo o começo do trak."""
    tipo = None
    medidas = None
    for o, s, t, h in atomos(dados, off + hdr, min(off + size, len(dados))):
        if t == b"tkhd":
            medidas = ler_tkhd(dados, o, s, h)
        elif t == b"mdia":
            for o2, s2, t2, h2 in atomos(dados, o + h, min(o + s, len(dados))):
                if t2 == b"hdlr" and o2 + h2 + 12 <= len(dados):
                    tipo = dados[o2 + h2 + 8:o2 + h2 + 12].decode("latin1", "ignore")
                    break
        if tipo is not None and medidas is not None:
            break
    return tipo, medidas


def rotulo(largura, altura):
    """Nome curto da qualidade a partir do menor lado (1080p, 720p, 4K...)."""
    base = int(round(min(largura, altura)))
    if base >= 1800:
        return "4K"
    if base >= 1300:
        return "1440p"
    if base >= 1000:
        return "1080p"
    if base >= 700:
        return "720p"
    if base >= 450:
        return "480p"
    if base >= 330:
        return "360p"
    if base >= 220:
        return "240p"
    return ""


def qualidade(url):
    try:
        inicio, total = baixar(url, 0, PEDACO_INICIAL - 1)
        if not inicio:
            return {"q": "", "erro": "sem resposta"}
        if total and len(inicio) >= total:
            # Servidor ignorou o Range e mandou o arquivo inteiro: segue com ele.
            inicio = inicio
        # Acha o moov no primeiro pedaço (MP4 "faststart") ou caminha pelos átomos.
        moff = msize = mhdr = None
        off = 0
        for _ in range(40):
            size, typ, hdr = cabecalho(inicio, off)
            if not size or typ is None:
                break
            if typ == b"moov":
                moff, msize, mhdr = off, size, hdr
                break
            if off + size > len(inicio):
                break
            off += size
        if moff is not None:
            # Lê só o começo do moov (cabeçalho do moov + primeiras faixas).
            dados, _ = baixar(url, moff, min(moff + PEDACO_MOOV - 1, moff + msize - 1))
        else:
            # moov depois do primeiro pedaço (arquivo sem faststart): vai pelo tamanho.
            off = 0
            for _ in range(40):
                if total and off >= total:
                    break
                size, typ, hdr = cabecalho(inicio, off) if off + 16 <= len(inicio) else (None, None, 8)
                if size is None:
                    h, _ = baixar(url, off, off + 15)
                    size, typ, hdr = cabecalho(h, 0)
                if not size or typ is None:
                    break
                if typ == b"moov":
                    moff, msize, mhdr = off, size, hdr
                    break
                off += size
            if moff is None:
                return {"q": "", "erro": "moov não encontrado"}
            dados, _ = baixar(url, moff, min(moff + PEDACO_MOOV - 1, moff + msize - 1))
        if not dados:
            return {"q": "", "erro": "moov vazio"}

        # Percorre os filhos do moov e lê o tkhd da primeira faixa de vídeo.
        base = mhdr
        while base + 8 <= len(dados):
            size, typ, hdr = cabecalho(dados, base)
            if not size or typ is None:
                break
            if typ == b"trak":
                tipo, medidas = medidas_do_trak(dados, base, size, hdr)
                if tipo is None or medidas is None:
                    pedaco, _ = baixar(url, moff + base, moff + base + PEDACO_MOOV - 1)
                    tipo, medidas = medidas_do_trak(pedaco, 0, size, hdr)
                if tipo == "vide" and medidas:
                    largura, altura = medidas
                    if largura > 0 and altura > 0:
                        return {"q": rotulo(largura, altura),
                                "largura": round(largura), "altura": round(altura)}
            base += size
        return {"q": "", "erro": "sem faixa de vídeo no índice"}
    except Exception as e:
        return {"q": "", "erro": f"{type(e).__name__}: {e}"[:120]}


def url_do_html(caminho):
    try:
        txt = open(caminho, encoding="utf-8", errors="ignore").read()
    except OSError:
        return ""
    m = RX_VIDEO.search(txt) or RX_DATASRC.search(txt)
    return m.group(1) if m else ""


def chave_de_episodio(base):
    """(série, temporada) de um nome de arquivo de episódio; None para filme."""
    m = RX_EP.match(base)
    if not m:
        return None
    temporada = int(m.group(2) or m.group(4) or m.group(6) or 1)
    return m.group(1).lower(), temporada


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--workers", type=int, default=48)
    ap.add_argument("--limite", type=int, default=0, help="processa no máximo N arquivos")
    ap.add_argument("--amostra", type=int, default=0, help="testa N arquivos aleatórios")
    ap.add_argument("--saida", default=SAIDA)
    ap.add_argument("--cache", default=CACHE)
    ap.add_argument("--refazer", action="store_true", help="ignora o cache e refaz")
    ap.add_argument("--todos-episodios", action="store_true",
                    help="mede cada episódio (padrão: só o primeiro de cada temporada)")
    args = ap.parse_args()

    cache = {}
    if os.path.exists(args.cache) and not args.refazer:
        try:
            cache = json.load(open(args.cache, encoding="utf-8"))
        except ValueError:
            cache = {}

    arquivos = {}
    for f in sorted(glob.glob("*.html")):
        base = f[:-5]
        if base in ("index", "serie", "404"):
            continue
        url = url_do_html(f)
        if url:
            arquivos[base] = url

    # Amostra de episódios: o primeiro de cada temporada de cada série.
    alvos = {}
    vistos = set()
    for base in sorted(arquivos):
        ep = chave_de_episodio(base)
        if ep and not args.todos_episodios:
            if ep in vistos:
                continue
            vistos.add(ep)
        alvos[base] = arquivos[base]

    pendentes = [b for b in alvos if args.refazer or b not in cache or cache[b].get("erro")]
    if args.amostra:
        import random
        pendentes = random.sample(pendentes, min(args.amostra, len(pendentes)))
    if args.limite:
        pendentes = pendentes[:args.limite]

    print(f"arquivos com vídeo: {len(arquivos)} | alvos nesta rodada: {len(alvos)} | "
          f"a medir agora: {len(pendentes)} | no cache: {len(cache)}")
    if pendentes:
        conta = {}
        inicio = time.time()
        with ThreadPoolExecutor(max_workers=args.workers) as ex:
            futs = {ex.submit(qualidade, alvos[b]): b for b in pendentes}
            for i, fut in enumerate(as_completed(futs), 1):
                b = futs[fut]
                res = fut.result()
                res["url"] = alvos[b]
                res["quando"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
                with TRAVA:
                    cache[b] = res
                    chave = res.get("q") or ("erro" if res.get("erro") else "sem")
                    conta[chave] = conta.get(chave, 0) + 1
                if i % 200 == 0:
                    with TRAVA:
                        json.dump(cache, open(args.cache, "w", encoding="utf-8"),
                                  ensure_ascii=False, indent=0, sort_keys=True)
                    print(f"  {i}/{len(pendentes)} | {conta} | {time.time() - inicio:.0f}s", flush=True)
        json.dump(cache, open(args.cache, "w", encoding="utf-8"),
                  ensure_ascii=False, indent=0, sort_keys=True)
        print(f"resumo desta rodada: {conta} | {time.time() - inicio:.0f}s")

    # Só o que tem qualidade medida vai para o site; erro fica no cache para nova tentativa.
    saida = {}
    for base, info in cache.items():
        if info.get("q"):
            saida[base + ".html"] = {"q": info["q"], "largura": info.get("largura", 0),
                                     "altura": info.get("altura", 0)}
    json.dump(saida, open(args.saida, "w", encoding="utf-8"),
              ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    print(f"{args.saida}: {len(saida)} arquivos com qualidade | cache: {args.cache}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
