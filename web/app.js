// Alerta Remates – app web (funciona como app instalable en Android y iPhone)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const vista = document.getElementById('vista');
const config = await fetch('/api/config').then((r) => r.json());
// Supabase maneja la cuenta y la sesión (enlace mágico al correo)
const supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, { auth: { persistSession: true, detectSessionInUrl: true, flowType: 'pkce' } });
let sesion = (await supabase.auth.getSession()).data.session;
// al volver del enlace del correo (?code=…&entrar=1) limpiamos la dirección y vamos a las alertas
if (new URLSearchParams(location.search).has('entrar')) history.replaceState(null, '', '/#/alertas');
supabase.auth.onAuthStateChange((_e, s) => { sesion = s; });
const PRECIO_PRO = 'S/ 29.90 al mes';

const TIPOS = { casa: 'Casa', departamento: 'Departamento', terreno: 'Terreno', local: 'Local', oficina: 'Oficina',
  estacionamiento: 'Estacionamiento', deposito: 'Depósito', vehiculo: 'Vehículo', maquinaria: 'Maquinaria', mercaderia: 'Mercadería', otro: 'Otro' };
const DEPARTAMENTOS = ['AMAZONAS','ANCASH','APURIMAC','AREQUIPA','AYACUCHO','CAJAMARCA','CALLAO','CUSCO','HUANCAVELICA','HUANUCO','ICA','JUNIN',
  'LA LIBERTAD','LAMBAYEQUE','LIMA','LORETO','MADRE DE DIOS','MOQUEGUA','PASCO','PIURA','PUNO','SAN MARTIN','TACNA','TUMBES','UCAYALI'];
const FUENTES = { remaju: 'Poder Judicial', sunat_tributos: 'SUNAT', sunat_aduanas: 'Aduanas', pronabi: 'PRONABI', sbn: 'SBN', indecopi: 'Indecopi',
  sat_lima: 'SAT Lima', bbva: 'BBVA', bancos_otros: 'Banco / caja', el_peruano: 'El Peruano', aportes: 'Aporte verificado' };
const NIVEL = { facil: ['Fácil', 'verde'], medio: ['Medio', 'ambar'], dificil: ['Difícil', 'rojo'] };

// ---------- utilidades ----------
const render = (...hijos) => vista.replaceChildren(...hijos.flat(Infinity).filter((x) => x != null && x !== false));
const h = (tag, attrs = {}, ...hijos) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of hijos.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
};
const soles = (n, moneda = 'PEN') => n == null ? 'Precio por confirmar'
  : `${moneda === 'USD' ? 'US$' : 'S/'} ${Number(n).toLocaleString('es-PE', { maximumFractionDigits: 2 })}`;
