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
    q: h('input', { type: 'search', placeholder: 'Ej.: Castilla, esquina, Hilux', value: params.get('q') || '' }),
    tipo: h('select', {}, opciones(TIPOS, 'Todo tipo de bien')),
    departamento: h('select', {}, depOpciones('Todo el Perú')),
    precio_max: h('input', { type: 'number', min: 0, step: 1000, inputmode: 'numeric', placeholder: 'Sin límite', value: params.get('precio_max') || '' }),
    orden: h('select', { 'aria-label': 'Ordenar por', onchange: () => buscar() }, h('option', { value: 'nuevo' }, 'Más recientes'), h('option', { value: 'fecha' }, 'Remate más próximo'), h('option', { value: 'precio' }, 'Menor precio')),
  };
  for (const k of ['departamento', 'orden', 'tipo']) if (params.get(k)) f[k].value = params.get(k);
  const resultados = h('div');
  const zonaResultados = h('section', { class: 'inicio-bloque', id: 'resultados' },
    h('div', { class: 'bloque-cab' }, h('h2', {}, 'Remates vigentes'), h('label', { class: 'orden' }, 'Ordenar por ', f.orden)),
    resultados);
  const tipos = h('div', { class: 'areas' });
  const cuenta = h('span', { class: 'cuenta' }, '…');
  const regiones = h('span', { class: 'cuenta' }, '…');
  const semana = h('b', {}, '…');
  const rebajados = h('b', {}, '…');
  const pila = h('div', { class: 'pila' });
  const cinta = h('a', { class: 'cinta oculto', href: '#/' });
  const vitrina = h('div', { class: 'vitrina' }, pila, escenaMartillo());
  const fuentesVivas = h('div', { class: 'fuentes-vivas' });

  const pintarTipos = (porTipo = {}) => {
    const lista = Object.entries(TIPOS).filter(([k]) => k !== 'otro' && (porTipo[k] || !Object.keys(porTipo).length))
      .sort((a, b) => (porTipo[b[0]] || 0) - (porTipo[a[0]] || 0)).slice(0, 8);
    tipos.replaceChildren(...lista.map(([k, t], i) => {
      const img = h('img', { src: `/img/${TIPO_FOTO[k] || 'deposito'}.jpg`, alt: '', loading: 'lazy' });
      img.addEventListener('error', () => img.replaceWith(ilustracion(k, k)));
      return revelar(h('button', { type: 'button', class: 'area', 'data-k': k, 'aria-pressed': String(f.tipo.value === k),
        onclick: () => { f.tipo.value = f.tipo.value === k ? '' : k; buscar(); irAResultados(); } },
        h('span', { class: 'area-foto' }, img),
        h('span', { class: 'area-txt' }, h('strong', {}, t), h('small', {}, porTipo[k] ? `${porTipo[k].toLocaleString('es-PE')} vigentes` : 'Ver remates'))), i);
    }));
  };
  const irAResultados = () => zonaResultados.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });

  const esqueletos = () => h('div', { class: 'lista' }, Array.from({ length: 6 }, () => h('div', { class: 'tarjeta esqueleto' },
    h('div', { class: 'foto' }), h('div', { class: 'cuerpo' }, h('div', { class: 'linea', style: 'width:80%' }), h('div', { class: 'linea', style: 'width:50%' }), h('div', { class: 'linea', style: 'width:35%;height:22px' })))));

  const buscar = async (e) => {
    e?.preventDefault();
    const p = new URLSearchParams();
    for (const [k, el] of Object.entries(f)) if (el.value) p.set(k, el.value);
    history.replaceState(null, '', `#/?${p}`);
    tipos.querySelectorAll('.area').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === f.tipo.value)));
    resultados.replaceChildren(esqueletos());
    try {
      const d = await api(`/api/remates?${p}`);
      resultados.replaceChildren(
        h('div', { class: 'resumen' }, h('span', {}, h('strong', {}, d.total.toLocaleString('es-PE')), d.total === 1 ? ' remate vigente' : ' remates vigentes'),
          h('a', { href: '#/alertas', class: 'boton sec' }, '🔔 Avisarme de remates como estos')),
        d.resultados.length ? listaPaginada(d, p) : h('div', { class: 'vacio' }, h('p', {}, 'Ningún remate vigente coincide con tu búsqueda.'),
          h('a', { href: '#/alertas', class: 'boton' }, 'Crear una alerta y recibir el próximo')),
      );
      sessionStorageSeguro('busqueda', Object.fromEntries(p));
    } catch (err) { resultados.replaceChildren(mensaje(err.message, true)); }
  };
  const buscarYBajar = (e) => { buscar(e); irAResultados(); };
  const atajo = (texto, filtro) => h('a', { href: '#/', onclick: (e) => {
    e.preventDefault();
    f.q.value = filtro.q || ''; f.tipo.value = filtro.tipo || ''; f.departamento.value = filtro.departamento || ''; f.precio_max.value = filtro.precio_max || '';
    buscarYBajar();
  } }, texto);

  const paso = (n, titulo, texto, img, extra) => {
    const foto = h('img', { src: `/img/${img}.jpg`, alt: '', loading: 'lazy' });
    foto.addEventListener('error', () => foto.remove());
    return revelar(h('article', { class: 'paso' }, h('div', { class: 'paso-foto' }, foto, h('span', { class: 'paso-num' }, n)),
      h('div', { class: 'paso-txt' }, h('h3', {}, titulo), h('p', {}, texto), extra)), n);
  };
  const fotoBanda = h('img', { src: '/img/banda-rebaja.jpg', alt: '', loading: 'lazy' });
  fotoBanda.addEventListener('error', () => fotoBanda.remove());

  render(
    // 1. portada con buscador
    h('section', { class: 'portada' }, h('div', { class: 'portada-in' },
      h('div', {},
        h('p', { class: 'insignia' }, h('span', { class: 'punto', 'aria-hidden': 'true' }), 'Remates de todo el Perú · se actualiza 2 veces al día'),
        h('h1', {}, 'Todos los remates del Perú, ', h('em', {}, 'en una sola lista')),
        h('p', { class: 'bajada' }, 'Hoy hay ', cuenta, ' remates vigentes en ', regiones, ' departamentos. Nosotros buscamos en el Poder Judicial, SUNAT, bancos y el Estado. Tú eliges y te avisamos.'),
        h('form', { class: 'buscador', onsubmit: buscarYBajar },
          h('label', { class: 'q' }, 'Dónde o qué buscas', f.q),
          h('label', {}, 'Departamento', f.departamento),
          h('label', {}, 'Tipo de bien', f.tipo),
          h('label', {}, 'Precio máximo (S/)', f.precio_max),
          h('div', { class: 'buscador-botones' },
            h('button', { type: 'submit', class: 'principal' }, 'Buscar remates'),
            h('a', { class: 'boton campanita', href: '#/alertas' }, campana('campana chica'), 'Activar alertas'))),
        h('p', { class: 'populares' }, 'Populares: ',
          atajo('Terrenos en Piura', { tipo: 'terreno', departamento: 'PIURA' }), ' · ',
          atajo('Casas en Lima', { tipo: 'casa', departamento: 'LIMA' }), ' · ',
          atajo('Vehículos', { tipo: 'vehiculo' }), ' · ',
          atajo('Hasta S/ 100 mil', { precio_max: 100000 })),
        cinta),
      h('div', { class: 'portada-der' },
        vitrina,
        h('div', { class: 'flotante f1' }, h('span', { class: 'f-icono' }, '✓'), h('span', {}, h('b', {}, 'Remates nuevos cada día'), h('small', {}, 'Poder Judicial, SUNAT, bancos y Estado'))),
        h('div', { class: 'flotante f2' }, campana('campana chica'), h('span', {}, h('b', {}, 'Te avisamos cada mañana'), h('small', {}, 'Y al instante lo que se cierra pronto')))))),

    // 2. explorar por tipo
    h('section', { class: 'inicio-bloque' },
      h('div', { class: 'bloque-cab' }, h('h2', {}, 'Explora por tipo de bien'), h('a', { href: '#/', onclick: (e) => { e.preventDefault(); f.tipo.value = ''; buscarYBajar(); } }, 'Ver todos los remates →')),
      tipos),

    // 3. resultados
    zonaResultados,

    // 4. así de fácil
    h('section', { class: 'inicio-bloque' },
      h('h2', {}, 'Así de fácil'),
      h('div', { class: 'pasos' },
        paso(1, 'Busca por lugar y precio', 'Escribe un distrito o una palabra, elige el departamento y el precio que puedes pagar. Ves todos los remates vigentes con foto, fecha y precio base.', 'paso-buscar'),
        paso(2, 'Activa tu alerta', 'Dinos qué buscas y dónde. Cada mañana te llega un correo con lo nuevo, y al instante lo que se cierra en menos de 3 días.', 'paso-alerta',
          h('a', { class: 'boton sec chico', href: '#/alertas' }, 'Crear mi alerta')),
        paso(3, 'Participa con información', 'Abre la ficha: precio base, convocatoria, cuánto necesitas para participar y el enlace a la fuente oficial para inscribirte.', 'paso-participar'))),

    // 5. banda: el precio baja
    h('section', { class: 'banda' },
      h('div', { class: 'banda-foto' }, fotoBanda),
      h('div', { class: 'banda-txt' },
        h('h2', {}, '¿Sabías que el precio baja si nadie compra?'),
        h('p', {}, 'En los remates judiciales, si en una convocatoria no hay postores, en la siguiente el precio base baja 15 %. Hoy hay ', rebajados, ' remates ya rebajados.'),
        h('ol', { class: 'escalera' },
          h('li', { class: 'hecho' }, h('span', {}, 'Tasación'), h('b', {}, 'S/ 300,000')),
          h('li', { class: 'hecho' }, h('span', {}, '1.ª convocatoria (2/3 de la tasación)'), h('b', {}, 'S/ 200,000')),
          h('li', { class: 'actual' }, h('span', {}, '2.ª convocatoria · te avisamos'), h('b', {}, 'S/ 170,000')),
          h('li', {}, h('span', {}, '3.ª convocatoria'), h('b', {}, 'S/ 144,500'))),
        h('a', { class: 'boton principal', href: '#/alertas' }, 'Avisarme cuando baje de precio'))),

    // 6. fuentes
    h('section', { class: 'inicio-bloque' },
      h('div', { class: 'bloque-cab' }, h('h2', {}, 'De dónde salen los remates'), h('a', { href: '#/fuentes' }, 'Ver la cobertura completa →')),
      h('p', { class: 'sub' }, 'Revisamos las fuentes oficiales dos veces al día. Esta semana entraron ', semana, ' remates nuevos.'),
      fuentesVivas),

    // 7. qué puedes hacer
    h('section', { class: 'inicio-bloque' },
      h('h2', {}, 'Qué puedes hacer en Alerta Remates'),
      h('div', { class: 'puedes' },
        h('div', { class: 'puedes-col' }, h('h3', {}, 'Encuentra remates'),
          enlace('#/', 'Buscar remates', 'Casas, terrenos, locales, vehículos y maquinaria de todo el Perú en una sola lista.'),
          enlace('#/?orden=fecha', 'Los que se cierran pronto', 'Ordena por fecha para no perder un remate que está por cerrar.'),
          enlace('#/aportar', 'Aportar un remate', '¿Viste uno en el diario o en Facebook? Envíalo y lo publicamos.')),
        h('div', { class: 'puedes-col' }, h('h3', {}, 'Entérate primero'),
          enlace('#/alertas', 'Alertas por correo', 'Cada mañana lo nuevo que coincide con lo que buscas.'),
          enlace('#/alertas', 'Aviso de rebajas', 'Te avisamos cuando un remate pasa a 2.ª o 3.ª convocatoria.'),
          enlace('#/planes', 'Ficha de riesgo (Pro)', 'Cargas, ocupación y lo que debes revisar antes de ofertar.')),
        h('div', { class: 'puedes-col' }, h('h3', {}, 'Tu cuenta'),
          enlace('#/alertas', 'Mis alertas', 'Crea, revisa y borra tus alertas cuando quieras.'),
          enlace('#/planes', 'Plan Pro', `Hasta 15 alertas y correo diario por ${PRECIO_PRO}.`),
          enlace('#/fuentes', 'Cobertura', 'Qué fuentes revisamos y cuándo se actualizaron.')))),

    // 8. preguntas frecuentes
    h('section', { class: 'inicio-bloque faq' },
      h('h2', {}, 'Preguntas frecuentes'),
      pregunta('¿Necesito una cuenta para buscar?', 'No. Puedes buscar y ver todos los remates sin cuenta. Solo necesitas tu correo para crear alertas.'),
      pregunta('¿De dónde vienen los remates?', 'De fuentes oficiales y públicas: el Poder Judicial (REMAJU), el diario oficial El Peruano, SUNAT, Aduanas, PRONABI, la SBN, entidades del Estado y los catálogos de bancos. Siempre enlazamos la fuente original.'),
      pregunta('¿Ustedes venden los bienes?', 'No. Alerta Remates no es parte de ninguna entidad ni cobra comisión por los remates. Te mostramos la información y te llevamos a la fuente oficial para participar.'),
      pregunta('¿Qué es una convocatoria?', 'Cada intento de remate. Si en la primera nadie ofrece, se convoca otra vez con un precio base 15 % menor. Por eso conviene seguir los remates que te interesan.'),
      pregunta('¿Cómo participo?', 'Revisa las bases en la fuente oficial, deposita la garantía que pide (en los remates judiciales, el 10 % del valor de tasación) e inscríbete antes de la fecha límite.')),
  );
  pintarTipos();
  buscar();
  // si llegó con un filtro (enlace del pie o de un correo), va directo a la lista
  if (['q', 'tipo', 'departamento', 'precio_max'].some((k) => params.get(k))) setTimeout(irAResultados, 50);
  api('/api/portada').then((d) => {
    contar(cuenta, d.total); contar(regiones, Object.keys(d.por_departamento).length);
    semana.textContent = (d.semana ?? 0).toLocaleString('es-PE');
    rebajados.textContent = (d.rebajados ?? 0).toLocaleString('es-PE');
    pintarTipos(d.por_tipo);
    girarCinta(cinta, d.destacados || []);
    fuentesVivas.replaceChildren(...Object.entries(d.por_fuente || {}).sort((a, b) => b[1] - a[1]).map(([k, n], i) =>
      revelar(h('div', { class: 'fuente-viva' }, h('b', {}, n.toLocaleString('es-PE')), h('span', {}, FUENTES[k] || k)), i)));
    const reales = (d.destacados || []).slice(0, 3);
    if (reales.length) {
      vitrina.classList.add('con-fotos');
      pila.replaceChildren(...reales.map((r) => h('a', { class: 'carta', href: `#/remate/${r.id}`, title: tituloBonito(r.titulo) },
        foto(r), h('span', { class: 'carta-pie' }, h('b', {}, soles(r.precio_base, r.moneda)), ' ', lugar(r).split(',')[0]))));
    }
  }).catch(() => { cuenta.textContent = 'cientos de'; regiones.textContent = 'varios'; semana.textContent = 'decenas de'; rebajados.textContent = 'varios'; });
}

