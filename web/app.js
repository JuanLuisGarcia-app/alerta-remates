// Alerta Remates – app web (funciona como app instalable en Android y iPhone)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const vista = document.getElementById('vista');
const config = await fetch('/api/config').then((r) => r.json());
// Supabase maneja la cuenta y la sesión (enlace mágico al correo)
const supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, { auth: { persistSession: true, detectSessionInUrl: true, flowType: 'pkce' } });
let sesion = (await supabase.auth.getSession()).data.session;
// al volver del enlace del correo (?code=…&entrar=1) limpiamos la dirección y vamos a las alertas
if (new URLSearchParams(location.search).has('entrar')) {
  let destino = '/#/alertas';
  try { destino = localStorage.getItem('ar_volver') || destino; localStorage.removeItem('ar_volver'); } catch { /* sin almacenamiento */ }
  history.replaceState(null, '', destino);
}
supabase.auth.onAuthStateChange((_e, s) => { sesion = s; });
const PRECIO_PRO = 'S/ 29.90 al mes';

const TIPOS = { casa: 'Casa', departamento: 'Departamento', terreno: 'Terreno', local: 'Local', oficina: 'Oficina',
  estacionamiento: 'Estacionamiento', deposito: 'Depósito', vehiculo: 'Vehículo', maquinaria: 'Maquinaria', mercaderia: 'Mercadería', otro: 'Otro' };
const DEPARTAMENTOS = ['AMAZONAS','ANCASH','APURIMAC','AREQUIPA','AYACUCHO','CAJAMARCA','CALLAO','CUSCO','HUANCAVELICA','HUANUCO','ICA','JUNIN',
  'LA LIBERTAD','LAMBAYEQUE','LIMA','LORETO','MADRE DE DIOS','MOQUEGUA','PASCO','PIURA','PUNO','SAN MARTIN','TACNA','TUMBES','UCAYALI'];
const FUENTES = { remaju: 'Poder Judicial', sunat_tributos: 'SUNAT', sunat_aduanas: 'Aduanas', pronabi: 'PRONABI', sbn: 'SBN', indecopi: 'Indecopi',
  sat_lima: 'SAT Lima', bbva: 'BBVA', bancos_otros: 'Banco / caja', el_peruano: 'El Peruano', aportes: 'Aporte verificado',
  estado_otros: 'Entidad del Estado', bbva_adjudicados: 'BBVA adjudicado',
  ordesa_adjudicados: 'Adjudicado de banco', vmc_subastas: 'VMC Subastas' };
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
const nombrePropio = (v) => v.toLowerCase().replace(/(^|[\s-])([a-záéíóúñ])/g, (_, a, b) => a + b.toUpperCase());
const lugar = (r) => [r.distrito, r.provincia, r.departamento].filter(Boolean).map(nombrePropio).filter((v, i, a) => a.indexOf(v) === i).join(', ') || 'Ubicación por confirmar';
const token = () => sesion?.access_token ?? null;
/** Los avisos judiciales vienen en MAYÚSCULAS: se pasan a oración y se quita el relleno inicial. */
const tituloBonito = (t = '') => {
  let x = t.trim();
  if (x.replace(/[^A-ZÁÉÍÓÚÑ]/g, '').length > x.replace(/[^a-záéíóúñ]/g, '').length * 2) x = x.toLowerCase();
  x = x.replace(/^(n?mueble|inmueble)\s+(ubicado|constituido por|denominado)\s+(en\s+)?(el\s+|la\s+)?/i, '').replace(/^(el|la)\s+/i, '');
  return x.charAt(0).toUpperCase() + x.slice(1);
};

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


