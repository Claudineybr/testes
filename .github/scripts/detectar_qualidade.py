#!/usr/bin/env python3
"""Descobre a qualidade (resolução) de cada vídeo sem baixar o filme inteiro.

Como funciona:
  * lê os .html da raiz e pega o `contentUrl` (o .mp4) de cada título;
  * com poucas requisições HTTP Range, lê o índice do vídeo e a resolução:
      - MP4: átomos `moov`/`trak` e o cabeçalho `tkhd` (largura x altura);
      - MKV: elementos EBML `Tracks`/`Video` (`PixelWidth`/`PixelHeight`);
      - TS: tabelas PAT/PMT e o SPS do H.264;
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

O cache é `_qualidade_videos.json`: rodar de novo continua de onde parou
(entradas sem qualidade são tentadas de novo).
"""

import argparse
import glob
import json
import os
import re
import ssl
import struct
import sys
import threading
import time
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
SSL_SEM_VERIFICAR = ssl._create_unverified_context()

# Tamanho do primeiro pedaço lido de cada vídeo (cobre ftyp/free/moov de MP4 "faststart").
PEDACO_INICIAL = 128 * 1024
# Tamanho lido do começo do moov e de cada trak (tkhd + hdlr cabem com folga).
PEDACO_MOOV = 32 * 1024
# Quanto do fim do arquivo é lido quando o moov não aparece no começo.
PEDACO_FIM = 8 * 1024 * 1024
# Quanto é lido para achar as faixas de MKV e o SPS de TS.
PEDACO_FAIXAS = 4 * 1024 * 1024


def normalizar_url(url):
    url = (url or "").strip()
    if url.startswith("//"):
        return "https:" + url
    if url and "://" not in url:
        return "https://" + url
    return url


def baixar(url, inicio, fim, tentativas=3):
    """Baixa [inicio, fim] (inclusive) e o tamanho total, se o servidor informar."""
    limite = fim - inicio + 1
    for i in range(tentativas):
        try:
            req = urllib.request.Request(url, headers={
                "User-Agent": UA,
                "Range": f"bytes={inicio}-{fim}",
                "Accept": "*/*",
                "Referer": "https://testes-f1t.pages.dev/",
            })
            with urllib.request.urlopen(req, timeout=45, context=SSL_SEM_VERIFICAR) as r:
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
    if base >= 200:
        return "240p"
    return "144p"


def resposta(largura, altura):
    if largura > 0 and altura > 0:
        return {"q": rotulo(largura, altura), "largura": round(largura), "altura": round(altura)}
    return None


# ---------------------------------------------------------------------------
# MKV (Matroska): elementos EBML até Tracks > TrackEntry > Video > PixelWidth/Height
# ---------------------------------------------------------------------------
ID_SEGMENTO = 0x18538067
ID_FAIXAS = 0x1654AE6B
ID_ENTRADA = 0xAE
ID_VIDEO = 0xE0
ID_LARGURA = 0xB0
ID_ALTURA = 0xBA
CONTEINERES = {ID_SEGMENTO, ID_FAIXAS, ID_ENTRADA, ID_VIDEO}


def ebml_id(dados, p):
    if p >= len(dados):
        return None, 0
    b = dados[p]
    if b == 0:
        return None, 0
    tamanho = 1
    mascara = 0x80
    while tamanho <= 4 and not (b & mascara):
        mascara >>= 1
        tamanho += 1
    if tamanho > 4 or p + tamanho > len(dados):
        return None, 0
    return int.from_bytes(dados[p:p + tamanho], "big"), tamanho


def ebml_tamanho(dados, p):
    if p >= len(dados):
        return None
    b = dados[p]
    if b == 0:
        return None
    tamanho = 1
    mascara = 0x80
    while tamanho <= 8 and not (b & mascara):
        mascara >>= 1
        tamanho += 1
    if tamanho > 8 or p + tamanho > len(dados):
        return None
    valor = b & (mascara - 1)
    for i in range(1, tamanho):
        valor = (valor << 8) | dados[p + i]
    desconhecido = valor == (1 << (7 * tamanho)) - 1
    return valor, tamanho, desconhecido


