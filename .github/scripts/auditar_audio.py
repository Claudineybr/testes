#!/usr/bin/env python3
"""Audita o idioma do áudio dos vídeos sem baixar o filme inteiro.

Como funciona:
  * lê os .html da raiz e pega o `contentUrl` (o .mp4);
  * via HTTP Range, lê só o cabeçalho do MP4 e o começo de cada `trak`
    (~100 KB por título, não os ~7 MB do `moov` inteiro);
  * lê a tag de idioma (`mdhd`) de cada faixa de áudio;
  * grava um JSON retomável com o status de cada título.

Status:
  pt          tem faixa de áudio em português (por/pt/ptb)
  original    tem áudio, mas nenhuma faixa em português
  indefinido  só faixas `und` (o arquivo não declara o idioma)
  sem_audio   o MP4 não tem faixa de áudio
  erro        não foi possível baixar/ler o índice

Uso:
  python3 .github/scripts/auditar_audio.py --host play-1.cnvods.com --workers 16
  python3 .github/scripts/auditar_audio.py --limite 2000       # em lotes
  python3 .github/scripts/auditar_audio.py --amostra 50        # teste rápido
  python3 .github/scripts/auditar_audio.py --refazer           # ignora o cache

O cache é `_auditoria_cnvods.json`: rodar de novo continua de onde parou.
"""

import argparse
import glob
import json
import os
import random
import re
import struct
import sys
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"
RX_VIDEO = re.compile(r'"contentUrl"\s*:\s*"([^"]+)"', re.I)
RX_DATASRC = re.compile(r'data-src="([^"]+)"', re.I)
SAIDA = "_auditoria_cnvods.json"
TRAVA = threading.Lock()


def baixar(url, inicio, fim, tentativas=3):
    """Baixa [inicio, fim] (inclusive), nunca mais que o pedido."""
    limite = fim - inicio + 1
    for i in range(tentativas):
        try:
            req = urllib.request.Request(url, headers={
                "User-Agent": UA,
                "Range": f"bytes={inicio}-{fim}",
                "Accept": "*/*",
            })
            with urllib.request.urlopen(req, timeout=45) as r:
                return r.read(limite)
        except Exception:
            if i == tentativas - 1:
                raise
            time.sleep(1.0 * (i + 1))
    return b""


def ler_cabecalho(url, off):
    """(size, type, hdr) do átomo que começa em off."""
    b = baixar(url, off, off + 15)
    if len(b) < 8:
        return None, None, 8
    size = struct.unpack(">I", b[0:4])[0]
    typ = b[4:8]
    hdr = 8
    if size == 1:
        if len(b) < 16:
            return None, typ, 16
        size = struct.unpack(">Q", b[8:16])[0]
        hdr = 16
    return size, typ, hdr


def atomos(dados, start, end):
    off = start
    while off + 8 <= end:
        size = struct.unpack(">I", dados[off:off + 4])[0]
        typ = dados[off + 4:off + 8]
        hdr = 8
        if size == 1:
            if off + 16 > end:
                break
            size = struct.unpack(">Q", dados[off + 8:off + 16])[0]
            hdr = 16
        elif size == 0:
            size = end - off
        if size < hdr:
            break
        yield off, size, typ, hdr
        off += size


def ler_mdhd(dados, off, hdr):
    p = off + hdr
    ver = dados[p]
    lp = p + (4 + 8 + 8 + 4 + 8 if ver == 1 else 4 + 4 + 4 + 4 + 4)
    if lp + 2 > len(dados):
        return None
    v = struct.unpack(">H", dados[lp:lp + 2])[0]
    return "".join(chr(((v >> s) & 0x1F) + 0x60) for s in (10, 5, 0))


def ler_trak(url, off, size):
    """Tipo (vide/soun) e idioma de um trak, lendo só o começo dele."""
    fim = min(off + size - 1, off + 32767)
    dados = baixar(url, off, fim)
    tipo = lang = None
    for o, s, t, h in atomos(dados, 8, len(dados)):
        if t != b"mdia":
            continue
        for o2, s2, t2, h2 in atomos(dados, o + h, min(o + s, len(dados))):
            if t2 == b"hdlr":
                tipo = dados[o2 + h2 + 8:o2 + h2 + 12].decode("latin1", "ignore")
            elif t2 == b"mdhd":
                lang = ler_mdhd(dados, o2, h2)
    return tipo, lang