// ---------- ilustraciones (cuando el remate no trae foto) ----------
const FONDOS = ['#d7e6e1', '#ece4cc', '#dfe4ee', '#f0ddd8', '#e1ead2'];
const semilla = (s = '') => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const T = '#0f3b34', L = '#d9a21b', R = '#c8372d', B = '#fff';
const DIBUJOS = {
  casa: `<path d="M48 70 80 44l32 26v30H48z" fill="${B}" stroke="${T}" stroke-width="3" stroke-linejoin="round"/><path d="M40 72 80 38l40 34" fill="none" stroke="${R}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><rect x="72" y="78" width="16" height="22" fill="${L}" stroke="${T}" stroke-width="3"/><rect x="56" y="70" width="11" height="10" fill="${T}"/><rect x="93" y="70" width="11" height="10" fill="${T}"/>`,
  departamento: `<rect x="56" y="22" width="48" height="78" fill="${B}" stroke="${T}" stroke-width="3"/>${[0,1,2,3,4].map((f) => [0,1,2].map((c) => `<rect x="${63 + c * 13}" y="${30 + f * 13}" width="8" height="8" fill="${(f + c) % 3 ? T : L}"/>`).join('')).join('')}<rect x="73" y="88" width="14" height="12" fill="${R}"/>`,
  terreno: `<path d="M24 92h112" stroke="${T}" stroke-width="3"/><path d="M38 92 52 60h56l14 32z" fill="${L}" opacity=".55" stroke="${T}" stroke-width="3" stroke-linejoin="round"/>${[52,108,38,122].map((x, i) => `<path d="M${x} ${i < 2 ? 60 : 92}v-16" stroke="${T}" stroke-width="3"/>`).join('')}<path d="M80 74V40" stroke="${T}" stroke-width="3"/><path d="M80 40h22l-6 7 6 7H80z" fill="${R}"/>`,
  local: `<rect x="40" y="48" width="80" height="52" fill="${B}" stroke="${T}" stroke-width="3"/>${[0,1,2,3,4].map((i) => `<path d="M${40 + i * 16} 48h16v10a8 8 0 0 1-16 0z" fill="${i % 2 ? B : R}" stroke="${T}" stroke-width="2"/>`).join('')}<rect x="50" y="70" width="28" height="30" fill="${L}" stroke="${T}" stroke-width="3"/><rect x="86" y="70" width="24" height="16" fill="${T}"/>`,
  oficina: `<rect x="44" y="30" width="72" height="70" fill="${B}" stroke="${T}" stroke-width="3"/>${[0,1,2,3].map((f) => `<rect x="52" y="${38 + f * 14}" width="56" height="8" fill="${f === 1 ? L : T}"/>`).join('')}<rect x="72" y="92" width="16" height="8" fill="${R}"/>`,
  estacionamiento: `<rect x="50" y="26" width="34" height="34" rx="6" fill="${T}"/><text x="67" y="52" font-family="sans-serif" font-weight="800" font-size="24" fill="${B}" text-anchor="middle">P</text><path d="M67 60v20" stroke="${T}" stroke-width="3"/>${CARRO(70, 74)}`,
  vehiculo: CARRO(36, 58, 1.5),
  maquinaria: `<rect x="40" y="74" width="62" height="18" rx="9" fill="${T}"/><rect x="52" y="52" width="32" height="24" fill="${L}" stroke="${T}" stroke-width="3"/><path d="M84 58l26-20 14 26" fill="none" stroke="${L}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M118 62l10 12h-16z" fill="${T}"/>`,
};
function CARRO(x, y, k = 1) {
  return `<g transform="translate(${x} ${y}) scale(${k})"><path d="M2 22V14l10-2 8-10h22l10 10 8 2v8z" fill="${R}" stroke="${T}" stroke-width="2.5" stroke-linejoin="round"/><path d="M22 4h9v8H15zM34 4h7l7 8H34z" fill="${B}"/><circle cx="16" cy="23" r="6" fill="${T}"/><circle cx="48" cy="23" r="6" fill="${T}"/></g>`;
}
DIBUJOS.deposito = `<rect x="46" y="60" width="30" height="30" fill="${L}" stroke="${T}" stroke-width="3"/><rect x="80" y="60" width="30" height="30" fill="${B}" stroke="${T}" stroke-width="3"/><rect x="62" y="30" width="30" height="30" fill="${R}" stroke="${T}" stroke-width="3"/><path d="M30 90h100" stroke="${T}" stroke-width="3"/>`;
DIBUJOS.mercaderia = DIBUJOS.deposito; DIBUJOS.otro = DIBUJOS.deposito;

