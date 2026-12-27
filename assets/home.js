  (() => {
    'use strict';

    if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));

    // ===================================================================
    // 1. CONFIGURAÇÃO
    // ===================================================================
    const CONFIG = {
      WORKER_URL: 'https://proxy-videos.claudineibu12.workers.dev/',
      CATALOGO_INDICE_URL: 'catalogo/indice.json',
      FETCH_TIMEOUT_MS: 12000,
      ITENS_POR_PAGINA: 50,
      QTD_DESTAQUES: 20,
      DESTAQUES_VALIDADE_MS: 30 * 60 * 1000,
      TROCA_FUNDO_MS: 10000,
      FOGOS_INTERVALO_MS: 10000,
      QTD_LUZES: 36,
      SKELETONS: 12,
      DEBOUNCE_MS: 300,
      CLASSIFICACAO_URL: 'classificacao.json',
      CLASSIFICACAO_TIMEOUT_MS: 25000,
      CLASSIFICACAO_GRACA_MS: 1500,
      NOTAS_URL: 'catalogo/notas.json',
      NOTAS_TIMEOUT_MS: 15000,
      VERSAO_URL: 'catalogo/versao.json',
      VERSAO_TIMEOUT_MS: 3000,
      HOME_URL: 'catalogo/home.json',
      BUSCA_URL: 'catalogo/busca.json',
      HOME_TIMEOUT_MS: 8000,
      CARTOES_URL: 'catalogo/cartoes.json',
      VIDEOS_URL: 'catalogo/videos.json',
      GENERO_INDEFINIDO: 'indefinido',
      MAX_GENEROS_CARD: 2,
      MAX_GENEROS_HERO: 3,
      MAX_ANO_NOVO: 20,
      DIAS_FESTA_ANO_NOVO: 7,
    };

    const FUNDOS = [
      'https://images.unsplash.com/photo-1467810563316-b5476525c0f9?w=1200&q=55&auto=format&fm=webp&fit=crop',
      'https://images.unsplash.com/photo-1498931299472-f7a63a5a1cfa?w=1200&q=55&auto=format&fm=webp&fit=crop',
      'https://images.unsplash.com/photo-1519671482749-fd09be7ccebf?w=1200&q=55&auto=format&fm=webp&fit=crop',
      'https://images.unsplash.com/photo-1524824267900-2fa9cbf7a506?w=1200&q=55&auto=format&fm=webp&fit=crop'
    ];

    const LS = {
      DESTAQUES: 'clauFlix_destaques_links_v3',
      TIMESTAMP: 'clauFlix_destaques_timestamp_v3',
      FAVORITOS: 'clauFlix_favoritos_v1',
      HISTORICO: 'clauFlix_historico_v1',
      PROGRESSO: 'clauFlix_progresso_v1',
    };
    const MAX_HISTORICO = 20;
    const SS = { VIEW: 'clauFlix_view', SEARCH: 'clauFlix_search', PAGE: 'clauFlix_page', GENRE: 'clauFlix_genero', ORDEM: 'clauFlix_ordem', DECADA: 'clauFlix_decada', NOTA: 'clauFlix_nota_min' };
    const TITULOS_VIEW = { home: 'Destaques', filmes: 'Filmes', series: 'Séries', favoritos: 'Minha Lista' };

    // ===================================================================
    // 2. UTILITÁRIOS
    // ===================================================================
    const $ = (id) => document.getElementById(id);
    const reduzirMovimento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });

    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    const normalizar = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

    const isMobile = () => /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || window.innerWidth <= 768;

    const storage = {
      ler(store, chave, padrao = null) { try { const v = store.getItem(chave); return v === null ? padrao : v; } catch { return padrao; } },
      gravar(store, chave, valor) { try { store.setItem(chave, valor); } catch {  } },
      lerArray(store, chave) { try { const v = JSON.parse(store.getItem(chave)); return Array.isArray(v) ? v : []; } catch { return []; } },
    };

    function debounce(fn, espera) {
      let timer;
      const debounced = (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), espera); };
      debounced.cancelar = () => clearTimeout(timer);
      return debounced;
    }

    function embaralhar(array) {
      const copia = [...array];
      for (let i = copia.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copia[i], copia[j]] = [copia[j], copia[i]];
      }
      return copia;
    }

    const ordenarLista = (lista) => [...lista].sort((a, b) => collator.compare(a.titulo, b.titulo));
    const temCapa = (item) => !!(item.thumbnailUrl && String(item.thumbnailUrl).trim());
    // Cards têm ~190 px de largura: w342 do TMDB basta e pesa ~40% menos que w500.
    const capaMenor = (url) => String(url || '').replace(/\/t\/p\/w500\//, '/t/p/w342/');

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

      // Botão "Soltar fogos" do herói de festa.
      window.addEventListener('clauflix:fogos', () => showDeVirada());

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
    // 4. ESTADO E DADOS
    // ===================================================================
    const estado = {
      catalogo: [],
      filmes: [],
      series: [],
      destaques: [],
      porChave: new Map(),
      todos: [],
      temClassificacao: false,
      notas: null,
      generos: new Map(),
      view: 'home',
      busca: '',
      genero: '',
      ordem: '',
      decada: '',
      notaMin: '',
      itens: [],
      pagina: 1,
      completo: false,
      homeOk: false,
      anoNovo: [],
      decadas: [],
      totalTitulos: 0,
      videos: null,
      indiceBusca: null,
    };

    let favoritos = storage.lerArray(localStorage, LS.FAVORITOS);
    let favKeys = new Set(favoritos.map((f) => f.k));

    const grid = $('catalogGrid');
    const paginacao = $('paginationContainer');
    const searchInput = $('searchInput');
    const faixaAno = $('faixaAno');
    const faixaTexto = $('faixaTexto');
    const rodapeAno = $('rodapeAno');
    const btnTema = $('btnTema');
    const btnBusca = $('btnBusca');
    const cabecalho = $('topo');
    const tituloSecao = $('tituloSecao');
    const contagem = $('contagem');
    const filtroGeneros = $('filtroGeneros');
    const hero = $('hero');
    const continuarEl = $('continuar');
    const anoNovoEl = $('anoNovo');
    const ordemBox = $('ordem');
    const reservaBarras = $('reservaBarras');
    const selOrdem = $('selOrdem');
    const selDecada = $('selDecada');
    const selNotaMin = $('selNotaMin');
    const videoModal = $('videoModal');
    const playerContainer = $('playerContainer');
    const modalTitulo = $('modalTitulo');
    const linkOriginal = $('linkOriginal');

    const PADRAO_LINK = /(_t\d+e(?:p)?\d+|_(\d+)x(\d+)|^(?:\d+|tt\d+)s\d+e\d+)/i;
    const PADRAO_TITULO = /(T\d+E\d+|S\d+E\d+|\d+x\d+|\sE\d+$)/i;

    function isSerie(item, entrada) {
      if (PADRAO_LINK.test(item.link)) return true;
      if (!PADRAO_TITULO.test(item.titulo)) return false;
      return !(entrada && entrada.tipo === 'filme');
    }

    function nomeDaSerie(item) {
      const nome = (item.serie || '').trim();
      return nome || item.titulo.replace(/\s*-\s*(T\d+E\d+|\d+x\d+|\sE\d+$).*/i, '').trim();
    }

    const chave = (item) => (item.isAgrupado ? 'serie:' + item.titulo : item.link);

    function agruparSeries(episodios) {
      const mapa = new Map();
      episodios.forEach((item) => {
        const nome = nomeDaSerie(item);
        if (!mapa.has(nome)) {
          mapa.set(nome, {
            titulo: nome, serie: nome, thumbnailUrl: item.thumbnailUrl,
            link: `serie.html?nome=${encodeURIComponent(nome)}`, isAgrupado: true, _busca: normalizar(nome),
            _eps: [], _generos: [],
          });
        }
        mapa.get(nome)._eps.push(item);
      });
      return [...mapa.values()];
    }

    const arquivoDoLink = (link) => {
      try { return decodeURIComponent(String(link || '').split(/[?#]/)[0].split('/').pop()).toLowerCase(); } catch { return ''; }
    };

    const limparGeneros = (lista) => (Array.isArray(lista) ? lista : []).filter((g) => g && g !== CONFIG.GENERO_INDEFINIDO);

    function indexarClassificacao(cls) {
      const porArquivo = new Map(Object.entries(cls));
      const porTitulo = new Map();
      porArquivo.forEach((entrada) => {
        const t = normalizar(entrada && entrada.titulo);
        if (t && !porTitulo.has(t)) porTitulo.set(t, entrada);
      });
      return { porArquivo, porTitulo };
    }

    function entradaDaClassificacao(indice, item, diag) {
      const direta = indice.porArquivo.get(arquivoDoLink(item.link));
      if (direta) { diag.porArquivo++; return direta; }
      const porTitulo = indice.porTitulo.get(normalizar(item.titulo));
      if (porTitulo) diag.porTitulo++;
      return porTitulo || null;
    }

    function generosDaSerie(eps) {
      const cont = new Map();
      eps.forEach((ep) => (ep._generos || []).forEach((g) => cont.set(g, (cont.get(g) || 0) + 1)));
      return [...cont].sort((a, b) => b[1] - a[1] || collator.compare(a[0], b[0])).slice(0, CONFIG.MAX_GENEROS_HERO).map(([g]) => g);
    }

    function extrairAno(item) {
      const m = String(item.titulo || '').match(/\(((?:19|20)\d{2})\)/) || arquivoDoLink(item.link).match(/[_\- ]((?:19|20)\d{2})(?:\.html?)?$/);
      return m ? parseInt(m[1], 10) : 0;
    }

    const RX_EP = /^(.+?)_(?:t(\d+)e(?:p)?(\d+)|(\d+)x(\d+))(?:_\d+)?$/i;
    const RX_ID_EP = /^(\d+|tt\d+)s\d+e\d+$/i;

    // Chave do arquivo em detalhes/ — mesma regra usada pela página da série/filme.
    function chaveDetalhe(item) {
      const base = arquivoDoLink(item.link).replace(/\.html?$/, '');
      const mId = base.match(RX_ID_EP);
      if (mId) return 'serie--' + mId[1];
      const mEp = base.match(RX_EP);
      if (!mEp) return base;
      return 'serie--' + mEp[1].replace(/:/g, '--').replace(/[^a-z0-9_.-]/g, '_');
    }

    function carregarNotas() {
      return buscarJson(CONFIG.NOTAS_URL, CONFIG.NOTAS_TIMEOUT_MS)
        .then((n) => (n && typeof n === 'object' && !Array.isArray(n) ? n : null))
        .catch((erro) => { console.warn('[Clau Flix] notas.json indisponível; cards seguem sem nota.', erro); return null; });
    }

    function aplicarNotas() {
      const notas = estado.notas;
      const notaDe = (item) => (notas && notas[chaveDetalhe(item)]) || 0;
      estado.filmes.forEach((filme) => { filme._nota = notaDe(filme); });
      estado.series.forEach((serie) => {
        serie._eps.forEach((ep) => { ep._nota = notaDe(ep); });
        serie._nota = serie._eps.reduce((maior, ep) => maior || ep._nota, 0);
      });
    }

    function prepararCatalogo(dados, cls = null) {
      estado.catalogo = dados;
      const indice = cls ? indexarClassificacao(cls) : null;
      estado.temClassificacao = !!indice;
      const diag = { porArquivo: 0, porTitulo: 0, divergentes: 0 };

      dados.forEach((item) => {
        const entrada = indice ? entradaDaClassificacao(indice, item, diag) : null;
        item._ehSerie = isSerie(item, entrada);
        item._busca = normalizar(item._ehSerie ? nomeDaSerie(item) : item.titulo);
        item._generos = entrada ? limparGeneros(entrada.generos) : [];
        item._ano = extrairAno(item);
        if (entrada && (entrada.tipo === 'serie') !== item._ehSerie) diag.divergentes++;
      });

      estado.filmes = ordenarLista(dados.filter((i) => !i._ehSerie));
      estado.series = ordenarLista(agruparSeries(dados.filter((i) => i._ehSerie)));
      estado.series.forEach((s) => {
        s._generos = generosDaSerie(s._eps);
        s._ano = Math.min(...s._eps.map((e) => e._ano || 9999).concat(9999));
        if (s._ano === 9999) s._ano = 0;
      });
      aplicarNotas();
      estado.todos = ordenarLista([...estado.filmes, ...estado.series]);

      estado.porChave.clear();
      estado.todos.forEach((i) => estado.porChave.set(chave(i), i));

      if (indice) {
        console.info(`[Clau Flix] classificação: ${diag.porArquivo + diag.porTitulo} de ${dados.length} itens casados ` +
          `(${diag.porTitulo} pelo título); ${diag.divergentes} divergências de tipo resolvidas pelo padrão TxxExx do arquivo.`);
      }
    }

    // ---- Home leve: catalogo/home.json (gerado por gerar_home.py) ----
    function prepararItemHome(bruto) {
      const origem = bruto && typeof bruto === 'object' ? bruto : {};
      const agrupado = !!origem.isAgrupado;
      const titulo = String(origem.titulo || '').trim();
      const nome = String(origem.serie || '').trim();
      return {
        titulo,
        serie: agrupado ? (nome || titulo) : nome,
        temporada: origem.temporada || 0,
        episodio: origem.episodio || 0,
        link: origem.link || '',
        thumbnailUrl: origem.thumbnailUrl || '',
        videoUrl: origem.videoUrl || '',
        isAgrupado: agrupado,
        _ehSerie: agrupado,
        _generos: limparGeneros(origem.generos),
        _ano: Number(origem.ano) || 0,
        _nota: Number(origem.nota) || 0,
        _qualidade: String(origem.q || '').trim(),
        _busca: normalizar(agrupado ? (nome || titulo) : titulo),
        _eps: [],
      };
    }

    // Considera a home "leve" pronta; o catálogo completo continua vazio até ser pedido.
    function aplicarHome(dados) {
      const home = dados && typeof dados === 'object' ? dados : {};
      const lista = (brutos) => (Array.isArray(brutos) ? brutos : [])
        .map(prepararItemHome)
        .filter((i) => i.titulo && i.link);

      estado.destaques = lista(home.destaques);
      if (!estado.destaques.length) throw new Error('home.json sem destaques');
      estado.anoNovo = lista(home.anoNovo);
      estado.generos = new Map(Object.entries(home.generos && typeof home.generos === 'object' ? home.generos : {}));
      estado.decadas = Array.isArray(home.decadas) ? home.decadas.slice() : [];
      estado.totalTitulos = Number(home.total) || 0;
      estado.homeOk = true;

      [...estado.destaques, ...estado.anoNovo].forEach((item) => {
        const k = chave(item);
        if (!estado.porChave.has(k)) estado.porChave.set(k, item);
      });
    }

    function carregarHome() {
      return buscarJson(CONFIG.HOME_URL, CONFIG.HOME_TIMEOUT_MS)
        .catch((erro) => { console.warn('[Clau Flix] home.json indisponível; carregando o catálogo completo.', erro); return null; });
    }

    // Índice de cartões (catalogo/cartoes.json): tudo que as abas, a busca e Minha Lista precisam.
    function prepararCartoes(dados) {
      if (!Array.isArray(dados)) throw new Error('cartoes.json inválido');
      const cartoes = dados.map((c) => {
        const agrupado = !!c.s;
        const titulo = String(c.t || '').trim();
        return {
          titulo,
          serie: agrupado ? titulo : '',
          link: c.l || '',
          thumbnailUrl: c.u || '',
          videoUrl: '',
          isAgrupado: agrupado,
          _ehSerie: agrupado,
          _generos: limparGeneros(c.g),
          _ano: Number(c.a) || 0,
          _nota: Number(c.n) || 0,
          _qualidade: String(c.q || '').trim(),
          _busca: normalizar(titulo),
          _eps: [],
        };
      }).filter((c) => c.titulo && c.link);
      if (!cartoes.length) throw new Error('cartoes.json vazio');

      estado.catalogo = cartoes;
      estado.filmes = ordenarLista(cartoes.filter((c) => !c.isAgrupado));
      estado.series = ordenarLista(cartoes.filter((c) => c.isAgrupado));
      estado.todos = ordenarLista(cartoes);
      estado.temClassificacao = true;
      estado.porChave.clear();
      estado.todos.forEach((c) => estado.porChave.set(chave(c), c));
      estado.completo = true;
    }

    // Índice de busca (catalogo/busca.json): título, link, ano, tipo e capa, sem gênero
    // nem nota. Mostra a busca com capa sem baixar o cartoes.json (~780 KB comprimido).
    let promessaIndiceBusca = null;
    function carregarIndiceBusca() {
      if (estado.indiceBusca) return Promise.resolve(estado.indiceBusca);
      if (!promessaIndiceBusca) {
        promessaIndiceBusca = buscarJson(CONFIG.BUSCA_URL, CONFIG.FETCH_TIMEOUT_MS)
          .then((dados) => {
            if (!Array.isArray(dados)) throw new Error('busca.json inválido');
            estado.indiceBusca = dados.map((c) => {
              const agrupado = !!c[3];
              const titulo = String(c[0] || '').trim();
              return {
                titulo,
                serie: agrupado ? titulo : '',
                link: c[1] || '',
                thumbnailUrl: c[4] || '',
                videoUrl: '',
                isAgrupado: agrupado,
                _ehSerie: agrupado,
                _leve: true,
                _generos: [],
                _ano: Number(c[2]) || 0,
                _nota: 0,
                _qualidade: String(c[5] || '').trim(),
                _busca: normalizar(titulo),
                _eps: [],
              };
            }).filter((c) => c.titulo && c.link);
            return estado.indiceBusca;
          })
          .finally(() => { promessaIndiceBusca = null; });
      }
      return promessaIndiceBusca;
    }

    // URLs dos vídeos ficam fora do índice (1,6 MB): só carregam quando algo vai tocar.
    let promessaVideos = null;
    function carregarVideos() {
      if (estado.videos) return Promise.resolve(estado.videos);
      if (!promessaVideos) {
        promessaVideos = buscarJson(CONFIG.VIDEOS_URL, CONFIG.FETCH_TIMEOUT_MS)
          .then((v) => (estado.videos = v && typeof v === 'object' && !Array.isArray(v) ? v : {}))
          .catch((erro) => {
            console.warn('[Clau Flix] videos.json indisponível; abrindo a ficha do título.', erro);
            estado.videos = {};
            return estado.videos;
          })
          .finally(() => { promessaVideos = null; });
      }
      return promessaVideos;
    }

    async function abrirPlayerDoIndice(link, titulo, inicio) {
      const videos = await carregarVideos();
      const url = videos[link];
      if (!url) { window.location.href = urlDetalheFilme(link); return; }
      abrirPlayer(url, titulo, link, inicio);
    }

    function gerenciarDestaques() {
      const agora = Date.now();
      const salvos = storage.lerArray(localStorage, LS.DESTAQUES);
      const ts = parseInt(storage.ler(localStorage, LS.TIMESTAMP), 10);

      if (salvos.length && ts && agora - ts < CONFIG.DESTAQUES_VALIDADE_MS) {
        const recuperados = salvos.map((k) => estado.porChave.get(k)).filter(Boolean);
        if (recuperados.length) { estado.destaques = recuperados; return; }
      }

      estado.destaques = embaralhar([...estado.filmes, ...estado.series]).slice(0, CONFIG.QTD_DESTAQUES);
      storage.gravar(localStorage, LS.DESTAQUES, JSON.stringify(estado.destaques.map(chave)));
      storage.gravar(localStorage, LS.TIMESTAMP, String(agora));
    }

    // Versão do catálogo (catalogo/versao.json): muda a cada mudança nos dados. Vai como
    // ?v= nas URLs de catalogo/, então o navegador e o service worker nunca reaproveitam
    // uma lista antiga quando entra um filme novo.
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

    async function buscarCatalogo(limiteMs) {
      const indice = await buscarJson(CONFIG.CATALOGO_INDICE_URL, limiteMs);
      if (!indice || !Array.isArray(indice.partes)) throw new Error('Índice do catálogo inválido');
      const partes = await Promise.all(indice.partes.map((p) => buscarJson(p.arquivo, limiteMs)));
      return partes.flat();
    }

    // ===================================================================
    // 5. FAVORITOS (MINHA LISTA)
    // ===================================================================
    const rotuloFavorito = (titulo, ativo) => ativo ? `Remover ${titulo} da Minha Lista` : `Adicionar ${titulo} à Minha Lista`;

    function salvarFavoritos() {
      favKeys = new Set(favoritos.map((f) => f.k));
      storage.gravar(localStorage, LS.FAVORITOS, JSON.stringify(favoritos));
    }

    function atualizarBotoesFavorito(k) {
      const ativo = favKeys.has(k);
      document.querySelectorAll('.fav-btn').forEach((b) => {
        if (b.dataset.key !== k) return;
        b.classList.toggle('ativo', ativo);
        b.setAttribute('aria-pressed', String(ativo));
        b.textContent = ativo ? '★' : '☆';
        b.setAttribute('aria-label', rotuloFavorito(b.dataset.titulo, ativo));
      });
    }

    function alternarFavorito(botao) {
      const k = botao.dataset.key;
      if (favKeys.has(k)) {
        favoritos = favoritos.filter((f) => f.k !== k);
      } else {
        const item = estado.porChave.get(k);
        if (!item) return;
        favoritos.push({ k, titulo: item.titulo, thumbnailUrl: item.thumbnailUrl || '', link: item.link, videoUrl: item.videoUrl || '', isAgrupado: !!item.isAgrupado });
      }
      salvarFavoritos();

      if (estado.view === 'favoritos' && !estado.busca) {
        recalcular();
      } else {
        atualizarBotoesFavorito(k);
      }
    }

    // Compartilhar card: abre o compartilhamento nativo (mobile) ou copia o link.
    async function compartilharItem(k, titulo) {
      const item = estado.porChave.get(k);
      const url = item ? urlDoItem(item) : '';
      const link = url ? `${location.origin}${location.pathname.replace(/[^/]*$/, '')}${url}` : location.href;
      const dados = { title: titulo || 'Clau Flix', text: `${titulo || 'Título'} - Clau Flix`, url: link };
      try {
        if (navigator.share) { await navigator.share(dados); return; }
      } catch (e) { /* cancelado pelo usuário ou sem suporte */ }
      try {
        await navigator.clipboard.writeText(link);
        mostrarToast('Link copiado!');
      } catch (e) {
        window.prompt('Copie o link:', link);
      }
    }

    function mostrarToast(msg) {
      let toast = document.getElementById('toast');
      if (!toast) {
        toast = document.createElement('div');
        toast.id = 'toast';
        toast.className = 'toast';
        document.body.appendChild(toast);
      }
      toast.textContent = msg;
      toast.classList.add('visivel');
      clearTimeout(toast._t);
      toast._t = setTimeout(() => toast.classList.remove('visivel'), 2200);
    }

    // ===================================================================
    // 6. RENDERIZAÇÃO
    // ===================================================================

    function favoritosAtuais() {
      return [...favoritos].reverse().map((f) => estado.porChave.get(f.k) || f);
    }

    const lerHistorico = () => storage.lerArray(localStorage, LS.HISTORICO).filter((h) => h && h.k && h.titulo);
    const gravarHistorico = (lista) => storage.gravar(localStorage, LS.HISTORICO, JSON.stringify(lista.slice(0, MAX_HISTORICO)));

    // Progresso gravado pelo player (mesmo formato de player.js/serie.html)
    function lerProgressoPlayer() {
      try { const v = JSON.parse(localStorage.getItem(LS.PROGRESSO)); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
    }
    const chaveProgressoHistorico = (h) => (h.tipo === 'serie' ? `${h.k}:t${h.temp}e${h.ep}` : h.k);
    function percentualVisto(h, progresso) {
      const p = progresso[chaveProgressoHistorico(h)];
      if (!p || !(p.dur > 0)) return 0;
      return Math.max(1, Math.min(99, Math.round((p.time / p.dur) * 100)));
    }

    function registrarFilme(link, titulo) {
      const item = estado.porChave.get(link);
      const lista = lerHistorico().filter((h) => h.k !== link);
      lista.unshift({ k: link, titulo, link, thumbnailUrl: item ? item.thumbnailUrl : '', videoUrl: (item && item.videoUrl) || '', tipo: 'filme', t: Date.now() });
      gravarHistorico(lista);
    }

    // Assinatura do que a fila mostra: evita re-renderizar à toa quando o storage não mudou.
    let assinaturaContinuar = '';
    function assinaturaDoContinuar() {
      const progresso = lerProgressoPlayer();
      return lerHistorico().map((h) => {
        const p = progresso[chaveProgressoHistorico(h)];
        return [h.k, h.t, h.temp || '', h.ep || '', p ? Math.round(p.time / 30) : 0].join('~');
      }).join('|');
    }

    // A fila precisa funcionar sem o catálogo completo: o histórico já guarda o que o card mostra.
    function itemDoHistorico(h) {
      const carregado = estado.porChave.get(h.k);
      if (carregado) return carregado;
      const titulo = h.titulo || 'Título';
      const serie = h.tipo === 'serie';
      const item = {
        titulo,
        serie: serie ? titulo : '',
        temporada: h.temp || 0,
        episodio: h.ep || 0,
        link: h.link || (serie ? `serie.html?nome=${encodeURIComponent(titulo)}` : h.k),
        thumbnailUrl: h.thumbnailUrl || '',
        videoUrl: h.videoUrl || '',
        isAgrupado: serie,
        _ehSerie: serie,
        _generos: [],
        _ano: 0,
        _nota: 0,
        _busca: normalizar(titulo),
      };
      estado.porChave.set(h.k, item);
      return item;
    }

    // Link da página da série já no episódio salvo (ver=1 abre o player direto nele).
    const linkDoEpisodio = (h) => {
      const base = h.link || (h.tipo === 'serie' ? `serie.html?nome=${encodeURIComponent(h.titulo)}` : h.k);
      const extra = `t=${h.temp || 1}&e=${h.ep || 1}&ver=1`;
      return base + (base.includes('?') ? '&' : '?') + extra;
    };

    function renderizarContinuar() {
      const visivel = estado.view === 'home' && !estado.busca && !generoAtivo() && !filtrosExtras();
      const itens = visivel
        ? lerHistorico().map((h) => ({ h, item: itemDoHistorico(h) }))
        : [];
      assinaturaContinuar = assinaturaDoContinuar();
      // A reserva de altura do HTML vale só enquanto o trilho está vazio (classe aguardando).
      continuarEl.classList.remove('aguardando');
      if (!itens.length) { continuarEl.hidden = true; continuarEl.innerHTML = ''; return; }

      const progresso = lerProgressoPlayer();
      continuarEl.innerHTML = `<h2>▶ Continuar assistindo</h2><div class="fila">${itens.map(({ h, item }) => {
        const pct = percentualVisto(h, progresso);
        const base = h.tipo === 'serie' ? `T${h.temp} · E${String(h.ep).padStart(2, '0')}` : 'Retomar';
        const rotulo = pct ? `${base} · ${pct}%` : base;
        // Série: o card já leva ao episódio. Filme: abre o player no segundo em que parou.
        const alvo = h.tipo === 'serie'
          ? { ...item, link: linkDoEpisodio(h) }
          : { ...item, _inicio: (progresso[chaveProgressoHistorico(h)] || {}).time || 0 };
        return `<div class="fila-item">${cardHtml(alvo)}<span class="fila-rotulo"${pct ? ` title="Você já assistiu ${pct}%"` : ''}>${esc(rotulo)}</span>` +
          `<button type="button" class="fila-x" data-remover="${esc(h.k)}" aria-label="Remover ${esc(h.titulo)} de Continuar assistindo" title="Remover">✕</button></div>`;
      }).join('')}</div>`;
      continuarEl.hidden = false;
    }

    const RX_ANO_NOVO = /(ano[- ]novo|reveillon|new year|vespera de ano|noite de ano novo|feliz ano)/;

    function renderizarAnoNovo() {
      const itens = (estado.view === 'home' && !estado.busca && !generoAtivo() && !filtrosExtras())
        ? (estado.completo
          ? estado.todos.filter((i) => RX_ANO_NOVO.test(normalizar(i.titulo))).slice(0, CONFIG.MAX_ANO_NOVO)
          : estado.anoNovo)
        : [];
      anoNovoEl.classList.remove('aguardando');
      if (!itens.length) { anoNovoEl.hidden = true; anoNovoEl.innerHTML = ''; return; }
      anoNovoEl.innerHTML = `<h2>🎆 Especial Ano Novo</h2><div class="fila">${itens.map((item) =>
        `<div class="fila-item">${cardHtml(item)}</div>`).join('')}</div>`;
      anoNovoEl.hidden = false;
    }

    // Sugestão "Porque você viu X": baseada no último item do histórico.
    const sugestaoEl = $('sugestao');
    function renderizarSugestao() {
      if (!sugestaoEl) return;
      sugestaoEl.classList.remove('aguardando');
      const visivel = estado.view === 'home' && !estado.busca && !generoAtivo() && !filtrosExtras();
      if (!visivel) { sugestaoEl.hidden = true; sugestaoEl.innerHTML = ''; return; }

      const historico = lerHistorico();
      if (!historico.length) { sugestaoEl.hidden = true; sugestaoEl.innerHTML = ''; return; }

      const ultimo = historico[0];
      const itemUltimo = itemDoHistorico(ultimo);
      const generosUltimo = itemUltimo._generos || [];
      const vistos = new Set(historico.map((h) => h.k));

      let base = estado.completo ? estado.todos : [...(estado.destaques || []), ...(estado.anoNovo || [])];
      // Filtra por gênero em comum com o último visto.
      if (generosUltimo.length) {
        base = base.filter((i) => (i._generos || []).some((g) => generosUltimo.includes(g)));
      }
      base = base.filter((i) => !vistos.has(chave(i)));
      base = embaralhar(base).slice(0, 12);

      if (!base.length) { sugestaoEl.hidden = true; sugestaoEl.innerHTML = ''; return; }
      const titulo = (ultimo.titulo || '').slice(0, 40);
      sugestaoEl.innerHTML = `<h2>Porque você viu ${esc(titulo)}</h2><div class="fila">${base.map((item) =>
        `<div class="fila-item">${cardHtml(item)}</div>`).join('')}</div>`;
      sugestaoEl.hidden = false;
    }

    // Estatísticas do catálogo no rodapé.
    const estatisticasEl = $('estatisticas');
    function renderizarEstatisticas() {
      if (!estatisticasEl) return;
      let filmes = estado.filmes.length;
      let series = estado.series.length;
      let total = filmes + series;
      let generos = null;
      if (estado.completo) {
        generos = contarGeneros(estado.todos);
      } else if (estado.homeOk) {
        total = estado.totalTitulos || total;
        generos = estado.generos;
      } else {
        estatisticasEl.hidden = true; return;
      }
      if (!generos) { estatisticasEl.hidden = true; return; }
      const generosSize = generos.size || (generos instanceof Map ? generos.size : Object.keys(generos).length);
      const top = (generos instanceof Map ? [...generos] : Object.entries(generos))
        .sort((a, b) => b[1] - a[1]).slice(0, 3).map(([g]) => g).join(', ');
      const detalhe = estado.completo ? ` (${filmes} filmes · ${series} séries)` : '';
      estatisticasEl.textContent = `${total} títulos${detalhe} · ${generosSize} gêneros${top ? ' · destaques: ' + top : ''}`;
      estatisticasEl.hidden = false;
    }

    // Nos primeiros dias de janeiro a contagem dá lugar à mensagem de Feliz Ano Novo.
    function emFestaDeAnoNovo() {
      const agora = new Date();
      return agora.getMonth() === 0 && agora.getDate() <= CONFIG.DIAS_FESTA_ANO_NOVO;
    }
    // Alvo: 1º de janeiro do próximo ano (em 2026, a contagem é para 2027).
    function alvoAnoNovo() {
      return new Date(new Date().getFullYear() + 1, 0, 1, 0, 0, 0);
    }
    function diasParaAnoNovo() {
      if (emFestaDeAnoNovo()) return 0;
      return Math.max(0, Math.ceil((alvoAnoNovo() - new Date()) / 864e5));
    }
    function textoContagem() {
      const agora = new Date();
      if (emFestaDeAnoNovo()) return `🎆 Feliz ${agora.getFullYear()}! Feliz Ano Novo!`;
      const alvo = alvoAnoNovo();
      const ano = alvo.getFullYear();
      const restante = alvo - agora;
      if (restante >= 864e5) {
        const d = Math.ceil(restante / 864e5);
        return d === 1 ? `🎆 Falta 1 dia para ${ano}!` : `🎆 Faltam ${d} dias para ${ano}!`;
      }
      if (restante <= 0) return `🎆 Feliz ${ano}!`;
      const dois = (n) => String(n).padStart(2, '0');
      const h = Math.floor(restante / 3600000);
      const m = Math.floor((restante % 3600000) / 60000);
      const s = Math.floor((restante % 60000) / 1000);
      return `🎆 Faltam ${dois(h)}:${dois(m)}:${dois(s)} para ${ano}!`;
    }
    // Faixa de Ano Novo abaixo do cabeçalho: substitui o selo solto do herói.
    function atualizarFaixaAno() {
      if (document.documentElement.dataset.view !== 'home') { faixaAno.hidden = true; return; }
      const agora = new Date();
      faixaTexto.textContent = emFestaDeAnoNovo()
        ? `🎉 Feliz ${agora.getFullYear()}! Dia ${agora.getDate()} de ${CONFIG.DIAS_FESTA_ANO_NOVO} da festa`
        : textoContagem();
      faixaAno.hidden = false;
    }
    // Rodapé de festa: conta o dia da festa de 1º a 7 de janeiro.
    function atualizarRodapeAno() {
      if (!emFestaDeAnoNovo()) { rodapeAno.hidden = true; return; }
      rodapeAno.hidden = false;
      rodapeAno.textContent = `🎉 Festa de Ano Novo · dia ${new Date().getDate()} de ${CONFIG.DIAS_FESTA_ANO_NOVO}`;
    }

    // Contagem gigante em tela cheia: mostra 10…1 nos últimos 10 segundos e "Feliz ANO!"
    // na virada e durante os 7 dias de festa (8 s ao abrir e depois a cada 30 s).
    // O elemento nasce no JS e só aparece quando é hora.
    let camadaGigante = null;
    let textoGigante = '';
    let ancoraFeliz = 0;
    const SEGUNDOS_FELIZ_MS = 8000;
    const RECORRENCIA_FELIZ_MS = 30000;
    function atualizarContagemGigante() {
      if (!camadaGigante) {
        camadaGigante = document.createElement('div');
        camadaGigante.className = 'contagem-gigante';
        camadaGigante.setAttribute('aria-hidden', 'true');
        camadaGigante.hidden = true;
        camadaGigante.innerHTML = '<span class="contagem-gigante-num"></span>';
        document.body.appendChild(camadaGigante);
      }
      const agora = new Date();
      const alvo = alvoAnoNovo();
      const restante = alvo - agora;
      let texto = '';
      let feliz = false;
      if (emFestaDeAnoNovo()) {
        const inicio = new Date(agora.getFullYear(), 0, 1, 0, 0, 0);
        if (!ancoraFeliz) ancoraFeliz = agora.getTime();
        const desdeInicio = agora - inicio;
        const desdeAncora = agora.getTime() - ancoraFeliz;
        if (desdeInicio < SEGUNDOS_FELIZ_MS || (desdeAncora % RECORRENCIA_FELIZ_MS) < SEGUNDOS_FELIZ_MS) {
          texto = `Feliz ${agora.getFullYear()}!`;
          feliz = true;
        }
      } else {
        ancoraFeliz = 0;
        if (restante > 0 && restante <= 10000) texto = String(Math.ceil(restante / 1000));
      }
      if (texto === textoGigante) return;
      textoGigante = texto;
      const num = camadaGigante.querySelector('.contagem-gigante-num');
      if (!texto) { camadaGigante.hidden = true; num.textContent = ''; return; }
      camadaGigante.hidden = false;
      camadaGigante.classList.toggle('feliz', feliz);
      num.textContent = texto;
      // Vibração no celular: pulso curto a cada número e comemoração na virada.
      if (!reduzirMovimento && typeof navigator.vibrate === 'function') {
        if (feliz) {
          const inicioAno = new Date(agora.getFullYear(), 0, 1, 0, 0, 0);
          if (agora - inicioAno < SEGUNDOS_FELIZ_MS) navigator.vibrate([60, 80, 60, 80, 160]);
        } else {
          navigator.vibrate(35);
        }
      }
      // Reinicia a animação a cada número novo.
      num.style.animation = 'none';
      void num.offsetWidth;
      num.style.animation = '';
    }

    async function surpreenda() {
      if (!(await garantirLista())) return;
      let base = universoDaView();
      const genero = generoAtivo();
      if (genero) base = base.filter((i) => (i._generos || []).includes(genero));
      if (estado.notaMin) { const min = Number(estado.notaMin); base = base.filter((i) => (Number(i._nota) || 0) >= min); }
      base = aplicarOrdemEDecada(base);
      if (!base.length) return;
      const item = base[Math.floor(Math.random() * base.length)];
      window.location.href = item.isAgrupado ? item.link : urlDetalheFilme(item.link);
    }

    const urlDetalheFilme = (link) => `serie.html?filme=${encodeURIComponent(link)}`;
    // Navegação do card e do hero: as páginas .html de título não são publicadas (dão 404
    // no Pages), então o href aponta para a ficha interna. O link cru continua em data-link,
    // que é a chave usada no histórico e no videos.json.
    const urlDoItem = (item) => (item.isAgrupado ? item.link : urlDetalheFilme(item.link));

    function salvarSessao() {
      storage.gravar(sessionStorage, SS.VIEW, estado.view);
      storage.gravar(sessionStorage, SS.SEARCH, estado.busca);
      storage.gravar(sessionStorage, SS.PAGE, String(estado.pagina));
      storage.gravar(sessionStorage, SS.GENRE, estado.genero);
      storage.gravar(sessionStorage, SS.ORDEM, estado.ordem);
      storage.gravar(sessionStorage, SS.DECADA, estado.decada);
      storage.gravar(sessionStorage, SS.NOTA, estado.notaMin);
    }

    function marcarNavAtiva(view) {
      // Mantém o <html data-view> em sincronia com a aba: o CSS usa isso para não pintar
      // as reservas da home (hero e trilho) quando a view é outra.
      document.documentElement.dataset.view = view || 'home';
      atualizarFaixaAno();
      document.querySelectorAll('nav a').forEach((a) => {
        const ativo = a.dataset.view === view;
        a.classList.toggle('active', ativo);
        if (ativo) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
      });
    }

    function mostrarSkeleton() {
      grid.setAttribute('aria-busy', 'true');
      paginacao.innerHTML = '';
      contagem.textContent = '';
      hero.hidden = (viewDaUrl() || storage.ler(sessionStorage, SS.VIEW, 'home')) !== 'home';
      hero.dataset.k = '';
      hero.innerHTML = '<div class="sk hero-sk" aria-hidden="true"></div>';
      reservaBarras.hidden = false;
      // O HTML já traz o trilho reservado (o primeiro paint precisa da altura); aqui só
      // decidimos se ele continua: some fora da home ou quando o catálogo já está pronto.
      anoNovoEl.hidden = hero.hidden || estado.homeOk;
      if (!anoNovoEl.hidden) {
        anoNovoEl.classList.add('aguardando');
        anoNovoEl.innerHTML = '<div class="sk rail-sk" aria-hidden="true"></div>';
      }
      grid.innerHTML = Array.from({ length: CONFIG.SKELETONS }, () => `
        <div class="skeleton-card" aria-hidden="true">
          <div class="sk sk-img"></div>
          <div class="sk-body"><div class="sk sk-linha"></div><div class="sk sk-linha curta"></div></div>
        </div>`).join('');
    }

    function mostrarErro(erro) {
      const demorou = erro && erro.name === 'AbortError';
      let titulo = 'Não foi possível carregar o catálogo';
      let msg = 'Algo deu errado ao buscar os filmes e séries. Tente novamente em instantes.';
      if (!navigator.onLine) { titulo = 'Você está sem internet'; msg = 'Verifique sua conexão e tente novamente.'; }
      else if (demorou) { titulo = 'O catálogo está demorando demais'; msg = 'A conexão está lenta ou o servidor não respondeu a tempo. Tente de novo.'; }

      hero.hidden = true;
      reservaBarras.hidden = true;
      contagem.textContent = '';
      grid.setAttribute('aria-busy', 'false');
      paginacao.innerHTML = '';
      grid.innerHTML = `
        <div class="estado-grid" role="alert">
          <div class="estado-icone" aria-hidden="true">🎬</div>
          <h3>${titulo}</h3>
          <p>${msg}</p>
          <button type="button" class="btn btn-primary" data-acao="tentar" aria-label="Tentar carregar o catálogo novamente">↻ Tentar novamente</button>
        </div>`;
    }

    function htmlVazio() {
      if (estado.view === 'favoritos' && !estado.busca && !generoAtivo()) {
        return `<div class="estado-grid"><div class="estado-icone" aria-hidden="true">⭐</div><h3>Sua lista está vazia</h3><p>Toque na estrela de qualquer filme ou série para salvá-lo aqui.</p><button type="button" class="btn btn-primary" data-acao="ir-filmes">Explorar filmes</button></div>`;
      }
      return `<div class="estado-grid"><div class="estado-icone" aria-hidden="true">😕</div><h3>Nenhum resultado encontrado</h3><p>Tente outro termo de pesquisa ou outro gênero.</p></div>`;
    }

    function legendaCard(item) {
      const generos = (item._generos || []).slice(0, CONFIG.MAX_GENEROS_CARD).join(' · ');
      if (!generos && item._leve) return item.isAgrupado ? 'Série' : 'Filme';
      return generos || (item.isAgrupado ? 'Ver Episódios' : 'Assistir');
    }

    function cardHtml(item) {
      const k = chave(item);
      const fav = favKeys.has(k);
      const titulo = esc(item.titulo);
      const rotulo = item.isAgrupado ? 'SÉRIE' : 'FILME';
      const capa = temCapa(item) ? `<img src="${esc(capaMenor(item.thumbnailUrl))}" alt="Capa de ${titulo}" width="342" height="513" loading="lazy" decoding="async">` : '';
      const nota = Number(item._nota) || 0;
      const seloNota = nota ? `<span class="nota-selo" title="Nota no TMDB">★ ${nota.toFixed(1)}</span>` : '';
      const seloQualidade = item._qualidade ? `<span class="qual-selo" title="Qualidade do vídeo">${esc(item._qualidade)}</span>` : '';

      return `
        <article class="card">
          <a href="${esc(urlDoItem(item))}" class="card-link${item.isAgrupado ? '' : ' filme-card'}"
             data-url="${esc(item.videoUrl || '')}" data-inicio="${Number(item._inicio) || 0}" data-titulo="${titulo}" data-link="${esc(item.link)}"
             aria-label="${item.isAgrupado ? 'Ver episódios de' : 'Assistir'} ${titulo}">
            <div class="card-media">
              ${capa}
              <div class="card-fallback"${temCapa(item) ? ' hidden' : ''}><i class="fb-play" aria-hidden="true">▶</i><strong class="fb-titulo">${titulo}</strong></div>
              <span class="tag${item.isAgrupado ? ' serie' : ''}">${rotulo}</span>
              ${seloQualidade}
              ${seloNota}
            </div>
            <div class="card-info">
              <h3>${titulo}</h3>
              <div class="meta"><span>${esc(legendaCard(item))}</span><span class="rating">${item._ano || '▶ Play'}</span></div>
            </div>
          </a>
          <button type="button" class="fav-btn${fav ? ' ativo' : ''}" data-key="${esc(k)}" data-titulo="${titulo}"
                  aria-pressed="${fav}" aria-label="${esc(rotuloFavorito(item.titulo, fav))}">${fav ? '★' : '☆'}</button>
          <button type="button" class="share-btn" data-compartilhar="${esc(k)}" data-titulo="${titulo}"
                  aria-label="Compartilhar ${titulo}" title="Compartilhar">📤</button>
        </article>`;
    }

    // "Retomar" no hero: só quando o destaque tem episódio no histórico (série) ou progresso salvo (filme).
    function retomarDoItem(item) {
      const k = chave(item);
      if (item.isAgrupado) {
        const h = lerHistorico().find((x) => x.k === k && x.tipo === 'serie' && x.temp && x.ep);
        if (!h) return null;
        return { href: linkDoEpisodio(h), filme: false, rotulo: `Retomar T${h.temp} · E${String(h.ep).padStart(2, '0')}` };
      }
      const p = lerProgressoPlayer()[k];
      if (!p || !(p.time > 10) || !item.videoUrl) return null;
      return { href: urlDoItem(item), filme: true, url: item.videoUrl, inicio: Math.round(p.time), rotulo: 'Retomar' };
    }

    // Nos 7 dias de festa o destaque vira um cartão de Ano Novo.
    function renderizarHeroFesta() {
      hero.classList.add('hero-festa');
      hero.hidden = false;
      const ano = new Date().getFullYear();
      const versao = `festa-${ano}`;
      if (hero.dataset.k === versao) return;
      hero.dataset.k = versao;
      hero.style.removeProperty('--capa');
      hero.innerHTML = `
        <div class="hero-bg"></div>
        <div class="hero-inner">
          <div class="hero-texto">
            <span class="eyebrow">🎆 Especial Ano Novo</span>
            <h2 class="hero-titulo">Feliz ${ano}!</h2>
            <p class="hero-sub solo">Que o ano novo venha com muita maratona. Explore os destaques ou solte fogos com um clique na tela.</p>
            <div class="hero-acoes">
              <a href="#conteudo" class="btn btn-primary">▶ Ver os destaques</a>
              <button type="button" class="btn btn-vidro" data-acao="fogos">🎆 Soltar fogos</button>
            </div>
          </div>
        </div>`;
    }

    function renderizarHero() {
      if (estado.view !== 'home' || estado.busca || generoAtivo() || filtrosExtras() || !estado.destaques.length) { hero.hidden = true; return; }
      hero.classList.remove('hero-festa');
      if (emFestaDeAnoNovo()) { renderizarHeroFesta(); return; }

      const item = estado.destaques.find(temCapa) || estado.destaques[0];
      const k = chave(item);
      const generos = (item._generos || []).slice(0, CONFIG.MAX_GENEROS_HERO);
      const retomar = retomarDoItem(item);
      const versao = `${k}|${generos.join(',')}|${diasParaAnoNovo()}|${retomar ? retomar.rotulo + (retomar.inicio || '') : ''}`;
      hero.hidden = false;
      if (hero.dataset.k === versao) { atualizarBotoesFavorito(k); return; }
      hero.dataset.k = versao;

      const titulo = esc(item.titulo);
      const fav = favKeys.has(k);
      const capa = temCapa(item) ? String(item.thumbnailUrl).replace(/"/g, '%22') : '';
      if (capa) hero.style.setProperty('--capa', `url("${capa}")`); else hero.style.removeProperty('--capa');

      hero.innerHTML = `
        <div class="hero-bg"></div>
        <div class="hero-inner">
          ${capa ? `<img class="hero-poster" src="${esc(capa)}" alt="Capa de ${titulo}" width="500" height="750" decoding="async">` : ''}
          <div class="hero-texto">
            <span class="eyebrow">🎆 Especial Ano Novo · Em destaque</span>
            <h2 class="hero-titulo">${titulo}</h2>
            <p class="hero-sub${generos.length ? '' : ' solo'}">${item.isAgrupado ? 'Série · todos os episódios em um só lugar' : 'Filme · pronto para a sua maratona'}${item._qualidade ? ` · <b class="hero-qual" title="Qualidade do vídeo">${esc(item._qualidade)}</b>` : ''}</p>
            ${generos.length ? `<div class="hero-generos">${generos.map((g) => `<span>${esc(g)}</span>`).join('')}</div>` : ''}
            <div class="hero-acoes">
              <a href="${esc(urlDoItem(item))}" class="btn btn-primary${item.isAgrupado ? '' : ' filme-card'}"
                 data-url="${esc(item.videoUrl || '')}" data-titulo="${titulo}" data-link="${esc(item.link)}"
                 aria-label="${item.isAgrupado ? 'Ver episódios de' : 'Assistir'} ${titulo}">${item.isAgrupado ? '▶ Ver episódios' : '▶ Assistir agora'}</a>
              ${retomar ? (retomar.filme
                ? `<a href="${esc(retomar.href)}" class="btn btn-vidro filme-card" data-url="${esc(retomar.url)}" data-inicio="${retomar.inicio}" data-titulo="${titulo}" data-link="${esc(item.link)}" aria-label="Retomar ${titulo} de onde você parou">▶ ${esc(retomar.rotulo)}</a>`
                : `<a href="${esc(retomar.href)}" class="btn btn-vidro" aria-label="${esc(retomar.rotulo)} de ${titulo}">▶ ${esc(retomar.rotulo)}</a>`) : ''}
              <button type="button" class="fav-btn hero-fav${fav ? ' ativo' : ''}" data-key="${esc(k)}" data-titulo="${titulo}"
                      aria-pressed="${fav}" aria-label="${esc(rotuloFavorito(item.titulo, fav))}">${fav ? '★' : '☆'}</button>
            </div>
          </div>
        </div>`;
    }

    function renderizar() {
      const total = estado.itens.length;
      grid.setAttribute('aria-busy', 'false');
      tituloSecao.textContent = tituloAtual();
      atualizarMeta();
      reservaBarras.hidden = true;
      contagem.textContent = total ? `${total} ${total === 1 ? 'título' : 'títulos'}` : '';
      renderizarHero();
      renderizarContinuar();
      renderizarAnoNovo();
      renderizarSugestao();
      renderizarEstatisticas();

      if (total === 0) { grid.innerHTML = htmlVazio(); paginacao.innerHTML = ''; salvarSessao(); return; }

      const totalPaginas = Math.ceil(total / CONFIG.ITENS_POR_PAGINA);
      estado.pagina = Math.min(Math.max(1, estado.pagina), totalPaginas);

      const inicio = (estado.pagina - 1) * CONFIG.ITENS_POR_PAGINA;
      const fim = Math.min(inicio + CONFIG.ITENS_POR_PAGINA, total);

      let html = estado.itens.slice(inicio, fim).map(cardHtml).join('');
      if (total > CONFIG.ITENS_POR_PAGINA) {
        html += `<div class="aviso-mais">Mostrando <strong>${fim}</strong> de <strong>${total}</strong> resultados.</div>`;
      }
      grid.innerHTML = html;
      renderizarPaginacao(totalPaginas);
      salvarSessao();
    }

    function renderizarPaginacao(totalPaginas) {
      if (totalPaginas <= 1) { paginacao.innerHTML = ''; return; }
      const atual = estado.pagina;
      const btn = (n, texto = n) => {
        const ativo = n === atual && texto === n;
        return `<button type="button" class="page-btn${ativo ? ' active' : ''}" data-page="${n}" aria-label="${typeof texto === 'number' ? 'Página ' + n : texto}"${ativo ? ' aria-current="page"' : ''}>${texto}</button>`;
      };

      const inicio = Math.max(1, atual - 2);
      const fim = Math.min(totalPaginas, atual + 2);
      let html = '';
      if (atual > 1) html += btn(atual - 1, '« Anterior');
      if (inicio > 1) { html += btn(1); if (inicio > 2) html += '<span class="page-dots">...</span>'; }
      for (let i = inicio; i <= fim; i++) html += btn(i);
      if (fim < totalPaginas) { if (fim < totalPaginas - 1) html += '<span class="page-dots">...</span>'; html += btn(totalPaginas); }
      if (atual < totalPaginas) html += btn(atual + 1, 'Próxima »');
      paginacao.innerHTML = html;
    }

    function irParaPagina(n) {
      estado.pagina = n;
      renderizar();
      document.querySelector('.section').scrollIntoView({ behavior: reduzirMovimento ? 'auto' : 'smooth' });
    }

    // ===================================================================
    // 7. NAVEGAÇÃO, BUSCA E FILTRO DE GÊNERO
    // ===================================================================

    const generoAtivo = () => (estado.generos.size ? estado.genero : '');

    const META_VIEW = {
      home: ['🎆 Clau Flix - Especial Ano Novo', 'Clau Flix reúne filmes e séries para maratonar e curtir o Ano Novo: catálogo com capas, notas, gêneros e player direto no navegador.'],
      filmes: ['Filmes para assistir agora - Clau Flix', 'Catálogo de filmes com capa, nota e gênero. Filtre por gênero, década e ordem e assista no navegador.'],
      series: ['Séries para maratonar - Clau Flix', 'Séries com todos os episódios organizados por temporada e player direto no navegador.'],
      favoritos: ['Minha lista - Clau Flix', 'Os filmes e séries que você salvou para assistir depois.'],
    };

    // Título e descrição acompanham a aba atual: a listagem de filmes não deve herdar o title da home.
    function atualizarMeta() {
      const meta = !estado.busca && META_VIEW[estado.view] ? META_VIEW[estado.view] : null;
      const titulo = estado.busca
        ? `Busca: "${estado.busca}" - Clau Flix`
        : (meta ? meta[0] : META_VIEW.home[0]);
      const desc = estado.busca
        ? `Resultados de filmes e séries para "${estado.busca}" no catálogo Clau Flix.`
        : (meta ? meta[1] : META_VIEW.home[1]);
      document.title = titulo;
      const pdesc = document.querySelector('meta[name="description"]');
      if (pdesc) pdesc.setAttribute('content', desc);
      const ogt = document.querySelector('meta[property="og:title"]');
      if (ogt) ogt.setAttribute('content', titulo.replace(/^🎆 /, ''));
      const ogd = document.querySelector('meta[property="og:description"]');
      if (ogd) ogd.setAttribute('content', desc);
    }

    function tituloAtual() {
      const genero = generoAtivo();
      const base = estado.busca
        ? `Resultados para: "${estado.busca}"`
        : (estado.view === 'home' && (genero || filtrosExtras()) ? 'Catálogo' : TITULOS_VIEW[estado.view]);
      const partes = [base, genero, estado.decada ? `${estado.decada}s` : ''].filter(Boolean);
      return partes.join(' · ');
    }

    // Busca por palavras: "matrix 1999" acha "The Matrix (1999)". Título que contém o
    // termo inteiro (ou começa por ele) vem antes dos que só têm as palavras soltas.
    function casarBusca(itens, termo) {
      const palavras = termo.split(/[^a-z0-9]+/).filter(Boolean);
      if (!palavras.length) return itens;
      const achados = [];
      itens.forEach((i) => {
        const alvo = i._busca;
        let primeiro = -1;
        for (const p of palavras) {
          const at = alvo.indexOf(p);
          if (at < 0) return;
          if (primeiro < 0 || at < primeiro) primeiro = at;
        }
        const peso = (alvo.includes(termo) ? 0 : 1) + (alvo.startsWith(palavras[0]) ? 0 : 1);
        achados.push({ i, peso, primeiro });
      });
      achados.sort((a, b) => a.peso - b.peso || a.primeiro - b.primeiro);
      return achados.map((x) => x.i);
    }

    function universoDaView() {
      if (estado.busca) return casarBusca(estado.todos, normalizar(estado.busca));
      if (estado.view === 'filmes') return estado.filmes;
      if (estado.view === 'series') return estado.series;
      if (estado.view === 'favoritos') return favoritosAtuais();
      return estado.todos;
    }

    function contarGeneros(itens) {
      const mapa = new Map();
      itens.forEach((i) => (i._generos || []).forEach((g) => mapa.set(g, (mapa.get(g) || 0) + 1)));
      return mapa;
    }

    function renderizarChips() {
      // Na busca leve (sem cartoes.json) não há gêneros: esconde os chips.
      if ((estado.busca && !estado.completo) || !estado.generos.size) { filtroGeneros.hidden = true; filtroGeneros.innerHTML = ''; return; }

      const rolagem = filtroGeneros.scrollLeft;
      const focado = filtroGeneros.contains(document.activeElement) ? document.activeElement.dataset.genero : null;
      const atual = generoAtivo();
      const chip = (valor, texto, qtd) =>
        `<button type="button" class="chip" data-genero="${esc(valor)}" aria-pressed="${atual === valor}">${esc(texto)}${qtd ? `<small>${qtd}</small>` : ''}</button>`;

      const ordenados = [...estado.generos].sort((a, b) => b[1] - a[1] || collator.compare(a[0], b[0]));
      // No modo leve (home.json) a contagem é do catálogo inteiro, não dos 20 destaques na tela.
      const comContagem = estado.completo;
      filtroGeneros.innerHTML = chip('', 'Todos', 0) + ordenados.map(([g, n]) => chip(g, g, comContagem ? n : 0)).join('');
      filtroGeneros.hidden = false;
      filtroGeneros.scrollLeft = rolagem;
      if (focado !== null) {
        const alvo = filtroGeneros.querySelector(`[data-genero="${CSS.escape(focado)}"]`);
        if (alvo) alvo.focus({ preventScroll: true });
      }
    }

    const filtrosExtras = () => !!(estado.decada || estado.ordem || estado.notaMin);

    function aplicarOrdemEDecada(lista) {
      let r = lista;
      if (estado.decada) { const d = parseInt(estado.decada, 10); r = r.filter((i) => i._ano >= d && i._ano < d + 10); }
      const cmp = {
        az: (a, b) => collator.compare(a.titulo, b.titulo),
        za: (a, b) => collator.compare(b.titulo, a.titulo),
        novos: (a, b) => (b._ano || 0) - (a._ano || 0) || collator.compare(a.titulo, b.titulo),
        antigos: (a, b) => (a._ano || 9999) - (b._ano || 9999) || collator.compare(a.titulo, b.titulo),
      }[estado.ordem];
      return cmp ? [...r].sort(cmp) : r;
    }

    function renderizarOrdem(universo, decadasProntas = null) {
      const decadas = decadasProntas || [...new Set(universo.filter((i) => i._ano).map((i) => Math.floor(i._ano / 10) * 10))].sort((a, b) => b - a);
      if (estado.decada && !decadas.includes(parseInt(estado.decada, 10))) estado.decada = '';
      selDecada.innerHTML = '<option value="">Todas</option>' + decadas.map((d) => `<option value="${d}">${d}s</option>`).join('');
      selDecada.value = estado.decada;
      selOrdem.value = estado.ordem;
      selNotaMin.value = estado.notaMin;
      selDecada.closest('label').hidden = !decadas.length;
      ordemBox.hidden = !(universo.length || decadas.length);
    }

    function recalcular({ resetPagina = false } = {}) {
      if (!estado.completo) {
        // Busca no modo leve: usa o índice de títulos (busca.json) sem baixar o cartoes.json.
        if (estado.busca && estado.indiceBusca) {
          renderizarOrdem([], estado.decadas);
          renderizarChips();
          estado.itens = aplicarOrdemEDecada(casarBusca(estado.indiceBusca, normalizar(estado.busca)));
          if (resetPagina) estado.pagina = 1;
          renderizar();
          return;
        }
        // Home leve: chips, décadas e destaques já vêm prontos do home.json.
        renderizarOrdem([], estado.decadas);
        renderizarChips();
        const genero = generoAtivo();
        let lista = genero ? estado.destaques.filter((i) => (i._generos || []).includes(genero)) : estado.destaques;
        if (estado.notaMin) { const min = Number(estado.notaMin); lista = lista.filter((i) => (Number(i._nota) || 0) >= min); }
        estado.itens = aplicarOrdemEDecada(lista);
        if (resetPagina) estado.pagina = 1;
        renderizar();
        return;
      }

      const universo = universoDaView();
      renderizarOrdem(universo);
      estado.generos = estado.temClassificacao ? contarGeneros(universo) : new Map();
      if (estado.temClassificacao && estado.genero && !estado.generos.has(estado.genero)) estado.genero = '';

      const genero = generoAtivo();
      if (genero) estado.itens = universo.filter((i) => (i._generos || []).includes(genero));
      else estado.itens = (estado.view === 'home' && !estado.busca && !filtrosExtras()) ? estado.destaques : universo;
      if (estado.notaMin) { const min = Number(estado.notaMin); estado.itens = estado.itens.filter((i) => (Number(i._nota) || 0) >= min); }
      estado.itens = aplicarOrdemEDecada(estado.itens);

      if (resetPagina) estado.pagina = 1;
      renderizarChips();
      renderizar();
    }

    async function alternarGenero(genero) {
      estado.genero = estado.genero === genero ? '' : genero;
      if (estado.genero && !(await garantirLista())) return;
      recalcular({ resetPagina: true });
    }

    async function mudarView(novaView) {
      buscar.cancelar();
      estado.view = novaView;
      estado.busca = '';
      searchInput.value = '';
      marcarNavAtiva(novaView);
      // "Início" volta ao começo: sem gênero, ordenação ou década pendurados da aba anterior.
      if (novaView === 'home') { estado.genero = ''; estado.ordem = ''; estado.decada = ''; }
      if (novaView !== 'home' && !(await garantirLista())) return;
      recalcular({ resetPagina: true });

      if (!navegandoHistorico) {
        const url = new URL(location.href);
        if (novaView === 'home') url.searchParams.delete('view'); else url.searchParams.set('view', novaView);
        history.pushState({ view: novaView }, '', url.pathname + url.search + url.hash);
      }
    }

    let navegandoHistorico = false;
    window.addEventListener('popstate', (e) => {
      const alvo = (e.state && e.state.view) || viewDaUrl() || 'home';
      navegandoHistorico = true;
      Promise.resolve(mudarView(alvo)).finally(() => { navegandoHistorico = false; });
    });

    async function executarBusca() {
      const texto = searchInput.value.trim();
      if (!normalizar(texto)) { mudarView(estado.view); return; }
      estado.busca = texto;
      if (!estado.completo) {
        // Busca leve: baixa só o índice de títulos; o cartoes.json fica para as abas.
        try {
          await carregarIndiceBusca();
        } catch (erro) {
          console.warn('[Clau Flix] busca.json indisponível; usando o cartões completo.', erro);
          if (!(await garantirLista())) return;
        }
      }
      recalcular({ resetPagina: true });
    }
    const buscar = debounce(executarBusca, CONFIG.DEBOUNCE_MS);

    // Sessão com filtro, busca ou aba que não seja a home só funciona com o catálogo completo.
    const precisaLista = () => estado.view !== 'home' || !!estado.busca || !!estado.genero || !!estado.ordem || !!estado.decada || !!estado.notaMin;

    // A aba vem da URL (?view=filmes): link compartilhável e F5 não troca de tela.
    // Sem parâmetro, sempre abre em Destaques — e não na última aba visitada.
    function viewDaUrl() {
      const v = new URLSearchParams(location.search).get('view');
      return TITULOS_VIEW[v] ? v : '';
    }

    function restaurarSessao() {
      estado.view = viewDaUrl() || 'home';
      estado.busca = storage.ler(sessionStorage, SS.SEARCH, '');
      estado.genero = storage.ler(sessionStorage, SS.GENRE, '');
      estado.ordem = storage.ler(sessionStorage, SS.ORDEM, '');
      estado.decada = storage.ler(sessionStorage, SS.DECADA, '');
      estado.notaMin = storage.ler(sessionStorage, SS.NOTA, '');
      estado.pagina = parseInt(storage.ler(sessionStorage, SS.PAGE, '1'), 10) || 1;

      searchInput.value = estado.busca;
      marcarNavAtiva(estado.view);
    }

    // ===================================================================
    // 8. PLAYER MODAL
    // ===================================================================
    let focoAnterior = null;

    function abrirPlayer(videoUrl, titulo, linkHtml, inicio = 0) {
      if (window.ClauPlayer) {
        ClauPlayer.escolher({
          chave: linkHtml, videoUrl, titulo, subtitulo: 'Filme', link: linkHtml, workerUrl: CONFIG.WORKER_URL, inicio,
          aoIniciar: () => registrarFilme(linkHtml, titulo),
          aoFechar: () => renderizarContinuar(),
          segmentos: () => ClauPlayer.segmentosDoArquivo(linkHtml),
        });
        return;
      }
      registrarFilme(linkHtml, titulo);
      if (!videoUrl || !videoUrl.trim() || videoUrl === 'undefined') {
        alert('Link do vídeo não encontrado no catálogo. Abrindo a página do título.');
        window.location.href = urlDetalheFilme(linkHtml);
        return;
      }

      focoAnterior = document.activeElement;
      modalTitulo.textContent = titulo;
      // Páginas .html de título não são publicadas no Pages (dão 404): aponta para a ficha interna.
      linkOriginal.href = urlDetalheFilme(linkHtml);
      playerContainer.innerHTML = '<p>Carregando vídeo...</p>';
      videoModal.classList.add('aberto');
      document.body.classList.add('modal-aberto');
      const overlay = document.getElementById('cinemaOverlay');
      if (overlay) overlay.classList.add('visivel');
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
            <a href="${esc(urlDetalheFilme(linkHtml))}" class="btn-erro">Abrir ficha do título</a>
          </div>`;
      });
    }

    function fecharModal() {
      videoModal.classList.remove('aberto');
      document.body.classList.remove('modal-aberto');
      document.body.classList.remove('cinema');
      const overlay = document.getElementById('cinemaOverlay');
      if (overlay) overlay.classList.remove('visivel');
      const btnCinema = $('btnCinema');
      if (btnCinema) { btnCinema.textContent = '💡 Luzes'; btnCinema.setAttribute('aria-pressed', 'false'); }
      playerContainer.innerHTML = '';
      renderizarContinuar();
      if (focoAnterior && focoAnterior.focus) focoAnterior.focus();
    }

    // ===================================================================
    // 9. EVENTOS (DELEGAÇÃO)
    // ===================================================================
    // Um único listener cobre hero e grid (retry, favoritos e filmes no modal)
    document.addEventListener('click', (e) => {
      if (e.target.closest('[data-acao="tentar"]')) { iniciar(); return; }
      if (e.target.closest('[data-acao="ir-home"]')) { window.location.href = '/'; return; }
      if (e.target.closest('[data-acao="ir-filmes"]')) { mudarView('filmes'); return; }
      if (e.target.closest('[data-acao="fogos"]')) { window.dispatchEvent(new Event('clauflix:fogos')); return; }

      const rem = e.target.closest('[data-remover]');
      if (rem) { gravarHistorico(lerHistorico().filter((h) => h.k !== rem.dataset.remover)); renderizarContinuar(); return; }

      const fav = e.target.closest('.fav-btn');
      if (fav) { alternarFavorito(fav); return; }

      const compartilhar = e.target.closest('[data-compartilhar]');
      if (compartilhar) { compartilharItem(compartilhar.dataset.compartilhar, compartilhar.dataset.titulo); return; }

      const filme = e.target.closest('.filme-card');
      const teclaModificadora = e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0;
      if (filme && !teclaModificadora) {
        e.preventDefault();

        const direto = (filme.classList.contains('btn') || filme.closest('#continuar')) && (filme.dataset.url || filme.dataset.link);
        const inicio = Number(filme.dataset.inicio) || 0;
        if (!direto) window.location.href = urlDetalheFilme(filme.dataset.link);
        else if (filme.dataset.url) abrirPlayer(filme.dataset.url, filme.dataset.titulo, filme.dataset.link, inicio);
        else abrirPlayerDoIndice(filme.dataset.link, filme.dataset.titulo, inicio);   // vídeo vem do videos.json
      }
    });

    grid.addEventListener('error', (e) => {
      if (e.target.tagName !== 'IMG') return;
      e.target.hidden = true;
      const fallback = e.target.nextElementSibling;
      if (fallback) fallback.hidden = false;
    }, true);

    hero.addEventListener('error', (e) => {
      if (e.target.classList && e.target.classList.contains('hero-poster')) e.target.style.display = 'none';
    }, true);

    paginacao.addEventListener('click', (e) => {
      const b = e.target.closest('[data-page]');
      if (b) irParaPagina(parseInt(b.dataset.page, 10));
    });

    filtroGeneros.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-genero]');
      if (chip) alternarGenero(chip.dataset.genero);
    });

    $('topo').addEventListener('click', (e) => {
      const alvo = e.target.closest('[data-view]');
      if (!alvo) return;
      e.preventDefault();
      mudarView(alvo.dataset.view);
    });

    window.addEventListener('scroll', () => $('topo').classList.toggle('rolou', window.scrollY > 20), { passive: true });
    $('btnFechar').addEventListener('click', fecharModal);
    const btnCinema = $('btnCinema');
    if (btnCinema) btnCinema.addEventListener('click', () => {
      const ligado = document.body.classList.toggle('cinema');
      btnCinema.textContent = ligado ? '🌙 Luzes' : '💡 Luzes';
      btnCinema.setAttribute('aria-pressed', String(ligado));
    });
    videoModal.addEventListener('click', (e) => { if (e.target === videoModal) fecharModal(); });
    document.addEventListener('keydown', (e) => {
      if (!videoModal.classList.contains('aberto')) return;
      if (e.key === 'Escape') { fecharModal(); return; }
      if (e.key !== 'Tab') return;
      // Focus trap: o Tab circula dentro do modal enquanto ele está aberto.
      const focaveis = videoModal.querySelectorAll('a[href], button:not([disabled]), video[controls], iframe, [tabindex]:not([tabindex="-1"])');
      if (!focaveis.length) return;
      const primeiro = focaveis[0];
      const ultimo = focaveis[focaveis.length - 1];
      if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
      else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
    });
    searchInput.addEventListener('input', buscar);
    $('btnSurpresa').addEventListener('click', surpreenda);
    selOrdem.addEventListener('change', async () => {
      estado.ordem = selOrdem.value;
      if (estado.ordem && !(await garantirLista())) return;
      recalcular({ resetPagina: true });
    });
    selDecada.addEventListener('change', async () => {
      estado.decada = selDecada.value;
      if (estado.decada && !(await garantirLista())) return;
      recalcular({ resetPagina: true });
    });
    selNotaMin.addEventListener('change', async () => {
      estado.notaMin = selNotaMin.value;
      if (estado.notaMin && !(await garantirLista())) return;
      recalcular({ resetPagina: true });
    });

    // A home pode voltar do cache de navegação (botão voltar) sem rodar o script de novo:
    // relê histórico e favoritos do storage para "Continuar assistindo" e as estrelas não ficarem velhos.
    let assinaturaFavoritos = '';
    function recarregarDoStorage() {
      if (!estado.homeOk && !estado.completo) return;

      favoritos = storage.lerArray(localStorage, LS.FAVORITOS);
      favKeys = new Set(favoritos.map((f) => f.k));
      const sigFav = favoritos.map((f) => f.k).join('|');
      if (sigFav !== assinaturaFavoritos) {
        assinaturaFavoritos = sigFav;
        if (estado.view === 'favoritos') recalcular();
      }

      document.querySelectorAll('.fav-btn').forEach((b) => {
        const ativo = favKeys.has(b.dataset.key);
        if (b.classList.contains('ativo') === ativo) return;
        b.classList.toggle('ativo', ativo);
        b.setAttribute('aria-pressed', String(ativo));
        b.textContent = ativo ? '★' : '☆';
        b.setAttribute('aria-label', rotuloFavorito(b.dataset.titulo, ativo));
      });

      if (assinaturaDoContinuar() !== assinaturaContinuar) renderizarContinuar();
    }
    window.addEventListener('pageshow', (e) => { if (e.persisted) recarregarDoStorage(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) recarregarDoStorage(); });
    window.addEventListener('storage', (e) => {
      if (!e.key || e.key === LS.HISTORICO || e.key === LS.PROGRESSO || e.key === LS.FAVORITOS) recarregarDoStorage();
    });

    // ===================================================================
    // 10. INICIALIZAÇÃO
    // ===================================================================
    const SEM_RESPOSTA = Symbol('sem-resposta');
    const atraso = (ms) => new Promise((resolve) => setTimeout(() => resolve(SEM_RESPOSTA), ms));

    function carregarClassificacao() {
      return buscarJson(CONFIG.CLASSIFICACAO_URL, CONFIG.CLASSIFICACAO_TIMEOUT_MS)
        .then(async (cls) => {
          if (cls && Array.isArray(cls.parts)) {
            const partes = await Promise.all(cls.parts.map((p) => buscarJson(p, CONFIG.CLASSIFICACAO_TIMEOUT_MS)));
            cls = Object.assign({}, ...partes);
          }
          return cls && typeof cls === 'object' && !Array.isArray(cls) ? cls : null;
        })
        .catch((erro) => { console.warn('[Clau Flix] classificacao.json indisponível; seguindo sem gêneros.', erro); return null; });
    }

    // Catálogo completo (37 MB em partes + 19 MB de classificação): só como plano B.
    async function carregarCatalogoCompleto() {
      const promessaCls = carregarClassificacao();
      const promessaNotas = carregarNotas();
      const catalogo = await buscarCatalogo(CONFIG.FETCH_TIMEOUT_MS);
      if (!Array.isArray(catalogo)) throw new Error('Formato inválido do catálogo');

      const cedo = await Promise.race([promessaCls, atraso(CONFIG.CLASSIFICACAO_GRACA_MS)]);
      const chegouCedo = cedo !== SEM_RESPOSTA;
      prepararCatalogo(catalogo, chegouCedo ? cedo : null);
      estado.completo = true;
      if (!estado.homeOk) gerenciarDestaques();

      if (!chegouCedo) {
        promessaCls.then((cls) => {
          if (!cls) return;
          prepararCatalogo(catalogo, cls);
          recalcular();
        });
      }
      promessaNotas.then((notas) => {
        if (!notas) return;
        estado.notas = notas;
        aplicarNotas();
        recalcular();
      });
    }

    // Aquece o cache HTTP de cartoes.json quando o navegador fica ocioso: o download (~1 MB
    // comprimido, segundos num 4G fraco) já aconteceu quando a pessoa clica em Filmes/Séries.
    // Pulado em economia de dados e em 2G/3G, onde os bytes extras custariam caro.
        function preaquecerLista() {
      if (estado.completo) return;
      const conexao = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      const lenta = /(^|- )2g$|^3g$/.test(String((conexao && conexao.effectiveType) || ''));
      if (conexao && (conexao.saveData || lenta)) return;
      const ocioso = window.requestIdleCallback || ((fn) => setTimeout(fn, 1500));
      // Só baixa o cartoes.json quando a pessoa começa a usar a página (rolar, tocar ou
      // clicar), nunca ao abrir a home: quem só quer buscar usa o índice leve (busca.json).
      const disparar = () => {
        if (estado.completo || estado.busca || document.activeElement === searchInput) return;
        ocioso(() => {
          if (estado.completo || estado.busca || document.activeElement === searchInput) return;
          fetch(comVersao(CONFIG.CARTOES_URL), { priority: 'low' })
            .then((r) => (r.ok ? r.arrayBuffer() : null))
            .catch(() => {});
        }, { timeout: 3000 });
      };
      ['pointerdown', 'touchstart', 'scroll'].forEach((ev) => window.addEventListener(ev, disparar, { once: true, passive: true }));
    }

    // Busca sozinha na home: não precisa do cartoes.json, só do índice leve de títulos.
    const EstadoSoBusca = () => !!estado.busca && !estado.genero && !estado.ordem && !estado.decada && !estado.notaMin && estado.view === 'home';

    // O que as abas, a busca, os filtros e Minha Lista precisam: um cartão por título, não o catálogo inteiro.
    let carregandoLista = null;
    function garantirLista() {
      if (estado.completo) return Promise.resolve(true);
      if (carregandoLista) return carregandoLista;

      carregandoLista = (async () => {
        mostrarSkeleton();
        try {
          const cartoes = await buscarJson(CONFIG.CARTOES_URL, CONFIG.FETCH_TIMEOUT_MS);
          prepararCartoes(cartoes);
          return true;
        } catch (erro) {
          console.warn('[Clau Flix] cartoes.json indisponível; carregando o catálogo completo.', erro);
          await carregarCatalogoCompleto();
          return true;
        }
      })()
        .catch((erro) => {
          console.error('[Clau Flix] falha ao carregar a lista de títulos:', erro);
          mostrarErro(erro);
          return false;
        })
        .finally(() => { carregandoLista = null; });

      return carregandoLista;
    }

    // Plano B: sem home.json (deploy antigo ou arquivo corrompido). O cartoes.json já tem
    // título, link, capa, ano, nota e gêneros de todos os títulos — dá para abrir as abas,
    // a busca e Minha Lista sem baixar as 6 partes (37 MB) + a classificação (19 MB).
    async function iniciarCatalogoCompleto() {
      mostrarSkeleton();
      try {
        const cartoes = await buscarJson(CONFIG.CARTOES_URL, CONFIG.FETCH_TIMEOUT_MS).catch(() => null);
        if (Array.isArray(cartoes) && cartoes.length) {
          prepararCartoes(cartoes);
          if (!estado.homeOk) gerenciarDestaques();
        } else {
          await carregarCatalogoCompleto();
        }
        restaurarSessao();
        recalcular();
      } catch (erro) {
        console.error('Falha ao carregar o catálogo:', erro);
        mostrarErro(erro);
      }
    }

    // O Pages devolve a home (200) para qualquer caminho desconhecido: avisa em vez de fingir que a página existe.
    const ROTAS_CONHECIDAS = new Set(['/', '/index.html', '/serie', '/serie.html']);
    function rotaDesconhecida() {
      let caminho = location.pathname.toLowerCase();
      try { caminho = decodeURIComponent(caminho); } catch { /* mantém como veio */ }
      if (ROTAS_CONHECIDAS.has(caminho)) return false;
      return !(caminho.endsWith('/') && ROTAS_CONHECIDAS.has(caminho.slice(0, -1)));
    }

    function paginaNaoEncontrada() {
      document.title = 'Página não encontrada - Clau Flix';
      tituloSecao.textContent = 'Página não encontrada';
      contagem.textContent = '';
      hero.hidden = true;
      continuarEl.hidden = true;
      anoNovoEl.hidden = true;
      reservaBarras.hidden = true;
      filtroGeneros.hidden = true;
      ordemBox.hidden = true;
      paginacao.innerHTML = '';
      grid.setAttribute('aria-busy', 'false');
      const endereco = esc(location.pathname);
      grid.innerHTML = `
        <div class="estado-grid" role="alert">
          <div class="estado-icone" aria-hidden="true">🔍</div>
          <h3>Essa página não existe</h3>
          <p>O endereço <code>${endereco}</code> não leva a nenhum título. Use a busca acima ou volte para os destaques.</p>
          <button type="button" class="btn btn-primary" data-acao="ir-home">Ver os destaques</button>
        </div>`;
    }

    async function iniciar() {
      mostrarSkeleton();
      if (rotaDesconhecida()) { paginaNaoEncontrada(); return; }
      await carregarVersao();
      const home = await carregarHome();
      if (!home) { await iniciarCatalogoCompleto(); return; }

      try {
        aplicarHome(home);
      } catch (erro) {
        console.warn('[Clau Flix] home.json inválido; carregando o catálogo completo.', erro);
        await iniciarCatalogoCompleto();
        return;
      }

      restaurarSessao();
      // Sessão só com busca na home: basta o índice leve (busca.json).
      const soBusca = EstadoSoBusca();
      if (soBusca && !estado.completo) {
        try {
          await carregarIndiceBusca();
        } catch (erro) {
          console.warn('[Clau Flix] busca.json indisponível; usando o cartões completo.', erro);
          if (!(await garantirLista())) return;
        }
      } else if (precisaLista() && !(await garantirLista())) return;
      if (!estado.completo && !estado.busca) preaquecerLista();
      recalcular();
    }

    $('anoAtual').textContent = new Date().getFullYear();
    iniciarSlideshow();
    iniciarFogos();
    iniciarLuzes();

    // Tema claro/escuro: a escolha fica salva e o <head> já aplica antes do primeiro paint.
    const TEMA_KEY = 'clauFlix_tema';
    let tema = 'escuro';
    try { tema = localStorage.getItem(TEMA_KEY) === 'claro' ? 'claro' : 'escuro'; } catch (e) { /* sem storage */ }
    function aplicarTema(escolhido) {
      const claro = escolhido === 'claro';
      document.documentElement.dataset.tema = claro ? 'claro' : 'escuro';
      // A barra do navegador acompanha o tema; sem isso ela fica escura no modo claro.
      const metaCor = document.querySelector('meta[name="theme-color"]');
      if (metaCor) metaCor.setAttribute('content', claro ? '#f6f0df' : '#060606');
      btnTema.textContent = claro ? '🌙' : '☀️';
      btnTema.setAttribute('aria-pressed', String(claro));
      btnTema.setAttribute('aria-label', claro ? 'Mudar para o modo escuro' : 'Mudar para o modo claro');
    }
    aplicarTema(tema);
    btnTema.addEventListener('click', () => {
      tema = tema === 'claro' ? 'escuro' : 'claro';
      aplicarTema(tema);
      try { localStorage.setItem(TEMA_KEY, tema); } catch (e) { /* sem storage */ }
    });

    // No celular a busca fica atrás da lupa do cabeçalho.
    btnBusca.addEventListener('click', () => {
      const aberta = cabecalho.classList.toggle('busca-aberta');
      btnBusca.setAttribute('aria-expanded', String(aberta));
      btnBusca.setAttribute('aria-label', aberta ? 'Fechar busca' : 'Abrir busca');
      if (aberta) setTimeout(() => searchInput.focus(), 30);
    });

    // A contagem regressiva vira horas/minutos/segundos no dia 31: atualiza o texto a cada segundo.
    // A festa também muda com a página aberta: na virada, os cartões ganham a moldura dourada
    // e o herói vira o cartão de Ano Novo, sem precisar recarregar.
    let festa = emFestaDeAnoNovo();
    document.body.classList.toggle('festa', festa);
    setInterval(() => {
      const festaAgora = emFestaDeAnoNovo();
      if (festaAgora !== festa) {
        festa = festaAgora;
        document.body.classList.toggle('festa', festa);
        renderizarHero();
      }
      atualizarFaixaAno();
      atualizarRodapeAno();
      atualizarContagemGigante();
    }, 1000);
    atualizarFaixaAno();
    atualizarRodapeAno();
    atualizarContagemGigante();
    iniciar();
  })();
