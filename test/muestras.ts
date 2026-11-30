// Muestras ARMADAS A MANO a partir de lo que publican las fuentes (no son copias
// de las páginas). Sirven para probar los lectores; cuando la app corra en
// Cloudflare hay que validar cada lector contra la página real.

export const SUNAT_LISTADO = `<html><body>
<div class="view-content">
  <div class="views-row"><a href="/node/2578">SECCION N° 7 (ESTACIONAMIENTO 7) SOTANO JIRON ADOLFO VIERA N° 232 DISTRITO DE CHORRILLOS</a></div>
  <div class="views-row"><a href="http://rematestributarios.sunat.gob.pe/node/2530">TRACTOR USADO</a></div>
</div></body></html>`;

export const SUNAT_DETALLE = `<html><body><h1>SECCION N° 7 (ESTACIONAMIENTO 7) SOTANO JIRON ADOLFO VIERA N° 232 DISTRITO DE CHORRILLOS PROVINCIA Y DEPARTAMENTO DE LIMA</h1>
<div class="field"><div class="field__label">Categorias</div><div class="field__item">Inmuebles</div></div>
<div class="field"><div class="field__label">Dependencia</div><div class="field__item">Lima</div></div>
<div class="field"><div class="field__label">fecha</div><div class="field__item">Mié, 25/11/2026 - 12:30</div></div>
<div class="field"><div class="field__label">Precio Base</div><div class="field__item">43625.55</div></div>
<div class="field"><div class="field__label">Precio de Tasación</div><div class="field__item">60035.16</div></div>
<div class="field"><div class="field__label">Número de remate</div><div class="field__item">Primer</div></div>
<div class="field"><div class="field__label">Sistema de remate</div><div class="field__item">Sobre cerrado</div></div>
<div class="field"><div class="field__label">Expediente Coactivo</div><div class="field__item">0230067071565 Y Acumulados</div></div>
<div class="field"><div class="field__label">Gravámenes</div><div class="field__item">1) D00002, embargo a favor de SUNAT hasta S/ 21,000.00</div></div>
<a href="/sites/default/files/2026-11/1230.pdf">1230.pdf</a>
<a href="/sites/default/files/2026-11/CONDICIONES DEL REMATE_39.pdf">Guía</a>
</body></html>`;

export const REMAJU_PORTADA = `<html><body><div class="slider">
<div><span>REMATE SIMPLE</span><span>IQUITOS</span><span>02/12/2026</span><span>ÚLTIMO DÍA DE INSCRIPCIÓN</span><a href="#">Detalle</a></div>
<div><span>REMATE MÚLTIPLE</span><span>CHICLAYO</span><span>03/12/2026</span><span>ÚLTIMO DÍA DE INSCRIPCIÓN</span><a href="#">Detalle</a></div>
<div><span>REMATE SIMPLE</span><span>IQUITOS</span><span>02/12/2026</span><span>ÚLTIMO DÍA DE INSCRIPCIÓN</span><a href="#">Detalle</a></div>
<div><span>REMATE SIMPLE</span><span>PIURA</span><span>04/12/2026</span><span>ÚLTIMO DÍA DE INSCRIPCIÓN</span><a href="#">Detalle</a></div>
</div></body></html>`;

export const GOBPE_LISTADO = `<html><body>
<a href="/institucion/minjus/noticias/1378707-este-15-de-diciembre-pronabi-subasta-24-vehiculos">Este 15 de diciembre: PRONABI subasta 24 vehículos a precios competitivos</a>
<a href="/institucion/minjus/noticias/1378000-minjus-firma-convenio">Minjus firma convenio</a>
</body></html>`;

export const GOBPE_NOTA = `<html><body><article><h1>Este 15 de diciembre: PRONABI subasta 24 vehículos a precios competitivos</h1>
<p>Nota de prensa</p><p>18 de noviembre de 2026 - 3:44 p. m.</p>
<p>El Programa Nacional de Bienes Incautados realizará su subasta pública nacional de vehículos el próximo 15 de diciembre, en el auditorio del MINJUSDH en Lima.</p>
</article></body></html>`;