def ebml_procurar(dados, alvo, inicio=0, fim=None, prof=0):
    """(offset_do_conteudo, tamanho, desconhecido) do primeiro elemento alvo."""
    if fim is None:
        fim = len(dados)
    fim = min(fim, len(dados))
    o = inicio
    while o < fim and prof < 16:
        eid, il = ebml_id(dados, o)
        if not eid:
            return None
        medida = ebml_tamanho(dados, o + il)
        if not medida:
            return None
        tamanho, sl, desconhecido = medida
        dados_off = o + il + sl
        if eid == alvo:
            return dados_off, tamanho, desconhecido
        if eid in CONTEINERES:
            achou = ebml_procurar(dados, alvo, dados_off,
                                  fim if desconhecido else dados_off + tamanho, prof + 1)
            if achou:
                return achou
        if desconhecido:
            return None
        o = dados_off + tamanho
    return None


def medidas_mkv(dados):
    faixas = ebml_procurar(dados, ID_FAIXAS)
    if not faixas:
        return None
    inicio, tamanho, desconhecido = faixas
    fim = len(dados) if desconhecido else min(inicio + tamanho, len(dados))
    o = inicio
    while o < fim:
        eid, il = ebml_id(dados, o)
        medida = ebml_tamanho(dados, o + il)
        if not eid or not medida:
            break
        tam, sl, desc = medida
        dados_off = o + il + sl
        if eid == ID_ENTRADA:
            fim_entrada = min(dados_off + tam, len(dados))
            video = ebml_procurar(dados, ID_VIDEO, dados_off, fim_entrada)
            if video:
                vi, vt, _ = video
                fim_video = min(vi + vt, len(dados))
                larg = ebml_procurar(dados, ID_LARGURA, vi, fim_video)
                alt = ebml_procurar(dados, ID_ALTURA, vi, fim_video)
                if larg and alt:
                    l = int.from_bytes(dados[larg[0]:larg[0] + larg[1]], "big")
                    a = int.from_bytes(dados[alt[0]:alt[0] + alt[1]], "big")
                    if l and a:
                        return l, a
        if desc:
            break
        o = dados_off + tam
    return None


# ---------------------------------------------------------------------------
# MPEG-TS: PAT -> PMT -> PID de vídeo -> SPS do H.264 -> largura/altura
# ---------------------------------------------------------------------------
class Bits:
    def __init__(self, dados):
        self.d = dados
        self.p = 0

    def u(self, n):
        v = 0
        for _ in range(n):
            byte = self.d[self.p >> 3]
            bit = (byte >> (7 - (self.p & 7))) & 1
            v = (v << 1) | bit
            self.p += 1
        return v

    def ue(self):
        zeros = 0
        while self.p < len(self.d) * 8 and self.u(1) == 0:
            zeros += 1
            if zeros > 32:
                return 0
        v = (1 << zeros) - 1
        if zeros:
            v += self.u(zeros)
        return v

    def se(self):
        v = self.ue()
        return (v + 1) // 2 if v & 1 else -(v // 2)


def pular_scaling_list(bits, tamanho):
    ultimo = 8
    proximo = 8
    for _ in range(tamanho):
        if proximo != 0:
            delta = bits.se()
            proximo = (ultimo + delta + 256) % 256
        if proximo != 0:
            ultimo = proximo


