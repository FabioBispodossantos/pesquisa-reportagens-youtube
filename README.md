# Pesquisa de Reportagens no YouTube

Ferramenta gratuita e de código aberto para **pesquisadores de qualquer área** buscarem reportagens em vídeo sobre **qualquer tema** e extraírem os comentários, tudo no mesmo lugar.

Roda no navegador, sem instalar nada e sem servidor. Usa a API oficial do YouTube (YouTube Data API v3).

## O que faz

- **Busca** vários termos de uma vez, por período, país, idioma, categoria, duração e canal. Pode fazer uma busca por ano para cobrir melhor períodos longos.
- **Filtra e classifica** com palavras e categorias que você define, sem gastar cota.
- **Extrai comentários e respostas** das reportagens que você escolher, ou de links que já tiver.
- **Mostra contagens** por ano, categoria e canal, e as palavras mais frequentes.
- **Exporta** para Excel e CSV, com proteção de identidade ligada por padrão.
- **Gera um relatório de método** com termos, datas, filtros, totais e falhas da coleta.
- **Salva o projeto** para você continuar depois.

## Como usar

**Pelo navegador, sem baixar nada:** https://fabiobispodossantos.github.io/pesquisa-reportagens-youtube/

**No seu computador:** clique em **Code → Download ZIP**, extraia a pasta e abra o `index.html`. Mantenha o `nucleo.js` na mesma pasta.

1. Você precisa de um navegador atualizado e de uma conta Google, para criar a chave.
2. Abra **Como usar e recomendações**, no topo da página.
3. Cole sua chave da API. O passo 1 da ferramenta mostra como criar uma, grátis.
4. Escreva os termos de busca, um por linha, e clique em **Buscar reportagens**.
5. Selecione as reportagens e clique em **Extrair comentários**.
6. Exporte na aba **Exportar**.

Para conhecer sem chave, clique em **Ver exemplo com dados fictícios**.

## Cota gratuita da API

| Ação | Gasto | Limite padrão por dia |
| --- | --- | --- |
| Cada página de busca (até 50 vídeos) | 1 busca | 100 buscas |
| Dados de até 50 vídeos | 1 unidade | 10.000 unidades |
| Página de até 100 comentários ou respostas | 1 unidade | 10.000 unidades |

A ferramenta calcula o gasto antes de buscar: termos × anos × páginas. Os limites são do Google e podem mudar: [custos oficiais](https://developers.google.com/youtube/v3/determine_quota_cost).

## Usar como biblioteca

O arquivo `nucleo.js` funciona sozinho, sem dependências, no navegador e no Node 18 ou mais recente. Ele não é um serviço na internet: roda no seu computador, com a sua chave.

```js
const P = require('./nucleo.js');
const cliente = new P.Cliente({ chave: process.env.YT_KEY });

const { videos, erros } = await cliente.buscar({ termos: ['energia solar'], de: '2024-01-01', ate: '2025-12-31', porAno: true, pais: 'BR', categoriaYT: '25' });
const lista = P.classificar(videos, { incluir: 'solar', categorias: 'Economia: preço, custo' });

const itens = [];
await cliente.comentarios(lista[0], { max: 500, aoReceber: lote => itens.push(...lote) });
```

| Função | Para que serve |
| --- | --- |
| `Cliente.buscar(opções)` | Busca vídeos por termos e filtros |
| `Cliente.detalhes(ids)` | Dados de vídeos conhecidos |
| `Cliente.comentarios(video, opções)` | Comentários e respostas de um vídeo |
| `classificar(videos, opções)` | Aplica filtros e categorias |
| `pseudonimizar(comentarios)` | Troca autores por códigos e mascara menções, e-mails e telefones |
| `xlsx(abas)`, `csv(linhas, colunas)` | Geram os arquivos |

Exemplo completo em [`exemplos/exemplo-node.js`](exemplos/exemplo-node.js). Testes: `node --test`.

## Recomendações de uso

- Comece pequeno: um termo, até 50 vídeos e 100 comentários por vídeo.
- Use sinônimos e nomes populares do tema. Em períodos longos, faça uma busca por ano.
- Confira a lista à mão: podem vir propagandas, opiniões e vídeos fora do tema.
- Para ter todos os comentários, coloque 0 no máximo por vídeo. Uma amostra limitada, ordenada por relevância, não representa o conjunto.
- Comentários não representam a população, só quem comentou.
- Informe no trabalho os termos, os filtros e a data da coleta.
- Prefira parafrasear comentários e redobre o cuidado com temas sensíveis e menores de idade.
- Não use para perseguir, expor ou vigiar pessoas.

## Limitações

- Só encontra reportagens publicadas no **YouTube**, não em sites de jornais.
- A busca do YouTube não devolve todos os vídeos existentes, e o resultado muda com o tempo. Guarde o relatório de método.
- "Notícias e política" é a categoria escolhida por quem publicou o vídeo. "Provável imprensa" é uma indicação pelo nome do canal, que você pode editar. Confira manualmente.
- As categorias são atribuídas por palavras do título e da descrição.

## Privacidade, YouTube e LGPD

- A chave e as buscas vão do seu navegador direto para o Google. O autor não recebe nenhum dado.
- Esta ferramenta usa os Serviços de API do YouTube. Ao usá-la, você concorda com os [Termos de Serviço do YouTube](https://www.youtube.com/t/terms) e com a [Política de Privacidade do Google](https://policies.google.com/privacy).
- As [políticas da API](https://developers.google.com/youtube/terms/developer-policies) limitam a guarda dos dados a 30 dias, sem exceção expressa para pesquisa acadêmica. Atualize ou apague depois disso, ou consulte o programa do YouTube para pesquisadores.
- Comentários são dados pessoais, mesmo públicos (Lei nº 13.709/2018). A proteção de identidade reduz o risco, mas não é anonimização completa: o texto original ainda pode ser localizado por busca.
- Verifique com sua instituição se o estudo precisa de comitê de ética.
- Não publique chaves, projetos salvos nem planilhas com dados de pessoas.

## Como citar

Use o botão **Cite this repository** ou o arquivo [`CITATION.cff`](CITATION.cff).

## Autoria e licença

Concebido por Fábio Bispo dos Santos e desenvolvido com apoio do Claude (Anthropic). Licença [MIT](LICENSE).