/** Muestra 9 remates y un botón para ver más (primero los ya cargados, luego la página siguiente). */
function listaPaginada(d, p) {
  const lista = h('div', { class: 'lista' });
  let pendientes = [...d.resultados], pagina = 0, mostrados = 0;
  const boton = h('button', { type: 'button', class: 'sec ver-mas' });
  const mostrar = (n) => {
    pendientes.splice(0, n).forEach((r) => { lista.append(revelar(tarjeta(r), mostrados)); mostrados++; });
    const faltan = d.total - mostrados;
    boton.textContent = `Ver más remates (${faltan.toLocaleString('es-PE')})`;
    boton.hidden = faltan <= 0;
  };
  boton.addEventListener('click', async () => {
    if (!pendientes.length) {
      boton.disabled = true;
      try { const q = new URLSearchParams(p); q.set('pagina', String(++pagina)); pendientes = (await api(`/api/remates?${q}`)).resultados || []; }
      catch { pagina--; }
      boton.disabled = false;
      if (!pendientes.length) { boton.hidden = true; return; }
    }
    mostrar(12);
  });
  mostrar(9);
  return h('div', {}, lista, h('div', { class: 'centro' }, boton));
}

const enlace = (href, titulo, texto) => h('a', { class: 'puedes-item', href }, h('b', {}, titulo), h('span', {}, texto));
const pregunta = (q, r) => h('details', {}, h('summary', {}, q), h('p', {}, r));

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

