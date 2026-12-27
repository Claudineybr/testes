  (() => {
    'use strict';

    if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));

    // ===================================================================
    // 1. CONFIGURAÇÃO
    // ===================================================================
    const CONFIG = {
      WORKER_URL: 'https://proxy-videos.claudineibu12.workers.dev/',
      FETCH_TIMEOUT_MS: 12000,
      TROCA_FUNDO_MS: 10000,
      FOGOS_INTERVALO_MS: 10000,
      DIAS_FESTA_ANO_NOVO: 7,
      QTD_LUZES: 36,
      // Índice leve: 16 pedaços em catalogo/ (gerados por gerar_home.py), um por faixa de títulos.
      EPS_URL: 'catalogo/eps-',
      EPS_SHARDS: 16,
      VERSAO_URL: 'catalogo/versao.json',
      VERSAO_TIMEOUT_MS: 3000,
      CARTOES_URL: 'catalogo/cartoes.json',
      CARTOES_TIMEOUT_MS: 25000,
      DETALHES_GRACA_MS: 1500,
    };

    const FUNDOS = [
      'https://images.unsplash.com/photo-1467810563316-b5476525c0f9?w=1280&q=60&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1498931299472-f7a63a5a1cfa?w=1280&q=60&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1519671482749-fd09be7ccebf?w=1280&q=60&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1524824267900-2fa9cbf7a506?w=1280&q=60&auto=format&fit=crop'
    ];

    const LS_FAVORITOS = 'clauFlix_favoritos_v1';

    const LS_HISTORICO = 'clauFlix_historico_v1';
    const MAX_HISTORICO = 20;

    function lerHistorico() {
      try { const v = JSON.parse(localStorage.getItem(LS_HISTORICO)); return Array.isArray(v) ? v : []; } catch { return []; }
    }
    function gravarHistorico(lista) {
      try { localStorage.setItem(LS_HISTORICO, JSON.stringify(lista.slice(0, MAX_HISTORICO))); } catch {  }
    }

    function semCapa(titulo) {
      const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      const linhas = [];
      let atual = '';
      String(titulo || '').split(/\s+/).forEach((p) => {
        if ((atual + ' ' + p).trim().length > 16 && atual) { linhas.push(atual); atual = p; } else { atual = (atual + ' ' + p).trim(); }
      });
      if (atual) linhas.push(atual);
      const txt = linhas.slice(0, 3).map((l, n) => `<text x="50%" y="${372 + n * 34}" fill="#fff" font-family="Arial" font-size="27" font-weight="bold" text-anchor="middle">${esc(l)}</text>`).join('');
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><defs><radialGradient id="g" cx=".5" cy=".35" r=".8"><stop offset="0" stop-color="#1f4a40"/><stop offset="1" stop-color="#0d1a16"/></radialGradient></defs>'
        + '<rect width="100%" height="100%" fill="url(#g)"/><circle cx="200" cy="230" r="52" fill="#e5384a"/><path d="M184 202 L184 258 L232 230 Z" fill="#fff" stroke="#fff" stroke-width="6" stroke-linejoin="round"/>'
        + txt + '<rect x="170" y="' + (372 + Math.min(linhas.length, 3) * 34) + '" width="60" height="5" rx="2.5" fill="#ffc83d"/></svg>';
      return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
    }

    // ===================================================================
    // 2. UTILITÁRIOS
    // ===================================================================
    const $ = (id) => document.getElementById(id);
    const reduzirMovimento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const isMobile = () => /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || window.innerWidth <= 768;

    function lerFavoritos() {
      try { const v = JSON.parse(localStorage.getItem(LS_FAVORITOS)); return Array.isArray(v) ? v : []; } catch { return []; }
    }
    function gravarFavoritos(lista) {
      try { localStorage.setItem(LS_FAVORITOS, JSON.stringify(lista)); } catch {  }
    }

    // ===================================================================
    // 3. FUNDO, FOGOS E LUZES
    // ===================================================================
    function iniciarSlideshow() {
      const container = $('bg-slideshow');
      const camadas = [document.createElement('div'), document.createElement('div')];
      camadas.forEach((c) => { c.className = 'bg-layer'; container.appendChild(c); });
      let indice = 0;
      let camadaAtual = 0;

      const trocar = () => {
        const url = FUNDOS[indice];
        const img = new Image();
        img.onload = () => {
          const proxima = camadas[camadaAtual];
          proxima.style.backgroundImage = `url('${url}')`;
          proxima.classList.add('visivel');
          camadas[1 - camadaAtual].classList.remove('visivel');
          camadaAtual = 1 - camadaAtual;
          indice = (indice + 1) % FUNDOS.length;
        };
        img.src = url;
      };
      trocar();
      setInterval(() => { if (!document.hidden) trocar(); }, CONFIG.TROCA_FUNDO_MS);
    }

    // Fogos de artifício em canvas: rajadas coloridas e show especial na virada. Pausa na aba oculta.
    function iniciarFogos() {
      if (reduzirMovimento) return;
      const canvas = $('fogos');
      if (!canvas || !canvas.getContext) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Paleta do Réveillon: dourado e branco, com cores vivas para variar.
      const CORES = [
        '#ffd45e', '#f7e7c1', '#fff4cc', '#ffbf47', '#ffffff',
        '#ff5a4f', '#ff4f8b', '#ff8f3f', '#ffe14d', '#5ff2b0',
        '#4fd8ff', '#5e8bff', '#b06bff', '#ff6bd6',
      ];
      const leve = window.innerWidth <= 768 || (navigator.hardwareConcurrency || 8) <= 4;
      const QTD_PARTICULAS = leve ? 90 : 150;
      const RAIO = leve ? 1.9 : 2.4;

      let largura = 0, altura = 0, rafId = 0, ultimo = 0;
      let foguetes = [], particulas = [], flashes = [], confetes = [];
      let acumuladorConfete = 0;
      const MAX_CONFETES = leve ? 110 : 190;
      // Faíscas que desenham o ano na virada.
      let formacao = [], tempoFormacao = 0;

      function redimensionar() {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        largura = window.innerWidth;
        altura = window.innerHeight;
        canvas.width = Math.round(largura * dpr);
        canvas.height = Math.round(altura * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      redimensionar();
      window.addEventListener('resize', redimensionar);

      function parar() {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
        ultimo = 0;
        foguetes = [];
        particulas = [];
        flashes = [];
        confetes = [];
        acumuladorConfete = 0;
        formacao = [];
        tempoFormacao = 0;
        ctx.clearRect(0, 0, largura, altura);
      }

      function explodir(foguete) {
        const forca = foguete.forca || 1;
        const qtd = Math.round((QTD_PARTICULAS + Math.floor(Math.random() * 30)) * forca);
        const anel = foguete.estilo === 1;
        flashes.push({ x: foguete.x, y: foguete.y, cor: foguete.cor, vida: 0, max: 0.22, forca });
        for (let i = 0; i < qtd; i++) {
          const ang = anel ? (i / qtd) * Math.PI * 2 + Math.random() * 0.05 : Math.random() * Math.PI * 2;
          const vel = (anel ? 170 + Math.random() * 40 : 70 + Math.random() * 300) * forca;
          const cor = foguete.cor2 && i % 2 ? foguete.cor2
            : (Math.random() < 0.8 ? foguete.cor : CORES[Math.floor(Math.random() * CORES.length)]);
          particulas.push({
            x: foguete.x, y: foguete.y,
            px: foguete.x, py: foguete.y,
            vx: Math.cos(ang) * vel,
            vy: Math.sin(ang) * vel,
            vida: 0,
            max: 1.1 + Math.random() * 0.9,
            cor,
            tam: RAIO * (0.6 + Math.random() * 0.8) * (0.85 + forca * 0.15),
            peso: anel ? 40 : 90,
          });
        }
      }

      // Chuva de confete: últimos 10 s antes da virada e primeiros 10 s do ano novo.
      function confeteAtivo() {
        const agora = new Date();
        if (agora.getMonth() === 0 && agora.getDate() <= CONFIG.DIAS_FESTA_ANO_NOVO) {
          const inicio = new Date(agora.getFullYear(), 0, 1, 0, 0, 0);
          return agora - inicio < 10000;
        }
        const alvo = new Date(agora.getFullYear() + 1, 0, 1, 0, 0, 0);
        const restante = alvo - agora;
        return restante > 0 && restante <= 10000;
      }

      function nascerConfete() {
        return {
          x: Math.random() * largura,
          y: -14 - Math.random() * 50,
          vy: 70 + Math.random() * 110,
          osc: 18 + Math.random() * 34,
          velOsc: 1.2 + Math.random() * 2.2,
          fase: Math.random() * Math.PI * 2,
          rot: Math.random() * Math.PI * 2,
          vr: (Math.random() - 0.5) * 5,
          tam: 6 + Math.random() * 7,
          cor: CORES[Math.floor(Math.random() * CORES.length)],
        };
      }

      // Desenha o ano num canvas fora da tela e devolve os pontos acesos.
      function pontosDoAno(ano) {
        const texto = String(ano);
        const larguraTexto = Math.min(leve ? 300 : 520, largura * 0.82);
        const fonte = Math.round(larguraTexto / (texto.length * 0.62));
        const cv = document.createElement('canvas');
        cv.width = Math.ceil(larguraTexto);
        cv.height = Math.ceil(fonte * 1.5);
        const c2 = cv.getContext('2d');
        c2.fillStyle = '#fff';
        c2.font = `900 ${fonte}px system-ui, -apple-system, sans-serif`;
        c2.textAlign = 'center';
        c2.textBaseline = 'middle';
        c2.fillText(texto, cv.width / 2, cv.height / 2);
        const dados = c2.getImageData(0, 0, cv.width, cv.height).data;
        const passo = leve ? 6 : 4;
        const offX = (largura - cv.width) / 2;
        const offY = altura * 0.3 - cv.height / 2;
        const pts = [];
        for (let y = 0; y < cv.height; y += passo) {
          for (let x = 0; x < cv.width; x += passo) {
            if (dados[(y * cv.width + x) * 4 + 3] > 140) {
              pts.push({ x: offX + x + (Math.random() - 0.5) * 3, y: offY + y + (Math.random() - 0.5) * 3 });
            }
          }
        }
        return pts;
      }

      // As faíscas voam do meio da tela e formam o ano; depois se soltam.
      function soltarAno(ano) {
        if (document.hidden) return;
        const pts = pontosDoAno(ano);
        formacao = pts.map((pt, i) => ({
          x: largura / 2 + (Math.random() - 0.5) * 90,
          y: altura * 0.55 + (Math.random() - 0.5) * 90,
          tx: pt.x,
          ty: pt.y,
          cor: CORES[i % CORES.length],
          tam: RAIO * (0.55 + Math.random() * 0.6),
        }));
        tempoFormacao = 4;
        if (!rafId) { ultimo = performance.now(); rafId = requestAnimationFrame(quadro); }
      }

      function quadro(agora) {
        const dt = Math.min(0.05, (agora - ultimo) / 1000 || 0.016);
        ultimo = agora;
        ctx.clearRect(0, 0, largura, altura);
        if (confeteAtivo()) {
          acumuladorConfete += dt * (leve ? 45 : 80);
          while (acumuladorConfete >= 1 && confetes.length < MAX_CONFETES) {
            acumuladorConfete -= 1;
            confetes.push(nascerConfete());
          }
        }
        ctx.globalCompositeOperation = 'lighter';

        // Clarão no ponto da explosão.
        for (let i = flashes.length - 1; i >= 0; i--) {
          const fl = flashes[i];
          fl.vida += dt;
          if (fl.vida >= fl.max) { flashes.splice(i, 1); continue; }
          const t = 1 - fl.vida / fl.max;
          const forca = fl.forca || 1;
          const raio = 90 * (1.2 - t * 0.5) * forca;
          const grad = ctx.createRadialGradient(fl.x, fl.y, 0, fl.x, fl.y, raio);
          grad.addColorStop(0, fl.cor);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.globalAlpha = t * 0.55 * Math.min(1.25, forca);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(fl.x, fl.y, raio, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        for (let i = foguetes.length - 1; i >= 0; i--) {
          const f = foguetes[i];
          f.px = f.x; f.py = f.y;
          f.x += f.vx * dt;
          f.y += f.vy * dt;
          ctx.strokeStyle = f.cor;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(f.px, f.py);
          ctx.lineTo(f.x, f.y);
          ctx.stroke();
          if (f.y <= f.alvoY) {
            explodir(f);
            foguetes.splice(i, 1);
          }
        }

        for (let i = particulas.length - 1; i >= 0; i--) {
          const p = particulas[i];
          p.vida += dt;
          if (p.vida >= p.max) { particulas.splice(i, 1); continue; }
          p.px = p.x; p.py = p.y;
          const atrito = Math.pow(0.96, dt * 60);
          p.vx *= atrito;
          p.vy = p.vy * atrito + p.peso * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          const alfa = Math.max(0, 1 - p.vida / p.max);
          ctx.globalAlpha = alfa * 0.5;
          ctx.strokeStyle = p.cor;
          ctx.lineWidth = p.tam * 0.7;
          ctx.beginPath();
          ctx.moveTo(p.px, p.py);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          ctx.globalAlpha = alfa * 0.9;
          ctx.fillStyle = p.cor;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.tam, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';

        // Confetes por cima dos fogos, girando como papel.
        for (let i = confetes.length - 1; i >= 0; i--) {
          const c = confetes[i];
          c.fase += c.velOsc * dt;
          c.x += Math.sin(c.fase) * c.osc * dt + 10 * dt;
          c.y += c.vy * dt;
          c.rot += c.vr * dt;
          if (c.y > altura + 20 || c.x < -30 || c.x > largura + 30) { confetes.splice(i, 1); continue; }
          ctx.save();
          ctx.translate(c.x, c.y);
          ctx.rotate(c.rot);
          ctx.scale(1, 0.35 + Math.abs(Math.cos(c.fase)) * 0.65);
          ctx.globalAlpha = 0.92;
          ctx.fillStyle = c.cor;
          ctx.fillRect(-c.tam / 2, -c.tam / 4, c.tam, c.tam / 2);
          ctx.restore();
        }
        ctx.globalAlpha = 1;

        // O ano escrito no céu: as faíscas se juntam e depois se soltam.
        if (formacao.length) {
          tempoFormacao -= dt;
          const k = Math.min(1, dt * 5);
          for (const f of formacao) {
            f.x += (f.tx - f.x) * k;
            f.y += (f.ty - f.y) * k;
            ctx.globalAlpha = 0.95;
            ctx.fillStyle = f.cor;
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.tam, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
          if (tempoFormacao <= 0) {
            for (const f of formacao) {
              const ang = Math.random() * Math.PI * 2;
              const vel = 60 + Math.random() * 200;
              particulas.push({ x: f.x, y: f.y, px: f.x, py: f.y, vx: Math.cos(ang) * vel, vy: Math.sin(ang) * vel - 50, vida: 0, max: 1.2 + Math.random() * 0.8, cor: f.cor, tam: f.tam, peso: 60 });
            }
            formacao = [];
          }
        }
        ctx.globalAlpha = 1;

        if (formacao.length || foguetes.length || particulas.length || flashes.length || confetes.length || confeteAtivo()) {
          rafId = requestAnimationFrame(quadro);
        } else {
          ctx.clearRect(0, 0, largura, altura);
          rafId = 0;
          ultimo = 0;
        }
      }

      function dispararFoguete(forca, origemX, origemY) {
        if (document.hidden) return;
        const f = forca || 1;
        // Sem ponto (rajada): sobe de um x aleatório. Com ponto (clique): sobe e estoura no clique.
        const noPonto = typeof origemX === 'number' && typeof origemY === 'number';
        const x = noPonto ? Math.max(12, Math.min(largura - 12, origemX)) : largura * (0.12 + Math.random() * 0.76);
        const alvoY = noPonto ? Math.max(24, Math.min(altura * 0.82, origemY)) : altura * (0.14 + Math.random() * 0.3);
        const inicioY = noPonto ? Math.min(altura + 8, alvoY + 70 + Math.random() * 40) : altura + 8;
        const subida = 0.75 + Math.random() * 0.35;
        const cor = CORES[Math.floor(Math.random() * CORES.length)];
        // Estilo 0: estouro comum. 1: anel. 2: duas cores.
        const estilo = Math.floor(Math.random() * 3);
        let cor2 = null;
        if (estilo === 2) {
          do { cor2 = CORES[Math.floor(Math.random() * CORES.length)]; } while (cor2 === cor);
        }
        foguetes.push({
          x, y: inicioY, px: x, py: inicioY,
          vx: noPonto ? (Math.random() - 0.5) * 20 : (Math.random() - 0.5) * 60,
          vy: (alvoY - inicioY) / subida,
          alvoY,
          cor,
          cor2,
          estilo,
          forca: f,
        });
        if (!rafId) { ultimo = performance.now(); rafId = requestAnimationFrame(quadro); }
      }

      // Clique na tela: um foguete sobe e estoura no ponto do clique.
      let ultimoClique = 0;
      window.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const agora = performance.now();
        if (agora - ultimoClique < 160) return;
        ultimoClique = agora;
        dispararFoguete(0.9, e.clientX, e.clientY);
      });

      document.addEventListener('visibilitychange', () => {
        if (document.hidden) parar();
        else if (showPendente) showDeVirada();
      });

      // A chuva de confete acorda o canvas mesmo sem foguete no ar.
      setInterval(() => {
        if (!document.hidden && confeteAtivo() && !rafId) {
          ultimo = performance.now();
          rafId = requestAnimationFrame(quadro);
        }
      }, 300);

      // Rajada: 5 foguetes no desktop, 3 no celular, em sequência rápida.
      function rajada() {
        if (document.hidden) return;
        const qtd = leve ? 3 : 5;
        for (let i = 0; i < qtd; i++) {
          setTimeout(() => { if (!document.hidden) dispararFoguete(); }, i * 170);
        }
      }

      // Show especial da virada: mais foguetes, maiores, em salvas que aceleram no fim.
      let showPendente = false;
      let anoAtual = new Date().getFullYear();
      function showDeVirada() {
        if (document.hidden) { showPendente = true; return; }
        showPendente = false;
        const total = leve ? 12 : 22;
        const janela = leve ? 4200 : 5600;
        let i = 0;
        const soltar = () => {
          if (i >= total || document.hidden) return;
          const fase = i / total;
          dispararFoguete(fase < 0.7 ? 1.25 : 1.4);
          i++;
          setTimeout(soltar, (janela / total) * (0.6 + Math.random() * 0.8) * (1 - fase * 0.35));
        };
        soltar();
        // No fim da janela, as faíscas desenham o ano novo.
        setTimeout(() => soltarAno(new Date().getFullYear()), janela * 0.6);
      }

      // Se a virada chegar com a página aberta, dispara o show uma vez.
      setInterval(() => {
        const ano = new Date().getFullYear();
        if (ano > anoAtual) showDeVirada();
        anoAtual = ano;
      }, 1000);

      // Abrindo já no Ano Novo (1º a 7 de janeiro), o show é a primeira atração.
      function emFesta() {
        const a = new Date();
        return a.getMonth() === 0 && a.getDate() <= CONFIG.DIAS_FESTA_ANO_NOVO;
      }
      if (emFesta()) setTimeout(showDeVirada, 400);
      else setTimeout(rajada, 400);
      setInterval(rajada, CONFIG.FOGOS_INTERVALO_MS);
    }

    function iniciarLuzes() {
      const cores = ['#ffd45e', '#f7e7c1', '#d4a017', '#fff4cc'];
      const frag = document.createDocumentFragment();
      for (let i = 0; i < CONFIG.QTD_LUZES; i++) {
        const luz = document.createElement('i');
        luz.style.setProperty('--c', cores[i % cores.length]);
        luz.style.animationDelay = ((i * 0.37) % 2.4) + 's';
        frag.appendChild(luz);
      }
      $('luzes').appendChild(frag);
    }

    // ===================================================================
    // 4. REFERÊNCIAS E ESTADO
    // ===================================================================
    const params = new URLSearchParams(window.location.search);
    const nomeSerieParam = params.get('nome') || '';
    const modoFilme = params.get('filme') || '';
    // ?t=2&e=5 vem do card "Continuar assistindo": abre no episódio salvo, e &ver=1 já abre o player.
    const tempParam = parseInt(params.get('t'), 10) || 0;
    const epParam = parseInt(params.get('e'), 10) || 0;
    const verParam = params.get('ver') === '1';
    const ehFilme = !!modoFilme;
    const conteudo = $('conteudoEpisodios');
    const heroEl = $('serieHero');
    const videoModal = $('videoModal');
    const playerContainer = $('playerContainer');
    const modalTitulo = $('modalTitulo');
    const linkOriginal = $('linkOriginal');


    let serieAtual = null;
    let episodios = [];
    let temporadaAtiva = 1;

    // As fichas (detalhes/*.json) NÃO vão para o deploy: são ~21 mil arquivos e o Cloudflare tem cota.
    // Elas são lidas do RAW do GitHub (mesmo repositório), onde já estão publicadas com CORS liberado.
    const USAR_DETALHES = true;
    // Ficha: o jsDelivr guarda por 7 dias (o RAW do GitHub, só 5 minutos); se ele falhar, cai no RAW.
    const DETALHES_CDN = 'https://cdn.jsdelivr.net/gh/Claudineybr/testes@main/detalhes/';
    const DETALHES_RAW = 'https://raw.githubusercontent.com/Claudineybr/testes/refs/heads/main/detalhes/';
    let cdnDasFichas = true;
    let detalhes = {};
    let secaoAtiva = '';
    let similaresCache = null, promessaCartoes = null;
    const RX_EP = /^(.+?)_(?:t(\d+)e(?:p)?(\d+)|(\d+)x(\d+))(?:_\d+)?$/i;

    // ===================================================================
    // 5. SKELETON, ERRO E MENSAGENS
    // ===================================================================
    function mostrarSkeleton() {
      heroEl.hidden = false;
      heroEl.innerHTML = '<div class="sk serie-sk" aria-hidden="true"></div>';
      conteudo.setAttribute('aria-busy', 'true');
      conteudo.innerHTML = `
        <div class="painel" aria-hidden="true">
          <div class="sk sk-aba"></div><div class="sk sk-aba"></div>
          ${'<div class="sk sk-ep"></div>'.repeat(5)}
        </div>`;
    }

    function mostrarErro(erro) {
      const demorou = erro && erro.name === 'AbortError';
      let titulo = 'Não foi possível carregar os episódios';
      let msg = 'Algo deu errado ao buscar a lista. Tente novamente em instantes.';
      if (!navigator.onLine) { titulo = 'Você está sem internet'; msg = 'Verifique sua conexão e tente novamente.'; }
      else if (demorou) { titulo = 'O catálogo está demorando demais'; msg = 'A conexão está lenta ou o servidor não respondeu a tempo.'; }

      heroEl.hidden = true;
      conteudo.setAttribute('aria-busy', 'false');
      conteudo.innerHTML = `
        <div class="estado-erro" role="alert">
          <div class="estado-icone" aria-hidden="true">🎬</div>
          <h3>${titulo}</h3>
          <p>${msg}</p>
          <button type="button" class="btn btn-primary" data-acao="tentar" aria-label="Tentar carregar novamente">↻ Tentar novamente</button>
          <a href="index.html" class="btn btn-vidro">Voltar ao início</a>
        </div>`;
    }

    function mostrarMensagem(titulo, msg) {
      heroEl.hidden = true;
      conteudo.setAttribute('aria-busy', 'false');
      conteudo.innerHTML = `
        <div class="estado-erro">
          <div class="estado-icone" aria-hidden="true">🎬</div>
          <h3>${esc(titulo)}</h3>
          <p>${esc(msg)}</p>
          <a href="index.html" class="btn btn-primary">Voltar ao início</a>
        </div>`;
    }

    // Versão do catálogo (catalogo/versao.json): vai como ?v= nas URLs de catalogo/,
    // então um filme novo entra na hora, sem depender do cache antigo do navegador.
    let CATALOGO_V = '';
    const comVersao = (url) => {
      if (!CATALOGO_V || !/^catalogo\/(?!notas\.json|versao\.json)/.test(url)) return url;
      return url + (url.includes('?') ? '&' : '?') + 'v=' + CATALOGO_V;
    };
    async function carregarVersao() {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), CONFIG.VERSAO_TIMEOUT_MS);
      try {
        const resposta = await fetch(CONFIG.VERSAO_URL, { signal: controller.signal, cache: 'no-store' });
        if (!resposta.ok) return;
        const dados = await resposta.json();
        CATALOGO_V = String((dados && dados.v) || '');
      } catch { /* segue sem versão: os arquivos revalidam pelo ETag */ } finally {
        clearTimeout(timer);
      }
    }

    async function buscarJson(url, limiteMs) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), limiteMs);
      try {
        const resposta = await fetch(comVersao(url), { signal: controller.signal, cache: 'no-cache' });
        if (!resposta.ok) throw new Error(`HTTP ${resposta.status} em ${url}`);
        return await resposta.json();
      } finally {
        clearTimeout(timer);
      }
    }

    // ===================================================================
    // 5b. ÍNDICE LEVE (catalogo/eps-XX.json)
    // -------------------------------------------------------------------
    // A ficha não baixa mais as 6 partes do catálogo (37 MB): o gerador
    // (gerar_home.py) distribui cada série/filme em 16 arquivos pequenos e a
    // página busca só o pedaço do título aberto. A chave é a mesma dos dois
    // lados: "s:"+nome normalizado (série) | "f:"+arquivo do link (filme).
    // ===================================================================
    const fnv1a = (texto) => {
      let h = 0x811c9dc5;
      const bytes = new TextEncoder().encode(texto);
      for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 0x01000193) >>> 0; }
      return h;
    };
    const chaveDeSerie = (nome) => 's:' + normalizar(nome).trim();
    const chaveDeFilme = (link) => 'f:' + arquivoDoLink(link);
    const arquivoShard = (chave) => `${CONFIG.EPS_URL}${String(fnv1a(chave) % CONFIG.EPS_SHARDS).padStart(2, '0')}.json`;

    async function carregarShard(chave, limiteMs) {
      const dados = await buscarJson(arquivoShard(chave), limiteMs);
      if (!dados || typeof dados !== 'object' || !dados.s || !dados.f) throw new Error('Índice de episódios inválido');
      return dados;
    }

    // Mesmo formato dos itens do catálogo: o resto da página não precisa saber que a fonte mudou.
    const episodiosDaSerie = (item) => (item.e || [])
      .map(([t, e, link, video, q]) => normalizarEpisodio({
        titulo: `${item.t} - T${t}E${String(e).padStart(2, '0')}`, serie: item.t,
        temporada: t, episodio: e, link, thumbnailUrl: '', videoUrl: video || '', qualidade: q || '',
      }))
      .sort((a, b) => a._temp - b._temp || a._ep - b._ep);

    const SEM_RESPOSTA = Symbol('sem-resposta');
    const atraso = (ms) => new Promise((resolve) => setTimeout(() => resolve(SEM_RESPOSTA), ms));

    // Similares usam o índice de cartões (título, capa e gêneros) em vez do catálogo inteiro.
    function carregarCartoes() {
      if (!promessaCartoes) {
        promessaCartoes = buscarJson(CONFIG.CARTOES_URL, CONFIG.CARTOES_TIMEOUT_MS)
          .then((lista) => (Array.isArray(lista) ? lista : []))
          .catch((erro) => { console.warn('[Clau Flix] cartoes.json indisponível; seguindo sem similares.', erro); return []; });
      }
      return promessaCartoes;
    }

    const normalizar = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const arquivoDoLink = (link) => {
      try { return decodeURIComponent(String(link || '').split(/[?#]/)[0].split('/').pop()).toLowerCase(); } catch { return ''; }
    };

    // ===================================================================
    // 6. HERO, TEMPORADAS E EPISÓDIOS
    // ===================================================================

    function normalizarEpisodio(ep) {
      const m = ep.titulo.match(/[TS](\d+)E(\d+)/i);
      return {
        ...ep,
        _temp: Number(ep.temporada) || (m ? parseInt(m[1], 10) : 1),
        _ep: Number(ep.episodio) || (m ? parseInt(m[2], 10) : 0),
      };
    }

    function tituloLimpo(ep, nome) {
      let t = ep.titulo.replace(nome, '').replace(/-\s*T\d+E\d+/i, '').replace(/T\d+E\d+/i, '').trim();
      if (t.startsWith('-')) t = t.substring(1).trim();
      return t || `Episódio ${ep._ep}`;
    }

    const pad2 = (n) => String(n).padStart(2, '0');
    const listaTemporadas = () => [...new Set(episodios.map((e) => e._temp))];
    const chaveSerie = () => (ehFilme ? serieAtual.link : 'serie:' + serieAtual.nome);

    function lerProgresso() { try { const v = JSON.parse(localStorage.getItem('clauFlix_progresso_v1')); return v && typeof v === 'object' ? v : {}; } catch { return {}; } }
    const chaveProgresso = (ep) => (ehFilme ? ep.link : `${chaveSerie()}:t${ep._temp}e${ep._ep}`);
    // Link navegável (Ctrl+clique, nova aba): a própria ficha aberta no episódio. Os arquivos
    // .html de episódio não são publicados no Pages e respondem 404.
    const linkDoEp = (ep) => (ehFilme
      ? `?filme=${encodeURIComponent(serieAtual.link)}&ver=1`
      : `?nome=${encodeURIComponent(serieAtual.nome)}&t=${ep._temp}&e=${ep._ep}&ver=1`);
    const progressoDe = (ep) => (ep ? lerProgresso()[chaveProgresso(ep)] || null : null);
    function fmtTempo(s) {
      s = Math.max(0, Math.floor(s || 0));
      const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60, p = (n) => String(n).padStart(2, '0');
      return h ? `${h}:${p(m)}:${p(x)}` : `${p(m)}:${p(x)}`;
    }
    const fmtDuracao = (min) => (min >= 60 ? `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}min` : `${min} min`);

    function indiceVisto() {
      const h = lerHistorico().find((x) => x.k === chaveSerie());
      if (!h) return -1;
      return episodios.findIndex((e) => e._temp === h.temp && e._ep === h.ep);
    }

    function registrarVisto(i) {
      const ep = episodios[i];
      if (!ep) return;
      const k = chaveSerie();
      const lista = lerHistorico().filter((x) => x.k !== k);
      lista.unshift(ehFilme
        ? { k, titulo: serieAtual.nome, link: serieAtual.link, thumbnailUrl: serieAtual.capa, tipo: 'filme', t: Date.now() }
        : { k, titulo: serieAtual.nome, link: serieAtual.link, thumbnailUrl: serieAtual.capa, tipo: 'serie', temp: ep._temp, ep: ep._ep, t: Date.now() });
      gravarHistorico(lista);
    }

    // Fichas antigas ainda não têm a marca: detecta pelo texto (sem acentos/português e com palavras só do inglês).
    function sinopseEmIngles(texto, marcada) {
      if (!texto) return false;
      if (marcada) return true;
      const t = ' ' + normalizar(texto).replace(/[^a-z]+/g, ' ') + ' ';
      const ingles = (t.match(/\b(the|and|of|with|his|her|their|from|into|after|when|while|who|this|that|was|has)\b/g) || []).length;
      const portugues = /[áâãàéêíóôõúç]/i.test(texto) || /\b(que|com|para|uma|dos|das|não|seu|sua|ele|ela|quando|depois|sobre|entre)\b/.test(t);
      return !portugues && ingles >= 2;
    }

    // Título e descrição acompanham o título aberto: a ficha nasce com a descrição genérica
    // do serie.html e precisa de uma própria para quem compartilha o link.
    function atualizarMeta() {
      if (!serieAtual) return;
      const nome = serieAtual.exibicao || serieAtual.nome || 'Título';
      const tipo = ehFilme ? 'Filme' : 'Série';
      const sinopse = detalhes && detalhes.sinopse ? String(detalhes.sinopse).replace(/\s+/g, ' ').trim() : '';
      const desc = sinopse
        ? (sinopse.length > 155 ? sinopse.slice(0, 152).trimEnd() + '...' : sinopse)
        : `${tipo} ${nome} na Clau Flix: sinopse, nota, temporadas e episódios com player direto no navegador.`;
      const set = (sel, valor) => { const el = document.querySelector(sel); if (el) el.setAttribute('content', valor); };
      set('meta[name="description"]', desc);
      set('meta[property="og:description"]', desc);
      set('meta[property="og:title"]', `${nome} - Clau Flix`);
      document.title = `🎆 ${nome} - Clau Flix`;
    }

    // Contagem de Ano Novo na ficha: "Faltam 4 dias para 2027!" ou "Feliz 2027!".
    function emFestaDeAnoNovo() {
      const agora = new Date();
      return agora.getMonth() === 0 && agora.getDate() <= CONFIG.DIAS_FESTA_ANO_NOVO;
    }
    function textoAnoNovo() {
      const agora = new Date();
      if (emFestaDeAnoNovo()) return `🎆 Feliz ${agora.getFullYear()}! Feliz Ano Novo!`;
      const alvo = new Date(agora.getFullYear() + 1, 0, 1, 0, 0, 0);
      const ano = alvo.getFullYear();
      const restante = alvo - agora;
      if (restante <= 0) return `🎆 Feliz ${ano}!`;
      if (restante >= 864e5) {
        const d = Math.ceil(restante / 864e5);
        return d === 1 ? `🎆 Falta 1 dia para ${ano}!` : `🎆 Faltam ${d} dias para ${ano}!`;
      }
      const dois = (n) => String(n).padStart(2, '0');
      const h = Math.floor(restante / 3600000);
      const m = Math.floor((restante % 3600000) / 60000);
      const s = Math.floor((restante % 60000) / 1000);
      return `🎆 Faltam ${dois(h)}:${dois(m)}:${dois(s)} para ${ano}!`;
    }

    function renderizarHero() {
      const { nome, capa } = serieAtual;
      const d = detalhes || {};
      const nTemp = listaTemporadas().length;
      const capaCss = capa ? capa.replace(/"/g, '%22') : '';
      if (capaCss) heroEl.style.setProperty('--capa', `url("${capaCss}")`); else heroEl.style.removeProperty('--capa');
      if (d.fundo) heroEl.style.setProperty('--fundo', `url("${String(d.fundo).replace(/"/g, '%22')}")`); else heroEl.style.removeProperty('--fundo');
      heroEl.classList.toggle('pk', !!d.fundo);

      const vistoI = indiceVisto();
      const proxI = !ehFilme && vistoI >= 0 && vistoI + 1 < episodios.length ? vistoI + 1 : -1;
      const alvoI = vistoI >= 0 ? vistoI : 0;
      const alvo = episodios[alvoI];
      const prog = progressoDe(alvo);
      const rotuloBtn = (ehFilme ? !!prog : vistoI >= 0) ? 'Continuar' : 'Assistir';
      const rotuloEp = ehFilme ? '' : ` T${alvo._temp} · E${pad2(alvo._ep)}`;

      const ano = d.ano || ((serieAtual.exibicao || nome).match(/\((\d{4})\)/) || [])[1] || '';
      const partes = [];
      if (ano) partes.push(`<span>${esc(ano)}</span>`);
      if (ehFilme) { if (d.duracao) partes.push(`<span>${esc(fmtDuracao(d.duracao))}</span>`); }
      else partes.push(`<span>${nTemp} temporada${nTemp > 1 ? 's' : ''} · ${episodios.length} episódio${episodios.length > 1 ? 's' : ''}</span>`);
      const g1 = (serieAtual.generos || [])[0];
      if (alvo && alvo.qualidade) partes.push(`<span class="qual-tag" title="Qualidade do vídeo">${esc(alvo.qualidade)}</span>`);
      if (g1) partes.push(`<span class="tag-g" id="tagGenero">${esc(g1)}</span>`);
      if (d.nota) partes.push(`<span class="nota" title="Nota no TMDB">★ ${String(d.nota).replace('.', ',')}</span>`);

      const sinopse = d.sinopse
        ? `${sinopseEmIngles(d.sinopse, d.sinopseEn) ? '<span class="selo-idioma" title="O TMDB ainda não tem esta sinopse em português">Sinopse em inglês</span>' : ''}` +
          `<p class="sinopse" id="sinopse">${esc(d.sinopse)}</p>${d.sinopse.length > 190 ? '<button type="button" class="ler-mais" id="lerMais" aria-expanded="false">Ler mais</button>' : ''}`
        : '';
      const barra = prog && prog.dur
        ? `<div class="progresso"><div class="linha"><span>Continuar de onde parou</span><span>Parou em ${fmtTempo(prog.time)}</span></div><div class="trilho"><div class="enche" style="width:${Math.min(100, Math.round((prog.time / prog.dur) * 100))}%"></div></div></div>` : '';

      heroEl.hidden = false;
      heroEl.innerHTML = `
        <div class="serie-bg"></div>
        <div class="serie-inner">
          <img class="serie-poster" id="capaSerie" data-capa="${esc(capa)}" src="${esc(capa || semCapa(serieAtual.exibicao || nome))}" alt="Capa de ${esc(serieAtual.exibicao || nome)}" width="500" height="750" decoding="async">
          <div class="serie-texto">
            <span class="eyebrow">🎆 ${ehFilme ? 'Filme' : 'Série'}</span>
            <span class="chip-ano" id="chipAno" aria-live="off">${esc(textoAnoNovo())}</span>
            <h1 id="tituloSerie">${esc(serieAtual.exibicao || nome)}</h1>
            <div class="meta-linha" id="serieMeta">${partes.join('')}</div>
            <div class="serie-generos" id="serieGeneros" hidden></div>
            ${d.frase ? `<p class="frase">“${esc(d.frase)}”</p>` : ''}
            ${sinopse}
            ${barra}
            <div class="acoes">
              <a href="${esc(linkDoEp(alvo))}" class="btn btn-play" data-i="${alvoI}" aria-label="${rotuloBtn} ${esc(serieAtual.exibicao || nome)}${rotuloEp}">▶ ${rotuloBtn}${rotuloEp}</a>
              ${proxI >= 0 ? `<a href="${esc(linkDoEp(episodios[proxI]))}" class="btn btn-vidro" data-i="${proxI}">Próximo · T${episodios[proxI]._temp} E${pad2(episodios[proxI]._ep)}</a>` : ''}
              ${d.trailer ? '<button type="button" class="btn btn-vidro" data-acao="ver-trailer">🎬 Trailer</button>' : ''}
              <button type="button" class="btn btn-vidro" id="btnFavSerie" aria-pressed="false"></button>
            </div>
          </div>
        </div>`;
      atualizarBotaoFavorito();
      pintarGeneros();
      atualizarMeta();
    }

    // Mantém a contagem da ficha em dia (segundos finais e virada).
    setInterval(() => {
      const chip = $('chipAno');
      if (!chip) return;
      const txt = textoAnoNovo();
      if (chip.textContent !== txt) chip.textContent = txt;
    }, 1000);

    function pintarGeneros() {
      const box = $('serieGeneros');
      if (!box || !serieAtual) return;
      const generos = serieAtual.generos || [];
      const meta = $('serieMeta');
      if (meta && generos[0] && !$('tagGenero')) {
        const t = document.createElement('span'); t.className = 'tag-g'; t.id = 'tagGenero'; t.textContent = generos[0];
        const nota = meta.querySelector('.nota'); meta.insertBefore(t, nota || null);
      }
      box.innerHTML = generos.slice(1).map((g) => `<span>${esc(g)}</span>`).join('');
      box.hidden = generos.length < 2;
    }

    const secoesDisponiveis = () => [
      ...(ehFilme ? [] : [['eps', 'Episódios']]),
      ['det', 'Detalhes'],
      ['sim', 'Similares'],
      ...(detalhes.trailer ? [['tr', 'Trailer']] : []),
    ];

    function renderizarPainel() {
      const secs = secoesDisponiveis();
      if (!secs.some(([id]) => id === secaoAtiva)) secaoAtiva = secs[0][0];
      conteudo.setAttribute('aria-busy', 'false');
      conteudo.innerHTML = `<section class="painel"><div class="secoes" role="tablist" aria-label="Seções">${secs.map(([id, t]) =>
        `<button type="button" class="secao-aba" role="tab" data-secao="${id}" aria-selected="${id === secaoAtiva}">${t}</button>`).join('')}</div><div id="secaoCorpo"></div></section>`;
      renderizarSecao();
    }

    function renderizarSecao() {
      const corpo = $('secaoCorpo');
      if (!corpo) return;
      if (secaoAtiva === 'eps') { renderizarEpisodiosSecao(corpo); return; }
      if (secaoAtiva === 'det') { corpo.innerHTML = htmlDetalhes(); return; }
      if (secaoAtiva === 'tr') {
        corpo.innerHTML = `<div class="trailer-box"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(detalhes.trailer)}?rel=0&autoplay=1&hl=pt-BR" title="Trailer de ${esc(serieAtual.exibicao || serieAtual.nome)}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe></div>`;
        return;
      }
      corpo.innerHTML = '<p class="vazio-sec">Procurando títulos parecidos...</p>';
      montarSimilares().then((lista) => {
        if (secaoAtiva !== 'sim' || !$('secaoCorpo')) return;
        $('secaoCorpo').innerHTML = lista.length
          ? `<div class="sim-grade">${lista.map((c) => `<a class="sim-card" href="${esc(c.link)}" aria-label="Ver ${esc(c.titulo)}"><img src="${esc(c.thumb)}" alt="Capa de ${esc(c.titulo)}" width="342" height="513" loading="lazy" decoding="async"><span>${esc(c.titulo)}</span></a>`).join('')}</div>`
          : '<p class="vazio-sec">Ainda não encontramos títulos parecidos.</p>';
      });
    }

    function renderizarEpisodiosSecao(corpo) {
      const temporadas = listaTemporadas();
      if (!temporadas.includes(temporadaAtiva)) temporadaAtiva = temporadas[0];
      const abas = temporadas.length > 1
        ? `<div class="abas" role="tablist" aria-label="Temporadas">${temporadas.map((t) =>
            `<button type="button" class="aba" role="tab" data-temp="${t}" aria-selected="${t === temporadaAtiva}">${t}ª Temporada</button>`).join('')}</div>`
        : '';
      corpo.innerHTML = `${abas}<h2 class="painel-titulo">${temporadaAtiva}ª Temporada</h2><div class="lista-eps" id="listaEps" role="tabpanel"></div>`;
      renderizarLista();
    }

    function htmlDetalhes() {
      const d = detalhes || {};
      const itens = [];
      const add = (rot, val) => { if (val) itens.push(`<div class="info-item"><small>${rot}</small><strong>${esc(val)}</strong></div>`); };
      const ano = d.ano || ((serieAtual.exibicao || serieAtual.nome).match(/\((\d{4})\)/) || [])[1];
      add('Tipo', ehFilme ? 'Filme' : 'Série');
      add('Ano', ano);
      if (ehFilme) add('Duração', d.duracao ? fmtDuracao(d.duracao) : '');
      else { add('Temporadas', String(listaTemporadas().length)); add('Episódios', String(episodios.length)); if (d.duracao) add('Duração média', `${d.duracao} min`); }
      add('Nota (TMDB)', d.nota ? `★ ${String(d.nota).replace('.', ',')} / 10` : '');
      add('Gêneros', (serieAtual.generos || []).join(', '));
      const qualidades = [...new Set(episodios.map((e) => e.qualidade).filter(Boolean))];
      add('Qualidade', qualidades.join(', '));
      return `<div class="info-grid">${itens.join('')}</div>${d.sinopse ? `<p class="info-texto">${esc(d.sinopse)}</p>` : '<p class="vazio-sec">Sinopse ainda não disponível.</p>'}`;
    }

    async function montarSimilares() {
      if (similaresCache) return similaresCache;
      const meus = new Set(serieAtual.generos || []);
      if (!meus.size) return (similaresCache = []);
      const cartoes = await carregarCartoes();
      const hash = (t) => { let h = 0; for (const c of t) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h) % 7; };
      const pont = [];
      cartoes.forEach((c) => {
        if (!c.u) return;
        if (ehFilme ? c.l === serieAtual.link : (c.s && c.t === serieAtual.nome)) return;
        const comuns = (c.g || []).filter((g) => meus.has(g)).length;
        if (!comuns) return;
        pont.push({ c, score: comuns * 10 + (!!c.s === !ehFilme ? 3 : 0) + hash(c.t + serieAtual.nome) / 10 });
      });
      pont.sort((a, b) => b.score - a.score);
      return (similaresCache = pont.slice(0, 18).map((x) => ({
        titulo: x.c.t,
        thumb: x.c.u,
        link: x.c.s ? x.c.l : `serie.html?filme=${encodeURIComponent(x.c.l)}`,
      })));
    }

    function renderizarLista() {
      const nome = serieAtual.nome;
      const vistoI = indiceVisto();
      let html = '';
      let atraso = 0;
      episodios.forEach((ep, i) => {
        if (ep._temp !== temporadaAtiva) return;
        const limpo = esc(tituloLimpo(ep, nome));
        html += `
          <a href="${esc(linkDoEp(ep))}" class="ep-item${i === vistoI ? ' visto' : ''}" data-i="${i}" style="animation-delay:${Math.min(atraso++, 12) * 30}ms"
             aria-label="Assistir episódio ${ep._ep}: ${limpo}">
            <div class="ep-info">
              <span class="ep-numero">E${pad2(ep._ep)}</span>
              <span class="ep-titulo">${limpo}</span>
              ${ep.qualidade ? `<span class="ep-qual" title="Qualidade do vídeo">${esc(ep.qualidade)}</span>` : ''}
            </div>
            <div class="ep-play" aria-hidden="true">▶</div>
          </a>`;
      });
      $('listaEps').innerHTML = html;
    }

    function capaDaTemporada(t) {
      const caps = (serieAtual && serieAtual.caps) || {};
      return caps[t] || serieAtual.capa;
    }

    function atualizarCapa(t) {
      const img = $('capaSerie');
      const nova = capaDaTemporada(t);
      if (!img || img.dataset.capa === nova) return;
      img.dataset.capa = nova;
      img.style.transition = 'opacity 0.25s ease';
      img.style.opacity = '0';
      const aplicar = () => {
        if (img.dataset.capa !== nova) return;
        img.src = nova || semCapa(serieAtual.nome);
        if (nova) heroEl.style.setProperty('--capa', `url("${nova.replace(/"/g, '%22')}")`);
        img.style.opacity = '1';
      };
      const pre = new Image();
      pre.onload = aplicar;
      pre.onerror = aplicar;
      pre.src = nova || semCapa(serieAtual.nome);
    }

    function trocarTemporada(t) {
      temporadaAtiva = t;
      atualizarCapa(t);
      conteudo.querySelectorAll('.aba').forEach((a) => a.setAttribute('aria-selected', String(Number(a.dataset.temp) === t)));
      const titulo = conteudo.querySelector('.painel-titulo');
      if (titulo) titulo.textContent = `${t}ª Temporada`;
      if ($('listaEps')) renderizarLista();
    }

    // Mesma chave usada pelo capas.yml: detalhes/<slug>.json
    //   100010s01e01 -> serie--100010 | tt0944947s01e01 -> serie--tt0944947 | nome_t1e2 -> serie--nome | filme -> <slug>
    function arquivoDetalhes() {
      if (ehFilme) return arquivoDoLink(serieAtual.link).replace(/\.html?$/, '');
      const slug = arquivoDoLink(episodios[0].link).replace(/\.html?$/, '');
      const mId = slug.match(/^(\d+|tt\d+)s\d+e\d+$/i);
      const mEp = slug.match(RX_EP);
      const chave = mId ? 'serie:' + mId[1].toLowerCase()
        : mEp ? 'serie:' + mEp[1]
        : 'serie:' + serieAtual.nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '');
      return chave.toLowerCase().replace(/:/g, '--').replace(/[^a-z0-9_.-]/g, '_');
    }
    function carregarDetalhes() {
      if (!USAR_DETALHES) return Promise.resolve(null);
      const ler = (base) => buscarJson(`${base}${arquivoDetalhes()}.json`, 6000)
        .then((d) => (d && typeof d === 'object' && !Array.isArray(d) ? d : null))
        .catch(() => null);
      if (!cdnDasFichas) return ler(DETALHES_RAW);
      return ler(DETALHES_CDN).then((d) => {
        if (d) return d;
        cdnDasFichas = false;   // CDN fora do ar nesta sessão: as próximas fichas vão direto no RAW
        return ler(DETALHES_RAW);
      });
    }

    async function carregarEpisodios() {
      mostrarSkeleton();
      try {
        await carregarVersao();
        const chave = ehFilme ? chaveDeFilme(modoFilme) : chaveDeSerie(nomeSerieParam);
        const dados = await carregarShard(chave, CONFIG.FETCH_TIMEOUT_MS);
        let item;

        if (ehFilme) {
          item = dados.f[chave];
          if (!item) { mostrarMensagem('Filme não encontrado', 'Não encontramos este filme no catálogo.'); return; }
          const nome = (item.t || '').trim() || 'Filme';
          episodios = [normalizarEpisodio({ titulo: nome, serie: nome, temporada: 1, episodio: 1,
            link: item.l, thumbnailUrl: item.c || '', videoUrl: item.v || '', qualidade: item.q || '' })];
          serieAtual = { tipo: 'filme', nome, exibicao: nome, capa: (item.c || '').trim(), link: item.l, generos: item.g || [] };
          document.title = `🎆 ${nome} - Clau Flix`;
        } else {
          item = dados.s[chave];
          if (!item) { mostrarMensagem('Nenhum episódio encontrado', 'Não encontramos episódios para esta série.'); return; }
          episodios = episodiosDaSerie(item);
          if (!episodios.length) { mostrarMensagem('Nenhum episódio encontrado', 'Não encontramos episódios para esta série.'); return; }
          const nome = item.t;
          serieAtual = { tipo: 'serie', nome, exibicao: nome, capa: (item.c || '').trim(), caps: item.caps || {},
            link: `serie.html?nome=${encodeURIComponent(nome)}`, generos: item.g || [] };
          document.title = `🎆 ${nome} - Clau Flix`;
        }
        temporadaAtiva = episodios[0]._temp;

        // Nota e ano já vêm do índice; a ficha (sinopse, trailer, duração) chega em paralelo.
        const padrao = { nota: item.n || 0, ano: item.a || 0 };
        const promDet = carregarDetalhes();
        const detCedo = await Promise.race([promDet, atraso(CONFIG.DETALHES_GRACA_MS)]);
        detalhes = detCedo && detCedo !== SEM_RESPOSTA ? Object.assign(padrao, detCedo) : padrao;

        renderizarHero();
        renderizarPainel();
        abrirEpisodioDoLink();

        if (detCedo === SEM_RESPOSTA) {
          promDet.then((d) => { if (!d) return; detalhes = Object.assign(padrao, d); renderizarHero(); renderizarPainel(); });
        }
      } catch (erro) {
        console.error('Falha ao carregar episódios:', erro);
        mostrarErro(erro);
      }
    }

    // ===================================================================
    // 7. FAVORITO DA SÉRIE
    // ===================================================================
    const chaveFav = () => chaveSerie();

    function atualizarBotaoFavorito() {
      const btn = $('btnFavSerie');
      if (!btn || !serieAtual) return;
      const ativo = lerFavoritos().some((f) => f.k === chaveFav());
      btn.classList.toggle('ativo', ativo);
      btn.setAttribute('aria-pressed', String(ativo));
      btn.textContent = ativo ? '★ Na Minha Lista' : '☆ Minha Lista';
      btn.setAttribute('aria-label', ativo ? `Remover ${serieAtual.nome} da Minha Lista` : `Adicionar ${serieAtual.nome} à Minha Lista`);
    }

    function alternarFavorito() {
      let lista = lerFavoritos();
      const k = chaveFav();
      if (lista.some((f) => f.k === k)) {
        lista = lista.filter((f) => f.k !== k);
      } else {
        lista.push({ k, titulo: serieAtual.nome, thumbnailUrl: serieAtual.capa, link: serieAtual.link, videoUrl: ehFilme ? (episodios[0].videoUrl || '') : '', isAgrupado: !ehFilme });
      }
      gravarFavoritos(lista);
      atualizarBotaoFavorito();
    }

    // ===================================================================
    // 8. PLAYER MODAL
    // ===================================================================
    let focoAnterior = null;
    let epAtual = -1;
    const btnProximo = $('btnProximo');

    function atualizarAposAssistir() {
      epAtual = -1;
      if (serieAtual) {
        renderizarHero();
        if ($('listaEps')) renderizarLista();
        if (!ehFilme) atualizarCapa(temporadaAtiva);
      }
    }

    // ver=1 é de uso único: sai da URL para recarregar ou voltar não reabrirem o player.
    function removerParametroVer() {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('ver');
        window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      } catch { /* sem history: abre o player mesmo assim */ }
    }

    // Link ?t=&e= (do card "Continuar assistindo"): vai ao episódio e, com ver=1, já abre o player no segundo salvo.
    function abrirEpisodioDoLink() {
      if (ehFilme) {
        // Link do filme com ver=1 (ex.: Ctrl+clique no botão Assistir) já abre o player.
        if (!verParam) return;
        removerParametroVer();
        tocarEpisodio(0, true, (progressoDe(episodios[0]) || {}).time || 0);
        return;
      }
      if (!tempParam && !epParam) return;
      const i = episodios.findIndex((ep) => (!tempParam || ep._temp === tempParam) && (!epParam || ep._ep === epParam));
      if (i < 0) return;
      const ep = episodios[i];
      if (ep._temp !== temporadaAtiva) trocarTemporada(ep._temp);
      const item = document.querySelector(`#listaEps .ep-item[data-i="${i}"]`);
      if (item) item.scrollIntoView({ block: 'center', behavior: reduzirMovimento ? 'auto' : 'smooth' });
      if (!verParam) return;
      // ver=1 é de uso único: sai da URL para recarregar ou voltar não reabrirem o player.
      removerParametroVer();
      tocarEpisodio(i, true, (progressoDe(ep) || {}).time || 0);
    }

    function tocarEpisodio(i, direto, inicio) {
      const ep = episodios[i];
      if (!ep) return;
      epAtual = i;
      const prox = episodios[i + 1];

      if (window.ClauPlayer) {
        const opcoes = {
          chave: chaveProgresso(ep),
          inicio: Number(inicio) || 0,
          segmentos: () => ClauPlayer.segmentosDoArquivo(ep.link, ehFilme ? null : ep._temp, ehFilme ? null : ep._ep),
          videoUrl: ep.videoUrl, titulo: serieAtual.nome, subtitulo: ehFilme ? 'Filme' : `T${ep._temp} · E${pad2(ep._ep)}`,
          link: ep.link, workerUrl: CONFIG.WORKER_URL,
          aoIniciar: () => registrarVisto(i),
          proximo: prox ? () => { temporadaAtiva = prox._temp; tocarEpisodio(i + 1, true); } : null,
          rotuloProximo: prox ? `Próximo: T${prox._temp} · E${pad2(prox._ep)}` : '',
          aoFechar: atualizarAposAssistir,
        };
        if (direto) ClauPlayer.abrir(opcoes); else ClauPlayer.escolher(opcoes);
        return;
      }
      registrarVisto(i);
      btnProximo.hidden = !prox;
      if (prox) btnProximo.textContent = `Próximo: T${prox._temp} · E${pad2(prox._ep)} ▶`;
      abrirPlayer(ep.videoUrl, `${serieAtual.nome} · T${ep._temp} E${pad2(ep._ep)}`, ep.link);
    }

    function abrirPlayer(videoUrl, titulo, linkHtml) {
      if (!videoUrl || !videoUrl.trim()) {
        alert('Link do vídeo não encontrado no catálogo para este episódio.');
        return;
      }

      focoAnterior = document.activeElement;
      modalTitulo.textContent = titulo;
      // As páginas .html de episódio não são publicadas (404 no Pages): o botão não teria destino válido.
      linkOriginal.hidden = true;
      playerContainer.innerHTML = '<p>Carregando vídeo...</p>';
      videoModal.classList.add('aberto');
      document.body.classList.add('modal-aberto');
      $('btnFechar').focus();

      const ehArquivoDeVideo = /\.(mp4|webm|m4v|mov|ogv|ogg)(\?|#|$)/i.test(videoUrl);
      const ehEmbed = !ehArquivoDeVideo && /youtube\.com|youtu\.be|vimeo\.com|tankie\.tube|dailymotion|\/embed\//i.test(videoUrl);
      if (ehEmbed) {
        playerContainer.innerHTML = `<iframe src="${esc(videoUrl)}" title="${esc(titulo)}" allowfullscreen allow="autoplay; encrypted-media"></iframe>`;
        return;
      }

      const urlParaTocar = videoUrl.startsWith('http://') ? `${CONFIG.WORKER_URL}?url=${encodeURIComponent(videoUrl)}` : videoUrl;
      playerContainer.innerHTML = `<video id="meuPlayer" controls playsinline autoplay preload="metadata" src="${esc(urlParaTocar)}">Seu navegador não suporta vídeo HTML5.</video>`;
      $('meuPlayer').addEventListener('error', () => {
        playerContainer.innerHTML = `
          <div class="erro-player">
            <h3>Vídeo indisponível 😕</h3>
            <p>O navegador bloqueou a conexão com o vídeo.</p>
            <a href="${esc(linkHtml)}" class="btn-erro">Abrir Página Original</a>
          </div>`;
      });
    }

    function fecharModal() {
      videoModal.classList.remove('aberto');
      document.body.classList.remove('modal-aberto');
      playerContainer.innerHTML = '';
      btnProximo.hidden = true;
      if (epAtual >= 0 && serieAtual) {
        epAtual = -1;
        renderizarHero();
        if ($('listaEps')) renderizarLista();
        atualizarCapa(temporadaAtiva);
      }
      epAtual = -1;
      if (focoAnterior && focoAnterior.focus) focoAnterior.focus();
    }

    // ===================================================================
    // 9. EVENTOS (DELEGAÇÃO)
    // ===================================================================
    document.addEventListener('click', (e) => {
      if (e.target.closest('[data-acao="tentar"]')) { carregarEpisodios(); return; }
      if (e.target.closest('#btnFavSerie')) { alternarFavorito(); return; }
      if (e.target.closest('#lerMais')) {
        const sin = $('sinopse'), b = $('lerMais'), aberta = sin.classList.toggle('aberta');
        b.textContent = aberta ? 'Ler menos' : 'Ler mais'; b.setAttribute('aria-expanded', String(aberta)); return;
      }
      if (e.target.closest('[data-acao="ver-trailer"]')) {
        secaoAtiva = 'tr'; renderizarPainel();
        const c = $('conteudoEpisodios'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); return;
      }
      const sa = e.target.closest('.secao-aba');
      if (sa) { secaoAtiva = sa.dataset.secao; renderizarPainel(); return; }

      const aba = e.target.closest('.aba');
      if (aba) { trocarTemporada(Number(aba.dataset.temp)); return; }

      if (e.target.closest('#btnProximo')) { if (epAtual >= 0) { temporadaAtiva = episodios[epAtual + 1]?._temp ?? temporadaAtiva; tocarEpisodio(epAtual + 1); } return; }

      const alvo = e.target.closest('[data-i]');
      const teclaModificadora = e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0;
      if (alvo && !teclaModificadora) {
        const i = Number(alvo.dataset.i);
        if (!episodios[i]) return;
        e.preventDefault();
        tocarEpisodio(i);
      }
    });

    heroEl.addEventListener('error', (e) => {
      if (e.target.id === 'capaSerie' && !e.target.src.startsWith('data:')) e.target.src = semCapa((e.target.alt || '').replace(/^Capa de /, ''));
    }, true);

    // Voltando pelo botão voltar a página vem do cache de navegação: relê progresso e favorito do storage.
    window.addEventListener('pageshow', (e) => {
      if (!e.persisted || !serieAtual) return;
      atualizarBotaoFavorito();
      renderizarHero();
      if ($('listaEps')) renderizarLista();
    });

    window.addEventListener('scroll', () => $('topo').classList.toggle('rolou', window.scrollY > 20), { passive: true });
    $('btnFechar').addEventListener('click', fecharModal);
    videoModal.addEventListener('click', (e) => { if (e.target === videoModal) fecharModal(); });
    document.addEventListener('keydown', (e) => {
      if (!videoModal.classList.contains('aberto')) return;
      if (e.key === 'Escape') { fecharModal(); return; }
      if (e.key !== 'Tab') return;
      // Focus trap: o Tab circula dentro do modal enquanto ele está aberto.
      const focaveis = videoModal.querySelectorAll('a[href]:not([hidden]), button:not([disabled]), video[controls], iframe, [tabindex]:not([tabindex="-1"])');
      if (!focaveis.length) return;
      const primeiro = focaveis[0];
      const ultimo = focaveis[focaveis.length - 1];
      if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
      else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
    });

    // Capa de "títulos parecidos" que falha ao carregar sai da lista (sem handler inline, exigido pela CSP).
    document.addEventListener('error', (e) => {
      const alvo = e.target;
      if (alvo && alvo.tagName === 'IMG') {
        const card = alvo.closest('.sim-card');
        if (card) card.remove();
      }
    }, true);

    // ===================================================================
    // 10. INICIALIZAÇÃO
    // ===================================================================
    const anoRodape = document.getElementById('anoAtual');
    if (anoRodape) anoRodape.textContent = new Date().getFullYear();
    iniciarSlideshow();
    iniciarFogos();
    iniciarLuzes();

    if (!nomeSerieParam && !ehFilme) {
      mostrarMensagem('Título não encontrado', 'Volte e escolha um filme ou série.');
    } else {
      carregarEpisodios();
    }
  })();
