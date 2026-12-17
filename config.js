/* Endereço dos dados (dados.json cifrado), publicado pelo MAPI no Worker da Cloudflare "dados dos apps": pasta `nexus` (hoje) e pasta
 * `nexus-b2c` (Suporte B2C Nexus, D-1, 1ª área do app).
 * Mudou o Worker: troque aqui E no connect-src da CSP do index.html (o teste confere os dois). */
window.NEXUS_CONFIG = {
  dados: 'https://ura-atendimento-dados.wro-1984.workers.dev/nexus/',
  b2c: 'https://ura-atendimento-dados.wro-1984.workers.dev/nexus-b2c/'
};
