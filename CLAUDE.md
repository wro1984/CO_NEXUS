# CO Nexus — guia para agentes e mantenedores

**Duas páginas, um app** (mesmo HUB, mesma chave, mesmo `connect-src`): `index.html` = **Suporte B2C Nexus (D-1)** (`b2c.js`, `b2c.css`, `partida.js`) e `hoje.html` =
o Nexus de hoje (`app.js`, `nexus.js`). Trocam-se por **Hoje** / **D-1** no cabeçalho (o link leva o `?mapi` junto). Os dois têm a mesma barra inferior.

- **Repositório público**: nunca coloque dados reais, IP, nome de máquina, matrícula, segredo ou URL com assinatura. Fixtures e testes usam dados inventados.
- **Versão única**: `APP_VERSION` (`app.js`), `VERSAO` (`cripto.js`), `VERSION` (`sw.js`) e os `?v=` do `index.html` andam juntos (o `tests/versao.test.js` confere). Mudou arquivo servido, suba a versão para o service worker trocar o cache (`co-nexus-v<versão>`).
- **Cripto**: AES-GCM + PBKDF2 do HUB (600 mil). Não reduza a força sem decisão do TI/Segurança. O app só **lê** a credencial do HUB (`co-hub-acesso`), nunca grava nela.
- **Modo MAPI** (`?mapi`): manda `co-nexus:pronto` ao pai e só aceita `co-nexus:dados` de `window.parent`. Nunca aceite mensagem de outra origem/janela.
- **CSP** em `index.html`: `connect-src` só o Worker de `config.js`. Endereço novo = mudar os dois.
- **Lógica pura** em `nexus.js` (`NXLogica`), testada em `tests/nexus.test.js`: comparativo, curvas, tendência. A tela (`app.js`) só desenha.
- **Gráficos**: linhas de 2 px, hoje em destaque (`--s1`), dias anteriores em cinza, legenda sempre presente e leitura ao tocar; texto nunca na cor da série.
- **Regra dos números** (decidida no MAPI, não recalcule aqui): solução aplicada = um PON por dia e por produto (maior `status_max`); o histórico vem do expurgo carregado pelo MAPI.
- `setInterval`/atualização para quando `document.hidden`.
- Testes: `npm test`.

## Suporte B2C Nexus (D-1) — `index.html` + `b2c.js`

- **Veio do modelo** `vivo61991-tech/suporte-b2c_nexus` (`app.js`, `app.css`, `index.html`). **`b2c.js` é GERADO** do `app.js` do modelo trocando só a
  ENTRADA de dados (o modelo lia o `data.zip`; aqui o MAPI publica o pacote cifrado). Para atualizar o modelo: baixe a versão nova e rode o gerador
  (`gerar_b2c.py`, hoje guardado em `tests/gerar_b2c.py`), depois `npm test` e confira as 3 páginas à mão. `b2c.css` é o `app.css` do modelo sem mudança (+ um
  addendum no fim). Não "melhore" o desenho aqui: mude no modelo e gere de novo (a conta de Dia/Semana/Mês, medianas e desvios é a dele).
- **Dados:** Worker, pasta `nexus-b2c`, `dados.json` = `{app:"co-nexus-b2c", v:1, hub:{acessos}, dados:{iv, ct, z:"gzip"}}`. Cifra e HUB iguais aos do Nexus de hoje;
  `cripto.js` abre os dois (`abrir(pacote, cred, app)`) e descomprime o gzip. O conteúdo (formato `FORMATO = 1`, mudar junto com o `nexus_b2c.py` do MAPI) é
  o do SELECT do modelo em colunas: `dic` (valores de cada campo), `cols` (um byte, ou dois com `w = 2`, por campo e linha, base64), `q` (varint), `cg` + `tem_cg` (opcional: acionaram o Centro de Gerência, varint; sem a coluna no SELECT o cartão do CG não aparece), `runs`
  (tipo, índice do período, nº de linhas), `dias`, `meses`, `avisos`. `montar()` refaz as listas do `processar` do modelo; **a conferência dos dados é do MAPI**
  (as mesmas regras do modelo, testadas contra o JS dele em 172 mil linhas), o app só recusa formato desconhecido ou pacote incompleto.
- **MAPI (`?mapi`):** pede `co-nexus:pronto` com `parte: 'suporte'` e só aceita `co-nexus:dados` com `parte === 'suporte'` da janela pai (o Nexus de hoje ignora essa parte).
  Dentro do quadro não há `popstate`/`pushState` (o histórico é do MAPI) nem service worker.
- **Aparelho:** só a cópia CIFRADA do `dados.json` (cache `co-nexus-b2c-dados`). Nenhum dado aberto, e a tela não lembra nada (o modelo 1.3.1+ abre sempre no Painel, por Mês; o que as versões antigas guardaram em `sn-estado` é apagado).
- **Compartilhar imagem:** `html2canvas.min.js` (do modelo, MIT) só carrega quando alguém toca no botão; a CSP precisa de `img-src ... blob:` (a prévia é um blob).
- **Sem script inline** (CSP `script-src 'self'`): o aviso "o app não iniciou" é o `partida.js`. O teste confere.
- Atualiza ao voltar para o app depois de 30 min; os dados mudam no máximo 2 vezes por dia (não há contagem regressiva como no Hoje).
- Testes: `tests/b2c.test.js` (abre o pacote da fixture, `montar` e as contas do modelo contra os totais da fonte inventada, formato, modo MAPI) e
  `tests/dom_falso.js` (DOM mínimo para carregar o `b2c.js` no Node). Fixture: `MAPI_DIR=... python3 tests/gerar_fixture_b2c.py`.
