// Uso do núcleo como biblioteca (Node 18+):
//   YT_KEY=sua_chave node exemplos/exemplo-node.js "energia solar" "energia eólica"
const fs = require('node:fs'), P = require('../nucleo.js');
(async () => {
  const termos = process.argv.slice(2);
  if (!process.env.YT_KEY || !termos.length) return console.error('Uso: YT_KEY=sua_chave node exemplos/exemplo-node.js "termo 1" "termo 2"');
  const c = new P.Cliente({ chave: process.env.YT_KEY });
  const { videos, erros } = await c.buscar({ termos, pais: 'BR', idioma: 'pt', categoriaYT: '25' });
  const lista = P.classificar(videos, { excluir: 'trailer, clipe' }).filter(v => v.passaFiltro);
  const itens = [];
  for (const v of lista.slice(0, 5)) await c.comentarios(v, { max: 200, aoReceber: l => itens.push(...l) }).catch(e => { erros.push(v.titulo + ': ' + e.message); if (e.fatal) throw e; });
  fs.writeFileSync('resultado.xlsx', P.xlsx([{ nome: 'Vídeos', colunas: P.COL_VIDEOS, linhas: lista }, { nome: 'Comentários', colunas: P.COL_COMENT_PSEUDO, linhas: P.pseudonimizar(itens) }]));
  console.log(`${lista.length} vídeos e ${itens.length} comentários em resultado.xlsx`, c.gasto, erros);
})().catch(e => { console.error(e.message); process.exitCode = 1; });