export const SAT_TABLA = `<html><body><p>Remate vehicular del 17 de octubre de 2026</p>
<table><tr><th>N°</th><th>Placa</th><th>Clase</th><th>Marca</th><th>Modelo</th><th>Año</th><th>Depósito</th><th>Precio base S/</th></tr>
<tr><td>1</td><td>ABC-123</td><td>Automóvil</td><td>Toyota</td><td>Yaris</td><td>2012</td><td>Argentina</td><td>7,777.78</td></tr>
<tr><td>2</td><td>M1-2345</td><td>Motocicleta</td><td>Honda</td><td>CG150</td><td>2016</td><td>Ate</td><td>119.92</td></tr>
</table></body></html>`;

// Texto como sale de un PDF de catálogo BBVA (una página)
export const BBVA_PAGINA = `CATÁLOGO INMUEBLES ADJUDICADOS FEBRERO 2026 CASAS PROVINCIA
2 dormitorios 2 baños Vivienda de tres pisos Urb los Jazmines, Talara, Piura, Perú Piura USD 64,036,42 Oferta: USD 36,200 BC-440-2-AB Area Terreno 70,53 m2
3 DORMITORIOS 4 BAÑOS MAYNAS - LORETO CASA DE DOS PISOS S/ 355,000 IC-1232-4 Área Terreno: 180 m2`;

// Fragmento de Boletín Oficial con un aviso de remate y uno que no lo es
export const BOLETIN = `AVISOS DE CURSO LEGAL
DISOLUCIÓN Y LIQUIDACIÓN DE BEAUTY IMPORT S.A.C. De acuerdo al artículo 412° de la Ley General de Sociedades, por Junta General de Accionistas se acordó la disolución de la sociedad, conforme se publica para conocimiento de terceros en general.
002-2401125-1
REMATES JUDICIALES
REMATE JUDICIAL – PRIMERA CONVOCATORIA. En los seguidos por Caja Municipal de Piura contra Juan Pérez, Exp. N° 01234-2024-0-2001-JR-CI-02, el 2° Juzgado Civil de Piura ha dispuesto sacar a remate el inmueble ubicado en Calle Lima 345, distrito de Castilla, provincia de Piura, departamento de Piura, inscrito en la partida 11002233. Valor de tasación: US$ 90,000.00. Precio base: US$ 60,000.00 (dos terceras partes). El remate se realizará el 15 de diciembre de 2026 a las 10:00 horas en REMAJU. Martillero Público: Ana Torres (nombre de ejemplo).
002-2563565-1`;

// Misma ficha de SUNAT pero sin clases de Drupal: solo texto con etiquetas, y el menú arriba
export const SUNAT_DETALLE_TEXTO = `<html><body><nav><a href="/por-fecha">Remates por fecha</a> <a href="/por-dependencia">Por dependencia</a></nav>
<h1>PRIMER PISO: LOCAL COMERCIAL N° 134 JIRÓN MOQUEGUA DISTRITO DE CERCADO DE LIMA PROVINCIA Y DEPARTAMENTO DE LIMA</h1>
<div><span>Categorias:</span> <a>Inmuebles</a></div><div><span>Dependencia:</span> <a>Lima</a></div>
<div><span>fecha:</span> Mié, 25/11/2026 - 12:30</div><div>Precio Base: 43625.55</div><div>¿Incluye IGV?: Si</div><div>Vistas: 1502</div>
<h3>Datos del ítem ofertado</h3><p>Precio de Tasación: 60035.16</p><p>Número de remate: Segundo</p>
<p>Sistema de remate: Sobre cerrado</p><p>Modalidad: Arras</p><p>Expediente Coactivo: 0230067071565 Y Acumulados</p>
<p>Gravámenes: 1) embargo a favor de SUNAT</p></body></html>`;

