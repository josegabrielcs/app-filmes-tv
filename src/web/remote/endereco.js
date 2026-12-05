// Página do endereço (notebook) e folha "Endereço" do celular: mostram o endereço da TV e o QR do controle.
(function () {
  const local = /^(localhost|127\.|\[?::1\]?$)/.test(location.hostname);

  /** Preenche os elementos com ids tv, others e phone (os que existirem). */
  async function fillAddress(prefix) {
    const $ = id => document.getElementById(prefix + id);
    let info;
    try {
      info = await (await fetch('/api/address')).json();
    } catch (e) {
      $('tv').textContent = 'sem conexão com o notebook';
      return;
    }
    // Aberta de outro aparelho (celular): o endereço que ele usou é o da rede da TV.
    const host = local ? (info.ip ? info.ip + ':' + location.port : null) : location.host;
    $('tv').textContent = host ? host + '/tv' : 'sem internet';
    const others = info.ips.filter(ip => !host || host.split(':')[0] !== ip);
    const o = $('others');
    if (o) {
      o.hidden = !others.length || !host;
      o.textContent = 'Outros endereços do notebook: ' + others.map(ip => ip + ':' + location.port + '/tv').join(' · ');
    }
    const p = $('phone');
    if (p) p.textContent = info.phone.replace(/^http:\/\//, '').replace(/\/$/, ''); // o celular aceita sem o http://
  }

  window.fillAddress = fillAddress;
  if (document.getElementById('tv')) fillAddress('');
})();