const fecha = (iso) => iso ? new Date(iso).toLocaleDateString('es-PE', { timeZone: 'America/Lima', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : 'Fecha por confirmar';
const hora = (iso) => iso && !iso.includes('T00:00') ? new Date(iso).toLocaleTimeString('es-PE', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit' }) : '';
const lugar = (r) => [r.distrito, r.provincia, r.departamento].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', ') || 'Ubicación por confirmar';
const token = () => sesion?.access_token ?? null;

async function api(ruta, opts = {}) {
  const headers = { ...(opts.body && !(opts.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(token() ? { Authorization: `Bearer ${token()}` } : {}) };
  const r = await fetch(ruta, { ...opts, headers: { ...headers, ...(opts.headers || {}) }, body: opts.body && !(opts.body instanceof FormData) ? JSON.stringify(opts.body) : opts.body });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(datos.error || `Error ${r.status}`);
  return datos;
}

const mensaje = (texto, error = false) => h('div', { class: `aviso${error ? ' error' : ''}`, role: 'status' }, texto);
const opciones = (obj, vacio) => [h('option', { value: '' }, vacio), ...Object.entries(obj).map(([v, t]) => h('option', { value: v }, t))];
const depOpciones = (vacio) => [h('option', { value: '' }, vacio), ...DEPARTAMENTOS.map((d) => h('option', { value: d }, d[0] + d.slice(1).toLowerCase()))];

// ---------- vistas ----------
async function vistaBuscar() {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const f = {
    q: h('input', { type: 'search', placeholder: 'Distrito, calle, palabra…', value: params.get('q') || '' }),
    tipo: h('select', {}, opciones(TIPOS, 'Todos los tipos')),
    departamento: h('select', {}, depOpciones('Todo el Perú')),
    precio_max: h('input', { type: 'number', min: 0, step: 1000, placeholder: 'Sin límite', value: params.get('precio_max') || '' }),
    orden: h('select', {}, h('option', { value: 'nuevo' }, 'Más recientes'), h('option', { value: 'fecha' }, 'Fecha de remate'), h('option', { value: 'precio' }, 'Menor precio')),
  };
  for (const k of ['tipo', 'departamento', 'orden']) if (params.get(k)) f[k].value = params.get(k);
  const resultados = h('div');
  const buscar = async (e) => {
    e?.preventDefault();
    const p = new URLSearchParams();
    for (const [k, el] of Object.entries(f)) if (el.value) p.set(k, el.value);
    history.replaceState(null, '', `#/?${p}`);
    resultados.replaceChildren(h('p', { class: 'vacio' }, 'Buscando…'));
    try {
      const d = await api(`/api/remates?${p}`);
      resultados.replaceChildren(
        h('div', { class: 'resumen' }, h('span', {}, `${d.total} remate(s) vigentes`),
          h('a', { href: '#/alertas', class: 'boton sec' }, 'Crear alerta con esta búsqueda')),
        d.resultados.length ? h('div', { class: 'lista' }, d.resultados.map(tarjeta))
          : h('p', { class: 'vacio' }, 'No hay remates con esos filtros todavía. Crea una alerta y te avisamos cuando aparezca uno.'),
      );
      sessionStorageSeguro('busqueda', Object.fromEntries(p));
    } catch (err) { resultados.replaceChildren(mensaje(err.message, true)); }
  };
  render(
    h('h1', {}, 'Remates y subastas en todo el Perú'),
    h('p', { class: 'sub' }, 'Poder Judicial, SUNAT, entidades del Estado y bancos, en un solo lugar.'),
    h('form', { class: 'filtros', onsubmit: buscar, onchange: buscar },
      h('label', {}, 'Buscar', f.q), h('label', {}, 'Tipo de bien', f.tipo), h('label', {}, 'Departamento', f.departamento),
      h('label', {}, 'Precio máximo (S/)', f.precio_max), h('label', {}, 'Ordenar', f.orden),
      h('label', {}, ' ', h('button', { type: 'submit' }, 'Buscar'))),
    resultados,
  );
  buscar();
}
function sessionStorageSeguro(k, v) { try { if (v === undefined) return JSON.parse(sessionStorage.getItem(k) || 'null'); sessionStorage.setItem(k, JSON.stringify(v)); } catch { return null; } }

function tarjeta(r) {
  return h('a', { class: 'tarjeta', href: `#/remate/${r.id}` },
    h('div', { class: 'chips' },
      h('span', { class: 'chip verde' }, TIPOS[r.tipo_bien] || r.tipo_bien),
      h('span', { class: 'chip' }, FUENTES[r.fuente_id] || r.fuente_id),
      r.convocatoria > 1 ? h('span', { class: 'chip ambar' }, `${r.convocatoria}ª convocatoria`) : null,
      r.confianza < 0.8 ? h('span', { class: 'chip' }, 'Leído de aviso') : null),
    h('div', { class: 'titulo' }, r.titulo),
    h('div', { class: 'lugar' }, lugar(r)),
    h('div', { class: 'precio' }, soles(r.precio_base, r.moneda)),
    h('div', { class: 'meta' }, r.fecha_remate ? `Remate: ${fecha(r.fecha_remate)} ${hora(r.fecha_remate)}`
      : r.fecha_limite_inscripcion ? `Inscripción hasta: ${fecha(r.fecha_limite_inscripcion)}` : 'Fecha por confirmar'));
}

async function vistaRemate(id) {
  render(h('p', { class: 'vacio' }, 'Cargando…'));
  let d;
  try { d = await api(`/api/remates/${id}`); } catch (e) { render(mensaje(e.message, true)); return; }
  const r = d.remate;
  const fila = (k, v) => v ? [h('dt', {}, k), h('dd', {}, v)] : [];
  const oferta = h('input', { type: 'number', min: 0, step: 100, value: r.precio_base || '' });
  const salida = h('div');
  const calcular = async () => {
    if (!oferta.value) return;
    try {
      const c = await api('/api/calculadora', { method: 'POST', body: { fuente: r.fuente_id, precio_base: r.precio_base || oferta.value, precio_tasacion: r.precio_tasacion, oferta: oferta.value, categoria: r.categoria } });
      salida.replaceChildren(h('dl', { class: 'datos' },
        fila('Necesitas antes', soles(c.deposito_previo, r.moneda)), fila('Por qué', c.concepto_deposito),
        c.comision_martillero ? fila('Comisión martillero', `${soles(c.comision_martillero, r.moneda)} + IGV ${soles(c.igv_comision, r.moneda)}`) : [],
        fila('Total si ganas', soles(c.total_estimado_al_ganar, r.moneda))),
        h('ul', {}, c.notas.map((n) => h('li', { class: 'sub' }, n))));
    } catch (e) { salida.replaceChildren(mensaje(e.message, true)); }
  };
  oferta.addEventListener('input', calcular);

  const riesgo = d.riesgo.bloqueado
    ? h('div', { class: 'bloqueado' }, d.riesgo.mensaje, ' ', h('a', { href: '#/planes' }, 'Ver plan Pro'))
    : h('div', {}, d.riesgo.senales.map((s) => h('div', { class: `senal ${s.nivel}` }, s.texto)));

  render(
    h('a', { href: '#/' }, '← Volver'),
    h('h1', {}, r.titulo),
    h('p', { class: 'sub' }, lugar(r)),
    h('div', { class: 'ficha' },
      h('div', { class: 'caja' },
        h('div', { class: 'precio' }, soles(r.precio_base, r.moneda)),
        r.precio_tasacion ? h('p', { class: 'sub' }, `Tasación: ${soles(r.precio_tasacion, r.moneda)}`) : null,
        h('dl', { class: 'datos' },
          fila('Tipo', TIPOS[r.tipo_bien]), fila('Fecha del remate', r.fecha_remate && `${fecha(r.fecha_remate)} ${hora(r.fecha_remate)}`),
          fila('Inscripción hasta', r.fecha_limite_inscripcion && fecha(r.fecha_limite_inscripcion)),
          fila('Convocatoria', r.convocatoria && `${r.convocatoria}ª`), fila('Modalidad', r.modalidad),
          fila('Área', r.area_m2 && `${r.area_m2} m²`), fila('Dirección', r.direccion), fila('Rematante', r.entidad),
          fila('Expediente', r.expediente), fila('Cargas', r.gravamenes), fila('Fuente', FUENTES[r.fuente_id])),
        h('p', {}, r.url_fuente ? h('a', { href: r.url_fuente, target: '_blank', rel: 'noopener' }, 'Ver en la fuente oficial ↗') : null,
          r.url_documento ? [' · ', h('a', { href: r.url_documento, target: '_blank', rel: 'noopener' }, 'Documento ↗')] : null),
        r.confianza < 0.8 ? mensaje('Parte de esta ficha se leyó automáticamente de un aviso publicado. Confirma los datos en la fuente oficial.', true) : null,
        d.historial.length > 1 ? [h('h2', {}, 'Historial de precio'),
          h('table', { class: 'tabla' }, h('tr', {}, h('th', {}, 'Fecha'), h('th', {}, 'Convocatoria'), h('th', {}, 'Precio base')),
            d.historial.map((x) => h('tr', {}, h('td', {}, fecha(x.fecha)), h('td', {}, x.convocatoria ? `${x.convocatoria}ª` : '—'), h('td', {}, soles(x.precio_base, r.moneda)))))] : null),
      h('div', {},
        h('div', { class: 'caja' }, h('h2', {}, '¿Cuánto necesito?'),
          h('label', {}, 'Tu oferta', oferta), salida,
          h('p', { class: 'sub' }, 'Cálculo referencial. Las condiciones exactas están en las bases del remate.')),
        h('div', { class: 'caja', style: 'margin-top:12px' }, h('h2', {}, 'Antes de ofertar'), riesgo))),
  );
  calcular();
}

async function vistaAlertas() {
  if (!token()) return vistaEntrar();
  let yo;
  try { yo = await api('/api/yo'); } catch (e) { await supabase.auth.signOut(); return vistaEntrar(e.message); }
  const previa = sessionStorageSeguro('busqueda') || {};
  const f = {
    nombre: h('input', { required: true, value: previa.q ? `Remates: ${previa.q}` : 'Mi alerta', maxlength: 60 }),
    tipos: h('select', { multiple: true, size: 5 }, Object.entries(TIPOS).map(([v, t]) => h('option', { value: v, selected: previa.tipo === v }, t))),
    departamentos: h('select', { multiple: true, size: 5 }, DEPARTAMENTOS.map((d) => h('option', { value: d, selected: previa.departamento === d }, d))),
    distritos: h('input', { placeholder: 'Ej.: Castilla, Veintiséis de Octubre' }),
    precio_min: h('input', { type: 'number', min: 0, step: 1000 }),
    precio_max: h('input', { type: 'number', min: 0, step: 1000, value: previa.precio_max || '' }),
    palabras: h('input', { placeholder: 'Ej.: esquina, avenida, 4x4', value: previa.q || '' }),
    solo_rebajas: h('input', { type: 'checkbox', style: 'width:auto' }),
  };
  const estado = h('div');
  const crear = async (e) => {
    e.preventDefault();
    const sel = (el) => [...el.selectedOptions].map((o) => o.value);
    try {
      await api('/api/filtros', { method: 'POST', body: {
        nombre: f.nombre.value, tipos: sel(f.tipos), departamentos: sel(f.departamentos), distritos: f.distritos.value,
        precio_min: f.precio_min.value, precio_max: f.precio_max.value, palabras: f.palabras.value, solo_rebajas: f.solo_rebajas.checked } });
      vistaAlertas();
    } catch (err) { estado.replaceChildren(mensaje(err.message, true)); }
  };
  const borrar = async (id) => { await api(`/api/filtros/${id}`, { method: 'DELETE' }); vistaAlertas(); };
  const lista = (s) => { try { return JSON.parse(s || '[]'); } catch { return []; } };

  render(
    h('h1', {}, 'Mis alertas'),
    h('p', { class: 'sub' }, `${yo.email} · Plan ${yo.plan === 'pro' ? 'Pro' : 'gratis'} · ${yo.filtros.length} de ${yo.limite_filtros} alerta(s)`,
      ' · ', h('a', { href: '#/', onclick: () => supabase.auth.signOut() }, 'Salir')),
    yo.plan !== 'pro' ? mensaje('Con el plan gratis recibes un resumen cada lunes. Con Pro te avisamos el mismo día que se publica el remate.') : null,
    yo.filtros.length ? h('div', { class: 'lista', style: 'margin:14px 0' }, yo.filtros.map((x) => h('div', { class: 'tarjeta' },
      h('div', { class: 'titulo' }, x.nombre),
      h('div', { class: 'meta' }, [
        lista(x.tipos).map((t) => TIPOS[t]).join(', ') || 'Todo tipo',
        lista(x.departamentos).join(', ') || 'Todo el Perú',
        x.precio_max ? `hasta ${soles(x.precio_max)}` : null, x.solo_rebajas ? 'solo rebajas' : null].filter(Boolean).join(' · ')),
      h('button', { class: 'peligro', onclick: () => borrar(x.id) }, 'Borrar')))) : null,
    h('h2', {}, 'Nueva alerta'),
    yo.filtros.length >= yo.limite_filtros
      ? h('div', { class: 'bloqueado' }, 'Llegaste al límite de tu plan. ', h('a', { href: '#/planes' }, 'Pasa a Pro para tener hasta 15 alertas.'))
      : h('form', { class: 'form', onsubmit: crear },
        h('label', {}, 'Nombre', f.nombre),
        h('div', { class: 'fila' }, h('label', {}, 'Tipos (Ctrl o mantener para elegir varios)', f.tipos), h('label', {}, 'Departamentos', f.departamentos)),
        h('label', {}, 'Distritos (opcional, separados por coma)', f.distritos),
        h('div', { class: 'fila' }, h('label', {}, 'Precio mínimo (S/)', f.precio_min), h('label', {}, 'Precio máximo (S/)', f.precio_max)),
        h('label', {}, 'Palabras clave (opcional)', f.palabras),
        h('label', { style: 'display:flex;gap:8px;align-items:center' }, f.solo_rebajas, 'Avisarme solo cuando baje de precio (2ª o 3ª convocatoria)'),
        estado, h('button', { type: 'submit' }, 'Guardar alerta')),
  );
}

function vistaEntrar(error) {
  const email = h('input', { type: 'email', required: true, placeholder: 'tucorreo@ejemplo.com', autocomplete: 'email' });
  const nombre = h('input', { placeholder: 'Opcional', autocomplete: 'name' });
  const estado = h('div', {}, error ? mensaje(error, true) : null);
  render(
    h('h1', {}, 'Crea tus alertas'),
    h('p', { class: 'sub' }, 'Te enviamos un enlace a tu correo para entrar. Sin contraseñas.'),
    h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      const boton = e.target.querySelector('button'); boton.disabled = true;
      const { error: err } = await supabase.auth.signInWithOtp({
        email: email.value.trim(),
        options: { emailRedirectTo: `${config.appUrl}/?entrar=1`, data: { nombre: nombre.value.trim() || null } },
      });
      boton.disabled = false;
      estado.replaceChildren(err ? mensaje(err.message, true) : mensaje('Listo. Revisa tu correo y abre el enlace para entrar.'));
    } }, h('label', {}, 'Correo', email), h('label', {}, 'Nombre', nombre), estado, h('button', { type: 'submit' }, 'Enviarme el enlace')),
  );
}

function vistaAportar() {
  if (!token()) return vistaEntrar('Inicia sesión para enviar un aporte.');
  const origen = h('select', {}, ['Facebook', 'Diario local', 'Panel de municipalidad', 'Página web', 'Otro'].map((o) => h('option', {}, o)));
  const url = h('input', { type: 'url', placeholder: 'https://…' });
  const texto = h('textarea', { placeholder: 'Pega aquí el texto del aviso: qué se remata, dónde, cuándo y a qué precio.' });
  const archivo = h('input', { type: 'file', accept: 'image/*,application/pdf' });
  const estado = h('div');
  render(
    h('h1', {}, 'Aporta un remate'),
    h('p', { class: 'sub' }, '¿Viste un remate en Facebook, en un diario local o en el panel de una municipalidad? Envíalo: lo revisamos y lo publicamos para todos.'),
    h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      if (!url.value && !texto.value && !archivo.files.length) { estado.replaceChildren(mensaje('Agrega un enlace, el texto o una foto del aviso.', true)); return; }
      const fd = new FormData();
      fd.set('origen', origen.value); fd.set('url', url.value); fd.set('texto', texto.value);
      if (archivo.files[0]) fd.set('archivo', archivo.files[0]);
      try { const r = await api('/api/aportes', { method: 'POST', body: fd }); estado.replaceChildren(mensaje(r.mensaje)); e.target.reset(); }
      catch (err) { estado.replaceChildren(mensaje(err.message, true)); }
    } }, h('label', {}, 'Dónde lo viste', origen), h('label', {}, 'Enlace (opcional)', url), h('label', {}, 'Texto del aviso', texto),
      h('label', {}, 'Foto o PDF del aviso (opcional, máx. 8 MB)', archivo), estado, h('button', { type: 'submit' }, 'Enviar aporte')),
  );
}

