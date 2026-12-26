// Rode com: node --test   (não usa rede nem chave: a API é simulada)
const test = require('node:test'), A = require('node:assert/strict'), P = require('../nucleo.js');
const resp = (j, s = 200) => ({ ok: s < 400, status: s, json: async () => j });
const com = (id, t = 'x', d = '2026-01-01T00:00:00Z') => ({ id, snippet: { authorDisplayName: '@' + id, authorChannelUrl: 'http://yt/' + id, textOriginal: t, likeCount: 1, publishedAt: d, updatedAt: d } });
const vid = id => ({ id, snippet: { title: 'T ' + id, channelTitle: 'Jornal X', publishedAt: '2025-01-01T00:00:00Z' }, statistics: { viewCount: '10' }, contentDetails: { duration: 'PT1M5S' } });

test('links de vídeo', () => {
  for (const s of ['dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ?t=3', 'youtube.com/watch?v=dQw4w9WgXcQ&x=1', 'https://m.youtube.com/shorts/dQw4w9WgXcQ', 'https://www.youtube.com/live/dQw4w9WgXcQ']) A.equal(P.idDoVideo(s), 'dQw4w9WgXcQ');
  for (const s of ['', 'https://exemplo.com/watch?v=dQw4w9WgXcQ', 'texto qualquer aqui']) A.equal(P.idDoVideo(s), null);
});
test('palavras: acento, limite e curinga', () => {
  A.ok(P.contem('A Inflação subiu', 'inflacao')); A.ok(!P.contem('casamento', 'casa')); A.ok(P.contem('educacional', 'educa*')); A.ok(P.contem('fim da  linha', 'da linha')); A.ok(!P.contem('abc', '*'));
});
test('períodos', () => {
  A.deepEqual(P.intervalos('2024-03-01', '2025-06-30', true), [{ de: '2024-03-01T00:00:00Z', ate: '2025-01-01T00:00:00Z' }, { de: '2025-01-01T00:00:00Z', ate: '2025-07-01T00:00:00Z' }]);
  A.equal(P.intervalos('', '', true).length, 1);
  A.equal(P.intervalos('2024-01-01', '2024-12-31', true).length, 1);
});
test('classificação definida pelo pesquisador', () => {
  const v = { titulo: 'Vacina e clima', descricao: '', canal: 'Jornal Y' };
  const [r] = P.classificar([v], { incluir: 'vacina', excluir: 'trailer', categorias: 'Saúde: vacina\nAmbiente: clima, chuva\nOutro: futebol' });
  A.equal(r.categorias, 'Saúde | Ambiente'); A.ok(r.passaFiltro && r.canalImprensa); A.equal(P.classificar([v], { excluir: 'clima' })[0].passaFiltro, false);
});
test('busca junta termos, conta gasto e pagina', async () => {
  const urls = [];
  const c = new P.Cliente({ chave: 'k', fetch: async u => { u = new URL(u); urls.push(u); if (u.pathname.endsWith('search')) return resp({ items: [{ id: { videoId: 'a' } }, { id: { videoId: u.searchParams.get('q') + (u.searchParams.get('pageToken') || '') } }], nextPageToken: 'p' }); return resp({ items: u.searchParams.get('id').split(',').map(vid) }); } });
  const r = await c.buscar({ termos: 'x\ny', paginas: 2, de: '2025-01-01', ate: '2025-12-31' });
  A.deepEqual(r.videos.map(v => v.id).sort(), ['a', 'x', 'xp', 'y', 'yp']); A.equal(r.videos.find(v => v.id === 'a').termos, 'x | y');
  A.deepEqual(c.gasto, { buscas: 4, unidades: 1 }); A.ok(r.completo); A.equal(r.videos[0].duracaoSeg, 65); A.equal(r.videos[0].comentarios, null);
  A.equal(urls[0].searchParams.get('publishedBefore'), '2026-01-01T00:00:00Z');
});
test('cota esgotada no meio preserva o que já foi achado', async () => {
  let n = 0; const c = new P.Cliente({ chave: 'k', fetch: async u => { u = new URL(u); if (u.pathname.endsWith('search')) return n++ ? resp({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403) : resp({ items: [{ id: { videoId: 'a' } }] }); return resp({ items: [vid('a')] }); } });
  const r = await c.buscar({ termos: ['x', 'y', 'z'] }); A.equal(r.videos.length, 1); A.equal(r.completo, false); A.equal(n, 2); A.match(r.erros[0], /Cota/);
});
test('comentários: respostas completas, limite e entrega parcial', async () => {
  const f = falha => async u => { u = new URL(u); if (u.pathname.endsWith('commentThreads')) return resp({ items: [{ snippet: { topLevelComment: com('c1'), totalReplyCount: 0 } }, { snippet: { topLevelComment: com('c2'), totalReplyCount: 3 }, replies: { comments: [com('r3')] } }] });
    if (falha) return resp({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403); return resp({ items: [com('r3', 'x', '2026-01-03'), com('r1', 'x', '2026-01-01'), com('r2', 'x', '2026-01-02')] }); };
  const roda = async (falha, o) => { const l = []; let e; try { await new P.Cliente({ chave: 'k', fetch: f(falha) }).comentarios('v', { ...o, aoReceber: x => l.push(...x) }); } catch (x) { e = x; } return [l.map(x => x.id), e]; };
  A.deepEqual((await roda(false, {}))[0], ['c1', 'c2', 'r1', 'r2', 'r3']); A.deepEqual((await roda(false, { max: 3 }))[0], ['c1', 'c2', 'r1']); A.deepEqual((await roda(false, { respostas: false }))[0], ['c1', 'c2']);
  const [l, e] = await roda(true, {}); A.deepEqual(l, ['c1', 'c2']); A.ok(e.fatal);
});
test('repete em erro 500 e traduz chave inválida', async () => {
  let n = 0; await new P.Cliente({ chave: 'k', espera: 1, fetch: async () => n++ < 2 ? resp({}, 503) : resp({}) }).testar(); A.equal(n, 3);
  await A.rejects(new P.Cliente({ chave: 'k', fetch: async () => resp({ error: { errors: [{ reason: 'badRequest' }], details: [{ reason: 'API_KEY_INVALID' }] } }, 400) }).testar(), e => e.motivo === 'keyInvalid' && e.fatal);
});
test('pseudonimização', () => {
  const b = { videoId: 'v', videoTitulo: '', tipo: 'comentário', curtidas: 0, respostas: 0, link: 'l' };
  const r = P.pseudonimizar([{ ...b, id: 'X1', idPai: '', autor: '@ana', autorCanal: 'u1', texto: '@joão.s veja a@b.com ou (61) 99999-1234' }, { ...b, id: 'X2', idPai: 'X1', autor: '@ana', autorCanal: 'u1', texto: 'em 2026 foram 1500' }]);
  A.equal(r[0].texto, '[menção] veja [e-mail] ou [telefone]'); A.equal(r[1].texto, 'em 2026 foram 1500'); A.equal(r[0].autor, r[1].autor); A.equal(r[1].idPai, r[0].id); A.ok(!/ana|X1|u1/.test(JSON.stringify(r)));
});
test('CSV escapa separador e fórmula', () => { A.equal(P.csv([{ a: '=1+1', b: 'x;"y"', c: -5 }], [['a', 'A'], ['b', 'B'], ['c', 'C']]), '\ufeffA;B;C\r\n\'=1+1;"x;""y""";-5'); });
test('idioma declarado: descarta outro, mantém sem declaração', () => { const v = i => ({ titulo: '', descricao: '', canal: 'Nexo Crítico', idioma: i }); A.deepEqual(P.classificar([v('pt-BR'), v('es'), v('')], { idioma: 'pt' }).map(x => x.passaFiltro), [true, false, true]); A.equal(P.classificar([v('')])[0].canalImprensa, false); });