// ---------- alertas ----------
const COLORES_ALERTA = ['lacre', 'laton', 'menta', 'cielo', 'ciruela'];
const PRECIOS_RAPIDOS = [[50000, 'Hasta S/ 50 mil'], [100000, 'Hasta S/ 100 mil'], [250000, 'Hasta S/ 250 mil'], [500000, 'Hasta S/ 500 mil'], [null, 'Sin límite']];
const listaDe = (s) => { if (Array.isArray(s)) return s; try { return JSON.parse(s || '[]'); } catch { return []; } };
const miles = (n) => n >= 1e6 ? `${(n / 1e6).toLocaleString('es-PE', { maximumFractionDigits: 1 })} M` : n >= 1000 ? `${Math.round(n / 1000)} mil` : String(n);
const sinMovimiento = matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Campana que se mueve: el símbolo de las alertas. */
function campana(clase = 'campana') {
  const caja = h('span', { class: clase, 'aria-hidden': 'true' });
  caja.innerHTML = '<svg viewBox="0 0 64 64"><g class="cuerpo-campana"><path d="M32 8c-11 0-18 8-18 19v11l-6 9h48l-6-9V27C50 16 43 8 32 8z" fill="#ffc93c" stroke="#2a1d00" stroke-width="3" stroke-linejoin="round"/><path d="M20 30c0-7 4-12 10-13" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".75"/><rect x="28" y="3" width="8" height="7" rx="3" fill="#2a1d00"/></g><circle class="badajo" cx="32" cy="52" r="5.5" fill="#ff4b3e" stroke="#2a1d00" stroke-width="3"/></svg>';
  return caja;
}

