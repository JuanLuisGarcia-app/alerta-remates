# Alerta Remates

App de suscripción que junta los remates y subastas del Perú en un solo lugar y avisa a cada usuario cuando aparece uno que coincide con lo que busca.

- **Supabase:** base de datos Postgres (remates, usuarios, alertas), inicio de sesión con enlace al correo y almacenamiento de las fotos y PDF de aportes.
- **Cloudflare:** Worker con la API y los robots (2 veces al día), Workers AI para leer los PDF y los avisos, y la web.
- **GitHub:** este repositorio.
- **Web instalable (PWA):** se abre en el navegador y se instala en Android y iPhone desde "Agregar a pantalla de inicio".
- **Panel de administración:** `/admin.html`.

## Cómo funciona

1. Dos veces al día (6 a. m. y 6 p. m., hora de Lima) los recolectores revisan cada fuente.
2. Cada remate se guarda como una **ficha unificada** (tipo, ubicación, precio base, tasación, convocatoria, fecha, entidad, cargas).
3. Si un remate ya existía y **bajó de precio o pasó a 2ª/3ª convocatoria**, se marca como rebaja.
4. El **motor de alertas** cruza lo nuevo con los filtros de cada usuario:
   - **Pro:** correo el mismo día.
   - **Gratis:** queda para el resumen de los lunes (8 a. m.).
5. Lo que se leyó con IA desde avisos y aportes queda **"por revisar"** y no se avisa a nadie hasta que lo apruebas en el panel.

## Fuentes

| Nivel | Fuente | Cómo se lee | Estado |
|---|---|---|---|
| Fácil | SUNAT remates tributarios | Listado `/por-fecha` y detalle `/node/{id}` (Drupal) | Probado con muestras armadas según la página real. Validar en producción. |
| Fácil | Poder Judicial – REMAJU | Portada pública: sede, tipo y último día de inscripción | Validar. El detalle completo (tasación, expediente) llega por los avisos de El Peruano. |
| Fácil | SUNAT Aduanas | Lotes del portal rematedeaduanas.com | Lector tolerante. **Validar**: el portal cambia seguido. |
| Fácil | PRONABI, SBN, Indecopi | Notas de gob.pe que anuncian subastas, y la IA separa los bienes | Validar. |
| Fácil | SAT Lima | Tabla de vehículos a rematar | Validar los nombres de columnas. |
| Medio | BBVA (IRBSA) | 11 catálogos PDF mensuales (Lima/Provincia × tipo) | Lector por códigos probado con texto de muestra; con IA lee página por página. |
| Medio | Otros bancos y cajas | Catálogos PDF que agregas desde el panel | Listo para configurar. |
| Medio | El Peruano – Boletín Oficial | PDF diario cortado en avisos por su código (ej. `002-2563565-1`); la IA lee cada aviso de remate | Lectura de PDF probada dentro del Worker. **Validar** la URL de la portada del boletín; si cambia, usa "Procesar un boletín a mano" en el panel. |
| Difícil | Páginas vigiladas | SAT y municipalidades de provincia: se revisa la página, y si cambió y habla de remates, la IA la lee | Listo para configurar desde el panel. |
| Difícil | Aportes de usuarios | Texto, enlace, foto o PDF de Facebook, diarios locales o paneles; la IA lo convierte en ficha | Probado en local (sin IA, con reglas). |

> **Importante:** desde el entorno donde se construyó no hay acceso a las webs del Estado ni de los bancos, así que los lectores se probaron con **muestras armadas** según la estructura publicada de cada página. La primera tarea al desplegar es correr cada fuente desde el panel (`Correr ahora`) y ajustar las que den error. La pantalla **Cobertura** muestra cuáles están "Al día" y cuáles "Con problemas".

## Desplegar

Requisitos: Node 20+, un proyecto de Supabase y una cuenta de Cloudflare con **Workers Paid (US$ 5/mes)**, porque leer PDF y correr los recolectores pasa el límite de CPU del plan gratis.

1. **Supabase:** aplica `supabase/migrations/20261129000000_inicial.sql` (tablas, funciones, seguridad por filas y fuentes iniciales). En *Authentication → URL Configuration* agrega la dirección de la app a las URL de redirección. Para enviar los enlaces de acceso sin el límite del correo de prueba, configura tu propio SMTP (por ejemplo, Resend).
2. **Cloudflare:**