def sps_h264(nal):
    """Largura e altura do SPS H.264 (NAL começando em 0x67)."""
    bruto = nal[1:]
    limpo = bytearray()
    i = 0
    while i < len(bruto):
        if i + 2 < len(bruto) and bruto[i] == 0 and bruto[i + 1] == 0 and bruto[i + 2] == 3:
            limpo += b"\x00\x00"
            i += 3
        else:
            limpo.append(bruto[i])
            i += 1
    bits = Bits(bytes(limpo))
    perfil = bits.u(8)
    bits.u(8)
    bits.u(8)
    bits.ue()
    chroma = 1
    frame_mbs_only = 1
    if perfil in (100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135):
        chroma = bits.ue()
        if chroma == 3:
            bits.u(1)
        bits.ue()
        bits.ue()
        bits.u(1)
        if bits.u(1):
            for i in range(8 if chroma != 3 else 12):
                if bits.u(1):
                    pular_scaling_list(bits, 16 if i < 6 else 64)
    bits.ue()
    ordem = bits.ue()
    if ordem == 0:
        bits.ue()
    elif ordem == 1:
        bits.u(1)
        bits.se()
        bits.se()
        for _ in range(bits.ue()):
            bits.se()
    bits.ue()
    bits.u(1)
    larg_mbs = bits.ue() + 1
    alt_map = bits.ue() + 1
    frame_mbs_only = bits.u(1)
    if not frame_mbs_only:
        bits.u(1)
    bits.u(1)
    largura = larg_mbs * 16
    altura = alt_map * 16 * (2 - frame_mbs_only)
    if bits.u(1):
        esq = bits.ue()
        dir = bits.ue()
        cima = bits.ue()
        baixo = bits.ue()
        if chroma == 0:
            ux, uy = 1, 2 - frame_mbs_only
        else:
            sub_l = 1 if chroma == 3 else 2
            sub_a = 2 if chroma == 1 else 1
            ux, uy = sub_l, sub_a * (2 - frame_mbs_only)
        largura -= (esq + dir) * ux
        altura -= (cima + baixo) * uy
    if largura > 0 and altura > 0:
        return largura, altura
    return None


def sps_hevc(nal):
    """Largura e altura do SPS HEVC (NAL tipo 33 começando no cabeçalho)."""
    bruto = nal[2:]
    limpo = bytearray()
    i = 0
    while i < len(bruto):
        if i + 2 < len(bruto) and bruto[i] == 0 and bruto[i + 1] == 0 and bruto[i + 2] == 3:
            limpo += b"\x00\x00"
            i += 3
        else:
            limpo.append(bruto[i])
            i += 1
    bits = Bits(bytes(limpo))
    bits.u(4)
    max_sub = bits.u(3)
    bits.u(1)
    # profile_tier_level(1, sps_max_sub_layers_minus1)
    bits.u(2)
    bits.u(1)
    bits.u(5)
    bits.u(32)
    bits.u(4)
    bits.u(43)
    bits.u(8)
    perfis = []
    niveis = []
    for _ in range(max_sub):
        perfis.append(bits.u(1))
        niveis.append(bits.u(1))
    if max_sub > 0:
        for _ in range(max_sub, 8):
            bits.u(2)
    for i in range(max_sub):
        if perfis[i]:
            bits.u(2)
            bits.u(1)
            bits.u(5)
            bits.u(32)
            bits.u(4)
            bits.u(43)
        if niveis[i]:
            bits.u(8)
    bits.ue()
    chroma = bits.ue()
    if chroma == 3:
        bits.u(1)
    largura = bits.ue()
    altura = bits.ue()
    if bits.u(1):
        bits.ue()
        bits.ue()
        bits.ue()
        bits.ue()
    if largura > 0 and altura > 0:
        return largura, altura
    return None


