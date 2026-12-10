# CO Nexus

Tabulador operacional (Nexus) no celular, aberto pelo **HUB** dos apps.

- **Visão geral**: volume operacional, total tabulado por rede, tipo de tabulação, CRM e pontos de atenção (MAX 3, Anatel, chamado aberto), com os mesmos números dos cards do painel.
- **Solução**: solução aplicada por produto (Banda Larga, IPTV, Voz), um PON por produto. A **data** abre um calendário (só os dias com dados) para ver um dia fechado. Toque numa solução para ver o **comparativo**:
  - hoje até agora × média dos mesmos dias da semana até o mesmo horário e no dia inteiro;
  - tabela de cada dia da semana anterior (até 8 semanas);
  - curva acumulada hora a hora (hoje × média × dias anteriores);
  - tendência dos últimos 60 dias.
> **Indevido** e **Locais** estão ocultos por enquanto: o MAPI não os publica e o app só mostra a aba quando o dado vem.

- **Indevido** (separado da Solução): barra devido / indevido / sem classificação de cada produto, o % de indevido × os mesmos dias da
  semana e as soluções com indevido (quanto da solução foi indevido). Toque numa solução para o pop-up **"Por que é indevido?"**: a explicação,
  os caminhos tabulados (defeito → problema) e o uso do Magic nesses indevidos (os dois só para hoje). O botão **"O que é devido e indevido?"**
  explica as três classes e a fonte. A mesma data da Solução vale aqui.
- **Locais**: concentração por OLT, cidade/UF e UF hoje, ordenada pelo dia ou pela última hora, com o % de repetidos.
- **Magic**: Magic Utilizado × Não Utilizou Magic nos cadastros de hoje, total e por hora.

## Versões

| Versão | O que mudou |
|---|---|
| 1.0.0 | Primeira versão: Visão geral, Solução (com o comparativo) e Magic |
| 1.1.0 | Visão geral com Volume operacional e Total tabulado num bloco só (sem o card Total, que repete as Tabulações), Centro de Operações e TEL com contorno colorido e %; Magic sem "Em Enriquecimento"; Voltar do comparativo volta na hora |
| 1.2.0 | Pesquisa por data na Solução (calendário com os dias disponíveis); devido × indevido (quadro e modo "Só indevido"); aba Locais (OLT, cidade, UF; hoje e última hora); "Visão geral" vira "Geral" |
| 1.3.0 | Devido × indevido sai da Solução e vira a aba **Indevido** (sem o "Tudo \| Só indevido"); pop-up "Por que é indevido?" por solução (explicação, caminhos defeito → problema e Magic) e "O que é devido e indevido?" |
| 1.3.1 | As abas **Indevido** e **Locais** só aparecem quando o MAPI manda os dados (hoje os dois estão desligados no MAPI, em discussão com o time) |

## Como funciona

O MAPI gera o `dados.json` (ver `NEXUS_APP.md` no MAPI) e publica no Worker da Cloudflare (`config.js`). O arquivo é **público e cifrado**: a chave de dados vai embrulhada para cada pessoa com o app no perfil do HUB. O app só lê a credencial que o HUB já guardou no aparelho (IndexedDB `co-hub-acesso`); não tem login próprio.

No MAPI, o mesmo app abre num quadro em **modo MAPI** (`?mapi`): recebe os dados por `postMessage`, só da janela que o abriu.

## Desenvolvimento

```
npm test                      # node --test (lógica, cripto, versão, modo MAPI)
python3 tests/gerar_fixture.py  # recria a fixture com as funções do MAPI (MAPI_DIR)
```

Os dados da fixture e dos testes são **inventados** (o repositório é público).