function ilustracion(tipo, clave = '', mini = false, ajuste = 'slice') {
  const fondo = mini ? 'transparent' : FONDOS[semilla(clave) % FONDOS.length];
  const suelo = mini ? '' : `${ajuste === 'slice' ? `<rect x="0" y="100" width="160" height="20" fill="${T}" opacity=".12"/>` : ''}<circle cx="${126 - (semilla(clave) % 40)}" cy="24" r="9" fill="${L}" opacity=".8"/>`;
  const caja = h('span', { 'aria-hidden': 'true' });
  caja.innerHTML = `<svg viewBox="0 0 160 120" preserveAspectRatio="xMidYMid ${ajuste}" role="presentation" style="background:${fondo}"><rect width="160" height="120" fill="${fondo}"/>${suelo}${DIBUJOS[tipo] || DIBUJOS.otro}</svg>`;
  return caja.firstChild;
}

const TIPO_FOTO = { casa: 'casa', departamento: 'departamento', terreno: 'terreno', local: 'local', oficina: 'oficina', estacionamiento: 'estacionamiento',
  deposito: 'deposito', vehiculo: 'vehiculo', maquinaria: 'maquinaria', mercaderia: 'mercaderia', otro: 'deposito' };

/**
 * La mejor imagen disponible para un remate, en este orden: foto propia del aviso,
 * vista satelital de la zona (si se ubicó por dirección o distrito), foto referencial
 * del tipo de bien y, si nada carga, el dibujo.
 */
function foto(r, clase = 'foto') {
  const caja = h('div', { class: clase });
  const ajuste = clase === 'foto' ? 'slice' : 'meet';
  const dibujo = () => ilustracion(r.tipo_bien, r.id, false, ajuste);
  const referencial = () => {
    const img = h('img', { src: `/img/${TIPO_FOTO[r.tipo_bien] || 'deposito'}.jpg`, alt: '', loading: 'lazy', decoding: 'async' });
    img.addEventListener('error', () => { img.replaceWith(dibujo()); caja.querySelector('.zona')?.remove(); });
    return [img, h('span', { class: 'zona', title: 'Imagen ilustrativa del tipo de bien, no del inmueble del remate' }, 'Foto referencial')];
  };
  const precisa = r.lat != null && r.lon != null && config.mapboxToken && ['direccion', 'distrito'].includes(r.geo_precision);
  if (r.imagen_url) {
    const img = h('img', { src: r.imagen_url, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
    img.addEventListener('error', () => img.replaceWith(...referencial()));
    caja.append(img);
  } else if (precisa) {
    const zoom = r.geo_precision === 'direccion' ? 17 : 14;
    const [w, hh] = clase === 'foto' ? [400, 300] : [1000, 380];
    const pin = r.geo_precision === 'direccion' ? `pin-l+c8372d(${r.lon},${r.lat})/` : '';
    const img = h('img', { src: `https://api.mapbox.com/styles/v1/mapbox/satellite-streets-v12/static/${pin}${r.lon},${r.lat},${zoom},0/${w}x${hh}@2x?access_token=${config.mapboxToken}&logo=false`,
      alt: `Vista satelital de ${lugar(r)}`, loading: 'lazy', decoding: 'async' });
    img.addEventListener('error', () => { caja.querySelectorAll('.zona, .creditos').forEach((x) => x.remove()); img.replaceWith(...referencial()); });
    caja.append(img, h('span', { class: 'zona', title: r.geo_precision === 'direccion' ? 'Ubicación aproximada según la dirección del aviso' : 'Vista general del distrito, no del inmueble' },
      r.geo_precision === 'direccion' ? 'Vista de la zona' : `Vista de ${nombrePropio(r.distrito || 'la zona')}`),
      h('span', { class: 'creditos' }, '© Mapbox © OpenStreetMap'));
  } else caja.append(...referencial());
  const s = sello(r);
  if (s) caja.append(s);
  return caja;
}

/** Las tarjetas aparecen suavemente al entrar en pantalla (no se repite al volver a pasar). */
const observador = 'IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches
  ? new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('visible'); observador.unobserve(e.target); } }), { rootMargin: '0px 0px -40px 0px' })
  : null;