function estadoFuente(f) {
  const e = f.ultimo_estado || '';
  const [texto, color] = e.startsWith('pausada') ? ['Por carga manual', 'ambar'] : e.startsWith('error') ? ['Con problemas', 'rojo']
    : f.ultima_corrida ? ['Al día', 'verde'] : ['Por iniciar', ''];
  return h('span', { class: `chip ${color}`, title: e }, texto);
}

async function vistaFuentes() {
  render(h('p', { class: 'vacio' }, 'Cargando…'));
  const fuentes = await api('/api/fuentes').catch(() => []);
  const grupo = (nivel, titulo, texto) => h('div', { class: 'caja' },
    h('h2', {}, titulo), h('p', { class: 'sub' }, texto),
    fuentes.filter((f) => f.nivel === nivel).map((f) => h('div', { style: 'margin:8px 0' },
      h('div', { class: 'titulo' }, f.nombre, ' ', estadoFuente(f)),
      h('div', { class: 'meta' }, `${f.vigentes} vigentes`, f.ultima_corrida ? ` · revisado ${fecha(f.ultima_corrida + 'Z')}` : ''))));
  render(
    h('h1', {}, 'Qué cubrimos'),
    h('p', { class: 'sub' }, 'Revisamos estas fuentes todos los días a las 6 a. m. y 6 p. m.'),
    h('div', { class: 'niveles' },
      grupo('facil', 'Fuentes oficiales con portal', 'Poder Judicial, SUNAT, Aduanas, PRONABI, SBN, Indecopi y SAT Lima.'),
      grupo('medio', 'Catálogos y avisos', 'Bancos con inmuebles adjudicados y los avisos de remate del diario oficial El Peruano.'),
      grupo('dificil', 'Aportes y páginas locales', 'Municipalidades y SAT de provincia, diarios locales y Facebook: llegan por aportes y se revisan antes de publicarse.')),
  );
}

