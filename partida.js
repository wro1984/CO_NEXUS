/* Proteção: se o app não iniciar (versão antiga guardada, erro, arquivo faltando), mostra como recarregar em vez de ficar parado em "Carregando…" */
(function () {
  function aviso(msg) {
    if (window.SNexus) return;
    var m = document.getElementById('main'); if (!m || m.getAttribute('data-aviso')) return;
    m.setAttribute('data-aviso', '1');
    m.innerHTML = '<div class="card vazio"><p><b>O app não iniciou.</b></p><p class="hint">' + msg + '</p><button class="btn" id="bRecarregar">Recarregar o app</button></div>';
    document.getElementById('bRecarregar').onclick = function () {
      var fim = function () { location.replace(location.pathname + '?r=' + Date.now()); };
      var ps = [];
      if ('serviceWorker' in navigator) ps.push(navigator.serviceWorker.getRegistrations().then(function (rs) { return Promise.all(rs.map(function (r) { return r.unregister(); })); }));
      if (window.caches) ps.push(caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k); })); }));
      Promise.all(ps).then(fim, fim);
    };
  }
  window.addEventListener('error', function (e) { if (!window.SNexus) setTimeout(function () { aviso('Erro ao abrir: ' + (e.message || 'arquivo do app não carregou') + '. Normalmente é uma versão antiga guardada no aparelho.'); }, 300); }, true);
  setTimeout(function () { aviso('Demorou demais para abrir. Normalmente é uma versão antiga do app guardada no aparelho.'); }, 30000);
})();