const revelar = (el, i = 0) => { if (observador) { el.classList.add('aparece'); el.style.setProperty('--i', String(i % 6)); observador.observe(el); } return el; };

/** Sello de tinta con los días que faltan para el remate o el cierre de inscripción. */
function sello(r) {
  const iso = r.fecha_remate || r.fecha_limite_inscripcion;
  if (!iso) return null;
  const hoy = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' }));
  const dia = new Date(new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Lima' }));
  const n = Math.round((dia - hoy) / 864e5);
  if (n < 0) return null;
  const texto = n === 0 ? '¡Hoy!' : n === 1 ? 'Mañana' : `Faltan ${n} días`;
  return h('span', { class: `sello${n > 7 ? ' lejos' : ''}`, title: r.fecha_remate ? 'Días para el remate' : 'Días para inscribirse' }, texto);
}

// ---------- vistas ----------
async function vistaBuscar() {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const f = {
    q: h('input', { type: 'search', placeholder: 'Distrito, calle o palabra (ej.: Castilla, esquina)', value: params.get('q') || '' }),
    tipo: h('input', { type: 'hidden', value: params.get('tipo') || '' }),
    departamento: h('select', {}, depOpciones('Todo el Perú')),
    precio_max: h('input', { type: 'number', min: 0, step: 1000, placeholder: 'Sin límite', value: params.get('precio_max') || '' }),
    orden: h('select', {}, h('option', { value: 'nuevo' }, 'Más recientes'), h('option', { value: 'fecha' }, 'Remate más próximo'), h('option', { value: 'precio' }, 'Menor precio')),
  };
  for (const k of ['departamento', 'orden']) if (params.get(k)) f[k].value = params.get(k);
  const resultados = h('div');
  const tipos = h('div', { class: 'tipos', role: 'group', 'aria-label': 'Tipo de bien' });
  const cuenta = h('span', { class: 'cuenta' }, '…');
  const regiones = h('span', { class: 'cuenta' }, '…');
  const pila = h('div', { class: 'pila' });
  const cinta = h('a', { class: 'cinta oculto', href: '#/' });
  const vitrina = h('div', { class: 'vitrina' }, pila, escenaMartillo());

  const pintarTipos = (porTipo = {}) => {
    const total = Object.values(porTipo).reduce((a, b) => a + b, 0);
    const lista = [['', 'Todo', total || null], ...Object.entries(TIPOS).filter(([k]) => porTipo[k]).sort((a, b) => porTipo[b[0]] - porTipo[a[0]]).map(([k, t]) => [k, t, porTipo[k]])];
    tipos.replaceChildren(...lista.map(([k, t, n]) => {
      const img = h('img', { src: `/img/${k ? (TIPO_FOTO[k] || 'deposito') : 'portada'}.jpg`, alt: '', loading: 'lazy' });
      img.addEventListener('error', () => img.replaceWith(ilustracion(k || 'otro', k)));
      return h('button', { type: 'button', class: 'tipo', 'aria-pressed': String(f.tipo.value === k),
        onclick: (ev) => { f.tipo.value = k; tipos.querySelectorAll('.tipo').forEach((b) => b.setAttribute('aria-pressed', String(b === ev.currentTarget))); buscar(); resultados.scrollIntoView({ behavior: 'smooth', block: 'start' }); } },
        img, h('span', { class: 'tipo-txt' }, h('strong', {}, t), n ? h('small', {}, `${n.toLocaleString('es-PE')} vigentes`) : null));
    }));
  };

  const esqueletos = () => h('div', { class: 'lista' }, Array.from({ length: 6 }, () => h('div', { class: 'tarjeta esqueleto' },
    h('div', { class: 'foto' }), h('div', { class: 'cuerpo' }, h('div', { class: 'linea', style: 'width:80%' }), h('div', { class: 'linea', style: 'width:50%' }), h('div', { class: 'linea', style: 'width:35%;height:22px' })))));

  const buscar = async (e) => {
    e?.preventDefault();
    const p = new URLSearchParams();
    for (const [k, el] of Object.entries(f)) if (el.value) p.set(k, el.value);
    history.replaceState(null, '', `#/?${p}`);
    resultados.replaceChildren(esqueletos());
    try {
      const d = await api(`/api/remates?${p}`);
      resultados.replaceChildren(
        h('div', { class: 'resumen' }, h('span', {}, h('strong', {}, d.total.toLocaleString('es-PE')), d.total === 1 ? ' remate vigente' : ' remates vigentes'),
          h('a', { href: '#/alertas', class: 'boton sec' }, 'Avisarme de remates como estos')),
        d.resultados.length ? h('div', { class: 'lista' }, d.resultados.map((r, i) => revelar(tarjeta(r), i)))
          : h('div', { class: 'vacio' }, h('p', {}, 'Ningún remate vigente coincide con tu búsqueda.'),
            h('a', { href: '#/alertas', class: 'boton' }, 'Crear una alerta y recibir el próximo')),
      );
      sessionStorageSeguro('busqueda', Object.fromEntries(p));
    } catch (err) { resultados.replaceChildren(mensaje(err.message, true)); }
  };

  render(
    h('section', { class: 'portada' }, h('div', { class: 'portada-in' },
      h('div', {},
        h('h1', {}, 'Los remates del Perú, antes que nadie'),
        h('p', {}, 'Hoy hay ', cuenta, ' remates vigentes en ', regiones, ' departamentos: Poder Judicial, SUNAT, El Peruano, entidades del Estado y bancos.'),
        cinta),
      vitrina)),
    h('form', { class: 'filtros', onsubmit: buscar, onchange: buscar },
      h('label', { class: 'q' }, 'Dónde o qué buscas', f.q), h('label', {}, 'Departamento', f.departamento),
      h('label', {}, 'Precio máximo (S/)', f.precio_max), h('label', {}, 'Ordenar por', f.orden),
      f.tipo, h('button', { type: 'submit' }, 'Buscar')),
    tipos,
    resultados,
  );
  pintarTipos();
  buscar();
  api('/api/portada').then((d) => {
    contar(cuenta, d.total); contar(regiones, Object.keys(d.por_departamento).length);
    pintarTipos(d.por_tipo);
    // tres remates reales (foto del aviso o vista satelital) en la portada
    girarCinta(cinta, d.destacados || []);
    const reales = (d.destacados || []).slice(0, 3);
    if (reales.length) {
      vitrina.classList.add('con-fotos');
      pila.replaceChildren(...reales.map((r) => h('a', { class: 'carta', href: `#/remate/${r.id}`, title: tituloBonito(r.titulo) },
        foto(r), h('span', { class: 'carta-pie' }, h('b', {}, soles(r.precio_base, r.moneda)), ' ', lugar(r).split(',')[0]))));
    }
  }).catch(() => { cuenta.textContent = 'cientos de'; regiones.textContent = 'varios'; });
}

/** Cinta con los remates recién publicados: cambia cada 4 segundos (quieta si se piden menos animaciones). */
function girarCinta(el, lista) {
  if (!lista.length) return;
  let i = 0;
  const mostrar = () => {
    const r = lista[i % lista.length]; i++;
    el.href = `#/remate/${r.id}`;
    el.replaceChildren(h('span', { class: 'punto', 'aria-hidden': 'true' }), h('span', { class: 'cinta-txt' }, 'Recién publicado: ', h('b', {}, tituloBonito(r.titulo).slice(0, 60)), ` · ${lugar(r).split(',')[0]} · ${soles(r.precio_base, r.moneda)}`));
    el.classList.remove('oculto'); el.classList.remove('cambia'); void el.offsetWidth; el.classList.add('cambia');
  };
  mostrar();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || lista.length < 2) return;
  const t = setInterval(() => { if (!document.body.contains(el)) return clearInterval(t); mostrar(); }, 4000);
}