/** Número que sube hasta el valor. */
function contarHasta(el, valor) {
  const desde = Number(el.dataset.v || 0);
  el.dataset.v = String(valor);
  if (sinMovimiento || desde === valor) { el.textContent = valor.toLocaleString('es-PE'); return; }
  const t0 = performance.now(), dur = 600;
  const paso = (t) => {
    const k = Math.min(1, (t - t0) / dur);
    el.textContent = Math.round(desde + (valor - desde) * (1 - (1 - k) ** 3)).toLocaleString('es-PE');
    if (k < 1) requestAnimationFrame(paso);
  };
  requestAnimationFrame(paso);
}

/** "Casas y terrenos en Piura hasta S/ 100 mil": resumen de una alerta. */
function describirAlerta(a) {
  const tipos = listaDe(a.tipos).map((t) => TIPOS[t]);
  const deps = listaDe(a.departamentos).map(nombrePropio);
  const que = tipos.length ? (tipos.length > 2 ? `${tipos.slice(0, 2).join(', ')} y más` : tipos.join(' y ')) : 'Remates';
  const donde = deps.length ? ` en ${deps.length > 2 ? `${deps.slice(0, 2).join(', ')} y más` : deps.join(' y ')}` : ' en todo el Perú';
  const cuanto = a.precio_max ? ` hasta S/ ${miles(Number(a.precio_max))}` : '';
  return `${que}${donde}${cuanto}`;
}