def medidas_ts(dados):
    pmt = None
    video = None
    pes = bytearray()
    for off in range(0, len(dados) - 188, 188):
        pkt = dados[off:off + 188]
        if pkt[0] != 0x47:
            continue
        pid = ((pkt[1] & 0x1F) << 8) | pkt[2]
        ajuste = (pkt[3] >> 4) & 3
        p = 4
        if ajuste in (2, 3):
            p += 1 + pkt[4]
        if ajuste == 2 or p >= 188:
            continue
        carga = pkt[p:]
        if pid == 0 and not pmt:
            i = 1 + carga[0]
            secao = carga[i:]
            if len(secao) > 8 and secao[0] == 0x00:
                o = 8
                while o + 3 < len(secao):
                    prog = (secao[o] << 8) | secao[o + 1]
                    pidx = ((secao[o + 2] & 0x1F) << 8) | secao[o + 3]
                    if prog:
                        pmt = pidx
                        break
                    o += 4
        elif pmt and pid == pmt and not video:
            i = 1 + carga[0]
            secao = carga[i:]
            if len(secao) > 12 and secao[0] == 0x02:
                info = ((secao[10] & 0x0F) << 8) | secao[11]
                o = 12 + info
                while o + 5 < len(secao):
                    tipo = secao[o]
                    pidx = ((secao[o + 1] & 0x1F) << 8) | secao[o + 2]
                    es = ((secao[o + 3] & 0x0F) << 8) | secao[o + 4]
                    if tipo in (0x1B, 0x24, 0x02, 0x01):
                        video = pidx
                        break
                    o += 5 + es
        elif video and pid == video:
            pes += carga
            if len(pes) > 2_000_000:
                break
    achados = scanear_sps(bytes(pes))
    if achados:
        return max(achados, key=lambda m: achados[m])
    return None


# ---------------------------------------------------------------------------
# MP4
# ---------------------------------------------------------------------------
def moov_no_fim(url, total, inicio):
    """Acha um moov no fim do arquivo (arquivos sem "faststart")."""
    if not total:
        return None
    tam = min(PEDACO_FIM, total)
    dados, _ = baixar(url, total - tam, total - 1)
    for i in range(len(dados) - 4, 3, -1):
        if dados[i:i + 4] != b"moov":
            continue
        moff = total - tam + i - 4
        size, typ, hdr = cabecalho(dados, i - 4)
        if typ == b"moov" and size and size >= hdr and moff + size <= total + 8:
            return moff, size, hdr
    return None


def scanear_sps(dados):
    """Conta as resoluções de H.264 achadas em NALs soltos (MP4 sem moov, TS...)."""
    achados = {}
    i = 0
    while True:
        i = dados.find(b"\x67", i)
        if i < 0 or i + 8 >= len(dados):
            break
        valido = (i >= 3 and dados[i - 3:i] == b"\x00\x00\x01") or \
                 (i >= 4 and dados[i - 4:i] == b"\x00\x00\x00\x01")
        if not valido and i >= 4:
            n = int.from_bytes(dados[i - 4:i], "big")
            valido = 5 <= n <= 800
        if valido:
            try:
                medidas = sps_h264(dados[i:i + 512])
                if medidas:
                    w, h = round(medidas[0]), round(medidas[1])
                    if 100 <= w <= 7680 and 40 <= h <= 4320 and 1.0 <= w / h <= 3.0:
                        achados[(w, h)] = achados.get((w, h), 0) + 1
            except Exception:
                pass
        i += 1
    # HEVC: SPS é o NAL tipo 33 depois do start code (00 00 01 42 ...).
    i = 0
    while True:
        i = dados.find(b"\x00\x00\x01", i)
        if i < 0 or i + 5 >= len(dados):
            break
        if ((dados[i + 3] >> 1) & 0x3F) == 33:
            try:
                medidas = sps_hevc(dados[i + 3:i + 3 + 512])
                if medidas:
                    w, h = round(medidas[0]), round(medidas[1])
                    if 100 <= w <= 7680 and 40 <= h <= 4320 and 1.0 <= w / h <= 3.0:
                        achados[(w, h)] = achados.get((w, h), 0) + 1
            except Exception:
                pass
        i += 3
    return achados


