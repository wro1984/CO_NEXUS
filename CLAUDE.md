# CO Nexus — guia para agentes e mantenedores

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