const vistaPrevia = (cuerpo) => api('/api/vista-previa', { method: 'POST', body: cuerpo });

function tarjetaAlerta(x, i, borrar) {
  const color = COLORES_ALERTA[i % COLORES_ALERTA.length];
  const num = h('b', { class: 'al-num' }, '…');
  const tipos = listaDe(x.tipos);
  const deps = listaDe(x.departamentos);
  const chips = [
    ...(deps.length ? deps.map(nombrePropio) : ['Todo el Perú']),
    x.precio_min ? `desde S/ ${miles(Number(x.precio_min))}` : null,
    x.precio_max ? `hasta S/ ${miles(Number(x.precio_max))}` : null,
    x.palabras ? `“${x.palabras}”` : null,
    x.solo_rebajas ? 'Solo rebajas' : null,
  ].filter(Boolean);
  const tarjeta = h('article', { class: `al-tarjeta ${color}` },
    h('div', { class: 'al-cabeza' },
      h('div', { class: 'al-dibujos' }, (tipos.length ? tipos.slice(0, 3) : ['casa', 'terreno', 'vehiculo']).map((t) => ilustracion(t, x.id, true, 'meet'))),
      h('span', { class: 'al-pulso', 'aria-hidden': 'true' })),
    h('div', { class: 'al-cuerpo' },
      h('h3', {}, x.nombre),
      h('div', { class: 'al-chips' }, chips.map((c) => h('span', {}, c))),
      h('p', { class: 'al-hoy' }, num, ' remates coinciden hoy'),
      h('div', { class: 'al-acciones' },
        h('a', { class: 'boton', href: '#/', onclick: () => sessionStorageSeguro('busqueda', { tipo: tipos[0] || '', departamento: deps[0] || '', precio_max: x.precio_max || '', q: '' }) }, 'Ver remates'),
        h('button', { class: 'al-borrar', type: 'button', 'aria-label': `Borrar la alerta ${x.nombre}`, onclick: (e) => {
          const b = e.currentTarget;
          if (b.dataset.seguro !== '1') { b.dataset.seguro = '1'; b.textContent = '¿Seguro? Toca otra vez'; return; }
          tarjeta.classList.add('saliendo');
          setTimeout(() => borrar(x.id), sinMovimiento ? 0 : 280);
        } }, 'Borrar'))));
  vistaPrevia({ tipos, departamentos: deps, distritos: listaDe(x.distritos), precio_min: x.precio_min, precio_max: x.precio_max, palabras: x.palabras, solo_rebajas: x.solo_rebajas })
    .then((r) => contarHasta(num, r.total)).catch(() => { num.textContent = '—'; });
  return revelar(tarjeta, i);
}

