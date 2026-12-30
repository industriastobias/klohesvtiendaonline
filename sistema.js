/* Conexión de la tienda con el sistema DAYMARSV (stock en vivo y pedidos).
   Si el sistema no responde, la tienda funciona igual con products.js. */
(function () {
  'use strict';
  var SYS = { url: 'https://itafqiemoulcztmhfqah.supabase.co', key: 'sb_publishable_gkdG2OvACj7eGxaa5JSsLw_wO7w0bEB' };
  var user = null, lastSent = { sig: '', t: 0 };
  var AL = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', CODK = 'daymar_cod_actual', MISK = 'daymar_mis_pedidos', ULTK = 'daymar_ultima_busqueda';
  function nuevoCodigo() {
    var n, a = new Uint32Array(1);
    try { crypto.getRandomValues(a); n = a[0] % 1000000; } catch (e) { n = Math.floor(Math.random() * 1000000); }
    return 'DY-' + ('00000' + n).slice(-6);
  }
  function codigoActual() {
    try { var c = sessionStorage.getItem(CODK); if (c) return c; c = nuevoCodigo(); sessionStorage.setItem(CODK, c); return c; } catch (e) { return nuevoCodigo(); }
  }
  /* Lista de pedidos de este dispositivo: máximo 5 y se borran solos a los 30 días */
  var MAXMIS = 5, DIASMIS = 30;
  function misPedidos() {
    try {
      var l = JSON.parse(localStorage.getItem(MISK) || '[]'); if (!Array.isArray(l)) return [];
      var lim = Date.now() - DIASMIS * 864e5, v = l.filter(function (x) { return x && x.c && Number(x.t) > lim; }).slice(0, MAXMIS);
      if (v.length !== l.length) localStorage.setItem(MISK, JSON.stringify(v));
      return v;
    } catch (e) { return []; }
  }
  function ultimaBusqueda() { try { var u = JSON.parse(localStorage.getItem(ULTK) || 'null'); return u && u.c && codigoValido(u.c) ? u : null; } catch (e) { return null; } }
  function guardarPedido(c, total) {
    try { var l = misPedidos().filter(function (x) { return x.c !== c; }); l.unshift({ c: c, t: Date.now(), total: total }); localStorage.setItem(MISK, JSON.stringify(l.slice(0, MAXMIS))); } catch (e) {}
  }

  function rpc(fn, body, opts) {
    return fetch(SYS.url + '/rest/v1/rpc/' + fn, Object.assign({
      method: 'POST',
      headers: { 'apikey': SYS.key, 'Authorization': 'Bearer ' + SYS.key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    }, opts || {}));
  }

  /* 1) Catálogo y stock desde el sistema (espera máximo 4 s; nunca bloquea la tienda).
        Si el sistema no responde, se usa la última copia guardada o, si no hay, la lista de products.js. */
  var CK = 'daymar_catalogo_v1', FRESCO = 20 * 1000;
  function leerCache() { try { var c = JSON.parse(localStorage.getItem(CK) || 'null'); return c && Array.isArray(c.p) ? c : null; } catch (e) { return null; } }
  function guardarCache(p) { try { localStorage.setItem(CK, JSON.stringify({ t: Date.now(), p: p })); } catch (e) {} }
  function aplicarCatalogo(lista) {
    if (typeof products === 'undefined' || !Array.isArray(products) || !Array.isArray(lista)) return false;
    var nuevos = lista.filter(function (x) { return x && x.barcode && x.name; }).map(function (x) {
      var o = { name: String(x.name), price: Number(x.price) || 0, stock: Math.max(0, Number(x.stock) || 0), barcode: String(x.barcode), category: x.category || 'Otros', _sistema: true, discount: Math.max(0, Math.min(90, Number(x.discount) || 0)) };
      if (x.alta) { var ta = Date.parse(x.alta); if (ta) o.alta = ta; }
      if (x.foto) o.foto = String(x.foto);
      if (x.description) o.description = String(x.description);
      if (Array.isArray(x.images) && x.images.length) o.images = x.images.map(String);
      if (Array.isArray(x.thumbs) && x.thumbs.length) o.thumbs = x.thumbs.map(String);
      if (Array.isArray(x.variants) && x.variants.length) o.variants = x.variants.filter(function (v) { return v && v.barcode && v.nombre; }).map(function (v) { return { nombre: String(v.nombre), barcode: String(v.barcode), stock: Math.max(0, Number(v.stock) || 0), foto: v.foto ? String(v.foto) : null }; });
      if (o.variants && !o.variants.length) delete o.variants;
      if (x.preventa) { o.preventa = true; if (x.llega) o.llega = String(x.llega); o.anticipo = x.anticipo == null || isNaN(Number(x.anticipo)) ? 50 : Math.max(0, Math.min(100, Number(x.anticipo))); o.cupo = x.cupo == null ? null : Math.max(0, Number(x.cupo) || 0); }
      return o;
    });
    /* "NUEVO": solo los 70 agregados más recientemente (evita marcar todo si se cargó mucho de golpe) */
    nuevos.filter(function (o) { return o.alta; }).sort(function (a, b) { return b.alta - a.alta; }).slice(70).forEach(function (o) { delete o.alta; });
    products.length = 0;
    nuevos.forEach(function (o) { products.push(o); });
    window.DAYMAR_SYS_STATS = { enSistema: nuevos.length, total: nuevos.length, catalogo: true };
    return true;
  }
  function stockSolo() {
    /* respaldo: la lista fija de la tienda, con el stock en vivo del sistema */
    return rpc('tienda_stock').then(function (r) { return r.ok ? r.json() : []; }).then(function (rows) {
      var map = {};
      (rows || []).forEach(function (x) { if (x && x.codigo) map[String(x.codigo).trim().toLowerCase()] = x; });
      if (typeof products !== 'undefined' && Array.isArray(products) && Object.keys(map).length) {
        var found = 0;
        products.forEach(function (p) {
          if (!p || typeof p !== 'object') return;
          var s = map[String(p.sys || p.barcode || '').trim().toLowerCase()];
          if (s) { p.stock = Number(s.stock) || 0; p._sistema = true; found++; }
        });
        window.DAYMAR_SYS_STATS = { enSistema: found, total: products.length };
      }
    });
  }
  var firmaCat = null;
  var ready = new Promise(function (done) {
    var cerrado = false, timer = setTimeout(function () { cerrado = true; done(); }, 4000), cache = leerCache();
    if (cache && Date.now() - cache.t < FRESCO && aplicarCatalogo(cache.p)) { firmaCat = JSON.stringify(cache.p); clearTimeout(timer); done(); return; }
    rpc('tienda_catalogo').then(function (r) { return r.ok ? r.json() : null; }).then(function (lista) {
      if (Array.isArray(lista)) { guardarCache(lista); if (!cerrado && aplicarCatalogo(lista)) firmaCat = JSON.stringify(lista); return; }
      if (cerrado) return;
      if (cache && aplicarCatalogo(cache.p)) return;
      return stockSolo();
    }).catch(function () {
      if (cerrado) return;
      if (cache && aplicarCatalogo(cache.p)) return;
      return stockSolo().catch(function () {});
    }).then(function () { clearTimeout(timer); done(); });
  });

  /* Vuelve a pedir el catálogo (stock real) y repinta; también al volver a la pestaña/app */
  var ultimoRef = Date.now();
  function refrescarCatalogo() {
    ultimoRef = Date.now();
    rpc('tienda_catalogo').then(function (r) { return r.ok ? r.json() : null; }).then(function (lista) {
      if (!Array.isArray(lista)) return;
      guardarCache(lista);
      /* si nada cambió, no se vuelve a dibujar el catálogo (repintarlo cada rato trababa la página) */
      var firma = JSON.stringify(lista);
      if (firma === firmaCat) return;
      firmaCat = firma;
      if (aplicarCatalogo(lista) && typeof refreshDaymarPrices === 'function') refreshDaymarPrices();
    }).catch(function () {});
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && Date.now() - ultimoRef > 30000) refrescarCatalogo();
  });
  setInterval(function () { if (document.visibilityState === 'visible' && Date.now() - ultimoRef > 90000) refrescarCatalogo(); }, 30000);

  /* 2) Pedido hacia el sistema al tocar el botón de WhatsApp (no cambia lo que ya hace) */
  function enviarPedido() {
    try {
      if (typeof AppState === 'undefined' || !AppState.cart || !AppState.cart.length) return;
      var items = [];
      AppState.cart.forEach(function (it) {
        var live = typeof window.dmLive === 'function' ? window.dmLive(it.barcode) : products.find(function (p) { return String(p.barcode) === String(it.barcode); });
        if (!live || !(Number(live.stock) > 0)) return;
        items.push({
          codigo: String(it.barcode), sys: live.sys ? String(live.sys) : null, nombre: live.name || it.name,
          cantidad: Math.max(1, Math.min(99, Number(it.quantity) || 1)), precio: Number(getProductPrice(live)) || 0,
          imagen: '', preventa: live.preventa ? '1' : undefined
        });
      });
      if (!items.length) return;
      var sig = JSON.stringify(items), now = Date.now();
      if (sig === lastSent.sig && now - lastSent.t < 60000) return;
      lastSent = { sig: sig, t: now };
      var d = datos();
      var cliente = {
        nombre: d.nombre || (user && user.displayName) || '', correo: d.correo || (user && user.email) || '', telefono: d.telefono, direccion: direccionCompleta(d), departamento: d.departamento || undefined, municipio: d.zona || undefined, distrito: d.municipio || undefined,
        envio: (AppState.shippingEnabled ? CONFIG.shippingCost : 0), metodo: 'Efectivo', nota: 'Pedido desde la tienda en línea',
        pago: undefined /* el pago de la preventa se acuerda por chat */
      };
      var cod = codigoActual(), tot = items.reduce(function (a, x) { return a + x.precio * x.cantidad; }, 0) + (Number(cliente.envio) || 0);
      rpc('tienda_pedido', { p_cliente: cliente, p_items: items, p_codigo: cod }, { keepalive: true })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (c) {
          var real = typeof c === 'string' && c ? c : null;
          if (!real) return;
          try { sessionStorage.removeItem(CODK); } catch (e) {}
          guardarPedido(real, tot); try { aplicarAlEnlace(); } catch (e) {} mostrarNumero(real);
          /* el producto apartado deja de verse disponible: se descuenta aquí mismo y se vuelve a pedir el catálogo */
          try {
            items.forEach(function (x) { var p = products.find(function (q) { return String(q.barcode) === String(x.codigo); }); if (p) p.stock = Math.max(0, (Number(p.stock) || 0) - x.cantidad); });
            try { localStorage.removeItem(CK); } catch (e) {}
            if (typeof refreshDaymarPrices === 'function') refreshDaymarPrices();
            setTimeout(refrescarCatalogo, 1500);
          } catch (e) {}
        }).catch(function () {});
    } catch (e) { /* nunca debe afectar la compra por WhatsApp */ }
  }
  document.addEventListener('click', function (ev) {
    var b = ev.target && ev.target.closest && ev.target.closest('#whatsappBtn');
    if (b && b.style.display !== 'none') { try { aplicarAlEnlace(); } catch (e) {} enviarPedido(); }
  }, true);

  /* En Android, wa.me puede abrirse con WhatsApp Business aunque el cliente no lo tenga registrado («No se puede abrir el enlace con WhatsApp Business»).
     Se pide directamente el WhatsApp normal; si no está instalado, el navegador sigue con el enlace wa.me de siempre.
     Dentro de Facebook, Instagram, etc. y en iPhone o computadora se usa el enlace normal. */
  var ultimoWA = '';
  function enlaceDirecto(url) {
    var ua = navigator.userAgent || '', m = /^https:\/\/wa\.me\/(\d+)(?:\?text=([^&#]*))?/.exec(url || '');
    if (!m || !/Android/i.test(ua) || !/Chrome\/|SamsungBrowser/i.test(ua) || /; ?wv\)|FBAN|FBAV|FB_IAB|Instagram|TikTok|musical_ly|BytedanceWebview|Line\//i.test(ua)) return '';
    return 'intent://send?phone=' + m[1] + (m[2] ? '&text=' + m[2].replace(/\+/g, '%20') : '') +
      '#Intent;scheme=whatsapp;package=com.whatsapp;S.browser_fallback_url=' + encodeURIComponent(url) + ';end';
  }
  window.dmEnlaceWA = enlaceDirecto;
  document.addEventListener('click', function (ev) {
    var a = ev.target && ev.target.closest && ev.target.closest('a[href^="https://wa.me/"]');
    if (!a || ev.defaultPrevented) return;
    if (a.id === 'whatsappBtn') { try { aplicarAlEnlace(); } catch (e) {} ultimoWA = a.href; }
    if (a.hasAttribute('data-wa-normal')) return;
    var directo = enlaceDirecto(a.href);
    if (directo) { ev.preventDefault(); location.href = directo; }
  });


  /* 3) Datos de entrega opcionales: el cliente puede llenarlos en la tienda y se agregan al mensaje de WhatsApp y al pedido */
  var CAMPOS = [['nombre', 'Nombre', 'text', 'name'], ['telefono', 'Teléfono', 'tel', 'tel'], ['correo', 'Correo (para tu garantía)', 'email', 'email'], ['direccion', 'Dirección (colonia, calle, n.º de casa, referencia)', 'text', 'street-address']];
  /* 14 departamentos → 44 municipios → 262 distritos (Ley Especial para la Reestructuración Municipal, vigente desde el 1 de mayo de 2024).
     El cliente elige por el nombre de siempre (el distrito, p. ej. «Soyapango»), agrupado bajo su municipio nuevo («San Salvador Este»). */
  var SV = [["Ahuachapán",[["Ahuachapán Centro",["Ahuachapán","Apaneca","Concepción de Ataco","Tacuba"]],["Ahuachapán Norte",["Atiquizaya","El Refugio","San Lorenzo","Turín"]],["Ahuachapán Sur",["Guaymango","Jujutla","San Francisco Menéndez","San Pedro Puxtla"]]]],["Cabañas",[["Cabañas Este",["Dolores","Guacotecti","San Isidro","Sensuntepeque","Victoria"]],["Cabañas Oeste",["Cinquera","Ilobasco","Jutiapa","Tejutepeque"]]]],["Chalatenango",[["Chalatenango Centro",["Agua Caliente","Dulce Nombre de María","El Paraíso","La Reina","Nueva Concepción","San Fernando","San Francisco Morazán","San Rafael","Santa Rita","Tejutla"]],["Chalatenango Norte",["Citalá","La Palma","San Ignacio"]],["Chalatenango Sur",["Arcatao","Azacualpa","Chalatenango","Comalapa","Concepción Quezaltepeque","El Carrizal","La Laguna","Las Vueltas","Nombre de Jesús","Nueva Trinidad","Ojos de Agua","Potonico","San Antonio Los Ranchos","San Antonio de la Cruz","San Francisco Lempa","San Isidro Labrador","San José Cancasque","San José Las Flores","San Luis del Carmen","San Miguel de Mercedes"]]]],["Cuscatlán",[["Cuscatlán Norte",["Oratorio de Concepción","San Bartolomé Perulapía","San José Guayabal","San Pedro Perulapán","Suchitoto"]],["Cuscatlán Sur",["Candelaria","Cojutepeque","El Carmen","El Rosario","Monte San Juan","San Cristóbal","San Rafael Cedros","San Ramón","Santa Cruz Analquito","Santa Cruz Michapa","Tenancingo"]]]],["La Libertad",[["La Libertad Centro",["Ciudad Arce","San Juan Opico"]],["La Libertad Costa",["Chiltiupán","Jicalapa","La Libertad","Tamanique","Teotepeque"]],["La Libertad Este",["Antiguo Cuscatlán","Huizúcar","Nuevo Cuscatlán","San José Villanueva","Zaragoza"]],["La Libertad Norte",["Quezaltepeque","San Matías","San Pablo Tacachico"]],["La Libertad Oeste",["Colón","Jayaque","Sacacoyo","Talnique","Tepecoyo"]],["La Libertad Sur",["Comasagua","Santa Tecla"]]]],["La Paz",[["La Paz Centro",["El Rosario","Jerusalén","Mercedes La Ceiba","Paraíso de Osorio","San Antonio Masahuat","San Emigdio","San Juan Tepezontes","San Luis La Herradura","San Miguel Tepezontes","San Pedro Nonualco","Santa María Ostuma","Santiago Nonualco"]],["La Paz Este",["San Juan Nonualco","San Rafael Obrajuelo","Zacatecoluca"]],["La Paz Oeste",["Cuyultitán","Olocuilta","San Francisco Chinameca","San Juan Talpa","San Luis Talpa","San Pedro Masahuat","Tapalhuaca"]]]],["La Unión",[["La Unión Norte",["Anamorós","Bolivar","Concepción de Oriente","El Sauce","Lislique","Nueva Esparta","Pasaquina","Polorós","San José La Fuente","Santa Rosa de Lima"]],["La Unión Sur",["Conchagua","El Carmen","Intipucá","La Unión","Meanguera del Golfo","San Alejo","Yayantique","Yucuaiquín"]]]],["Morazán",[["Morazán Norte",["Arambala","Cacaopera","Corinto","El Rosario","Joateca","Jocoaitique","Meanguera","Perquín","San Fernando","San Isidro","Torola"]],["Morazán Sur",["Chilanga","Delicias de Concepción","El Divisadero","Gualococti","Guatajiagua","Jocoro","Lolotiquillo","Osicala","San Carlos","San Francisco Gotera","San Simón","Sensembra","Sociedad","Yamabal","Yoloaiquín"]]]],["San Miguel",[["San Miguel Centro",["Chirilagua","Comacarán","Moncagua","Quelepa","San Miguel","Uluazapa"]],["San Miguel Norte",["Carolina","Chapeltique","Ciudad Barrios","Nuevo Edén de San Juan","San Antonio del Mosco","San Gerardo","San Luis de la Reina","Sesori"]],["San Miguel Oeste",["Chinameca","El Tránsito","Lolotique","Nueva Guadalupe","San Jorge","San Rafael Oriente"]]]],["San Salvador",[["San Salvador Centro",["Ayutuxtepeque","Ciudad Delgado","Cuscatancingo","Mejicanos","San Salvador"]],["San Salvador Este",["Ilopango","San Martín","Soyapango","Tonacatepeque"]],["San Salvador Norte",["Aguilares","El Paisnal","Guazapa"]],["San Salvador Oeste",["Apopa","Nejapa"]],["San Salvador Sur",["Panchimalco","Rosario de Mora","San Marcos","Santiago Texacuangos","Santo Tomás"]]]],["San Vicente",[["San Vicente Norte",["Apastepeque","San Esteban Catarina","San Ildefonso","San Lorenzo","San Sebastián","Santa Clara","Santo Domingo"]],["San Vicente Sur",["Guadalupe","San Cayetano Istepeque","San Vicente","Tecoluca","Tepetitán","Verapaz"]]]],["Santa Ana",[["Santa Ana Centro",["Santa Ana"]],["Santa Ana Este",["Coatepeque","El Congo"]],["Santa Ana Norte",["Masahuat","Metapán","Santa Rosa Guachipilín","Texistepeque"]],["Santa Ana Oeste",["Candelaria de la Frontera","Chalchuapa","El Porvenir","San Antonio Pajonal","San Sebastián Salitrillo","Santiago de la Frontera"]]]],["Sonsonate",[["Sonsonate Centro",["Nahulingo","San Antonio del Monte","Santo Domingo de Guzmán","Sonsonate","Sonzacate"]],["Sonsonate Este",["Armenia","Caluco","Cuisnahuat","Izalco","San Julián","Santa Isabel Ishuatán"]],["Sonsonate Norte",["Juayúa","Nahuizalco","Salcoatitán","Santa Catarina Masahuat"]],["Sonsonate Oeste",["Acajutla"]]]],["Usulután",[["Usulután Este",["California","Concepción Batres","Ereguayquín","Jucuarán","Ozatlán","San Dionisio","Santa Elena","Santa María","Tecapán","Usulután"]],["Usulután Norte",["Alegría","Berlín","El Triunfo","Estanzuelas","Jucuapa","Mercedes Umaña","Nueva Granada","San Buenaventura","Santiago de María"]],["Usulután Oeste",["Jiquilisco","Puerto El Triunfo","San Agustín","San Francisco Javier"]]]]];
  function sinTilde(t) { return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); }
  function cssLugar() {
    if (document.getElementById('dmLugCss')) return;
    var st = document.createElement('style'); st.id = 'dmLugCss';
    st.textContent =
      '.dmLugF{width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 6px;padding:7px 12px;border:1px solid var(--line);border-radius:8px;background:transparent;color:var(--ink);font:inherit;text-align:left;cursor:pointer}' +
      '.dmLugF span{min-width:0}.dmLugF small{display:block;font-size:9.5px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--gold)}' +
      '.dmLugF b{display:block;font-size:13.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.dmLugF.vacio b{color:var(--muted);font-weight:500}' +
      '.dmLugF i{font-style:normal;color:var(--wine);font-size:17px;line-height:1;margin-top:-6px}.dmLugF:focus-visible{outline:2px solid var(--wine);outline-offset:1px}' +
      '#dmLugOv{position:fixed;inset:0;z-index:100002;background:transparent;display:flex;align-items:flex-end;justify-content:center;visibility:hidden;pointer-events:none;transition:visibility 0s linear .24s}' +
      '#dmLugOv.abierta{visibility:visible;pointer-events:auto;transition-delay:0s}' +
      '.dmLugS{width:100%;max-width:520px;height:86vh;height:86dvh;box-sizing:border-box;will-change:transform;display:flex;flex-direction:column;background:var(--paper);border-radius:22px 22px 0 0;padding:10px 18px calc(14px + env(safe-area-inset-bottom));border:1px solid var(--line);border-bottom:0;box-shadow:0 -6px 28px rgba(30,22,25,.22);transform:translateY(calc(100% + 40px));transition:transform .24s cubic-bezier(.2,.8,.2,1);font-family:var(--font-ui);color:var(--ink)}' +
      '#dmLugOv.abierta .dmLugS{transform:none}' +
      '#dmLugOv,#dmLugOv *,.dmLugF{-webkit-tap-highlight-color:transparent}' +
      '.dmLugHd{width:40px;height:4px;border-radius:4px;background:var(--line);margin:2px auto 10px;flex:none}' +
      '.dmLugT{display:flex;align-items:center;justify-content:space-between;flex:none}.dmLugT span{font-family:var(--font-display);font-weight:600;font-size:27px;line-height:1.1}' +
      '.dmLugX{width:34px;height:34px;border-radius:50%;border:0;background:var(--wine-wash);color:var(--wine);font-weight:800;font-size:14px;cursor:pointer;flex:none}' +
      '.dmLugSub{font-size:12.5px;color:var(--muted);margin:2px 0 10px;flex:none}' +
      '.dmLugQ{flex:none;width:100%;box-sizing:border-box;border:1px solid var(--line);border-radius:999px;padding:10px 15px;font:inherit;font-size:14px;background:#fff;color:var(--ink);margin:0 0 4px;outline:0}.dmLugQ:focus{border-color:var(--wine)}' +
      '.dmLugL{position:relative;flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;margin:0 -4px;padding:0 4px}' +
      '.dmLugH{font-size:10.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--gold);padding:14px 4px 2px}' +
      '.dmLugR{width:100%;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:13px 4px;border:0;border-bottom:1px solid #EFE8DC;background:transparent;font:inherit;font-size:15px;font-weight:600;color:var(--ink);text-align:left;cursor:pointer}' +
      '.dmLugR:active{background:var(--wine-wash)}.dmLugR.on{color:var(--wine)}.dmLugR .ch{color:#c9bfb3;font-size:18px;font-weight:500}' +
      '.dmLugR .ck{width:22px;height:22px;flex:none;border-radius:50%;background:var(--wine);color:#fff;font-size:12px;display:flex;align-items:center;justify-content:center}' +
      '.dmLugNo{font-size:13px;color:var(--muted);padding:18px 4px}' +
      '@media (min-width:700px){#dmLugOv{align-items:center}.dmLugS{border-radius:22px;border-bottom:1px solid var(--line);height:min(80vh,680px);box-shadow:0 12px 50px rgba(30,22,25,.35);transform:translateY(24px);opacity:0;transition:transform .22s ease,opacity .22s ease}#dmLugOv.abierta .dmLugS{opacity:1}.dmLugHd{display:none}.dmLugR:hover{background:var(--wine-wash)}}';
    document.head.appendChild(st);
  }
  function svMunicipio(dep, dis) {
    var dd = SV.filter(function (x) { return x[0] === dep; })[0]; if (!dd) return '';
    for (var i = 0; i < dd[1].length; i++) if (dd[1][i][1].indexOf(dis) >= 0) return dd[1][i][0];
    return '';
  }
  /* lugar primero (el sistema guarda hasta 300 letras): «San Salvador · Soyapango (San Salvador Este) · Col. …» */
  function direccionCompleta(d) {
    var lugar = d.departamento ? d.departamento + (d.municipio ? ' · ' + d.municipio + (d.zona && d.zona !== d.municipio ? ' (' + d.zona + ')' : '') : '') : '';
    return [lugar, d.direccion].filter(Boolean).join(' · ').slice(0, 300);
  }
  var KEY = 'daymar_datos_entrega', applying = false;
  function leer() { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; } }
  function guardar(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} }
  function limpio(v, n) { return String(v == null ? '' : v).replace(/[\r\n]+/g, ' ').trim().slice(0, n || 120); }
  function datos() {
    var o = leer(), r = {};
    CAMPOS.forEach(function (c) { var el = document.getElementById('dmEnt_' + c[0]); r[c[0]] = limpio(el ? el.value : o[c[0]], c[0] === 'direccion' ? 300 : 120); });
    var de = document.getElementById('dmEnt_departamento'), mu = document.getElementById('dmEnt_municipio');
    r.departamento = limpio(de ? de.value : o.departamento, 40);
    r.municipio = limpio(mu ? mu.value : o.municipio, 60);
    r.zona = r.departamento && r.municipio ? svMunicipio(r.departamento, r.municipio) : '';
    return r;
  }
  function aplicarAlEnlace() {
    var b = document.getElementById('whatsappBtn');
    if (!b || !b.href || b.href.indexOf('wa.me') < 0) return;
    try {
      var m = b.href.match(/^([^?]*\?text=)([^&]*)(.*)$/); if (!m) return;
      var t = decodeURIComponent(m[2].replace(/\+/g, ' '));
      var i = t.indexOf('\n\n*Pedido:'); if (i < 0) i = t.indexOf('\n\n*Datos de entrega*'); if (i >= 0) t = t.slice(0, i);
      t += '\n\n*Pedido: ' + vis(codigoActual()) + '*';
      var d = datos();
      if (d.nombre || d.telefono || d.correo || d.direccion || d.departamento) t += '\n\n*Datos de entrega*\nYa llené mis datos en la tienda. ¿Me confirmas si están correctos?';
      var nuevo = m[1] + encodeURIComponent(t) + m[3];
      if (nuevo !== b.href) { applying = true; b.href = nuevo; applying = false; }
    } catch (e) { applying = false; }
  }
  function montarForm() {
    var foot = document.querySelector('.dm-cart-footer'), b = document.getElementById('whatsappBtn');
    if (!foot || !b || document.getElementById('dmEntrega')) return;
    var EST = 'width:100%;box-sizing:border-box;margin:0 0 6px;padding:9px 10px;font:inherit;font-size:13px;border:1px solid var(--line);border-radius:8px;background:transparent;color:inherit;min-width:0';
    var o = leer(), det = document.createElement('details');
    det.id = 'dmEntrega'; det.style.cssText = 'flex:1 0 100%;margin:2px 0 0;border:0;padding:0;background:transparent';
    det.innerHTML = '<summary style="cursor:pointer;font-size:12.5px;font-weight:700;color:var(--wine);list-style:none;display:flex;align-items:center;gap:6px;padding:2px 0"><i class="fas fa-location-dot" aria-hidden="true"></i><span style="text-decoration:underline">Dirección de envío</span></summary>' +
      '<p style="margin:8px 0 6px;font-size:11.5px;color:var(--muted)">Así no tenemos que pedírtelos por WhatsApp. Se guardan solo en tu navegador.</p>' +
      CAMPOS.map(function (c) {
        var sel = c[0] !== 'direccion' ? '' :
          /* los select quedan ocultos (guardan el valor); el cliente usa las casillas que abren la hoja (opción A del dueño) */
          '<select id="dmEnt_departamento" hidden aria-hidden="true" tabindex="-1"><option value="">Departamento</option>' +
          SV.map(function (x) { return '<option>' + h(x[0]) + '</option>'; }).join('') + '</select>' +
          '<select id="dmEnt_municipio" hidden aria-hidden="true" tabindex="-1" disabled><option value="">Municipio</option></select>' +
          '<button type="button" class="dmLugF" id="dmLugDep"><span><small>Departamento</small><b></b></span><i aria-hidden="true">⌄</i></button>' +
          '<button type="button" class="dmLugF" id="dmLugMun"><span><small>Municipio</small><b></b></span><i aria-hidden="true">⌄</i></button>';
        return sel + '<input id="dmEnt_' + c[0] + '" type="' + c[2] + '" autocomplete="' + c[3] + '" placeholder="' + c[1] + '" maxlength="' + (c[0] === 'direccion' ? 300 : 120) + '" style="' + EST + '">';
      }).join('');
    var desc = document.getElementById('cartShippingDescription');
    if (desc && desc.parentNode) desc.parentNode.insertBefore(det, desc.nextSibling); else foot.insertBefore(det, foot.querySelector('.payment-note') || b);
    CAMPOS.forEach(function (c) {
      var el = document.getElementById('dmEnt_' + c[0]);
      el.value = o[c[0]] || (c[0] === 'nombre' && user && user.displayName) || (c[0] === 'correo' && user && user.email) || '';
      el.addEventListener('input', function () { var d = datos(); guardar(d); aplicarAlEnlace(); });
    });
    /* Departamento → Municipio (lista de los de ese departamento, agrupados por su municipio nuevo) */
    var de = document.getElementById('dmEnt_departamento'), mu = document.getElementById('dmEnt_municipio');
    function llenarMunicipios(dep, elegido) {
      var dd = SV.filter(function (x) { return x[0] === dep; })[0];
      mu.innerHTML = '<option value="">Municipio</option>' + (dd ? dd[1].map(function (m) {
        return '<optgroup label="' + h(m[0]) + '">' + m[1].slice().sort(function (a, b) { return a.localeCompare(b, 'es'); })
          .map(function (x) { return '<option' + (x === elegido ? ' selected' : '') + '>' + h(x) + '</option>'; }).join('') + '</optgroup>';
      }).join('') : '');
      mu.disabled = !dd;
    }
    if (o.departamento && SV.some(function (x) { return x[0] === o.departamento; })) { de.value = o.departamento; llenarMunicipios(o.departamento, o.municipio); }
    de.addEventListener('change', function () { llenarMunicipios(de.value, ''); var d = datos(); guardar(d); aplicarAlEnlace(); pintarLugar(); });
    mu.addEventListener('change', function () { var d = datos(); guardar(d); aplicarAlEnlace(); pintarLugar(); });
    /* casillas «Departamento» / «Municipio» y la hoja que sube desde abajo */
    cssLugar();
    var fDep = document.getElementById('dmLugDep'), fMun = document.getElementById('dmLugMun');
    function pintarLugar() {
      fDep.querySelector('b').textContent = de.value || 'Elige tu departamento';
      fDep.classList.toggle('vacio', !de.value);
      var z = de.value && mu.value ? svMunicipio(de.value, mu.value) : '';
      fMun.querySelector('b').textContent = mu.value ? mu.value + (z && z !== mu.value ? ' · ' + z : '') : (de.value ? 'Elige tu municipio' : 'Primero elige el departamento');
      fMun.classList.toggle('vacio', !mu.value);
    }
    fDep.addEventListener('click', function () { hojaLugar('dep'); });
    fMun.addEventListener('click', function () { hojaLugar(de.value ? 'mun' : 'dep'); });
    /* Una sola hoja, creada una vez y reutilizada: abrir, cerrar o pasar de Departamento a Municipio solo mueve la hoja o cambia su
       contenido. No oscurece la pantalla y siempre mide lo mismo (oscurecer/aclarar todo y crear otra ventana se veía como un parpadeo). */
    var ov = document.createElement('div'), esDep = true; ov.id = 'dmLugOv'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
    ov.innerHTML = '<div class="dmLugS"></div>';
    document.body.appendChild(ov);
    function cerrar() { ov.classList.remove('abierta'); window.removeEventListener('keydown', tecla, true); }
    function tecla(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrar(); } } /* en window y en captura: así Escape cierra la hoja y no el carrito */
    ov.addEventListener('click', function (e) {
      if (e.target === ov || e.target.closest('.dmLugX')) return cerrar();
      var r = e.target.closest('.dmLugR'); if (!r) return;
      var v = r.getAttribute('data-v');
      if (esDep) {
        var cambio = v !== de.value;
        de.value = v; if (cambio) de.dispatchEvent(new Event('change'));
        if (cambio || !mu.value) hojaLugar('mun'); else cerrar();
      } else { mu.value = v; mu.dispatchEvent(new Event('change')); cerrar(); }
    });
    function hojaLugar(tipo) {
      esDep = tipo === 'dep'; var dd = SV.filter(function (x) { return x[0] === de.value; })[0];
      ov.setAttribute('aria-label', esDep ? 'Departamento' : 'Municipio');
      var lista = esDep
        ? SV.map(function (x) { var on = x[0] === de.value; return '<button type="button" class="dmLugR' + (on ? ' on' : '') + '" data-v="' + h(x[0]) + '">' + h(x[0]) + (on ? '<span class="ck">✓</span>' : '<span class="ch">›</span>') + '</button>'; }).join('')
        : dd[1].map(function (m) {
            return '<div class="dmLugG"><div class="dmLugH">' + h(m[0]) + '</div>' + m[1].slice().sort(function (a, b) { return a.localeCompare(b, 'es'); }).map(function (x) {
              var on = x === mu.value; return '<button type="button" class="dmLugR' + (on ? ' on' : '') + '" data-v="' + h(x) + '">' + h(x) + (on ? '<span class="ck">✓</span>' : '') + '</button>';
            }).join('') + '</div>';
          }).join('');
      ov.firstChild.innerHTML = '<div class="dmLugHd"></div><div class="dmLugT"><span>' + (esDep ? 'Departamento' : 'Municipio') + '</span>' +
        '<button type="button" class="dmLugX" aria-label="Cerrar">✕</button></div><div class="dmLugSub">' + (esDep ? '¿A dónde enviamos tu pedido?' : h(de.value)) + '</div>' +
        (esDep ? '' : '<input type="search" class="dmLugQ" placeholder="Buscar municipio…" aria-label="Buscar municipio" autocomplete="off">') +
        '<div class="dmLugL">' + lista + '<p class="dmLugNo" hidden>No encontramos ese municipio en ' + h(de.value) + '.</p></div>';
      ov.classList.add('abierta');
      window.addEventListener('keydown', tecla, true);
      var q = ov.querySelector('.dmLugQ');
      if (q) q.addEventListener('input', function () {
        var t = sinTilde(q.value), alguno = false;
        ov.querySelectorAll('.dmLugG').forEach(function (g) {
          var vis = 0;
          g.querySelectorAll('.dmLugR').forEach(function (r) { var ok = !t || sinTilde(r.getAttribute('data-v')).indexOf(t) >= 0 || sinTilde(g.firstChild.textContent).indexOf(t) >= 0; r.hidden = !ok; if (ok) vis++; });
          g.hidden = !vis; if (vis) alguno = true;
        });
        ov.querySelector('.dmLugNo').hidden = alguno;
      });
      /* deja visible lo elegido moviendo solo la lista (scrollIntoView movía también la página de atrás) */
      var sel = ov.querySelector('.dmLugR.on'), lst = ov.querySelector('.dmLugL');
      if (sel && lst) lst.scrollTop = Math.max(0, sel.offsetTop - lst.clientHeight / 2 + sel.offsetHeight / 2);
    }
    pintarLugar();
    new MutationObserver(function () { if (!applying) aplicarAlEnlace(); }).observe(b, { attributes: true, attributeFilter: ['href'] });
    aplicarAlEnlace();
  }
  function rellenarUsuario() {
    CAMPOS.forEach(function (c) {
      var el = document.getElementById('dmEnt_' + c[0]);
      if (el && !el.value) el.value = (c[0] === 'nombre' && user && user.displayName) || (c[0] === 'correo' && user && user.email) || '';
    });
    aplicarAlEnlace();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montarForm); else montarForm();
  window.addEventListener('load', montarForm);


  /* 4) Número de pedido y consulta del estado */
  var ESTADOS = {
    recibido: ['Recibido', 'Lo estamos revisando. Te confirmamos por WhatsApp.'],
    aceptado: ['Aceptado', 'Tu pedido fue confirmado.'],
    pago_pendiente: ['Pago pendiente', 'Tu pedido está apartado; falta completar el pago.'],
    preventa: ['Preventa apartada', 'Tu pedido está apartado. Te avisamos cuando llegue.'],
    entregado_pago: ['Entregado · pago pendiente', 'Ya tienes tu pedido; falta completar el pago.'],
    preparacion: ['En preparación', 'Estamos alistando tu pedido.'],
    listo: ['Listo para retirar', 'Tu pedido está listo. Escríbenos por WhatsApp para coordinar.'],
    envio: ['En camino', 'Tu pedido va en camino hacia ti.'],
    entregado: ['Entregado', '¡Gracias por tu compra!'],
    rechazado: ['No se pudo atender', 'Escríbenos por WhatsApp y lo resolvemos.'],
    vencido: ['Venció sin confirmarse', 'Pasaron más de 12 horas. Escríbenos por WhatsApp si todavía lo quieres.'],
    cancelado: ['Cancelado', 'Si fue un error, escríbenos por WhatsApp.']
  };
  var WA = 'https://wa.me/50366711569';
  function h(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function usd(n) { return '$' + (Number(n) || 0).toFixed(2); }
  function cerrarDlg() { var o = document.getElementById('dmPedOv'); if (o) o.remove(); document.documentElement.style.overflow = ''; }
  function abrirDlg(titulo, html, completa) {
    cerrarDlg();
    var o = document.createElement('div'); o.id = 'dmPedOv'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true'); o.setAttribute('aria-label', titulo);
    o.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(20,10,14,.55);display:flex;align-items:flex-end;justify-content:center;padding:0;font-family:inherit';
    o.innerHTML = '<div style="background:var(--surface,#fff);color:var(--ink,#2a1a1f);width:100%;max-width:460px;max-height:90vh;overflow:auto;border-radius:20px 20px 0 0;padding:20px 18px 24px;box-shadow:0 -8px 30px rgba(0,0,0,.25);overscroll-behavior:contain">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px"><h2 style="margin:0;font-size:19px">' + h(titulo) + '</h2><button type="button" id="dmPedX" aria-label="Cerrar" style="border:0;background:transparent;font-size:26px;line-height:1;cursor:pointer;color:inherit;padding:4px 8px">×</button></div>' + html + '</div>';
    if (completa && window.matchMedia && window.matchMedia('(max-width:700px)').matches) {
      o.style.alignItems = 'stretch';
      var sh = o.firstChild; sh.style.maxWidth = 'none'; sh.style.maxHeight = 'none'; sh.style.height = '100%'; sh.style.borderRadius = '0';
      sh.style.boxSizing = 'border-box'; sh.style.paddingTop = 'calc(20px + env(safe-area-inset-top,0px))'; sh.style.paddingBottom = 'calc(24px + env(safe-area-inset-bottom,0px))';
    }
    /* en celular la ventana queda encima de la barra de abajo, sin taparla (antes tocar «Favoritos» solo cerraba esta ventana) */
    var bnav = document.querySelector('.mobile-bottom-nav');
    if (bnav && getComputedStyle(bnav).display !== 'none' && bnav.offsetHeight) o.style.bottom = bnav.offsetHeight + 'px';
    o.addEventListener('click', function (e) { if (e.target === o) cerrarDlg(); });
    document.body.appendChild(o); document.documentElement.style.overflow = 'hidden';
    document.getElementById('dmPedX').onclick = cerrarDlg;
    return o;
  }
  var BTN = 'display:inline-block;border:0;border-radius:12px;padding:12px 16px;font-weight:700;font-size:15px;cursor:pointer;text-decoration:none;text-align:center;';
  function mostrarNumero(c) {
    var o = abrirDlg('Tu número de pedido',
      '<p style="margin:0 0 10px;font-size:14px">Guárdalo para consultar el estado de tu pedido cuando quieras.</p>' +
      '<div style="font:700 28px/1.2 monospace;letter-spacing:.04em;text-align:center;padding:14px;border:2px dashed var(--wine,#6b2d3e);border-radius:14px;margin-bottom:12px;user-select:all">' + h(c) + '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" id="dmPedCp" style="' + BTN + 'flex:1;background:var(--wine,#6b2d3e);color:#fff">Copiar número</button><button type="button" id="dmPedCons" style="' + BTN + 'flex:1;background:transparent;color:var(--wine,#6b2d3e);border:1.5px solid var(--wine,#6b2d3e)">Ver estado</button></div>' +
      /* al apartarse el pedido el carrito queda sin botón: si WhatsApp no se abrió o se canceló, aquí se vuelve a intentar */
      (ultimoWA ? '<p style="margin:14px 0 8px;font-size:13px;text-align:center">¿No se abrió WhatsApp? Envíanos tu pedido desde aquí:</p>' +
        '<a id="dmPedWa" data-wa-normal href="' + h(ultimoWA) + '" target="_blank" rel="noopener" style="' + BTN + 'display:block;box-sizing:border-box;width:100%;background:#1f8f4e;color:#fff"><i class="fab fa-whatsapp" aria-hidden="true"></i> Abrir WhatsApp</a>' : ''));
    o.querySelector('#dmPedCp').onclick = function () { var b = this; try { navigator.clipboard.writeText(c).then(function () { b.textContent = '¡Copiado!'; }); } catch (e) { b.textContent = c; } };
    o.querySelector('#dmPedCons').onclick = function () { abrirConsulta(c); };
  }
  /* Línea de tiempo del pedido: pasos con iconos; si se rechaza, vence o cancela, el recorrido termina ahí */
  var PASOS = [
    ['creada', 'Orden creada', 'fa-receipt'],
    ['aceptada', 'Orden aceptada', 'fa-circle-check'],
    ['preparacion', 'En preparación', 'fa-box-open'],
    ['envio', 'En camino', 'fa-truck-fast'],
    ['entregado', 'Entregado', 'fa-house-circle-check']
  ];
  var NIVEL = { recibido: 0, aceptado: 1, pago_pendiente: 1, preventa: 1, entregado_pago: 4, preparacion: 2, listo: 3, envio: 3, entregado: 4 };
  var FIN = {
    rechazado: ['Orden rechazada', 'fa-circle-xmark', 'No se pudo atender tu pedido. Escríbenos por WhatsApp y lo resolvemos.'],
    vencido: ['Orden vencida', 'fa-clock', 'Pasaron más de 12 horas sin confirmarse. Escríbenos por WhatsApp si todavía lo quieres.'],
    cancelado: ['Orden cancelada', 'fa-ban', 'Si fue un error, escríbenos por WhatsApp.']
  };
  var MENSAJE = {
    recibido: 'Recibimos tu orden y la estamos revisando. Te confirmamos por WhatsApp.',
    aceptado: 'Tu orden fue aceptada. Pronto empezamos a prepararla.',
    pago_pendiente: 'Tu pedido está apartado. Falta completar el pago para terminarlo.',
    preventa: 'Tu pedido en preventa está apartado. Te avisamos por WhatsApp cuando llegue.',
    entregado_pago: 'Ya tienes tu pedido. Solo falta completar el pago.',
    preparacion: 'Estamos alistando tu pedido con cariño.',
    listo: 'Tu pedido está listo. Escríbenos por WhatsApp para coordinar el retiro.',
    envio: 'Tu pedido va en camino hacia ti.',
    entregado: '¡Gracias por tu compra! Esperamos que lo disfrutes.'
  };
  function fechaCorta(t) { try { return new Date(t).toLocaleString('es-SV', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }
  function pintarEstado(box, r, cod) {
    if (!r) { box.innerHTML = '<div style="text-align:center;padding:18px 8px"><div style="font-size:34px;color:#a33"><i class="fas fa-circle-question"></i></div><p style="margin:8px 0 0;color:#a33;font-weight:600">No encontramos ese número.</p><p style="margin:4px 0 0;font-size:13.5px;color:var(--muted,#777)">Revisa que esté bien escrito (por ejemplo DY-482915).</p></div>'; return; }
    var W = 'var(--wine,#6b2d3e)', G = 'var(--gold,#b8963e)', fin = FIN[r.estado], items = Array.isArray(r.items) ? r.items : [];
    var sub = items.reduce(function (a, x) { return a + (Number(x.precio) || 0) * (Number(x.cantidad) || 0); }, 0);
    var nivel = fin ? (r.estado === 'cancelado' ? 1 : 0) : (NIVEL[r.estado] == null ? 0 : NIVEL[r.estado]);
    var pasos = PASOS.map(function (p) { return p.slice(); });
    if (r.estado === 'listo') { pasos[3] = ['listo', 'Listo para retirar', 'fa-store']; }
    if (r.estado === 'pago_pendiente') { pasos[1] = ['pago', 'Pago pendiente', 'fa-hand-holding-dollar']; }
    if (r.estado === 'preventa') { pasos[1] = ['preventa', 'Preventa apartada', 'fa-clock']; }
    if (r.estado === 'entregado_pago') { pasos[4] = ['entregado_pago', 'Entregado · pago pendiente', 'fa-hand-holding-dollar']; }
    var lista = fin ? pasos.slice(0, nivel + 1).concat([['fin', fin[0], fin[1]]]) : pasos;
    var titulo = fin ? fin[0] : pasos[nivel][1], icono = fin ? fin[1] : pasos[nivel][2];
    var msg = fin ? fin[2] : (MENSAJE[r.estado] || ''), color = fin ? '#b3392f' : W;
    var tl = lista.map(function (p, i) {
      var esFin = p[0] === 'fin', hecho = esFin || i <= nivel, actual = esFin || (!fin && i === nivel), col = esFin ? '#b3392f' : W;
      var cuando = i === 0 ? fechaCorta(r.creado) : ((actual || (fin && i === nivel)) && r.actualizado ? fechaCorta(r.actualizado) : '');
      var ultimo = i === lista.length - 1;
      return '<div style="display:flex;gap:12px;align-items:stretch">' +
        '<div style="display:flex;flex-direction:column;align-items:center;width:38px;flex:none">' +
          '<div style="width:38px;height:38px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:15px;flex:none;' +
            (hecho ? 'background:' + col + ';color:#fff;' : 'background:transparent;color:#b9b0b3;border:2px dashed #d8d0d3;box-sizing:border-box;') +
            (actual ? 'box-shadow:0 0 0 5px ' + (esFin ? 'rgba(179,57,47,.15)' : 'rgba(107,45,62,.15)') + ';' : '') + '"><i class="fas ' + p[2] + '"></i></div>' +
          (ultimo ? '' : '<div style="flex:1;width:3px;min-height:18px;margin:3px 0;border-radius:2px;background:' + (i < nivel && !esFin ? W : (hecho && !esFin ? 'linear-gradient(' + W + ',#e4dcdf)' : '#e4dcdf')) + '"></div>') +
        '</div>' +
        '<div style="padding:7px 0 ' + (ultimo ? '0' : '16px') + ';min-width:0"><div style="font-weight:' + (actual ? '800' : '600') + ';font-size:15px;color:' + (hecho ? 'inherit' : '#a89fa2') + '">' + h(p[1]) + '</div>' +
        (cuando ? '<div style="font-size:12.5px;color:var(--muted,#777);margin-top:1px">' + h(cuando) + '</div>' : '') + '</div></div>';
    }).join('');
    box.innerHTML =
      '<div style="text-align:center;padding:6px 0 16px"><div style="width:64px;height:64px;margin:0 auto 10px;border-radius:50%;background:' + color + ';color:#fff;display:flex;align-items:center;justify-content:center;font-size:27px;box-shadow:0 8px 20px rgba(107,45,62,.22)"><i class="fas ' + icono + '"></i></div>' +
      '<div style="font-size:21px;font-weight:800;color:' + color + '">' + h(titulo) + '</div>' +
      '<div style="font:700 12.5px monospace;letter-spacing:.5px;color:var(--muted,#777);margin-top:4px">' + h(vis(r.codigo)) + '</div>' +
      '<div style="font-size:14px;margin:8px auto 0;max-width:320px;line-height:1.4">' + h(msg) + '</div></div>' +
      '<div style="border:1px solid var(--line,#e6dde0);border-radius:16px;padding:16px 14px 14px">' + tl + '</div>' +
      '<div style="border:1px solid var(--line,#e6dde0);border-radius:16px;padding:12px 14px;margin-top:12px"><div style="font-weight:800;font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:' + G + ';margin-bottom:6px">Tu pedido</div>' +
      items.map(function (x) { return '<div style="display:flex;justify-content:space-between;gap:10px;font-size:14px;padding:4px 0"><span>' + h(x.cantidad) + ' × ' + h(x.nombre) + '</span><span style="white-space:nowrap">' + usd(x.precio * x.cantidad) + '</span></div>'; }).join('') +
      (Number(r.envio) ? '<div style="display:flex;justify-content:space-between;font-size:14px;padding:4px 0;color:var(--muted,#777)"><span>Envío</span><span>' + usd(r.envio) + '</span></div>' : '') +
      '<div style="display:flex;justify-content:space-between;font-weight:800;font-size:16px;border-top:1px solid var(--line,#e6dde0);margin-top:6px;padding-top:9px"><span>Total</span><span>' + usd(r.total) + '</span></div></div>' +
      '<a href="' + WA + '?text=' + encodeURIComponent('Hola DAYMAR, consulto mi pedido ' + vis(r.codigo)) + '" target="_blank" rel="noopener" style="display:flex;align-items:center;justify-content:center;gap:6px;width:fit-content;margin:14px auto 0;padding:8px 16px;border-radius:999px;background:#25d366;color:#fff;font-weight:700;font-size:13.5px;text-decoration:none"><i class="fab fa-whatsapp" style="font-size:16px"></i>Escribir por WhatsApp</a>';
  }
  function saldoHtml(r) {
    if (r.saldo == null || !(Number(r.saldo) > 0)) return '';
    return '<div style="margin:12px auto 0;max-width:300px;display:flex;justify-content:space-between;gap:10px;padding:10px 14px;border-radius:14px;background:#fbf1e6;color:#8a4b14;font-size:14px"><span>Saldo pendiente' + (Number(r.abonado) > 0 ? ' <small style="opacity:.8">(abonado ' + usd(r.abonado) + ')</small>' : '') + '</span><b>' + usd(r.saldo) + '</b></div>';
  }
  /* Con qué empresa se envió y el número de guía (pedido del dueño 29 dic 2026; viene de tienda_pedido_estado → envia) */
  function enviaHtml(r, fin, INK, GOLD) {
    /* tarjeta compacta en una fila (pedido del dueño 30 dic 2026): logo · «Enviado con Xpress» / «Guía N» · estado a la derecha */
    var e = r && r.envia; if (fin || !e || !e.empresa) return '';
    var logo = e.logo && /^https:\/\//i.test(e.logo) ? e.logo : '';
    var est = e.estado && !/^(Registrado|Creado)/i.test(e.estado) ? e.estado : '';
    var ico = '<i class="fas fa-truck-fast" style="color:' + GOLD + ';font-size:15px"></i>';
    return '<div style="margin-top:10px;border-radius:14px;background:#fff;box-shadow:0 4px 14px rgba(58,22,36,.06);padding:9px 12px;display:flex;align-items:center;gap:10px;text-align:left">' +
      '<div style="width:38px;height:38px;flex:none;border-radius:10px;background:' + (logo ? '#fff;border:1px solid #efe6df' : '#f6efe4') + ';display:flex;align-items:center;justify-content:center;padding:4px;box-sizing:border-box">' +
        (logo ? '<img src="' + h(logo) + '" alt="' + h(e.empresa) + '" style="max-width:100%;max-height:100%;object-fit:contain" onerror="this.parentNode.innerHTML=\'<i class=&quot;fas fa-truck-fast&quot; style=&quot;color:' + GOLD + ';font-size:15px&quot;></i>\'">' : ico) + '</div>' +
      '<div style="flex:1;min-width:0;line-height:1.25"><div style="font-size:13.5px;color:' + INK + ';white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><span style="color:#8a7a80">Enviado con</span> <b>' + h(e.empresa) + '</b></div>' +
      (e.guia ? '<div style="font-size:12px;color:#5b4950">Guía <b style="font-family:monospace;letter-spacing:.03em">' + h(e.guia) + '</b></div>' : '') + '</div>' +
      (est ? '<span style="flex:none;font-size:11px;font-weight:700;padding:3px 9px;border-radius:999px;background:#f3ece4;color:#5b4950;white-space:nowrap">' + h(est) + '</span>' : '') +
      '</div>';
  }

  function pintarSeguimiento(box, r) {
    var fin = FIN[r.estado], items = Array.isArray(r.items) ? r.items : [], INK = '#3a1624', GOLD = '#c9973f';
    var nivel = fin ? 0 : (NIVEL[r.estado] == null ? 0 : NIVEL[r.estado]);
    var pasos = PASOS.map(function (p) { return p.slice(); });
    if (r.estado === 'listo') pasos[3] = ['listo', 'Listo para retirar', 'fa-store'];
    var corto = ['Recibido', 'Aceptado', 'Preparando', 'En camino', 'Entregado'];
    if (r.estado === 'listo') corto[3] = 'Listo';
    if (r.estado === 'pago_pendiente') { pasos[1] = ['pago', 'Pago pendiente', 'fa-hand-holding-dollar']; corto[1] = 'Por pagar'; }
    if (r.estado === 'preventa') { pasos[1] = ['preventa', 'Preventa apartada', 'fa-clock']; corto[1] = 'Preventa'; }
    if (r.estado === 'entregado_pago') { pasos[4] = ['entregado_pago', 'Entregado · pago pendiente', 'fa-hand-holding-dollar']; }
    var titulo = fin ? fin[0] : pasos[nivel][1], icono = fin ? fin[1] : pasos[nivel][2], msg = fin ? fin[2] : (MENSAJE[r.estado] || '');
    var cuando = r.actualizado ? fechaCorta(r.actualizado) : fechaCorta(r.creado), col = fin ? '#b3392f' : INK;
    var tiles = fin ? '' : '<div style="display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:7px;margin-top:20px">' + pasos.map(function (p, i) {
      var hecho = i < nivel, act = i === nivel;
      return '<div style="text-align:center"><div style="position:relative;aspect-ratio:1;border-radius:14px;display:flex;align-items:center;justify-content:center;font-size:20px;' +
        (act ? 'background:' + GOLD + ';color:#fff;box-shadow:0 6px 14px rgba(201,151,63,.45);animation:dmglow 2.4s infinite;' : hecho ? 'background:' + INK + ';color:#fff;' : 'background:#f1ebe6;color:#c4b6bb;') + '">' +
        '<i class="fas ' + p[2] + '"></i>' + (hecho ? '<span style="position:absolute;right:-5px;top:-5px;width:18px;height:18px;border-radius:50%;background:#2e9d62;color:#fff;font-size:10px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-sizing:content-box"><i class="fas fa-check"></i></span>' : '') + '</div>' +
        '<div style="margin-top:7px;font-size:10.5px;line-height:1.15;white-space:nowrap;margin-left:-4px;margin-right:-4px;font-weight:' + (act ? '800' : '600') + ';color:' + (act || hecho ? INK : '#a89fa2') + '">' + h(corto[i]) + '</div></div>';
    }).join('') + '</div>';
    box.innerHTML =
      '<div style="margin-top:16px;border-radius:22px;background:#fff;box-shadow:0 10px 30px rgba(58,22,36,.1);padding:22px 18px 20px;text-align:center">' +
        '<div style="width:72px;height:72px;margin:0 auto;border-radius:24px;display:flex;align-items:center;justify-content:center;font-size:30px;color:#fff;background:' + (fin ? '#b3392f' : INK) + ';transform:rotate(-6deg)"><i class="fas ' + icono + '"></i></div>' +
        '<div style="margin-top:14px;font-size:23px;font-weight:800;color:' + col + '">' + h(titulo) + '</div>' +
        '<p style="margin:6px auto 0;max-width:300px;font-size:14.5px;line-height:1.45;color:#5b4950">' + h(msg) + '</p>' + saldoHtml(r) + tiles +
        '<div style="margin-top:18px;padding-top:12px;border-top:1px dashed #e3d6cf;display:flex;justify-content:space-between;font-size:12px;color:#8a7a80"><span style="font:700 12px monospace;letter-spacing:.06em">' + h(vis(r.codigo)) + '</span><span>' + h(cuando) + '</span></div></div>' + enviaHtml(r, fin, INK, GOLD) +
      '<details style="margin-top:12px;border-radius:16px;background:#fff;box-shadow:0 4px 14px rgba(58,22,36,.06);padding:2px 16px"><summary style="cursor:pointer;padding:13px 0;font-weight:700;font-size:14px;color:' + INK + ';list-style:none;display:flex;justify-content:space-between"><span><i class="fas fa-bag-shopping" style="color:' + GOLD + ';margin-right:7px"></i>Productos</span><span>' + usd(r.total) + ' ▾</span></summary>' +
        '<div style="padding:0 0 12px;font-size:14px;color:#5b4950">' + items.map(function (x) { return '<div style="display:flex;justify-content:space-between;gap:10px;padding:4px 0"><span>' + h(x.cantidad) + ' × ' + h(x.nombre) + '</span><span>' + usd(x.precio * x.cantidad) + '</span></div>'; }).join('') +
        (Number(r.envio) ? '<div style="display:flex;justify-content:space-between;padding:4px 0;color:#8a7a80"><span>Envío</span><span>' + usd(r.envio) + '</span></div>' : '') + '</div></details>' +
      '<a href="' + WA + '?text=' + encodeURIComponent('Hola DAYMAR, consulto mi pedido ' + vis(r.codigo)) + '" target="_blank" rel="noopener" style="display:flex;align-items:center;justify-content:center;gap:6px;width:fit-content;margin:16px auto 0;padding:8px 16px;border-radius:999px;background:#25d366;color:#fff;font-weight:700;font-size:13.5px;text-decoration:none"><i class="fab fa-whatsapp" style="font-size:16px"></i>Escribir por WhatsApp</a>';
  }
  function estilosConsulta() {
    if (document.getElementById('dmConsCss')) return;
    var st = document.createElement('style'); st.id = 'dmConsCss';
    st.textContent = '@keyframes dmshake{0%,100%{transform:translateX(0)}20%,60%{transform:translateX(-7px)}40%,80%{transform:translateX(7px)}}' +
      '@keyframes dmspin{to{transform:rotate(360deg)}}@keyframes dmpop{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}' +
      '@keyframes dmglow{0%,100%{box-shadow:0 6px 14px rgba(201,151,63,.45),0 0 0 0 rgba(201,151,63,.5)}50%{box-shadow:0 6px 14px rgba(201,151,63,.45),0 0 0 9px rgba(201,151,63,0)}}' +
      '#dmPedOv .dm-box{position:relative;background:#fff;border-radius:20px;padding:22px 18px 18px;text-align:center;box-shadow:0 12px 30px rgba(58,22,36,.1);transition:box-shadow .2s}' +
      '#dmPedOv .dm-box:before,#dmPedOv .dm-box:after{content:"";position:absolute;top:118px;width:22px;height:22px;border-radius:50%;background:#fbf6ee}#dmPedOv .dm-box:before{left:-11px}#dmPedOv .dm-box:after{right:-11px}' +
      '#dmPedOv .dm-tk{font:800 11px/1 sans-serif;letter-spacing:.26em;color:#a9792a;text-transform:uppercase}' +
      '#dmPedOv .dm-cut{border-top:2px dashed #eadfd8;margin:16px 4px 0}' +
      '#dmPedOv .dm-cin{width:100%;box-sizing:border-box;border:0;outline:0;background:transparent;text-align:center;color:#3a1624;font:800 32px/1.1 monospace;letter-spacing:.1em;text-transform:uppercase;padding:18px 0 4px;border-radius:0}#dmPedOv .dm-cin::placeholder{color:#d8cbd0}' +
      '#dmPedOv .dm-box.ok{box-shadow:0 12px 30px rgba(46,157,98,.22)}#dmPedOv .dm-box.mal{animation:dmshake .4s;box-shadow:0 12px 30px rgba(217,87,74,.25)}' +
      '#dmPedOv .dm-buscar{width:100%;border:0;border-radius:14px;background:#3a1624;color:#fff;font:800 15px sans-serif;padding:15px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px;margin-top:6px}#dmPedOv .dm-buscar:active{transform:scale(.98)}#dmPedOv .dm-buscar:disabled{opacity:.7}' +
      '#dmPedOv .dm-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:12px}' +
      '#dmPedOv .dm-row{display:flex;flex-direction:column;align-items:flex-start;gap:4px;width:100%;border:2px dashed #e3d6cf;background:#fff;border-radius:14px;padding:12px 14px;cursor:pointer;text-align:left;color:#3a1624;position:relative}#dmPedOv .dm-row:active{transform:scale(.97)}' +
      '#dmPedOv .dm-row b{font:800 15px monospace;letter-spacing:.04em}#dmPedOv .dm-row small{color:#8a7a80;font-size:12px}#dmPedOv .dm-row.ult{border:2px solid #c9973f;background:#fffaf0}' +
      '#dmPedOv .dm-row em{position:absolute;top:-9px;right:10px;background:#c9973f;color:#fff;font:800 9.5px sans-serif;font-style:normal;letter-spacing:.07em;text-transform:uppercase;padding:3px 8px;border-radius:999px}' +
      '#dmPedOv .dm-res{animation:dmpop .35s}@media (prefers-reduced-motion:reduce){#dmPedOv *{animation:none!important}}';
    document.head.appendChild(st);
  }
  function formatoCodigo(v) {
    var t = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (/^DM/.test(t)) { var r = t.slice(2).slice(0, 8); return 'DM' + (r ? '-' + r.slice(0, 4) + (r.length > 4 ? '-' + r.slice(4) : '') : ''); }
    return t.replace(/^DY/, '').replace(/\D/g, '').slice(0, 6);
  }
  function codigoValido(v) { return /^(DY-)?\d{6}$/.test(v) || /^DM-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(v); }
  function aDB(v) { return /^\d{6}$/.test(v) ? 'DY-' + v : v; }
  function vis(c) { var m = /^DY-(\d{6})$/.exec(String(c || '')); return m ? m[1] : String(c || ''); }
  function hace(t) { var d = Math.floor((Date.now() - Number(t)) / 864e5); return d <= 0 ? 'Hoy' : d === 1 ? 'Ayer' : 'Hace ' + d + ' días'; }
  function abrirConsulta(pref) {
    estilosConsulta();
    var mis = misPedidos(), ult = ultimaBusqueda(), lista = ult ? [ult].concat(mis.filter(function (x) { return x.c !== ult.c; })) : mis, puedePegar = !!(navigator.clipboard && navigator.clipboard.readText);
    var o = abrirDlg('Consultar mi pedido',
      '<div id="dmPedForm" style="padding-top:8px"><div class="dm-box" id="dmPedLine"><div class="dm-tk"><i class="fas fa-ticket"></i> Tu número de pedido</div>' +
        '<input id="dmPedIn" class="dm-cin" type="text" inputmode="numeric" pattern="[0-9]*" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="000000" maxlength="14" aria-label="Número de pedido">' +
        '<div id="dmPedMsg" style="min-height:20px;font-size:12.5px;color:#8a7a80;margin-top:2px"></div><div class="dm-cut"></div>' +
        '<div style="padding-top:16px"><button type="button" id="dmPedGo" class="dm-buscar">Ver mi pedido</button>' +
        (puedePegar ? '<button type="button" id="dmPedPaste" style="border:0;background:none;color:#a9792a;font-weight:700;font-size:13px;cursor:pointer;padding:12px 0 0"><i class="far fa-paste"></i> Pegar número</button>' : '') + '</div></div></div>' +
      (lista.length ? '<div id="dmConsMis" style="margin-top:28px"><div style="display:flex;justify-content:space-between;align-items:center;padding:0 4px;font-weight:800;font-size:13px;color:#3a1624"><span>Tus pedidos</span><button type="button" id="dmPedClr" style="border:0;background:none;color:#8a7a80;font-size:12px;font-weight:600;cursor:pointer;padding:0">Borrar</button></div><div class="dm-grid">' +
        lista.map(function (x, i) { var u = ult && i === 0; return '<button type="button" class="dm-row' + (u ? ' ult' : '') + '" data-c="' + h(vis(x.c)) + '">' + (u ? '<em>Última</em>' : '') + '<b>' + h(vis(x.c)) + '</b><small>' + hace(x.t) + '</small></button>'; }).join('') + '</div></div>' : '') +
      '<div id="dmPedRes" class="dm-res" aria-live="polite"></div>' +
      '<a id="dmConsAyuda" href="' + WA + '?text=' + encodeURIComponent('Hola DAYMAR, no encuentro el número de mi pedido') + '" target="_blank" rel="noopener" style="display:flex;align-items:center;gap:6px;width:fit-content;margin:28px auto 0;font-size:13px;font-weight:700;color:#1f9d55;text-decoration:none"><i class="fab fa-whatsapp" style="font-size:17px"></i>Ayuda por WhatsApp</a>', true);
    var sh = o.firstChild; sh.style.background = '#fbf6ee'; sh.style.color = '#3a1624';
    var inp = o.querySelector('#dmPedIn'), res = o.querySelector('#dmPedRes'), msg = o.querySelector('#dmPedMsg'), go = o.querySelector('#dmPedGo'), line = o.querySelector('#dmPedLine');
    function ocultar(v) { ['dmConsMis', 'dmConsAyuda', 'dmPedForm'].forEach(function (i) { var e = o.querySelector('#' + i); if (e) e.style.display = v ? 'none' : ''; }); }
    function estado() {
      var v = inp.value; line.classList.remove('mal'); line.classList.toggle('ok', codigoValido(v));
      msg.style.color = codigoValido(v) ? '#2e9d62' : '#8a7a80';
      msg.textContent = codigoValido(v) ? '✓ Número completo' : (v ? 'Sigue escribiendo…' : '');
    }
    function mal(t) { line.classList.remove('ok'); line.classList.remove('mal'); void line.offsetWidth; line.classList.add('mal'); msg.style.color = '#b3392f'; msg.textContent = t; inp.focus(); }
    function ir() {
      var v = formatoCodigo(inp.value); inp.value = v;
      if (!v) { mal('Escribe tu número de pedido.'); return; }
      if (!codigoValido(v)) { mal('Está incompleto. Son 6 números. Ejemplo: 482915'); return; }
      go.disabled = true; go.innerHTML = '<i class="fas fa-circle-notch" style="animation:dmspin .8s linear infinite"></i>';
      function fin() { go.disabled = false; go.textContent = 'Ver mi pedido'; }
      rpc('tienda_pedido_estado', { p_codigo: aDB(v) }).then(function (r) { return r.ok ? r.json() : null; }).then(function (r) {
        fin();
        if (!r) { res.innerHTML = ''; ocultar(false); mal('No encontramos ese número. Revísalo e intenta de nuevo.'); return; }
        try { localStorage.setItem(ULTK, JSON.stringify({ c: aDB(v), t: Date.now() })); } catch (e) {} ocultar(true); pintarSeguimiento(res, r); res.insertAdjacentHTML('afterbegin', '<button type="button" id="dmPedOtro" style="display:inline-flex;align-items:center;gap:7px;border:0;background:#fff;color:#3a1624;font-weight:800;font-size:13.5px;padding:10px 16px;border-radius:999px;box-shadow:0 3px 10px rgba(58,22,36,.1);cursor:pointer;margin-top:6px"><i class="fas fa-arrow-left"></i> Buscar otro pedido</button>'); res.querySelector('#dmPedOtro').onclick = function () { res.innerHTML = ''; ocultar(false); estado(); inp.focus(); }; res.classList.remove('dm-res'); void res.offsetWidth; res.classList.add('dm-res');
      }).catch(function () { fin(); mal('No pudimos consultar ahora. Intenta en un momento.'); });
    }
    var clr = o.querySelector('#dmPedClr'); if (clr) clr.onclick = function () { try { localStorage.removeItem(MISK); localStorage.removeItem(ULTK); } catch (e) {} abrirConsulta(); };
    var pg = o.querySelector('#dmPedPaste');
    if (pg) pg.onclick = function () { navigator.clipboard.readText().then(function (t) { inp.value = formatoCodigo(t); estado(); if (codigoValido(inp.value)) ir(); }).catch(function () { inp.focus(); }); };
    go.onclick = ir;
    inp.addEventListener('input', function () { inp.value = formatoCodigo(inp.value); estado(); if (res.innerHTML) { res.innerHTML = ''; ocultar(false); } });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') ir(); });
    o.querySelectorAll('[data-c]').forEach(function (b) { b.onclick = function () { inp.value = b.dataset.c; estado(); ir(); }; });
    if (pref) { inp.value = formatoCodigo(pref); estado(); ir(); }
  }
  /* tocar otro botón de la barra de abajo cierra esta ventana y hace lo que se eligió */
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.mobile-bottom-nav button, .mobile-bottom-nav a');
    if (b && b.id !== 'dmConsNav' && document.getElementById('dmPedOv')) cerrarDlg();
  }, true);
  function montarConsulta() {
    ['dmConsHdr', 'dmConsNav'].forEach(function (id) { var hb = document.getElementById(id); if (hb && !hb.dataset.ok) { hb.dataset.ok = '1'; hb.onclick = function () { abrirConsulta(); }; } });
    var tag = document.querySelector('.dm-footer-tagline');
    if (tag && !document.getElementById('dmConsFt')) {
      var b = document.createElement('button'); b.type = 'button'; b.id = 'dmConsFt'; b.textContent = 'Consultar mi pedido';
      b.style.cssText = 'margin:10px 0 0;background:transparent;border:1.5px solid currentColor;color:inherit;border-radius:999px;padding:9px 16px;font-weight:700;font-size:13.5px;cursor:pointer';
      b.onclick = function () { abrirConsulta(); }; tag.parentNode.insertBefore(b, tag.nextSibling);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montarConsulta); else montarConsulta();
  window.addEventListener('load', montarConsulta);
  /* Enlace personal: tienda/?pedido=482915 abre directo el seguimiento */
  (function () {
    var q; try { q = new URLSearchParams(location.search).get('pedido'); } catch (e) {}
    if (!q) return;
    var c = formatoCodigo(q); if (!codigoValido(c)) return;
    try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) {}
    function abrir() { try { window.daymarWelcome && window.daymarWelcome.close && window.daymarWelcome.close(); } catch (e) {} abrirConsulta(c); }
    if (document.readyState === 'complete') abrir(); else window.addEventListener('load', abrir);
  })();

  window.DaymarSistema = { ready: ready, setUser: function (u) { user = u || null; rellenarUsuario(); } };
})();