// Estructura real de una tarjeta de la portada de REMAJU (PrimeFaces), vista desde Perú
export const REMAJU_TARJETAS = `<ul><li class="ui-galleria-panel"><div class="remate-slider"><div class="ultimo-contenido">
<div class="titulo"><i class="fa fa-home"></i><span class="tipo">REMATE SIMPLE</span></div><div class="titulo"></div>
<div class="titulo"><i class="fa fa-map-marker" aria-hidden="true"></i> IQUITOS</div>
<div class="fecha"><i class="fa fa-calendar-check-o" aria-hidden="true"></i> 07/12/2026</div>
<div class="info">* ÚLTIMO DÍA DE INSCRIPCIÓN</div><button id="formInicio:j_idt48" onclick="PrimeFaces.bcn(this,event,[function(event){PrimeFaces.ab({s:&quot;formInicio:j_idt48&quot;,f:&quot;formInicio&quot;,pa:[{name:&quot;convocatoria&quot;,value:&quot;42230&quot;},{name:&quot;tipoConvocatoria&quot;,value:&quot;1&quot;},{name:&quot;remate&quot;,value:&quot;26267&quot;}]});return false;}]);" type="submit"><span>Detalle</span></button>
</div></div></li><li class="ui-galleria-panel"><div class="remate-slider"><div class="ultimo-contenido">
<div class="titulo"><i class="fa fa-home"></i><span>REMATE MÚLTIPLE</span></div>
<div class="titulo"><i class="fa fa-map-marker"></i> IQUITOS</div><div class="fecha">07/12/2026</div>
<button onclick="PrimeFaces.ab({pa:[{name:&quot;convocatoria&quot;,value:&quot;42231&quot;},{name:&quot;remate&quot;,value:&quot;26268&quot;}]})">Detalle</button>
</div></div></li></ul>`;

// Estructura real del detalle de un remate en REMAJU (datos de ejemplo)
export const REMAJU_DETALLE = `<html><body><span>Remate N° 26267</span><div class="ui-panelgrid">
<div class="ui-g"><div class="ui-panelgrid-cell text-bold">Expediente</div><div class="ui-panelgrid-cell">00605-2021-0-1903-JR-CI-02</div></div>
<div class="ui-g"><div class="ui-panelgrid-cell text-bold">Distrito Judicial</div><div class="ui-panelgrid-cell">LORETO</div></div>
<div class="ui-g"><div class="ui-panelgrid-cell text-bold">Órgano Jurisdisccional</div><div class="ui-panelgrid-cell">2° JUZGADO CIVIL - Sede Central</div></div>
<div class="ui-g"><div class="ui-panelgrid-cell text-bold">Materia</div><div class="ui-panelgrid-cell">EJECUCION DE GARANTIAS</div></div>
<div class="ui-g"><div class="ui-panelgrid-cell text-bold">Convocatoria</div><div class="ui-panelgrid-cell"></div></div>
<div class="ui-g"><div class="ui-panelgrid-cell text-bold">Tasación</div><div class="ui-panelgrid-cell">S/. 175,500.00</div></div>
<div class="ui-g"><div class="ui-panelgrid-cell text-bold">Precio Base</div><div class="ui-panelgrid-cell">S/. 117,000.00</div></div>
<div class="ui-g"><div class="ui-panelgrid-cell text-bold">Oblaje</div><div class="ui-panelgrid-cell">S/. 17,550.00</div></div>
<div class="ui-g"><div class="ui-panelgrid-cell text-bold">Descripción</div><div class="ui-panelgrid-cell"> INMUEBLE UBICADO EN EL PREDIO RUSTICO DENOMINADO PARCELA 49, SECTOR DEL CASERÍO CAHUIDE, DISTRITO DE IQUITOS, PROVINCIA DE MAYNAS, DEPARTAMENTO DE LORETO, INSCRITO EN LA PARTIDA N°04003319</div></div>
</div></body></html>`;