async function vistaAlertas() {
  if (!token()) return vistaEntrar();
  let yo;
  try { yo = await api('/api/yo'); } catch (e) { await supabase.auth.signOut(); return vistaEntrar(e.message); }
  const previa = sessionStorageSeguro('busqueda') || {};
  const pro = yo.plan === 'pro';
  const lleno = yo.filtros.length >= yo.limite_filtros;

  // ---- lo que el usuario va eligiendo ----
  const sel = { tipos: new Set(previa.tipo ? [previa.tipo] : []), departamentos: new Set(previa.departamento ? [previa.departamento] : []), precio_max: previa.precio_max ? Number(previa.precio_max) : null };
  let nombreTocado = false;
  const nombre = h('input', { required: true, maxlength: 60, oninput: () => { nombreTocado = true; } });
  const distritos = h('input', { placeholder: 'Ej.: Castilla, Miraflores', oninput: () => refrescar() });
  const precio_min = h('input', { type: 'number', min: 0, step: 1000, inputmode: 'numeric', placeholder: 'Sin mínimo', oninput: () => refrescar() });
  const precio_max = h('input', { type: 'number', min: 0, step: 1000, inputmode: 'numeric', placeholder: 'Sin máximo', value: sel.precio_max || '',
    oninput: () => { sel.precio_max = precio_max.value ? Number(precio_max.value) : null; marcarPrecios(); refrescar(); } });
  const palabras = h('input', { placeholder: 'Ej.: esquina, avenida, 4x4', value: previa.q || '', oninput: () => refrescar() });
  const rebajas = h('input', { type: 'checkbox', role: 'switch', onchange: () => refrescar() });
  const estado = h('div');

  const alternar = (conj, valor, boton) => {
    conj.has(valor) ? conj.delete(valor) : conj.add(valor);
    boton.setAttribute('aria-pressed', String(conj.has(valor)));
    refrescar();
  };
  const tiles = Object.entries(TIPOS).filter(([v]) => v !== 'otro').map(([v, t]) => {
    const b = h('button', { type: 'button', class: `al-tile t-${v}`, 'aria-pressed': String(sel.tipos.has(v)), onclick: () => alternar(sel.tipos, v, b) },
      ilustracion(v, v, true, 'meet'), h('span', {}, t));
    return b;
  });
  const deps = DEPARTAMENTOS.map((d) => {
    const b = h('button', { type: 'button', class: 'al-dep', 'aria-pressed': String(sel.departamentos.has(d)), onclick: () => alternar(sel.departamentos, d, b) }, nombrePropio(d));
    return b;
  });
  const botonesPrecio = PRECIOS_RAPIDOS.map(([v, t]) => h('button', { type: 'button', class: 'al-pill', 'data-v': String(v),
    onclick: () => { sel.precio_max = v; precio_max.value = v ?? ''; marcarPrecios(); refrescar(); } }, t));
  const marcarPrecios = () => botonesPrecio.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === String(sel.precio_max))));
  marcarPrecios();

  // ---- vista previa en vivo ----
  const total = h('b', { class: 'al-total' }, '0');
  const totalMovil = h('b', {}, '0');
  const semana = h('span');
  const fotos = h('div', { class: 'al-fotos' });
  const resumen = h('p', { class: 'al-resumen' });
  const vivo = h('aside', { class: 'al-vivo', 'aria-live': 'polite' });
  const cuerpo = () => ({
    tipos: [...sel.tipos], departamentos: [...sel.departamentos],
    distritos: distritos.value.split(',').map((x) => x.trim()).filter(Boolean),
    precio_min: precio_min.value || null, precio_max: sel.precio_max, palabras: palabras.value, solo_rebajas: rebajas.checked,
  });
  let espera, turno = 0;
  function refrescar() {
    const c = cuerpo();
    resumen.textContent = describirAlerta(c);
    if (!nombreTocado) nombre.value = describirAlerta(c).slice(0, 60);
    clearTimeout(espera);
    espera = setTimeout(async () => {
      const mio = ++turno;
      try {
        const r = await vistaPrevia(c);
        if (mio !== turno) return;
        contarHasta(total, r.total);
        contarHasta(totalMovil, r.total);
        semana.textContent = r.semana ? `${r.semana} entraron en los últimos 7 días` : 'Te avisamos apenas aparezca uno nuevo';
        fotos.replaceChildren(...r.muestras.map((m) => h('a', { href: `#/remate/${m.id}`, class: 'al-mini', title: tituloBonito(m.titulo) },
          foto(m), h('span', {}, soles(m.precio_base, m.moneda)))));
        vivo.classList.toggle('cero', r.total === 0);
        vivo.classList.remove('late'); void vivo.offsetWidth; vivo.classList.add('late');
      } catch { /* se intenta en el próximo cambio */ }
    }, 250);
  }

  const crear = async (e) => {
    e.preventDefault();
    const boton = e.target.querySelector('button[type=submit]');
    boton.disabled = true;
    try {
      await api('/api/filtros', { method: 'POST', body: { nombre: nombre.value, ...cuerpo() } });
      try { sessionStorage.removeItem('busqueda'); } catch { /* sin almacenamiento */ }
      vistaAlertas();
    } catch (err) { estado.replaceChildren(mensaje(err.message, true)); boton.disabled = false; }
  };
  const borrar = async (id) => { await api(`/api/filtros/${id}`, { method: 'DELETE' }); vistaAlertas(); };

  const huecos = h('div', { class: 'al-huecos', role: 'img', 'aria-label': `${yo.filtros.length} de ${yo.limite_filtros} alertas usadas` },
    Array.from({ length: Math.min(yo.limite_filtros, 15) }, (_, i) => h('i', { class: i < yo.filtros.length ? 'lleno' : '' })));

  vivo.append(
    h('p', { class: 'al-eti' }, 'Así quedaría tu alerta'),
    resumen,
    h('p', { class: 'al-cuenta' }, total, h('span', {}, 'remates vigentes coinciden hoy')),
    h('p', { class: 'al-semana' }, semana),
    fotos,
    h('label', { class: 'al-nombre' }, 'Nombre de la alerta', nombre),
    estado,
    h('button', { type: 'submit', class: 'al-guardar' }, campana('campana chica'), 'Activar alerta'));

  render(
    h('section', { class: 'al-hero' },
      h('div', { class: 'al-hero-texto' },
        h('p', { class: 'al-saludo' }, yo.nombre ? `Hola, ${yo.nombre.split(' ')[0]}` : yo.email),
        h('h1', {}, 'Tus alertas de remates'),
        h('p', {}, pro ? 'Cada mañana a las 7 te llega todo lo nuevo. Si algo se cierra en menos de 3 días, te avisamos al instante.'
          : 'Con el plan gratis recibes un resumen cada lunes. Con Pro te llega todo cada mañana, y lo urgente al instante.'),
        h('div', { class: 'al-plan' }, huecos,
          h('span', {}, `${yo.filtros.length} de ${yo.limite_filtros} alerta${yo.limite_filtros > 1 ? 's' : ''} · Plan ${pro ? 'Pro' : 'gratis'}`),
          pro ? null : h('a', { class: 'al-pro', href: '#/planes' }, 'Pasar a Pro'),
          h('a', { class: 'al-salir', href: '#/', onclick: () => supabase.auth.signOut() }, 'Salir'))),
      campana('campana grande')),

    yo.filtros.length ? h('div', { class: 'al-lista' }, yo.filtros.map((x, i) => tarjetaAlerta(x, i, borrar))) : null,

    lleno
      ? h('div', { class: 'al-tope' }, h('b', {}, 'Ya usas todas tus alertas. '),
        pro ? 'Borra una para crear otra.' : h('a', { href: '#/planes' }, 'Con Pro tienes hasta 15 y te llegan cada mañana.'))
      : h('form', { class: 'al-armador', onsubmit: crear },
        h('div', { class: 'al-pasos' },
          h('h2', {}, yo.filtros.length ? 'Crea otra alerta' : 'Crea tu primera alerta'),
          h('fieldset', { class: 'al-paso p1' }, h('legend', {}, h('i', {}, '1'), '¿Qué buscas?'), h('div', { class: 'al-tiles' }, tiles),
            h('p', { class: 'al-nota' }, 'Si no eliges nada, te avisamos de todo tipo de bien.')),
          h('fieldset', { class: 'al-paso p2' }, h('legend', {}, h('i', {}, '2'), '¿Dónde?'), h('div', { class: 'al-deps' }, deps),
            h('label', {}, 'Distritos (opcional, separados por coma)', distritos)),
          h('fieldset', { class: 'al-paso p3' }, h('legend', {}, h('i', {}, '3'), '¿Hasta cuánto?'), h('div', { class: 'al-pills' }, botonesPrecio),
            h('div', { class: 'fila' }, h('label', {}, 'Precio mínimo (S/)', precio_min), h('label', {}, 'Precio máximo (S/)', precio_max))),
          h('fieldset', { class: 'al-paso p4' }, h('legend', {}, h('i', {}, '4'), 'Afinar'),
            h('label', {}, 'Palabras clave (opcional)', palabras),
            h('label', { class: 'al-switch' }, rebajas, h('span', { class: 'al-riel', 'aria-hidden': 'true' }), 'Avisarme solo cuando baje de precio (2.ª o 3.ª convocatoria)')),
          h('button', { type: 'button', class: 'al-barra-movil', onclick: () => vivo.scrollIntoView({ behavior: sinMovimiento ? 'auto' : 'smooth' }) },
            totalMovil, ' remates coinciden', h('span', {}, 'Revisar y activar'))),
        vivo),
  );
  refrescar();
}