/** El número sube de 0 al total, una sola vez, al abrir la portada. */
function contar(el, total) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = total.toLocaleString('es-PE'); return; }
  const t0 = performance.now(), dur = 900;
  const paso = (t) => { const k = Math.min(1, (t - t0) / dur); el.textContent = Math.round(total * (1 - (1 - k) ** 3)).toLocaleString('es-PE'); if (k < 1) requestAnimationFrame(paso); };
  requestAnimationFrame(paso);
}

/** El martillo del martillero cae sobre la base y deja el sello. */
function escenaMartillo() {
  const caja = h('div', { class: 'escena', 'aria-hidden': 'true' });
  caja.innerHTML = `<svg viewBox="0 0 300 300">
    <circle class="onda" cx="150" cy="240" r="70" fill="none" stroke="${L}" stroke-width="3"/>
    <rect x="88" y="236" width="124" height="26" rx="8" fill="${L}"/>
    <rect x="98" y="228" width="104" height="12" rx="6" fill="#f0c75a"/>
    <g class="martillo">
      <line x1="252" y1="72" x2="168" y2="196" stroke="#a8743a" stroke-width="13" stroke-linecap="round"/>
      <line x1="252" y1="72" x2="168" y2="196" stroke="#c99357" stroke-width="4" stroke-linecap="round"/>
      <line x1="128" y1="180" x2="200" y2="229" stroke="#a8781a" stroke-width="40" stroke-linecap="round"/>
      <line x1="128" y1="180" x2="200" y2="229" stroke="${L}" stroke-width="32" stroke-linecap="round"/>
      <line x1="134" y1="178" x2="196" y2="220" stroke="#f0c75a" stroke-width="8" stroke-linecap="round"/>
    </g>
    <g class="sello-portada"><rect x="14" y="40" width="132" height="54" rx="10" fill="none" stroke="${R}" stroke-width="5"/>
      <rect x="21" y="47" width="118" height="40" rx="6" fill="none" stroke="${R}" stroke-width="2"/>
      <text x="80" y="76" text-anchor="middle" font-family="Bricolage Grotesque, sans-serif" font-weight="800" font-size="26" fill="${R}">¡Remate!</text></g>
  </svg>`;
  return caja;
}