def medidas_por_sps(url, total):
    """Último recurso: procura o SPS do H.264 no meio e no fim do arquivo."""
    if not total:
        return None
    janela = 2 * 1024 * 1024
    achados = {}
    for centro in (total // 2, total - janela // 2):
        inicio = max(0, min(centro - janela // 2, total - janela))
        try:
            dados, _ = baixar(url, inicio, min(inicio + janela - 1, total - 1))
        except Exception:
            continue
        for medidas, n in scanear_sps(dados).items():
            achados[medidas] = achados.get(medidas, 0) + n
    # Exige repetição: um único "sps" solto em bytes aleatórios não vale.
    bons = [(m, n) for m, n in achados.items() if n >= 2]
    if not bons:
        return None
    return max(bons, key=lambda kv: kv[1])[0]


def qualidade_mp4(url, inicio, total):
    moff = msize = mhdr = None
    off = 0
    for _ in range(200):
        size, typ, hdr = cabecalho(inicio, off)
        if not size or typ is None:
            break
        if typ == b"moov":
            moff, msize, mhdr = off, size, hdr
            break
        if off + size > len(inicio):
            break
        off += size
    if moff is None:
        # Caminha pelos átomos usando o cabeçalho de cada um (mdat costuma ser enorme).
        off = 0
        for _ in range(200):
            if total and off >= total:
                break
            if off + 16 <= len(inicio):
                size, typ, hdr = cabecalho(inicio, off)
            else:
                h, _ = baixar(url, off, off + 15)
                size, typ, hdr = cabecalho(h, 0)
            if not size or typ is None:
                break
            if typ == b"moov":
                moff, msize, mhdr = off, size, hdr
                break
            off += size
    if moff is None:
        achado = moov_no_fim(url, total, inicio)
        if not achado:
            return None, "moov não encontrado"
        moff, msize, mhdr = achado

    cabeca, _ = baixar(url, moff, min(moff + PEDACO_MOOV - 1, moff + msize - 1))
    if not cabeca:
        return None, "moov vazio"
    fim = moff + msize
    off = moff + mhdr
    for _ in range(200):
        if off + 8 > fim:
            break
        rel = off - moff
        if rel + 16 <= len(cabeca):
            size, typ, hdr = cabecalho(cabeca, rel)
        else:
            h, _ = baixar(url, off, off + 15)
            size, typ, hdr = cabecalho(h, 0)
        if not size or typ is None:
            break
        if typ == b"trak":
            pedaco, _ = baixar(url, off, min(off + PEDACO_MOOV - 1, fim - 1))
            tipo, medidas = medidas_do_trak(pedaco, 0, size, hdr)
            if tipo == "vide" and medidas:
                res = resposta(*medidas)
                if res:
                    return res, None
        off += size
    return None, "sem faixa de vídeo no índice"


def qualidade(url):
    url = normalizar_url(url)
    try:
        inicio, total = baixar(url, 0, PEDACO_INICIAL - 1)
        if not inicio:
            return {"q": "", "erro": "sem resposta"}
        if inicio[0:1] == b"\x47" or (len(inicio) > 377 and inicio[188] == 0x47):
            dados, _ = baixar(url, 0, PEDACO_FAIXAS - 1) if total > len(inicio) else (inicio, total)
            medidas = medidas_ts(dados)
        elif b"matroska" in inicio[:64] or inicio[:4] == b"\x1aE\xdf\xa3":
            dados, _ = baixar(url, 0, PEDACO_FAIXAS - 1) if total > len(inicio) else (inicio, total)
            medidas = medidas_mkv(dados)
        else:
            res, erro = qualidade_mp4(url, inicio, total)
            if res:
                return res
            if erro != "moov não encontrado":
                return {"q": "", "erro": erro}
            # Arquivo sem índice (upload incompleto): tenta o SPS solto no vídeo.
            medidas = medidas_por_sps(url, total)
        res = resposta(*medidas) if medidas else None
        return res or {"q": "", "erro": "resolução não encontrada"}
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

    # Entrada sem qualidade também volta para a fila: pode ser um caso que o
    # leitor antigo não entendia (MKV, TS, moov no fim, faixa de vídeo grande).
    pendentes = [b for b in alvos if args.refazer or not cache.get(b, {}).get("q")]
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
