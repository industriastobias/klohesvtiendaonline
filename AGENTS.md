# DAYMARSV · Tienda en línea · Guía para agentes

Esta es la **tienda en línea pública** de DAYMARSV (joyería, bisutería y accesorios, El Salvador).
Usa los mismos datos (Supabase) que el sistema interno.

**Antes de cambiar algo, lee la guía completa del sistema:**
`industriastobias/daymarsv.com.sv.sistemas` → archivo `AGENTS.md`
(reglas del dueño, forma de trabajar, diseño, pendientes).

Resumen rápido:
- Responde al dueño en **español**, corto y claro.
- Páginas estáticas + JS sin framework (`index.html`, `tienda.js`, `sistema.js`, `estilos.css`…), publicadas con GitHub Pages.
- `sistema.js` muestra el seguimiento de pedidos («Mi pedido») con los estados del sistema: incluye «Por pagar» (pago pendiente) y «Entregado · pago pendiente».
- Después de cambiar JS o CSS, sube el número de versión (`?v=`) en los HTML y avisa al dueño que cierre y abra la página.
- Prueba en celular (390 px) y computadora antes de subir. No inventes productos, reseñas ni datos.
- **Rendimiento** (26 dic 2026): el catálogo se vuelve a pedir cada ~90 s, pero solo se repinta si algo cambió (`firmaCat` en sistema.js). Las tarjetas rotan sus **miniaturas** (no la foto grande) y sueltan su observador al quitarse. El service worker sirve las fotos del sistema (nombres únicos) desde la caché sin volver a descargarlas. Se quitó `navidad.js` (banner, pie y destellos de temporada); no volver a poner animaciones que dibujen sobre toda la pantalla. El service worker pide la página (HTML) siempre revisando con el servidor (GitHub la deja en caché 10 min). Al abrir un producto: miniatura con «empañado suave» (`dm-borroso`) que se aclara al llegar la foto grande (opción A del dueño).
- **Dirección de envío** (27 dic 2026): en el carrito, «Departamento» y «Municipio» para elegir (`SV` en sistema.js: 14 departamentos → 44 municipios → 262 distritos de la Ley Especial para la Reestructuración Municipal, vigente desde mayo 2024). El cliente elige el nombre de siempre (el distrito, p. ej. Soyapango) agrupado bajo su municipio nuevo (San Salvador Este). Al pedido llega `direccion` = «Departamento · Distrito (Municipio) · dirección escrita» (lugar primero porque el sistema guarda 300 letras) y además `departamento`, `municipio`, `distrito`. Datos cotejados entre dos listas independientes (texto de la ley y vtex/address-form). Diseño «A · hoja desde abajo con lista» (elegido por el dueño): casillas `.dmLugF` (título dorado + lo elegido) que abren la hoja `#dmLugOv` (lista con ✓ vino; en Municipio buscador y grupos dorados por municipio nuevo; en computadora sale centrada). Al elegir departamento se abre sola la de municipio. Los `select` `#dmEnt_departamento/#dmEnt_municipio` siguen ocultos guardando el valor.
- **Sin recuadro gris al tocar** (27 dic 2026): `html { -webkit-tap-highlight-color: transparent }` en estilos.css. En Android, Chrome pintaba un recuadro gris sobre todo lo que responde al toque (ventanas con fondo, tarjetas): el dueño lo veía como un parpadeo «horrible» de toda la pantalla. No se ve en las pruebas de Playwright (no lo dibuja); no volver a quitarlo.
- **Página ligera** (27 dic 2026, probado simulando un teléfono 6× más lento con 183 productos): `.product-card { content-visibility: auto }` (los productos fuera de pantalla no se recalculan); `syncAddButtonStates` solo toca los botones que cambiaron (`data-est`); el toque en la tarjeta ya no fuerza recalcular toda la página (sin `void offsetWidth`); el botón flotante de WhatsApp usa IntersectionObserver en vez de medir en cada movimiento. Abrir un producto pasó de 160–280 ms a 40–115 ms y al bajar las tareas largas de 28 a 6. No volver a medir (`getBoundingClientRect`) en `scroll` ni reescribir todos los botones.