```bash
npm install
npx wrangler login
# en wrangler.jsonc: APP_URL, SUPABASE_URL y SUPABASE_ANON_KEY (la clave anon es pública)
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY   # secreta: solo el Worker
npx wrangler secret put ADMIN_TOKEN                 # clave larga para /admin.html
npx wrangler secret put RESEND_API_KEY              # correos de alertas
npx wrangler secret put EMAIL_FROM                  # ej.: Alerta Remates <avisos@tudominio.pe>
npx wrangler secret put CONTACTO                    # contacto que va en la firma de los robots
npx wrangler deploy
```

3. Entra a `https://TU-DIRECCION/admin.html`, pon tu `ADMIN_TOKEN` y pulsa **Correr ahora**.

### Pruebas

```bash
npm test   # 14 pruebas: lectores, normalización, cálculos, alertas y la migración sobre un Postgres en memoria
```

## Planes

| | Gratis | Pro (S/ 29.90/mes, ajustable en `web/app.js`) |
|---|---|---|
| Buscador de todo el Perú | Sí | Sí |
| Alertas | 1 | 15 |
| Aviso | Resumen los lunes | El mismo día |
| Aviso de rebajas por convocatoria | — | Sí |
| Ficha de riesgo | — | Sí |
| Calculadora de depósito | Sí | Sí |

Por ahora el plan Pro se activa desde el panel (sección **Activar plan Pro**). Falta conectar el cobro.

## Lo que falta

1. **Validar cada lector contra la página real** (ver tabla de fuentes).
2. **Cobro automático:** Mercado Pago o Culqi (tarjeta y Yape). Al confirmar el pago, el webhook debe hacer lo mismo que `POST /api/admin/plan`.
3. **Notificaciones al celular** (web push o WhatsApp) además del correo.
4. **Apps en tiendas:** la web ya se instala como app. Para publicar en Play Store y App Store, se puede envolver con Capacitor usando la misma web.
5. **Más bancos y cajas:** agrega sus catálogos PDF desde el panel.

## Cuidado legal y de uso

- Mostrar un resumen y siempre **enlazar a la fuente oficial**; no copiar documentos completos.
- Revisar los términos de uso de cada portal y no saturarlos: la app hace pocas consultas y dos pasadas al día.
- Los cálculos de depósito y comisión son referenciales; las bases de cada remate mandan.
- La ficha de riesgo orienta pero no reemplaza a un abogado.

## Estructura

```
supabase/migrations/  Base de datos (remates, historial, perfiles, filtros, avisos, aportes, fuentes)
src/index.ts          API, panel y tareas programadas
src/core/             Ficha unificada, lectura de HTML y PDF, extracción con IA, cálculos de dinero
src/fuentes/          Un archivo por fuente (fácil, medio, difícil)
src/alertas/          Motor de coincidencias y correos
web/                  App instalable y panel de administración
test/                 Pruebas con muestras
```

## Robot de Perú

REMAJU y SAT Lima no aceptan conexiones desde fuera del Perú, y los servidores de Cloudflare están en el extranjero. Para esas fuentes, un robot pequeño corre en un servidor en Perú (el mismo de BuenaPro) a las 5:40 a. m. y 5:40 p. m. y manda lo encontrado a la app.

- No recibe conexiones: solo hace pedidos de salida a las webs del Estado y a la app.
- Se identifica como "AlertaRemates" y espera 3 segundos entre página y página.
- Cada vez que corre descarga su última versión desde la app (`/robot/robot-peru.mjs`), así que se actualiza solo con cada cambio en GitHub.
- La app le indica qué fuentes correr (`fuentes.via = 'robot_peru'`) y qué páginas guardar como muestra para ajustar lectores (`robot_muestras`).

Instalación (una sola vez, en el servidor):

```bash
curl -fsSL https://alerta-remates.inversionesgeneralesakg.workers.dev/robot/instalar.sh | sudo ROBOT_TOKEN=<clave> bash
```

La clave es el secreto `ROBOT_TOKEN` del Worker. Para regenerar el archivo del robot después de cambiar su código: `npm run robot`.
