# AXIS-03 — Encabezados de seguridad y protección contra clickjacking

Hallazgo H-03 de `AUDITORIA_Y_PLAN_DE_MEJORAS.md`. Este documento recoge la política que declara `vercel.json`, la evidencia que justifica cada directiva, lo que se verificó en local y lo que sigue pendiente.

## Estado

| | Estado |
|---|---|
| Encabezados declarados en `vercel.json` | Hecho |
| Flujos legítimos sin violaciones, en Chromium, Firefox y WebKit, con esos encabezados servidos en local | Verificado en local |
| Una página de otro origen no puede incrustar AXIS | Verificado en local |
| **Encabezados efectivos en un despliegue real de Vercel (preview)** | **PENDIENTE. No se realizó.** Desplegar no estaba autorizado en esta tarea |

La protección no debe darse por activa en producción hasta completar la sección [Pendiente](#pendiente-comprobar-en-un-preview-de-vercel-antes-de-producción).

## Política

Una sola regla en `vercel.json`, con `"source": "/(.*)"`, para todas las rutas:

```
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self'; font-src 'self'; connect-src 'self'; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Referrer-Policy: no-referrer
Permissions-Policy: gamepad=(self), accelerometer=(), bluetooth=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), hid=(), magnetometer=(), microphone=(), midi=(), payment=(), serial=(), usb=(), xr-spatial-tracking=()
Cross-Origin-Opener-Policy: same-origin
```

Las claves anteriores de `vercel.json` (`framework`, `buildCommand`, `outputDirectory`) no cambiaron.

No hay ningún origen externo, ni `unsafe-eval`, ni scripts inline, ni `data:`, ni `blob:`. La única relajación es `style-src-attr 'unsafe-inline'`.

## Inventario de lo que carga la aplicación

Obtenido de `src/`, de `dist/` tras `npm run build` y de los propios archivos GLB.

| Recurso | Cómo se carga | Evidencia | Directiva |
|---|---|---|---|
| 2 scripts (`/assets/index-*.js` y, desde AXIS-07, `/assets/rings-*.js`) | `<script type="module" src>` el primero; el segundo con un único `import()` dinámico del mismo origen (`src/app/rings/lazy.ts`), que Vite envuelve con su ayudante de precarga; la lista de dependencias del chunk está vacía, así que el ayudante no crea ningún `<link rel="modulepreload">` y solo llama a `import()` | `dist/index.html`. Sin scripts inline, sin `new Worker`, sin `WebAssembly`, sin `eval` ni `new Function` en el bundle | `script-src 'self'` |
| 1 hoja de estilos (`/assets/index-*.css`) | `<link rel="stylesheet">` | `dist/index.html`. No hay elementos `<style>` en el HTML ni creados por código | `style-src 'self'` |
| 5 atributos `style="…"` escritos en plantillas | el texto fijo de la plantilla `html` se analiza con `innerHTML` de un `<template>` (`src/app/dom.ts`) | `src/app/ui-views.ts:113`, `:136`, `:166`; `src/app/game.ts:535`, `:780` | `style-src-attr 'unsafe-inline'` |
| Estilos puestos desde código (`el.style.width`, `style.setProperty('--map-accent', …)`, etc.) | CSSOM | `game.ts`, `rings-ui.ts` | Ninguna: CSP no restringe el CSSOM |
| 48 fuentes (24 `woff2`, 24 `woff`) | `@font-face` de `@fontsource/*`, empaquetadas en `/assets/` | `url(/assets/…)` en el CSS generado | `font-src 'self'` |
| 4 capturas de mapa (`/rings/*.jpg`) | `<img>` con `img.src` desde código | `src/app/rings/rings-ui.ts:37-40,100` | `img-src 'self'` |
| 2 banderas (`/flags/pr.svg`, `/flags/us.svg`) | `new Image()` y de ahí a una textura de canvas | `src/app/scene.ts:30,376-381` | `img-src 'self'` |
| `/favicon.svg` | `<link rel="icon">` | `index.html` | `img-src 'self'` |
| 2 modelos (`/models/rally.glb`, `/models/box.glb`) | `GLTFLoader.loadAsync` → `fetch` | `src/app/scene.ts:198-203` | `connect-src 'self'` |
| Contenido de los GLB | un único buffer binario embebido; **sin** `images`, sin buffers externos; única extensión `KHR_materials_emissive_strength` | cabecera JSON de cada `.glb` | Sin Draco, Meshopt ni KTX2: no hay workers, wasm, `blob:` ni `data:` |
| Resto de texturas | generadas en `<canvas>` | `scene.ts` | Ninguna: no hay petición |
| Exportación de calibración (JSON) | `URL.createObjectURL(new Blob(…))` en un `<a download>` | `src/app/game.ts:606-615` | Ninguna: una descarga no es una carga de recurso. Comprobado en los tres navegadores |
| Enlaces de créditos a GitHub y BakkesPlugins | `<a target="_blank" rel="noopener">` | `game.ts:791-794` | Ninguna: son navegaciones del usuario a otra pestaña |

APIs del navegador que usa la aplicación: Gamepad (`navigator.getGamepads`, `src/app/controller.ts:95`), teclado, WebGL y `localStorage`. No usa pantalla completa por API, pointer lock, vibración, audio, portapapeles, wake lock, service workers ni sensores.

## Justificación por directiva

### Content-Security-Policy

| Directiva | Por qué |
|---|---|
| `default-src 'self'` | Punto de partida del plan: solo el propio origen. Cubre lo no listado (`media-src`, `manifest-src`, …). |
| `script-src 'self'` | Un único módulo del propio origen. Sin `'unsafe-inline'` ni `'unsafe-eval'`. Prueba: un `<script>` inline no se ejecuta y `eval` / `new Function` lanzan `EvalError` en los tres navegadores. |
| `style-src 'self'` | Una hoja de estilos propia. Prueba: un `<style>` inline no se aplica. |
| `style-src-attr 'unsafe-inline'` | Temporal, por los cinco atributos `style="…"` de las plantillas. Es la opción estrecha: permite atributos `style`, no elementos `<style>`. Ver [más abajo](#por-qué-hace-falta-style-src-attr-unsafe-inline). |
| `img-src 'self'` | JPG y SVG propios. Se probó sin `data:` ni `blob:` y no hizo falta ninguno. |
| `font-src 'self'` | Fuentes empaquetadas. Prueba: las tres familias cargan y ninguna falla. |
| `connect-src 'self'` | `fetch` de los dos GLB. No hay otra conexión (sin telemetría, sin backend). |
| `worker-src 'none'` | No se crea ningún worker. Si AXIS-07 u otra tarea añade uno (por ejemplo un decodificador Draco), esta suite fallará y la directiva deberá abrirse con evidencia. |
| `frame-src 'none'` | La aplicación no incrusta nada. |
| `object-src 'none'` | Requisito del plan. Sin plugins. |
| `base-uri 'none'` | Requisito del plan. No hay `<base>`; las rutas del build son absolutas. |
| `form-action 'none'` | Requisito del plan. No hay formularios. |
| `frame-ancestors 'none'` | Requisito del plan: nadie puede incrustar AXIS. Ver [Supuesto sobre incrustación](#supuesto-sobre-incrustación). |

### Por qué hace falta `style-src-attr 'unsafe-inline'`

Se probó la política sin esa directiva (prueba de control en `tests/e2e/headers-policy.spec.ts`):

- **Firefox** descarta el estilo: la fila de «Restablecer estadísticas» pasa de `margin-top: 8px` a `0px`.
- **Chromium y WebKit** informan la violación (`style-src-attr`, en la línea del bundle que analiza la plantilla) pero conservan el estilo, porque se analizó dentro de un `<template>` y luego se clonó. Es una particularidad de esos motores, no algo en lo que apoyarse.

En los tres hay violaciones, así que sin la directiva no se cumple «sin violaciones CSP». Con ella no hay ninguna.

Para retirarla hay que pasar a clases de `src/style.css` estos cinco atributos, que están en archivos que esta tarea no podía tocar:

| Lugar | Atributo |
|---|---|
| `src/app/ui-views.ts:113` | `style="grid-column:1/-1"` |
| `src/app/ui-views.ts:136` | `style="margin-top:8px"` |
| `src/app/ui-views.ts:166` | `style="margin-top:8px"` |
| `src/app/game.ts:535` | `style="width:100%"` |
| `src/app/game.ts:780` | `style="margin-top:14px"` |

Después se borra `style-src-attr 'unsafe-inline'; ` de `vercel.json`. La prueba de control dejará de encontrar violaciones y habrá que retirarla; la prueba de encabezados exige ya que `'unsafe-inline'` no aparezca en ninguna otra directiva.

Compatibilidad: un navegador antiguo que no conozca `style-src-attr` aplica `style-src 'self'` a esos atributos. El efecto es el descrito para Firefox: se pierden cinco ajustes de margen o ancho, nada funcional.

### Otros encabezados

| Encabezado | Por qué |
|---|---|
| `X-Content-Type-Options: nosniff` | El navegador no reinterpreta el tipo de una respuesta. Exige que el servidor envíe tipos correctos para JS y CSS: comprobar en el preview. |
| `X-Frame-Options: DENY` | Respaldo de `frame-ancestors` para navegadores antiguos. Probado por separado: quitando solo el CSP, el marco sigue bloqueado; quitando los dos, carga. |
| `Referrer-Policy: no-referrer` | Los enlaces de créditos llevan `rel="noopener"`, que no suprime el `Referer`. La aplicación no necesita enviarlo a nadie. |
| `Permissions-Policy` | Mínimo: `gamepad=(self)` y denegadas las capacidades sensibles que la aplicación no usa. `gamepad` es el nombre vigente de la característica. Pantalla completa no se lista porque no se usa por API (el modo de pantalla completa del navegador no depende de esto) y así queda en su valor por defecto. |
| `Cross-Origin-Opener-Policy: same-origin` | Aísla la ventana de otras que la abran. La aplicación no abre ventanas emergentes ni depende de `window.opener`. |

Sobre `Permissions-Policy`:

- En Chromium se comprobó con `document.featurePolicy` que los quince nombres del encabezado son características que el navegador conoce (`features()`), que de ellos solo `gamepad` queda permitido y, como control, que con `gamepad=()` la API lanza `SecurityError`.
- En Firefox y WebKit se comprobó que `navigator.getGamepads()` funciona con el encabezado. No se comprobó que apliquen las denegaciones: su soporte de este encabezado es parcial o inexistente. El encabezado es una reducción adicional, no la defensa principal.

### Lo que no se añadió, y por qué

- **`upgrade-insecure-requests` y HSTS:** Vercel sirve solo por HTTPS y gestiona `Strict-Transport-Security`. Comprobar que llega (sección Pendiente).
- **`report-uri` / `report-to`:** no hay backend que reciba informes.
- **`Cross-Origin-Embedder-Policy` / `Cross-Origin-Resource-Policy`:** la aplicación no necesita aislamiento de origen cruzado (no usa `SharedArrayBuffer`).
- **Trusted Types:** `dom.ts` asigna `innerHTML` en un `<template>` con texto fijo; exigir Trusted Types requiere cambiar ese módulo.
- **Ningún origen externo:** no hay evidencia de que se necesite alguno.

## Servidor de desarrollo

No se añadió ningún encabezado al servidor de desarrollo de Vite ni a `vite preview`. La suite existente (`npm run test:e2e`) sigue corriendo contra `vite preview`, sin cambios en sus tres proyectos; solo se excluyen de ella los archivos `headers*.spec.ts`.

## Verificación local

### Cómo se sirve

`scripts/serve-with-headers.ts` es un servidor estático sin dependencias. Lee `vercel.json` y pone en cada respuesta de `dist/` exactamente los encabezados de las reglas cuyo `source` coincide con la ruta. Rechaza con un error cualquier regla que no sabría aplicar como Vercel (`has`, `missing`, segmentos con nombre como `:path*`), en lugar de ignorarla.

Abre dos orígenes:

| Origen | Contenido |
|---|---|
| `http://127.0.0.1:4328` (`AXIS_HEADERS_PORT`) | `dist/` con los encabezados de `vercel.json` |
| `http://127.0.0.1:4338` (`AXIS_EMBED_PORT`) | `dist/` **sin** encabezados (control), más `/embed/protected` y `/embed/control`: dos páginas que incrustan AXIS en un `<iframe>`, la primera desde el origen protegido y la segunda desde la copia sin encabezados |

### Cómo repetirla

```
npx playwright install        # una vez
npm run test:e2e:headers      # build + servidor + las cuatro specs en Chromium, Firefox y WebKit
```

Usa `playwright.headers.config.ts`. No ejecutarla a la vez que `npm run test:e2e` en la misma copia: las dos reconstruyen `dist/`. En CI corre en el job `End-to-end (Playwright)`, después de la suite general.

Para pasar además toda la suite general (`tests/e2e/*.spec.ts`, las 186 pruebas) contra el servidor con encabezados:

```
AXIS_HEADERS_ALL=1 npm run test:e2e:headers
```

Esas specs no escuchan `securitypolicyviolation`, pero su guardia de consola falla con el error que cada navegador imprime cuando la política bloquea algo. No está en CI: duplica unos minutos de ejecución.

Para mirar a mano: `npm run build && node scripts/serve-with-headers.ts` y abrir las direcciones que imprime.

### Qué comprueba

Cada prueba de flujos falla si el navegador informa una violación, por evento `securitypolicyviolation` o por mensaje de consola de cualquier nivel sobre CSP o Permissions-Policy.

| Archivo | Comprueba |
|---|---|
| `tests/e2e/headers-flows.spec.ts` | Arranque (script, CSS, los dos GLB con 200, las tres familias de fuentes cargadas, WebGL vivo); Ajustes con sus tres pestañas y los estilos de atributo aplicados; cambio de idioma en ambos sentidos y tras recargar; práctica y descarga del JSON de calibración (se lee el archivo y se valida `kind`); una ronda de partida hasta su resultado; modo sin fin; toques de bola con las dos banderas (200) y cada skin; Rings: las cuatro capturas cargadas y una carrera iniciada en cada mapa; selección de los dos coches y vuelo con cada uno; enlaces de créditos |
| `tests/e2e/headers-policy.spec.ts` | Controles: script y `<style>` inline bloqueados y detectados; `eval` y `new Function` rechazados; imagen y script de otro origen bloqueados; política sin `style-src-attr`; Gamepad real (sin el doble de pruebas) bajo `Permissions-Policy`, y control con `gamepad=()` en Chromium |
| `tests/e2e/headers-framing.spec.ts` | La página de otro origen no muestra AXIS (no se pide ningún recurso de la aplicación y el navegador nombra `frame-ancestors`); la misma página sí lo muestra desde la copia sin encabezados; `X-Frame-Options` solo también bloquea |
| `tests/e2e/headers-response.spec.ts` | Encabezados y `Content-Type` en HTML, JS, CSS, los dos GLB, `woff2`, `woff`, JPG, SVG y una ruta inexistente (404); iguales a `vercel.json` y, aparte, contra requisitos escritos en la prueba (solo `'self'` / `'none'`, `'unsafe-inline'` únicamente en `style-src-attr`); el HTML generado no tiene scripts ni estilos inline; el origen de control no envía ninguno |

### Resultado

Ejecución del 2026-12-13 en macOS, con Chromium, Firefox y WebKit de Playwright 1.66:

| Ejecución | Resultado |
|---|---|
| `npm run test:e2e:headers` (21 pruebas por navegador) | 61 pasan, 2 omitidas: el control de `gamepad=()` en Firefox y WebKit, a propósito |
| `AXIS_HEADERS_ALL=1 npm run test:e2e:headers` (suite general y de encabezados, todo bajo la política) | 244 pasan, 5 omitidas: las 2 anteriores y las 3 que la suite general ya omite |
| `npm run test:e2e` (suite general contra `vite preview`, sin cambios) | 183 pasan, 3 omitidas, igual que antes |

No apareció ninguna violación en los flujos legítimos y no hubo que cambiar código de la aplicación.

Notas de las pruebas:

- En Firefox el marco bloqueado contiene una página de error en la que no se puede ejecutar nada; la consulta «¿hay algo de AXIS dentro?» no obtiene respuesta. La prueba lo acota a cinco segundos y acepta «sin respuesta»; la evidencia firme es que no se pidió ningún recurso de la aplicación.
- Playwright evalúa código con privilegios de depurador y Chromium le permite `eval`. Por eso la prueba de `eval` lo invoca desde un temporizador de la página.

### Límites de la verificación local

El servidor local no reproduce lo que Vercel hace por su cuenta: sintaxis completa de `source`, orden y fusión con encabezados propios (`Strict-Transport-Security`, caché), los `Content-Type` que asigna a cada extensión (con `nosniff`, un tipo incorrecto en el JS o el CSS impide cargarlos), su página 404 y la compresión. Tampoco demuestra que Vercel lea esta configuración en el proyecto real.

## Pendiente: comprobar en un preview de Vercel antes de producción

**No realizado.** Lo hace quien tenga acceso al proyecto en Vercel, sobre un despliegue de preview de esta rama, antes de promover a producción.

Sustituir `PREVIEW` por la URL del preview. Si el proyecto tiene activa la protección de despliegues, `curl` recibirá `401` o una redirección al inicio de sesión: usar un enlace compartible o el token de bypass del proyecto, o hacer la comprobación desde las herramientas de desarrollo de un navegador con sesión.

1. Documento HTML:

   ```
   curl -sI https://PREVIEW/ | grep -iE '^(HTTP|content-type|content-security-policy|x-content-type-options|x-frame-options|referrer-policy|permissions-policy|cross-origin-opener-policy|strict-transport-security):'
   ```

   Líneas esperadas (los nombres pueden venir en minúsculas):

   ```
   HTTP/2 200
   content-type: text/html; charset=utf-8
   content-security-policy: default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self'; font-src 'self'; connect-src 'self'; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
   x-content-type-options: nosniff
   x-frame-options: DENY
   referrer-policy: no-referrer
   permissions-policy: gamepad=(self), accelerometer=(), bluetooth=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), hid=(), magnetometer=(), microphone=(), midi=(), payment=(), serial=(), usb=(), xr-spatial-tracking=()
   cross-origin-opener-policy: same-origin
   strict-transport-security: max-age=…        (lo añade Vercel; confirmar que está)
   ```

   Cada encabezado debe aparecer una sola vez. Un `content-security-policy` duplicado o distinto indica otra fuente de configuración (ajustes del proyecto, otra regla).

2. Script, modelo, fuente, imagen y ruta inexistente. Tomar los nombres con hash del propio preview:

   ```
   JS=$(curl -s https://PREVIEW/ | grep -oE '/assets/index-[A-Za-z0-9_-]+\.js' | head -1)
   CSS=$(curl -s https://PREVIEW/ | grep -oE '/assets/index-[A-Za-z0-9_-]+\.css' | head -1)
   FONT=$(curl -s "https://PREVIEW$CSS" | grep -oE '/assets/[A-Za-z0-9_-]+\.woff2' | head -1)
   for p in "$JS" "$CSS" "$FONT" /models/rally.glb /models/box.glb /rings/beach.jpg /flags/pr.svg /no-existe; do
     echo "== $p"
     curl -sI "https://PREVIEW$p" | grep -iE '^(HTTP|content-type|content-security-policy|x-content-type-options|x-frame-options):'
   done
   ```

   Esperado en cada una: las mismas líneas `content-security-policy`, `x-content-type-options: nosniff` y `x-frame-options: DENY`. Estado `200` salvo `/no-existe` (`404`, también con los encabezados). `content-type` obligatorio: `application/javascript` o `text/javascript` para el JS y `text/css` para el CSS; con otro tipo, `nosniff` impediría cargarlos. El de fuentes, GLB e imágenes es informativo (`font/woff2`, `model/gltf-binary`, `image/jpeg`, `image/svg+xml` serían lo habitual): `nosniff` no bloquea esas cargas, y un GLB con `application/octet-stream` no es un fallo.

3. En un navegador, abrir el preview con la consola abierta y recorrer: menú, Ajustes (tres pestañas, cambio de idioma), práctica con exportación de calibración, una ronda de partida, toques de bola, Rings en los cuatro mapas y los dos coches, con un mando conectado. Esperado: ningún mensaje de `Content-Security-Policy` ni de `Permissions-Policy` causado por la aplicación, y el mando responde.

   Salvedad no comprobada: los despliegues de preview de Vercel suelen inyectar su barra de herramientas (scripts y marcos de `vercel.live`). Esta política la bloqueará y la consola lo mostrará. Esa violación es de la inyección de Vercel, no de AXIS: **no** debe resolverse añadiendo `vercel.live` a `vercel.json`. Desactivar la barra en el proyecto o ignorar ese mensaje concreto; producción no la lleva.

4. Incrustación: guardar en local un archivo con `<iframe src="https://PREVIEW/" width="900" height="600"></iframe>`, servirlo (`npx vite preview` no hace falta; basta `python3 -m http.server` en esa carpeta) y abrirlo. Esperado: el marco queda vacío o con el error del navegador, y la consola nombra `frame-ancestors`.

Registrar aquí la fecha, la URL del preview y el resultado cuando se haga.

## Supuesto sobre incrustación

Se bloquean todos los marcos (`frame-ancestors 'none'` y `X-Frame-Options: DENY`), también los del propio origen. No se recibió ninguna preferencia sobre incrustar AXIS en otras webs.

Si surge ese requisito: sustituir `'none'` por la lista explícita de orígenes autorizados (`frame-ancestors https://ejemplo.com`), nunca por `*`, y retirar `X-Frame-Options`, que no admite listas y con `DENY` seguiría bloqueando en navegadores que no entienden `frame-ancestors`. Habría que revisar entonces `Permissions-Policy`, porque `gamepad=(self)` no delega el mando a un marco de otro origen sin `allow="gamepad"` en el `<iframe>`, y `Cross-Origin-Opener-Policy`. Actualizar `tests/e2e/headers-framing.spec.ts` con un origen permitido y otro no.

## Archivos

| Archivo | Cambio |
|---|---|
| `vercel.json` | Clave `headers`. |
| `scripts/serve-with-headers.ts` | Nuevo. Servidor local que aplica `vercel.json`. |
| `playwright.headers.config.ts` | Nuevo. Mismos proyectos que la configuración general, contra ese servidor. |
| `playwright.config.ts` | `testIgnore` para `headers*.spec.ts`. Lo demás, igual. |
| `tests/e2e/headers-*.spec.ts`, `headers-fixtures.ts`, `headers-env.ts` | Nuevos. |
| `package.json` | Script `test:e2e:headers`. |
| `.github/workflows/ci.yml` | Un paso más en el job e2e. |

No hizo falta cambiar `index.html` ni `src/style.css`: el HTML generado no tiene scripts ni estilos inline.