def tamanho(url):
    try:
        req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=30) as r:
            n = int(r.headers.get("Content-Length") or 0)
            if n:
                return n
    except Exception:
        pass
    return 0


def achar_moov(url):
    """(offset, tamanho, header) do moov, pulando átomos grandes (mdat)."""
    total = tamanho(url)
    off = 0
    for _ in range(40):
        if total and off >= total:
            break
        size, typ, hdr = ler_cabecalho(url, off)
        if not size or typ is None:
            break
        if typ == b"moov":
            return off, size, hdr
        off += size
    return None


def auditar(url):
    try:
        moov = achar_moov(url)
        if not moov:
            return {"status": "erro", "motivo": "moov não encontrado"}
        moff, msize, mhdr = moov
        streams = []
        off = moff + mhdr
        fim_moov = moff + (msize or len(cab))
        while off + 8 <= fim_moov:
            size, typ, hdr = ler_cabecalho(url, off)
            if not size or typ is None:
                break
            if typ == b"trak":
                streams.append(ler_trak(url, off, size))
            off += size

        langs = [lang for tipo, lang in streams if tipo == "soun"]
        if not langs:
            return {"status": "sem_audio", "langs": []}
        if any(l in ("por", "pt", "ptb", "pob") for l in langs):
            return {"status": "pt", "langs": langs}
        if all(l in ("und", "", None) for l in langs):
            return {"status": "indefinido", "langs": langs}
        return {"status": "original", "langs": langs}
    except Exception as e:
        return {"status": "erro", "motivo": f"{type(e).__name__}: {e}"[:120]}


def url_do_html(caminho):
    try:
        txt = open(caminho, encoding="utf-8", errors="ignore").read()
    except OSError:
        return ""
    m = RX_VIDEO.search(txt) or RX_DATASRC.search(txt)
    return m.group(1) if m else ""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="play-1.cnvods.com", help="host do vídeo a auditar")
    ap.add_argument("--workers", type=int, default=16)
    ap.add_argument("--limite", type=int, default=0, help="processa no máximo N títulos")
    ap.add_argument("--amostra", type=int, default=0, help="audita N títulos aleatórios")
    ap.add_argument("--saida", default=SAIDA)
    ap.add_argument("--refazer", action="store_true", help="ignora o cache e refaz")
    args = ap.parse_args()

    cache = {}
    if os.path.exists(args.saida) and not args.refazer:
        try:
            cache = json.load(open(args.saida, encoding="utf-8"))
        except ValueError:
            cache = {}

    alvos = []
    for f in sorted(glob.glob("*.html")):
        if f in ("index.html", "serie.html", "404.html"):
            continue
        url = url_do_html(f)
        if not url or args.host.lower() not in url.lower():
            continue
        chave = f[:-5]
        if not args.refazer and chave in cache and cache[chave].get("status") != "erro":
            continue
        alvos.append((chave, url))

    if args.amostra:
        alvos = random.sample(alvos, min(args.amostra, len(alvos)))
    if args.limite:
        alvos = alvos[:args.limite]

    print(f"a auditar: {len(alvos)} | já no cache: {len(cache)} | host: {args.host}")
    if not alvos:
        return 0

    conta = {}
    inicio = time.time()
    with ThreadPoolExecutor(max_workers=args.workers) as ex:
        futs = {ex.submit(auditar, url): (chave, url) for chave, url in alvos}
        for i, fut in enumerate(as_completed(futs), 1):
            chave, url = futs[fut]
            res = fut.result()
            res["url"] = url
            with TRAVA:
                cache[chave] = res
                conta[res["status"]] = conta.get(res["status"], 0) + 1
            if i % 200 == 0:
                with TRAVA:
                    json.dump(cache, open(args.saida, "w", encoding="utf-8"),
                              ensure_ascii=False, indent=0, sort_keys=True)
                print(f"  {i}/{len(alvos)} | {conta} | {time.time() - inicio:.0f}s", flush=True)

    json.dump(cache, open(args.saida, "w", encoding="utf-8"),
              ensure_ascii=False, indent=0, sort_keys=True)
    print(f"resumo: {conta} | {time.time() - inicio:.0f}s | cache: {args.saida}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