function sessionStorageSeguro(k, v) { try { if (v === undefined) return JSON.parse(sessionStorage.getItem(k) || 'null'); sessionStorage.setItem(k, JSON.stringify(v)); } catch { return null; } }

function tarjeta(r) {
  const fotoCaja = foto(r);
  fotoCaja.append(h('span', { class: 'fuente' }, FUENTES[r.fuente_id] || r.fuente_id));
  return h('a', { class: 'tarjeta', href: `#/remate/${r.id}` },
    fotoCaja,
    h('div', { class: 'cuerpo' },
      h('div', { class: 'precio' }, soles(r.precio_base, r.moneda)),
      h('div', { class: 'titulo' }, tituloBonito(r.titulo)),
      h('div', { class: 'lugar' }, lugar(r)),
      h('div', { class: 'etiquetas' },
        h('span', { class: 'chip verde' }, TIPOS[r.tipo_bien] || r.tipo_bien),
        r.convocatoria > 1 ? h('span', { class: 'chip rebaja' }, `${r.convocatoria}ª convocatoria: precio rebajado`) : null,
        r.modalidad === 'Venta de adjudicado' ? h('span', { class: 'chip' }, 'Venta directa') : null,
        r.confianza < 0.8 ? h('span', { class: 'chip' }, 'Leído de un aviso') : null),
      h('div', { class: 'meta' }, r.fecha_remate ? `Remate: ${fecha(r.fecha_remate)} ${hora(r.fecha_remate)}`
        : r.fecha_limite_inscripcion ? `Inscripción hasta: ${fecha(r.fecha_limite_inscripcion)}` : r.modalidad === 'Venta de adjudicado' ? 'Disponible ahora' : 'Fecha por confirmar')));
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
    h('a', { href: '#/', class: 'volver' }, '‹ Volver a la búsqueda'),
    foto(r, 'portada-ficha'),
    h('h1', {}, tituloBonito(r.titulo)),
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
    yo.plan !== 'pro' ? mensaje('Con el plan gratis recibes un resumen cada lunes. Con Pro te llega cada mañana todo lo nuevo, y al instante lo que se cierra en menos de 3 días.') : null,
    yo.filtros.length ? h('div', { class: 'lista', style: 'margin:14px 0' }, yo.filtros.map((x) => h('div', { class: 'tarjeta simple' },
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
  const volvio = location.hash.includes('pago=volvio');
  const estadoPago = h('div', {}, volvio ? mensaje('Gracias. Mercado Pago nos avisará en unos minutos y tu plan Pro se activará solo. Puedes verlo en "Mis alertas".') : null);
  const botonPro = config.pagos
    ? h('button', { type: 'button', onclick: async (e) => {
        if (!token()) { try { localStorage.setItem('ar_volver', '/#/planes'); } catch { /* sin almacenamiento */ } vistaEntrar('Primero entra con tu correo. Al abrir el enlace volverás aquí para suscribirte.'); return; }
        e.target.disabled = true; e.target.textContent = 'Abriendo Mercado Pago…';
        try { const r = await api('/api/pro/suscribir', { method: 'POST' }); location.href = r.url; }
        catch (err) { e.target.disabled = false; e.target.textContent = 'Suscribirme con Mercado Pago'; estadoPago.replaceChildren(mensaje(err.message, true)); }
      } }, 'Suscribirme con Mercado Pago')
    : h('p', { class: 'sub' }, 'Pago con Mercado Pago: muy pronto.');
  render(
    h('h1', {}, 'Planes'),
    h('div', { class: 'planes' },
      h('div', { class: 'caja' }, h('h2', {}, 'Gratis'), h('div', { class: 'precio' }, 'S/ 0'),
        h('ul', {}, h('li', {}, 'Buscador de remates de todo el Perú'), h('li', {}, '1 alerta'), h('li', {}, 'Resumen semanal por correo los lunes'),
          h('li', {}, 'Calculadora de depósito'))),
      h('div', { class: 'caja plan-pro' }, h('h2', {}, 'Pro'), h('div', { class: 'precio' }, PRECIO_PRO),
        h('ul', {}, h('li', {}, 'Correo cada mañana con todo lo nuevo'), h('li', {}, 'Aviso al instante si un remate se cierra en menos de 3 días'), h('li', {}, 'Hasta 15 alertas'), h('li', {}, 'Aviso cuando un remate baja de precio'),
          h('li', {}, 'Ficha de riesgo antes de ofertar'), h('li', {}, 'Historial de precios por convocatoria')),
        h('p', { class: 'sub' }, 'Cobro mensual con tarjeta a través de Mercado Pago. Cancelas cuando quieras desde tu cuenta de Mercado Pago.'),
        estadoPago, botonPro)),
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