function vistaPlanes() {
  render(
    h('h1', {}, 'Planes'),
    h('div', { class: 'planes' },
      h('div', { class: 'caja' }, h('h2', {}, 'Gratis'), h('div', { class: 'precio' }, 'S/ 0'),
        h('ul', {}, h('li', {}, 'Buscador de remates de todo el Perú'), h('li', {}, '1 alerta'), h('li', {}, 'Resumen semanal por correo los lunes'),
          h('li', {}, 'Calculadora de depósito'))),
      h('div', { class: 'caja plan-pro' }, h('h2', {}, 'Pro'), h('div', { class: 'precio' }, PRECIO_PRO),
        h('ul', {}, h('li', {}, 'Aviso el mismo día que se publica'), h('li', {}, 'Hasta 15 alertas'), h('li', {}, 'Aviso cuando un remate baja de precio'),
          h('li', {}, 'Ficha de riesgo antes de ofertar'), h('li', {}, 'Historial de precios por convocatoria')),
        h('p', { class: 'sub' }, 'Pago con tarjeta y Yape: próximamente. Mientras tanto, escríbenos para activarlo.'))),
  );
}

// ---------- rutas ----------
async function enrutar() {
  const [ruta, param] = location.hash.replace(/^#\/?/, '').split('?')[0].split('/');
  document.querySelectorAll('.barra nav a').forEach((a) => a.classList.toggle('activo', a.getAttribute('href') === `#/${ruta || ''}`));
  window.scrollTo(0, 0);
  try {
    if (ruta === 'remate' && param) return await vistaRemate(param);
    if (ruta === 'alertas') return await vistaAlertas();
    if (ruta === 'aportar') return vistaAportar();
    if (ruta === 'fuentes') return await vistaFuentes();
    if (ruta === 'planes') return vistaPlanes();
    return await vistaBuscar();
  } catch (e) { render(mensaje(`Algo falló: ${e.message}`, true)); }
}
window.addEventListener('hashchange', enrutar);
enrutar();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
