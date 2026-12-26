/*
 * nucleo.js — biblioteca de pesquisa de reportagens e comentários no YouTube
 * Usa só a API oficial (YouTube Data API v3). Sem dependências.
 * Navegador: <script src="nucleo.js"></script>  -> window.PesquisaYT
 * Node 18+:  const PesquisaYT = require('./nucleo.js')
 * Licença MIT · Fábio Bispo dos Santos
 */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.PesquisaYT = fabrica();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const BASE = 'https://www.googleapis.com/youtube/v3/';
  const LIMITE_BUSCAS_DIA = 100;

  const MSG = {
    commentsDisabled: 'Os comentários estão desativados neste vídeo.',
    videoNotFound: 'Vídeo não encontrado (removido ou privado).',
    quotaExceeded: 'Cota diária da API esgotada. Ela volta à meia-noite do horário do Pacífico (4h ou 5h em Brasília).',
    rateLimitExceeded: 'Limite de chamadas da API atingido. Se for o limite diário de buscas, ele volta à meia-noite do horário do Pacífico (4h ou 5h em Brasília).',
    keyInvalid: 'Chave inválida. Confira se copiou a chave inteira, sem espaços.',
    accessNotConfigured: 'A YouTube Data API v3 não está ativada no projeto desta chave (passo 3 do guia).',
    bloqueio: 'Esta chave tem restrições que impedem o uso aqui. Revise as restrições da chave no Google Cloud.',
  };
  const APELIDO = {
    API_KEY_INVALID: 'keyInvalid', SERVICE_DISABLED: 'accessNotConfigured', dailyLimitExceeded: 'quotaExceeded',
    RATE_LIMIT_EXCEEDED: 'rateLimitExceeded', userRateLimitExceeded: 'rateLimitExceeded',
    API_KEY_SERVICE_BLOCKED: 'bloqueio', API_KEY_HTTP_REFERRER_BLOCKED: 'bloqueio', API_KEY_IP_ADDRESS_BLOCKED: 'bloqueio', ipRefererBlocked: 'bloqueio',
  };
  // erros que valem para qualquer chamada: não adianta seguir para o próximo item
  const FATAIS = new Set(['quotaExceeded', 'rateLimitExceeded', 'keyInvalid', 'accessNotConfigured', 'bloqueio', 'rede']);

  class ErroAPI extends Error {
    constructor(msg, motivo) { super(msg); this.name = 'ErroAPI'; this.motivo = motivo; this.fatal = FATAIS.has(motivo); }
  }

  const semAcento = s => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const listar = s => (Array.isArray(s) ? s : String(s ?? '').split(/[\n,;]/)).map(x => String(x).trim()).filter(Boolean);
  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  /** Procura palavra ou expressão sem diferenciar acento e maiúscula. "educa*" aceita qualquer final. */
  function contem(texto, termo) {
    let t = semAcento(termo).trim();
    if (!t) return false;
    const prefixo = t.endsWith('*');
    if (prefixo) t = t.slice(0, -1);
    if (!t) return false;
    return new RegExp('(?<![\\p{L}\\p{N}])' + escRe(t).replace(/\s+/g, '\\s+') + (prefixo ? '' : '(?![\\p{L}\\p{N}])'), 'u').test(semAcento(texto));
  }

  function idDoVideo(s) {
    s = String(s ?? '').trim();
    if (/^[\w-]{11}$/.test(s)) return s;
    try {
      const u = new URL(/^https?:/i.test(s) ? s : 'https://' + s);
      const h = u.hostname.replace(/^(www|m|music)\./, '');
      let id = null;
      if (h === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
      else if (h === 'youtube.com' || h === 'youtube-nocookie.com') id = u.searchParams.get('v') || (u.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/]+)/) || [])[1];
      return /^[\w-]{11}$/.test(id || '') ? id : null;
    } catch (e) { return null; }
  }

  function segundos(iso) {
    const m = String(iso || '').match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
    return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0;
  }

  /** Divide o período em anos: melhora a cobertura de períodos longos (uma busca por ano). */
  function intervalos(de, ate, porAno) {
    const ini = de ? de + 'T00:00:00Z' : '';
    let fim = '';
    if (ate) { const d = new Date(ate + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); fim = d.toISOString().slice(0, 19) + 'Z'; }
    if (!porAno || !de) return [{ de: ini, ate: fim }];
    const limite = fim || new Date().toISOString().slice(0, 19) + 'Z', out = [];
    for (let a = +de.slice(0, 4), x = ini; x < limite; a++) {
      const prox = (a + 1) + '-01-01T00:00:00Z', y = prox < limite ? prox : limite;
      out.push({ de: x, ate: y }); x = y;
    }
    return out;
  }

  /** "Economia: inflação, juros" (uma categoria por linha) -> [{nome, termos}] */
  function lerCategorias(txt) {
    if (Array.isArray(txt)) return txt;
    return String(txt ?? '').split('\n').map(l => {
      const i = l.indexOf(':'); if (i < 1) return null;
      const termos = listar(l.slice(i + 1)); return termos.length ? { nome: l.slice(0, i).trim(), termos } : null;
    }).filter(Boolean);
  }

  const IMPRENSA = ['globo', 'g1', 'jornal*', 'record*', 'sbt*', 'band', 'bandnews*', 'cnn*', 'tv brasil', 'tv cultura', 'metropoles', 'uol', 'bbc*', 'jovem pan*', 'estadao', 'folha*', 'veja', 'r7', 'correio*', 'noticia*', 'news', 'tv senado', 'tv camara', 'agencia brasil', 'reuters', 'associated press', 'al jazeera*', 'dw*', 'euronews*', 'rtp*', 'the new york times', 'the guardian', 'el pais', 'le monde', 'france 24*', 'gazeta*', 'diario*', 'tribuna*', 'reporter*', 'globonews', 'poder360', 'exame', 'infomoney', 'nexo jornal', 'intercept*', 'piaui', 'agencia publica', 'telejornal*', 'canal rural', 'tv pajucara', 'times brasil*', 'cnbc*', 'agencia infra', 'agencia eixos', 'rede tv*', 'redetv*', 'tv gazeta*', 'cbn*', 'tv meio norte', 'rba tv*'];

  /** Aplica filtros e categorias definidos pelo pesquisador. Não altera a lista recebida. */
  function classificar(videos, { incluir = '', excluir = '', categorias = '', imprensa = IMPRENSA, idioma = '' } = {}) {
    const inc = listar(incluir), exc = listar(excluir), cats = lerCategorias(categorias), imp = listar(imprensa);
    return videos.map(v => {
      const txt = v.titulo + ' \n ' + v.descricao;
      return Object.assign({}, v, {
        categorias: cats.filter(c => c.termos.some(t => contem(txt, t))).map(c => c.nome).join(' | '),
        canalImprensa: imp.some(t => contem(v.canal, t)),
        // sem idioma declarado no YouTube, o vídeo é mantido
        passaFiltro: (!idioma || !v.idioma || v.idioma.toLowerCase().split('-')[0] === idioma) && (!inc.length || inc.some(t => contem(txt, t))) && !exc.some(t => contem(txt, t)),
      });
    });
  }

  class Cliente {
    /** @param {{chave:string, fetch?:Function, sinal?:AbortSignal, aoGastar?:Function, espera?:number}} o */
    constructor(o) {
      if (!o || !o.chave) throw new ErroAPI('Informe a chave da API do YouTube.', 'semChave');
      this.chave = o.chave; this.f = o.fetch || ((...a) => fetch(...a)); this.sinal = o.sinal; this.aoGastar = o.aoGastar || (() => {});
      this.espera = o.espera ?? 1000; this.gasto = { buscas: 0, unidades: 0 };
    }
    async chamar(caminho, params) {
      const u = new URL(BASE + caminho);
      for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, v);
      u.searchParams.set('key', this.chave);
      for (let t = 0; ; t++) {
        if (this.sinal && this.sinal.aborted) throw new ErroAPI('Interrompido.', 'interrompido');
        let r, j;
        this.gasto[caminho === 'search' ? 'buscas' : 'unidades']++; this.aoGastar(caminho);
        try { r = await this.f(u.toString(), { signal: this.sinal }); j = await r.json().catch(() => ({})); }
        catch (e) {
          if (this.sinal && this.sinal.aborted) throw new ErroAPI('Interrompido.', 'interrompido');
          if (t < 2) { await new Promise(ok => setTimeout(ok, this.espera * 2 ** t)); continue; }
          throw new ErroAPI('Sem conexão com a API do YouTube. Verifique sua internet.', 'rede');
        }
        if (r.ok) return j;
        if (r.status >= 500 && t < 2) { await new Promise(ok => setTimeout(ok, this.espera * 2 ** t)); continue; }
        const er = j.error || {}, bruto = [(er.details || []).map(d => d.reason).find(Boolean), er.errors && er.errors[0] && er.errors[0].reason].filter(Boolean);
        const motivo = bruto.map(x => APELIDO[x] || x).find(x => MSG[x]) || bruto[0] || 'http' + r.status;
        throw new ErroAPI(MSG[motivo] || er.message || 'Erro HTTP ' + r.status, motivo);
      }
    }
    testar() { return this.chamar('videos', { part: 'id', id: 'dQw4w9WgXcQ' }); }

    /** Completa os dados dos vídeos (título, canal, data, duração, números). 1 unidade a cada 50. */
    async detalhes(ids, termos = {}) {
      const out = [], coletadoEm = new Date().toISOString();
      for (let i = 0; i < ids.length; i += 50) {
        const j = await this.chamar('videos', { part: 'snippet,statistics,contentDetails', id: ids.slice(i, i + 50).join(','), maxResults: 50 });
        for (const v of j.items || []) {
          const s = v.snippet || {}, n = v.statistics || {};
          out.push({ id: v.id, titulo: s.title || '', canal: s.channelTitle || '', canalId: s.channelId || '', publicado: s.publishedAt || '',
            duracaoSeg: segundos(v.contentDetails && v.contentDetails.duration), visualizacoes: n.viewCount === undefined ? null : +n.viewCount,
            curtidas: n.likeCount === undefined ? null : +n.likeCount, comentarios: n.commentCount === undefined ? null : +n.commentCount,
            descricao: s.description || '', idioma: s.defaultAudioLanguage || s.defaultLanguage || '', termos: (termos[v.id] || []).join(' | '), link: 'https://www.youtube.com/watch?v=' + v.id, coletadoEm });
        }
      }
      return out;
    }

    /** Busca vídeos. Cada página (até 50 vídeos) gasta 1 das 100 buscas diárias. */
    async buscar(o) {
      const termos = listar(o.termos), per = intervalos(o.de, o.ate, o.porAno), paginas = Math.max(1, o.paginas || 1);
      if (!termos.length) throw new ErroAPI('Informe ao menos um termo de busca.', 'semTermo');
      const achados = new Map(), erros = [], total = termos.length * per.length; let feito = 0, parou = false;
      fora: for (const q of termos) for (const p of per) {
        let token = '';
        try {
          for (let n = 0; n < paginas; n++) {
            const j = await this.chamar('search', { part: 'id', type: 'video', q, maxResults: 50, order: o.ordem || 'relevance', pageToken: token,
              publishedAfter: p.de, publishedBefore: p.ate, regionCode: o.pais, relevanceLanguage: o.idioma, videoDuration: o.duracao,
              videoCategoryId: o.categoriaYT, channelId: o.canalId });
            for (const it of j.items || []) { const id = it.id && it.id.videoId; if (!id) continue; if (!achados.has(id)) achados.set(id, []); if (!achados.get(id).includes(q)) achados.get(id).push(q); }
            token = j.nextPageToken; if (!token) break;
          }
        } catch (e) {
          if (e.motivo !== 'interrompido') erros.push(`Busca “${q}”: ${e.message}`);
          if (e.fatal || e.motivo === 'interrompido') { parou = true; break fora; }
        }
        feito++; if (o.progresso) o.progresso({ feito, total, encontrados: achados.size, termo: q });
      }
      let videos = [];
      // Os vídeos já achados custaram buscas: completa os dados mesmo se a busca parou no meio.
      if (achados.size) {
        const s = this.sinal; this.sinal = undefined;
        try { videos = await this.detalhes([...achados.keys()], Object.fromEntries(achados)); }
        catch (e) { erros.push('Detalhes dos vídeos: ' + e.message); }
        finally { this.sinal = s; }
      }
      return { videos, erros, completo: !parou && !erros.length };
    }

    /** Extrai comentários (e respostas) de um vídeo. aoReceber(lote) recebe os itens já coletados, página a página. */
    async comentarios(video, { max = 0, respostas = true, ordem = 'relevance', aoReceber = () => {} } = {}) {
      const vid = typeof video === 'string' ? video : video.id, titulo = video.titulo || ''; let token = '', n = 0;
      const item = (c, tipo, pai, nResp) => { const s = c.snippet; return { videoId: vid, videoTitulo: titulo, tipo, id: c.id, idPai: pai,
        autor: s.authorDisplayName || '', autorCanal: s.authorChannelUrl || '', texto: s.textOriginal ?? s.textDisplay ?? '', curtidas: s.likeCount || 0,
        respostas: nResp, publicado: s.publishedAt || '', editado: s.updatedAt || '', link: `https://www.youtube.com/watch?v=${vid}&lc=${c.id}` }; };
      do {
        const j = await this.chamar('commentThreads', { part: respostas ? 'snippet,replies' : 'snippet', videoId: vid, maxResults: 100, order: ordem, pageToken: token, textFormat: 'plainText' });
        let lote = [];
        const entregar = () => { if (max > 0) lote = lote.slice(0, max - n); n += lote.length; if (lote.length) aoReceber(lote); lote = []; };
        try {
          for (const t of j.items || []) {
            if (max > 0 && n + lote.length >= max) break;
            const topo = t.snippet.topLevelComment, q = t.snippet.totalReplyCount || 0;
            lote.push(item(topo, 'comentário', '', q));
            if (!respostas || !q) continue;
            let rs = (t.replies && t.replies.comments) || [];
            if (q > rs.length) { rs = []; let rt = ''; do { const rj = await this.chamar('comments', { part: 'snippet', parentId: topo.id, maxResults: 100, pageToken: rt, textFormat: 'plainText' }); rs.push(...(rj.items || [])); rt = rj.nextPageToken || ''; } while (rt && !(max > 0 && n + lote.length + rs.length >= max)); }
            rs = rs.slice().sort((a, b) => a.snippet.publishedAt < b.snippet.publishedAt ? -1 : 1);
            for (const r of rs) lote.push(item(r, 'resposta', topo.id, 0));
          }
        } finally { entregar(); }
        token = j.nextPageToken || '';
      } while (token && !(max > 0 && n >= max));
      return n;
    }
  }

  /** Troca autores por códigos, remove identificadores e links e mascara menções, e-mails e telefones. */
  function pseudonimizar(cs) {
    const ids = new Map(cs.map((c, i) => [c.id, 'C' + String(i + 1).padStart(6, '0')])), aut = new Map(), nomes = [...new Set(cs.map(c => c.autorCanal || c.autor))];
    for (let i = nomes.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [nomes[i], nomes[j]] = [nomes[j], nomes[i]]; }
    nomes.forEach((n, i) => aut.set(n, 'P' + String(i + 1).padStart(5, '0')));
    return cs.map(c => ({ videoId: c.videoId, videoTitulo: c.videoTitulo, tipo: c.tipo, id: ids.get(c.id), idPai: c.idPai ? ids.get(c.idPai) || '' : '', autor: aut.get(c.autorCanal || c.autor),
      texto: c.texto.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[e-mail]').replace(/(?:\+?55\s?)?\(?\b\d{2}\)?[\s-]?9?\d{4}[\s-]?\d{4}\b/g, '[telefone]').replace(/@[\p{L}\p{N}_.\-]+/gu, '[menção]'),
      curtidas: c.curtidas, respostas: c.respostas, publicado: c.publicado, editado: c.editado }));
  }

  // ---- exportação
  function csv(linhas, colunas, sep = ';') {
    const cel = v => {
      let s = v === null || v === undefined ? '' : typeof v === 'boolean' ? (v ? 'Sim' : 'Não') : String(v);
      if (typeof v === 'string' && /^[=+\-\t\r]|^@.*\(/.test(s)) s = "'" + s; // impede que o Excel execute o texto como fórmula
      return /["\n\r]/.test(s) || s.includes(sep) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    return '\ufeff' + [colunas.map(c => cel(c[1])).join(sep), ...linhas.map(l => colunas.map(c => cel(l[c[0]])).join(sep))].join('\r\n');
  }

  const TAB = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = TAB[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(arqs) {
    const enc = new TextEncoder(), partes = [], dir = []; let pos = 0;
    for (const [nome, txt] of arqs) {
      const n = enc.encode(nome), d = enc.encode(txt), h = new DataView(new ArrayBuffer(30)), k = crc(d);
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 0x21, true);
      h.setUint32(14, k, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, n.length, true);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x800, true); c.setUint16(14, 0x21, true);
      c.setUint32(16, k, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, n.length, true); c.setUint32(42, pos, true);
      partes.push(new Uint8Array(h.buffer), n, d); dir.push(new Uint8Array(c.buffer), n); pos += 30 + n.length + d.length;
    }
    const tam = dir.reduce((s, x) => s + x.length, 0), f = new DataView(new ArrayBuffer(22));
    f.setUint32(0, 0x06054b50, true); f.setUint16(8, arqs.length, true); f.setUint16(10, arqs.length, true); f.setUint32(12, tam, true); f.setUint32(16, pos, true);
    const todas = [...partes, ...dir, new Uint8Array(f.buffer)], out = new Uint8Array(pos + tam + 22); let o = 0;
    for (const p of todas) { out.set(p, o); o += p.length; } return out;
  }
  /** Planilha .xlsx. abas = [{nome, colunas:[[campo, rótulo, largura?]], linhas:[{}]}] -> Uint8Array */
  function xlsx(abas) {
    const x = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const col = i => { let s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
    const cel = (v, r, i, st) => { if (v === null || v === undefined || v === '') return ''; const ref = `r="${col(i)}${r}"${st ? ' s="1"' : ''}`; if (typeof v === 'number' && isFinite(v)) return `<c ${ref}><v>${v}</v></c>`; if (typeof v === 'boolean') v = v ? 'Sim' : 'Não'; return `<c ${ref} t="inlineStr"><is><t xml:space="preserve">${x(String(v).slice(0, 32000))}</t></is></c>`; };
    const cab = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', P = 'http://schemas.openxmlformats.org/package/2006/';
    const arqs = [
      ['[Content_Types].xml', cab + `<Types xmlns="${P}content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${abas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
      ['_rels/.rels', cab + `<Relationships xmlns="${P}relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', cab + `<workbook xmlns="${M}" xmlns:r="${R}"><sheets>${abas.map((a, i) => `<sheet name="${x(a.nome.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', cab + `<Relationships xmlns="${P}relationships">${abas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${abas.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', cab + `<styleSheet xmlns="${M}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0" xfId="0"/><xf fontId="1" xfId="0" applyFont="1"/></cellXfs></styleSheet>`],
    ];
    abas.forEach((a, i) => {
      const ult = `${col(a.colunas.length - 1)}${a.linhas.length + 1}`;
      arqs.push([`xl/worksheets/sheet${i + 1}.xml`, cab + `<worksheet xmlns="${M}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${a.colunas.map((c, k) => `<col min="${k + 1}" max="${k + 1}" width="${c[2] || 16}" customWidth="1"/>`).join('')}</cols><sheetData><row r="1">${a.colunas.map((c, k) => cel(c[1], 1, k, 1)).join('')}</row>${a.linhas.map((l, r) => `<row r="${r + 2}">${a.colunas.map((c, k) => cel(l[c[0]], r + 2, k)).join('')}</row>`).join('')}</sheetData><autoFilter ref="A1:${ult}"/></worksheet>`]);
    });
    return zip(arqs);
  }

  const COL_VIDEOS = [['titulo', 'Título', 60], ['canal', 'Canal', 24], ['canalImprensa', 'Provável imprensa', 12], ['categorias', 'Categorias', 24], ['publicado', 'Publicado em (UTC)', 22], ['duracaoSeg', 'Duração (s)', 11], ['visualizacoes', 'Visualizações', 14], ['curtidas', 'Curtidas', 11], ['comentarios', 'Comentários', 12], ['termos', 'Termos de busca', 30], ['link', 'Link', 44], ['id', 'ID do vídeo', 14], ['idioma', 'Idioma declarado', 12], ['descricao', 'Descrição', 60], ['coletadoEm', 'Coletado em (UTC)', 24]];
  const COL_COMENT = [['videoId', 'ID do vídeo', 14], ['videoTitulo', 'Vídeo', 40], ['tipo', 'Tipo', 12], ['id', 'ID do comentário', 28], ['idPai', 'Responde a', 28], ['autor', 'Autor', 20], ['autorCanal', 'Canal do autor', 36], ['texto', 'Texto', 80], ['curtidas', 'Curtidas', 10], ['respostas', 'Respostas', 10], ['publicado', 'Publicado em (UTC)', 22], ['editado', 'Editado em (UTC)', 22], ['link', 'Link', 50]];
  const COL_COMENT_PSEUDO = COL_COMENT.filter(c => c[0] !== 'autorCanal' && c[0] !== 'link');

  return { Cliente, ErroAPI, LIMITE_BUSCAS_DIA, IMPRENSA, COL_VIDEOS, COL_COMENT, COL_COMENT_PSEUDO, semAcento, listar, contem, idDoVideo, segundos, intervalos, lerCategorias, classificar, pseudonimizar, csv, xlsx, versao: '1.1.0' };
});