function vistaEntrar(error) {
  const email = h('input', { type: 'email', required: true, placeholder: 'tucorreo@ejemplo.com', autocomplete: 'email' });
  const nombre = h('input', { placeholder: 'Opcional', autocomplete: 'name' });
  const estado = h('div', {}, error ? mensaje(error, true) : null);
  render(
    h('section', { class: 'al-hero entrar' },
      h('div', { class: 'al-hero-texto' },
        h('h1', {}, 'Entérate primero de cada remate'),
        h('p', {}, 'Dinos qué buscas y dónde. Te avisamos por correo cuando aparezca un remate o cuando baje de precio. Sin contraseñas: te mandamos un enlace para entrar.'),
        h('form', { class: 'al-entrar', onsubmit: async (e) => {
          e.preventDefault();
          const boton = e.target.querySelector('button'); boton.disabled = true;
          const { error: err } = await supabase.auth.signInWithOtp({
            email: email.value.trim(),
            options: { emailRedirectTo: `${config.appUrl}/?entrar=1`, data: { nombre: nombre.value.trim() || null } },
          });
          boton.disabled = false;
          estado.replaceChildren(err ? mensaje(err.message, true) : mensaje('Listo. Revisa tu correo y abre el enlace para entrar.'));
        } }, h('label', {}, 'Correo', email), h('label', {}, 'Nombre', nombre), estado,
          h('button', { type: 'submit', class: 'al-guardar' }, campana('campana chica'), 'Enviarme el enlace'))),
      campana('campana grande')),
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
    ? h('button', { type: 'button', class: 'pl-boton', onclick: async (e) => {
        const b = e.currentTarget;
        if (!token()) { try { localStorage.setItem('ar_volver', '/#/planes'); } catch { /* sin almacenamiento */ } vistaEntrar('Primero entra con tu correo. Al abrir el enlace volverás aquí para suscribirte.'); return; }
        b.disabled = true; b.textContent = 'Abriendo Mercado Pago…';
        try { const r = await api('/api/pro/suscribir', { method: 'POST' }); location.href = r.url; }
        catch (err) { b.disabled = false; b.textContent = 'Suscribirme con Mercado Pago'; estadoPago.replaceChildren(mensaje(err.message, true)); }
      } }, 'Suscribirme con Mercado Pago')
    : h('p', { class: 'sub' }, 'Pago con Mercado Pago: muy pronto.');
  const si = (t) => h('li', { class: 'si' }, t);
  const no = (t) => h('li', { class: 'no' }, t);
  const fila = (t, g, p) => h('tr', {}, h('th', { scope: 'row' }, t), h('td', {}, g), h('td', { class: 'pro' }, p));
  const ok = '✓', x = '—';
  render(
    h('section', { class: 'al-hero pl-hero' },
      h('div', { class: 'al-hero-texto' },
        h('h1', {}, 'Entérate antes que los demás'),
        h('p', {}, 'Un buen remate dura poco: hay que inscribirse, depositar la garantía y visitar el bien a tiempo. Con Pro te llega cada mañana todo lo nuevo, y al instante lo que está por cerrarse.')),
      campana('campana grande')),
    h('div', { class: 'pl-planes' },
      revelar(h('article', { class: 'pl-plan' },
        h('h2', {}, 'Gratis'),
        h('p', { class: 'pl-precio' }, h('b', {}, 'S/ 0'), h('span', {}, 'para siempre')),
        h('p', { class: 'pl-para' }, 'Para mirar qué hay y aprender cómo funcionan los remates.'),
        h('ul', { class: 'pl-lista' },
          si('Buscador de remates de todo el Perú'), si('Fichas con foto, precio y fuente oficial'), si('Historial de precio por convocatoria'),
          si('1 alerta'), si('Resumen por correo cada lunes'), no('Correo diario'), no('Aviso al instante'), no('Ficha de riesgo')),
        h('a', { class: 'boton sec pl-boton-sec', href: '#/alertas' }, 'Crear mi alerta gratis')), 0),
      revelar(h('article', { class: 'pl-plan pro' },
        h('span', { class: 'pl-cinta' }, 'Recomendado'),
        h('h2', {}, campana('campana chica'), 'Pro'),
        h('p', { class: 'pl-precio' }, h('b', {}, 'S/ 29.90'), h('span', {}, 'al mes · menos de S/ 1 al día')),
        h('p', { class: 'pl-para' }, 'Para quien quiere comprar o invertir y no perderse ninguna oportunidad.'),
        h('ul', { class: 'pl-lista' },
          si('Correo cada mañana a las 7 con todo lo nuevo'), si('Aviso al instante si un remate se cierra en menos de 3 días'),
          si('Aviso cuando un remate baja de precio'), si('Hasta 15 alertas'), si('Ficha de riesgo antes de ofertar'), si('Todo lo del plan gratis')),
        estadoPago, botonPro,
        h('p', { class: 'pl-letra' }, 'Cobro mensual con tarjeta a través de Mercado Pago. Cancelas cuando quieras desde tu cuenta de Mercado Pago.')), 1)),
    h('section', { class: 'inicio-bloque' },
      h('h2', {}, 'Compara los planes'),
      h('div', { class: 'pl-tabla-caja' }, h('table', { class: 'pl-tabla' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'Gratis'), h('th', { class: 'pro' }, 'Pro'))),
        h('tbody', {},
          fila('Buscar y ver todos los remates', ok, ok),
          fila('Alertas guardadas', '1', '15'),
          fila('Cuándo te llegan los avisos', 'Lunes', 'Cada mañana'),
          fila('Aviso al instante si se cierra pronto', x, ok),
          fila('Aviso de rebajas (2.ª y 3.ª convocatoria)', 'En el resumen', 'Cada mañana'),
          fila('Ficha de riesgo antes de ofertar', x, ok),
          fila('Historial de precio', ok, ok))))),
    h('section', { class: 'inicio-bloque faq' },
      h('h2', {}, 'Sobre el pago'),
      pregunta('¿Cómo pago?', 'Con tarjeta de crédito o débito a través de Mercado Pago. El cobro se repite cada mes.'),
      pregunta('¿Puedo cancelar?', 'Sí, cuando quieras, desde tu cuenta de Mercado Pago. Sigues con Pro hasta el final del mes que ya pagaste.'),
      pregunta('¿Qué pasa si dejo de pagar?', 'Tu cuenta vuelve al plan gratis. Tus alertas no se borran: te llegan en el resumen de los lunes.'),
      pregunta('¿Necesito una cuenta?', 'Sí, solo tu correo. Te mandamos un enlace para entrar, sin contraseñas.')),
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
