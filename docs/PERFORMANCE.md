# Rendimiento: carga, CPU y GPU (AXIS-07)

Mediciones de la tarea AXIS-07 (hallazgos H-06 y H-07 de [la auditoría](AUDITORIA_Y_PLAN_DE_MEJORAS.md)), cómo repetirlas y qué cambió. Estado medido el 2026-12-13, con las fases A y B terminadas.

## Resumen

| Criterio de aceptación | Estado | Dato |
| --- | --- | --- |
| Reducir al menos un 20 % el JavaScript gzip necesario para llegar al menú | **No cumplido** | 213,96 kB frente a 231,49 kB en v0.3.0: **−7,6 %**. La meta eran 185,19 kB; faltan 28,77 kB. |
| No empeorar más de un 5 % el p95 de frame en el mismo entorno | **Demostrado en menú y práctica; no concluyente en revisión y Rings** | Ninguna mediana empeora más de un 4 %, pero el ruido entre corridas en revisión y Rings supera el 5 %. Detalle en «Frames antes y después». |
| Veinte ciclos de mapas sin crecimiento sostenido de recursos GPU | **Cumplido** | 226 geometrías, 2 texturas y 15 programas, constantes en seis corridas (tres antes y tres después de separar Rings). |

Por qué no se llega al 20 %: el 80 % del JavaScript del arranque es three.js (núcleo, renderizador WebGL y `GLTFLoader`), y el menú lo necesita porque ya dibuja la escena 3D. Rings entero era el 8,7 % y ya está fuera del arranque. Lo que queda por sacar se detalla en «Qué falta para el 20 %»: haría falta sustituir `GLTFLoader`, cargar el segundo idioma bajo demanda y además separar las pantallas de juego, y eso último no está medido.

La advertencia de Vite por el chunk de más de 500 kB sigue apareciendo (el principal mide 796,79 kB minificado) y no se ha silenciado.

**Hallazgo aparte, sin corregir:** parar y arrancar la app en la misma página deja objetos WebGL sin borrar (4 texturas, 3 framebuffers y 2 o 3 programas por arranque; unos 4 programas desde `feat/mid-poly-scenery`). Ya ocurría antes de separar Rings, no afecta al criterio de los ciclos de mapa y un jugador nunca lo hace; solo las pruebas. Detalle en «Parar y arrancar la app».

Qué entrega la tarea:

- **Fase A:** el arnés de medición (`npm run perf`), las fuentes reducidas al subconjunto latino en woff2 y la carga de modelos con dos peticiones a la vez.
- **Fase B:** Rings separado en un chunk propio que se pide después de mostrar el menú, con estado de carga y reintento; la comparación de frames antes y después; la comprobación de recursos GPU al parar y arrancar la app; y los experimentos que acotan lo que falta.

## Cómo repetir las mediciones

```bash
npm run perf
```

Compila la aplicación dos veces (la build normal en `dist/` y una build de medición en `dist-perf/`), sirve cada una con `vite preview` y lanza Chromium sin cabeza con Playwright. Tarda unos siete minutos. Los resultados quedan en `tests/.artifacts/perf/<etiqueta>/` (`load.json`, `model-load.json`, `rings-open.json`, `frames.json`, `cycles.json`, `restarts.json` y un `summary.md`), y `tests/.artifacts/perf/comparison.md` pone lado a lado la carga de todas las etiquetas medidas. Esa carpeta no se versiona.

| Variable | Por defecto | Para qué |
| --- | --- | --- |
| `AXIS_PERF_PORT` | `4320` | Puerto de la build normal. La build de medición usa el siguiente (`4321`). |
| `AXIS_PERF_LABEL` | `current` | Nombre de la carpeta de resultados. |
| `AXIS_PERF_DIST` | — | Ruta a una build ya hecha (por ejemplo, una versión anterior). Solo se mide la carga: no se compila nada ni se corren los escenarios de frames ni la medición del chunk de Rings. |
| `AXIS_PERF_GL` | `gpu` | `gpu` pide la tarjeta gráfica del equipo, `swiftshader` fuerza WebGL por software (lo que usa la suite e2e), `auto` no pasa ninguna opción (Chromium sin cabeza cae entonces en software). |
| `AXIS_PERF_VSYNC` | activado | `off` deja a Chromium dibujar sin límite de frecuencia. |
| `AXIS_PERF_WARMUP_S` / `AXIS_PERF_MEASURE_S` | `10` / `30` | Segundos de calentamiento y de medición por escenario. |
| `AXIS_PERF_CYCLES` | `20` | Ciclos de cambio de mapa. |
| `AXIS_PERF_RESTARTS` | `10` | Veces que se para y se arranca la app en la comprobación de objetos GPU. |
| `AXIS_PERF_LOAD_RUNS` | `10` | Cargas en frío por condición de red para los tiempos de modelos y del chunk de Rings. |
| `AXIS_PERF_NOTE` | — | Texto libre que se guarda con los resultados. |

Para correr una sola parte se usan los filtros de Playwright: `npm run perf -- --project load` (bytes, modelos y chunk de Rings), `npm run perf -- --project frames` (frames, ciclos y reinicios) o `npm run perf -- -g "model load"`.

Para medir una versión anterior sin tocar el árbol de trabajo:

```bash
mkdir /tmp/axis-v030 && git archive 0982ef0 | tar -x -C /tmp/axis-v030
(cd /tmp/axis-v030 && ln -s "$OLDPWD/node_modules" node_modules && npx vite build)
AXIS_PERF_LABEL=v0.3.0 AXIS_PERF_DIST=/tmp/axis-v030/dist npm run perf
```

Para comparar frames entre dos commits, `AXIS_PERF_DIST` no sirve (solo mide la carga). Se hace una copia de cada commit con `git archive`, se enlaza `node_modules` en cada una y se corre el arnés dentro de cada copia, alternando:

```bash
for i in 1 2 3; do for lado in antes despues; do
  (cd /tmp/axis-$lado && AXIS_PERF_VSYNC=off AXIS_PERF_LABEL=$lado-$i npm run perf -- --project frames)
done; done
```

## Método

El arnés vive en `scripts/perf/` y reutiliza los ayudantes de `tests/helpers/` (localizadores de la app y mando falso: el mando real conectado al equipo no llega a la página).

**Carga** (`load.perf.ts`, sobre la build normal). Contexto nuevo con la caché desactivada. Se registra por CDP cada respuesta hasta que el menú es visible, las fuentes están listas y la red queda en reposo. Para cada recurso se guardan los bytes que viajaron y, calculados desde el cuerpo con `zlib` de Node en sus valores por defecto, su tamaño gzip y brotli. La métrica de aceptación, **JS hasta el menú**, es la suma gzip de todos los `.js` pedidos antes de que el menú aparezca. Se repite con la interfaz en español para comprobar qué fuentes se piden. También se inventaría lo que la build publica, se pida o no.

**Tiempo de modelos** (`load.perf.ts`). Diez cargas en frío por condición. Se mide, con el reloj de la página, desde que sale la primera petición de un `.glb` hasta que el menú es visible (descarga, análisis y montaje de los dos coches y de la arena). Dos condiciones: `localhost` tal cual, y una red sintética fija por CDP (100 ms de latencia, 10 Mbit/s de bajada) para que la parte de red sea visible.

**Chunk de Rings** (`rings-open.perf.ts`, sobre la build normal). Diez cargas en frío por condición de red. Se mide cuánto tarda en pedirse y en llegar el chunk desde que el menú es visible, las tareas largas que aparecen después del menú, y el peor caso de la primera apertura: se pulsa Rings en el mismo instante en que aparece el menú y se cronometra hasta que la pantalla de configuración está en el documento.

**Frames** (`frames.perf.ts`, sobre la build de medición). Un escenario por página nueva: 10 s de calentamiento y 30 s de medición. Se registran los intervalos entre `requestAnimationFrame` (p50, p95, máximo), las tareas largas (`PerformanceObserver`), el tiempo de hilo principal por frame según los contadores de Chromium (`Performance.getMetrics`) y, de `renderer.info`, las llamadas de dibujo y triángulos de cada frame y el número de geometrías, texturas y programas. Con cada escenario se guardan el renderizador WebGL real, el viewport, el DPR, la escala de resolución dinámica al terminar, el agente de usuario y los ajustes guardados de la app.

| Escenario | Qué hace |
| --- | --- |
| `menu` | Menú principal sin tocar. |
| `practice` | Práctica libre con la guía de stick (modo de guía por defecto), sin entrada. |
| `review` | Revisión de una ronda de 2 s fallada: intento y corrección lado a lado, con la reproducción en bucle a 0,5×. |
| `rings-beach`, `rings-ice`, `rings-forest`, `rings-fire` | Rings en cada mapa, nivel 1, con el acelerador pulsado: el coche sale de la plataforma, cae, reaparece y repite. |

**Ciclos de mapa** (`frames.perf.ts`). Tras un ciclo de calentamiento que construye cada mundo y compila cada shader, veinte ciclos por los cuatro mapas cambiando desde la pausa, como lo haría un jugador (80 cambios). Después de cada ciclo se fuerza la recolección de basura y se leen geometrías, texturas, programas y montón de JS. Se marca crecimiento sostenido cuando el valor termina por encima del inicial y toda la segunda mitad queda por encima de toda la primera.

**Parar y arrancar** (`frames.perf.ts`). La app se para y se arranca en la misma página (`window.__axis`), y en cada arranque se juega un momento a Rings en un mapa distinto y se vuelve al menú. `renderer.info` no sirve aquí: cada arranque crea un renderizador nuevo, con sus contadores a cero, sobre el mismo contexto WebGL. Por eso se cuentan los objetos WebGL vivos en el propio contexto, envolviendo sus `create*` y `delete*`: lo que la página creó y no borró.

### La sonda de medición

`renderer.info` no es accesible desde fuera en el bundle minificado. La build de medición se compila con `VITE_PERF=1` y lleva una sonda de solo lectura (`src/app/perf-probe.ts`) que expone `window.__axisPerf`. Su única llamada, en `scene.ts`, está detrás de `import.meta.env.VITE_PERF`, así que la build normal elimina el módulo entero. El arnés lo comprueba en cada ejecución: falla si `__axisPerf` aparece en `dist/` o falta en `dist-perf/`.

Un frame de la app dibuja varias vistas y three.js pone sus contadores a cero en cada `render()`. La sonda desactiva ese reinicio y el arnés lee y reinicia una vez por frame, de modo que las cifras cubren el frame completo. Los bytes se miden siempre sobre la build normal.

## Entorno

| | |
| --- | --- |
| Equipo | Apple M5 Pro, 18 núcleos, 24 GB, macOS (Darwin 27.0.0 arm64) |
| Navegador | Chromium 160.0.8195.19 de Playwright, sin cabeza |
| WebGL | ANGLE sobre Metal (Apple M5 Pro), WebGL 2 |
| Viewport y DPR | 1280×800, DPR 1 |
| Ajustes de la app | Los de fábrica (nada guardado) |
| Node | v22.23.5 |

## Advertencias

- **Los tiempos de frame solo son comparables dentro del mismo equipo y las mismas condiciones** (motor WebGL, viewport, DPR, carga de la máquina). No son los de un jugador real.
- **La máquina no estuvo libre del todo.** Durante las seis corridas de frames la media de carga estuvo entre 3 y 5 con 18 núcleos, porque había otros trabajos en el equipo. La carga con la que terminó cada corrida está en su `frames.json`.
- **Con vsync activado, un equipo que va sobrado da 16,7 ms en todo.** Por eso la comparación se hizo con `AXIS_PERF_VSYNC=off`. Sin vsync los frames duran entre 1 y 3 ms, y el reloj de la página solo resuelve 0,1 ms: un paso del reloj ya es un 4 % del p95. El hilo principal por frame no tiene ese límite.
- **La resolución dinámica esconde parte de una ralentización.** La app baja la resolución cuando los frames se alargan. La escala final se guarda con cada escenario; dos corridas con escalas distintas no se comparan. En todas las corridas de este documento la escala fue 1.
- **Sin opciones, Chromium sin cabeza dibuja por software** (SwiftShader). Ahí la escala de resolución cae a 0,5 y la revisión baja a unos 11 fps. Sirve como peor caso, no como referencia.
- **Los bytes, las peticiones y los contadores del renderizador no dependen de la carga** de la máquina y son definitivos.
- **«En el cable» es lo que envía `vite preview`**, que comprime con gzip el HTML, el JS y el CSS, pero no los modelos ni las fuentes. No se ha comprobado qué comprime el alojamiento de producción.
- **El gzip de este documento no coincide exactamente con el que imprime Vite.** Para el chunk principal Vite da 233,14 kB (v0.3.0), 237,53 kB (antes de separar Rings) y 215,49 kB (ahora); el arnés, 231,49, 235,87 y 213,96 kB. Las comparaciones usan siempre la cifra del arnés. La build de v0.3.0 rehecha para medir reproduce exactamente los 850,99 kB y 233,14 kB de la versión publicada.
- **«JS hasta el menú» cuenta solo los scripts pedidos antes de que el menú sea visible.** El chunk de Rings se pide después, en un momento ocioso, y se guarda aparte (`jsAfterMenu`). No hace falta para llegar al menú, pero el navegador lo descarga igualmente poco después: el total de JavaScript que acaba bajando una sesión es 240,54 kB gzip, algo más que antes de separar (235,87 kB), por el coste de tener dos archivos.

## Resultados de carga

Cuatro builds: la versión v0.3.0 (`0982ef0`), la rama antes de AXIS-07 (`2a6415c`), la rama tras la fase A (`e697b82`) y la rama tras la fase B.

| | v0.3.0 | Antes de AXIS-07 | Tras la fase A | Tras la fase B | Fase B frente a v0.3.0 | Fase B frente a fase A |
| --- | --- | --- | --- | --- | --- | --- |
| **JS hasta el menú, gzip** | 231,49 kB | 235,76 kB | 235,87 kB | **213,96 kB** | **−7,6 %** (meta: −20 %, 185,19 kB) | −9,3 % |
| JS hasta el menú, minificado | 851,00 kB | 860,09 kB | 860,34 kB | 796,79 kB | −6,4 % | −7,4 % |
| JS hasta el menú, brotli | — | — | — | 176,43 kB | — | — |
| Archivos JS hasta el menú | 1 | 1 | 1 | 1 | — | — |
| JS pedido después del menú, gzip | 0 | 0 | 0 | 26,58 kB (1 archivo) | — | — |
| CSS, gzip (minificado) | 9,47 kB (46,23) | 9,55 kB (46,55) | 8,60 kB (39,27) | 8,60 kB (39,27) | −9,2 % | igual |
| Peticiones hasta el menú | 10 | 10 | 10 | 10 | — | — |
| Transferencia total hasta el menú, en el cable | 1172,60 kB | 1176,95 kB | 1176,10 kB | 1154,17 kB | −1,6 % | −1,9 % |
| Fuentes descargadas | 5 / 99,20 kB | 5 / 99,20 kB | 5 / 99,20 kB | 5 / 99,20 kB | igual | igual |
| Fuentes publicadas en la build | 48 / 576,25 kB | 48 / 576,25 kB | 5 / 97,60 kB | 5 / 97,60 kB | −43 archivos, −478,65 kB | igual |
| Modelos (2 `.glb`), sin comprimir | 830,03 kB | 830,03 kB | 830,03 kB | 830,03 kB | igual | igual |

Reparto de la transferencia hasta el menú tras la fase B (en el cable): modelos 830,58 kB (72 %), JS 214,49 kB (19 %), fuentes 99,20 kB (9 %), CSS 8,96 kB, HTML 0,94 kB. Si el alojamiento comprimiera también los modelos con gzip serían 316,67 kB.

### Qué se carga y cuándo

| Archivo | Tamaño (minificado / gzip) | Contenido | Cuándo se pide |
| --- | --- | --- | --- |
| `assets/index-*.js` | 796,79 kB / 213,96 kB | three.js, `GLTFLoader`, la escena, el menú, las pantallas de partida, práctica y revisión, los ajustes y los dos idiomas | Con la página, antes del menú |
| `assets/rings-*.js` | 76,56 kB / 26,58 kB | `src/app/rings/` (mundo, decorados, temas, interfaz de Rings) y `src/core/rings/` (simulación, recorridos, vuelo, colisiones) | Después de mostrar el menú, cuando el navegador queda ocioso (`requestIdleCallback`, o un temporizador de 200 ms donde no existe, como en Safari). Si el jugador abre Rings antes, en ese momento |

El chunk de Rings importa del principal lo que comparten (three.js, los textos, el almacenamiento), así que no duplica nada y no hay más archivos. No se ha añadido ninguna configuración de troceado ni `vite.config.ts`.

Medido con diez cargas en frío por condición (media de carga de la máquina cercana a 3):

| | `localhost` | Red sintética (100 ms, 10 Mbit/s) |
| --- | --- | --- |
| Del menú visible a la petición del chunk, mediana | 23,2 ms | 22,9 ms |
| Del menú visible al chunk recibido, mediana (mín.–máx.) | 25,2 ms (24,9–26,9) | 176,5 ms (174,8–178,2) |
| Tareas largas después del menú, en las diez cargas | 0 | 0 |
| Peor caso: Rings pulsado al aparecer el menú → configuración en pantalla, mediana (mín.–máx.) | 24,9 ms (24,5–29,7) | 186,1 ms (180,6–188,8) |

### Tiempo de carga de modelos

Mediana de 10 cargas en frío, alternando antes y después de la fase A tres veces seguidas con la máquina tranquila (media de carga cercana a 3). Se muestran las tres medianas de cada lado.

| Primera petición de modelo → menú visible | Antes (secuencial) | Fase A (dos a la vez) | Diferencia |
| --- | --- | --- | --- |
| `localhost` | 63,2 / 63,7 / 62,9 ms | 49,3 / 45,3 / 47,7 ms | unos −16 ms (−25 %) |
| Red sintética (100 ms, 10 Mbit/s) | 918,4 / 910,6 / 915,7 ms | 767,8 / 789,2 / 770,9 ms | unos −139 ms (−15 %) |

Desde la navegación hasta el menú, en las mismas corridas (media de las tres medianas): de 125 ms a 112 ms en `localhost` y de 1416 ms a 1263 ms en la red sintética. Con solo dos modelos la ganancia es pequeña, como se esperaba. v0.3.0 dio 63,1 ms y 913 ms en una corrida suelta, igual que «antes».

Tras la fase B, una corrida suelta con la máquina cargada (media de carga 11) dio 40,1 ms en `localhost` y 791,4 ms en la red sintética, y 100 ms y 1279 ms desde la navegación. No es una comparación controlada con la fase A: solo indica que separar Rings no ha empeorado el arranque. La causa de la diferencia en `localhost` no se ha medido.

## Efecto de cada cambio

| Cambio | Efecto medido |
| --- | --- |
| **Rings en un chunk aparte, pedido tras el menú** (`src/app/rings/lazy.ts`) | **−21,91 kB gzip de JS hasta el menú (−9,3 % frente a la fase A, −7,6 % frente a v0.3.0)**; −63,55 kB minificado. El chunk separado pesa 26,58 kB gzip. |
| `formatRingsTime` en un módulo propio (`src/core/rings/format.ts`) | Condición del cambio anterior: mientras vivía en `sim.ts`, el menú arrastraba todo `core/rings`. En el experimento de la fase A, separar Rings sin moverlo daba 224,19 kB en vez de 214,56 kB: unos 9,6 kB gzip de diferencia. |
| **Fuentes: solo subconjunto latino, solo woff2** (`src/fonts.css`) | La build publica 5 fuentes en vez de 48 (−478,65 kB). El CSS baja 7,28 kB minificado (0,95 kB gzip). **Los bytes que descarga el navegador casi no cambian** (solo el CSS): gracias a `unicode-range` ya pedía únicamente los cinco woff2 latinos. |
| **Modelos: dos peticiones a la vez** (`Scene3D.load` en `scene.ts`) | Unos −16 ms en `localhost` y −139 ms con 100 ms de latencia. Cuesta 0,25 kB de JS minificado (0,11 kB gzip). |
| Sonda de medición | 0 bytes en la build normal (comprobado en cada ejecución del arnés). |
| Importaciones con nombre de `three` en vez de `import * as THREE` | **Descartado: 0 bytes de diferencia** (860,33 kB en ambos casos). Rolldown ya elimina lo que no se usa con la importación de espacio de nombres. |
| `build.target` (`esnext`, `es2022`) | **Descartado: 0 bytes de diferencia.** No se ha creado `vite.config.ts`. |
| Constructores procedurales de coches (`cars.ts`, `car-geometry.ts`) | Ya estaban fuera del bundle (comprobado: sus cadenas no aparecen). Nada que hacer. |

La separación real da 213,96 kB, un poco mejor que los 214,56 kB del experimento de la fase A, y en un solo archivo de arranque en lugar de cuatro: al quedar una única importación dinámica, Rolldown ya no reparte lo compartido en chunks propios.

### Rings bajo demanda: cómo funciona y qué cambia para el jugador

- La app guarda desde el arranque un sustituto (`createLazyRings`) que cumple la misma interfaz que el modo real. Mientras el código no ha llegado no hay carrera, ni frame, ni HUD de Rings, así que el bucle de frames, las vistas 3D y el menú no necesitan preguntar si Rings está cargado.
- **Primera apertura.** Lo normal es que el chunk ya esté: se pide unos 23 ms después de aparecer el menú. Si el jugador abre Rings antes de que llegue, la tarjeta de Rings muestra «Cargando…» con el botón Volver, y pasa sola a la configuración cuando llega. En la red sintética de 100 ms ese peor caso son unos 186 ms.
- **Si el chunk falla.** La tarjeta muestra el mismo texto y el mismo botón Reintentar que la carga inicial (`load.failed`, `load.retry`; no hay textos nuevos). Reintentar vuelve a pedirlo, y cerrar y abrir Rings de nuevo también. El resto de la app sigue funcionando. Un fallo de la precarga en segundo plano no muestra nada ni escribe en la consola; el fallo solo se registra cuando el jugador lo pidió. Los tres motores de la suite (Chromium, Firefox, WebKit) vuelven a pedir un `import()` que falló: está probado en `tests/e2e/rings-load.spec.ts`.
- **Parar la app durante la descarga** (`dispose`) no crea el modo cuando el chunk llega después, ni toca el arranque siguiente. La precarga pendiente se cancela con el `Scope` (`Scope.idle`).
- **CSP.** El chunk se carga con `import()` del mismo origen y pasa con `script-src 'self'`: `npm run test:e2e:headers` abre Rings y corre en los cuatro mapas bajo las cabeceras de producción sin ninguna violación. El ayudante de precarga de Vite no inserta ningún `<link>` porque el chunk no tiene dependencias propias.
- **La carga inicial no cambia:** mismo progreso (`n/3`), mismo reintento y misma selección de coche.
- **Límite conocido: pestañas abiertas durante un despliegue.** El nombre del chunk lleva un hash. Si se publica una versión nueva mientras alguien tiene la app abierta sin haber cargado Rings, su petición del chunk antiguo puede fallar y Reintentar no lo arregla: hay que recargar la página. Antes de separar esto no podía pasar. En la práctica la ventana es de milisegundos, porque el chunk se pide justo después del menú.

Pruebas: `tests/dom/app-lifecycle.test.ts` (una sola descarga y un solo modo por arranque, apertura antes de que llegue, fallo y reintento, fallo silencioso en segundo plano, parada durante la descarga, cinco arranques seguidos), `tests/dom/lifecycle.test.ts` (`Scope.idle`) y `tests/e2e/rings-load.spec.ts` (el chunk real retenido, rechazado y reintentado en los tres navegadores).

### Fuentes: qué se comprobó

- **Rangos.** Todos los caracteres de los textos en inglés y español que estas familias pueden dibujar están en el subconjunto `latin` (incluidos á é í ó ú ñ ¡ ¿ º ° · × ½ – — ’ … › ↑ ↓ −). `src/fonts.css` declara las cinco caras con el mismo `unicode-range` que publica @fontsource para `latin`, para que nada cambie de fuente.
- **Símbolos fuera del rango.** ← → ↖ ↗ ↘ ↙ ∞ □ △ ○ ● ▴ ▾ ★ ☆ ✓ ✕ no estaban en ningún subconjunto de los que se cargaban: ya salían de fuentes del sistema (en macOS, Zapf Dingbats, Menlo y la fuente del sistema) y siguen saliendo de ahí.
- **Pesos.** Se mantienen los cinco que ya se cargaban: Saira Condensed 500 y 700, IBM Plex Sans 400 y 600, IBM Plex Mono 500. Ninguno sobra. La hoja de estilos pide además Saira 600, Plex Sans 500 y 700 y Plex Mono 600, que el navegador resuelve con el peso cargado más cercano, igual que antes. Añadirlos cambiaría el aspecto y sumaría bytes.
- **woff2.** Los tres motores de la suite (Chromium, Firefox, WebKit) cargan las cinco caras woff2. No hace falta woff. La prueba de cabeceras (`tests/e2e/headers-response.spec.ts`) pedía un `.woff` que la build ya no publica y fallaba desde la fase A; ahora comprueba que solo hay woff2.
- **Comparación visual.** Once pantallas (menú, los tres paneles de ajustes, coches, créditos, práctica, pausa de partida, menú de Rings, selector de nivel de Rings y HUD de Rings) en inglés y español, antes y después, en los tres motores, con los lienzos 3D ocultos y las animaciones paradas. En Chromium la lista de fuentes realmente usadas por pantalla (`CSS.getPlatformFontsForNode`) es idéntica en las 22. Los píxeles son idénticos en 20 de 22 en Firefox y WebKit. Las diferencias no son de fuentes: la pausa de partida muestra el reloj de la ronda, que también cambia entre dos capturas de la misma build, y el menú de Rings difirió en Chromium en 13 píxeles del borde de una miniatura, de forma intermitente.
- **Límite conocido.** Un texto que venga de fuera con caracteres no latinos (por ejemplo, el nombre de un mando en cirílico) se dibuja ahora con una fuente del sistema.

### Modelos: qué se conserva

- Las peticiones salen en el orden de `CAR_KINDS` y hay como mucho dos en vuelo.
- El progreso sigue contando recursos terminados (`n/3`).
- Un modelo que llegó se conserva aunque otro falle: Reintentar pide solo lo que falta. Tras un fallo no se inicia ningún modelo más, se espera a los que están en vuelo y se lanza un único error por intento.
- Cambio de comportamiento: si falla el primer modelo, el segundo ahora sí se pide y se conserva (antes ni se pedía).
- `tests/e2e/load.spec.ts` cubre los casos anteriores y dos nuevos: falla el primero mientras carga el segundo, y las dos peticiones están en vuelo a la vez.

## Frames antes y después de separar Rings

«Antes» es la rama tras la fase A (`e697b82`) y «después» la rama con Rings separado (`fc19353`), cada una compilada en su propia copia. Tres corridas de cada lado, alternadas (antes, después, antes, después…), con `AXIS_PERF_VSYNC=off` y GPU real. Media de carga de la máquina al terminar cada corrida: antes 4,1 / 3,8 / 3,8; después 3,2 / 3,8 / 3,9. La escala de resolución dinámica fue 1 en todos los escenarios de las seis corridas.

**Regla de decisión, fijada antes de mirar los datos.** Por escenario, con la mediana de las tres corridas de cada lado y la dispersión como (máximo − mínimo) / mediana:

- «no empeora más de un 5 %» si la mediana de después es como mucho un 5 % mayor que la de antes **y** la dispersión de ambos lados es menor del 5 % **y** la escala de resolución es la misma;
- «empeora» si la corrida más rápida de después es más de un 5 % más lenta que la más lenta de antes;
- en cualquier otro caso, no concluyente.

**p95 del intervalo entre frames (ms).** El reloj resuelve 0,1 ms, así que un paso es un 4 %.

| Escenario | Antes (3 corridas) | Después (3 corridas) | Mediana antes → después | Diferencia | Dispersión antes / después | Resultado |
| --- | --- | --- | --- | --- | --- | --- |
| menu | 2,5 / 2,5 / 2,6 | 2,5 / 2,5 / 2,5 | 2,5 → 2,5 | 0 % | 4,0 % / 0 % | no empeora |
| practice | 2,5 / 2,6 / 2,6 | 2,5 / 2,6 / 2,5 | 2,6 → 2,5 | −3,8 % | 3,8 % / 4,0 % | no empeora |
| review | 3,2 / 3,0 / 3,2 | 3,1 / 3,1 / 3,3 | 3,2 → 3,1 | −3,1 % | 6,3 % / 6,5 % | no concluyente |
| rings-beach | 2,5 / 2,5 / 2,5 | 2,5 / 2,5 / 2,7 | 2,5 → 2,5 | 0 % | 0 % / 8,0 % | no concluyente |
| rings-ice | 2,5 / 2,5 / 2,5 | 2,5 / 2,5 / 2,7 | 2,5 → 2,5 | 0 % | 0 % / 8,0 % | no concluyente |
| rings-forest | 2,5 / 2,5 / 2,5 | 2,5 / 2,5 / 2,7 | 2,5 → 2,5 | 0 % | 0 % / 8,0 % | no concluyente |
| rings-fire | 2,6 / 2,5 / 2,5 | 2,5 / 2,6 / 2,7 | 2,5 → 2,6 | +4,0 % | 4,0 % / 7,7 % | no concluyente |

**Hilo principal por frame (ms), de los contadores de Chromium.**

| Escenario | Antes (3 corridas) | Después (3 corridas) | Mediana antes → después | Diferencia | Dispersión antes / después | Resultado |
| --- | --- | --- | --- | --- | --- | --- |
| menu | 1,32 / 1,34 / 1,35 | 1,32 / 1,33 / 1,32 | 1,34 → 1,32 | −0,9 % | 2,3 % / 0,8 % | no empeora |
| practice | 1,38 / 1,44 / 1,41 | 1,38 / 1,38 / 1,37 | 1,41 → 1,38 | −2,3 % | 4,5 % / 0,7 % | no empeora |
| review | 1,95 / 1,80 / 2,12 | 1,91 / 1,95 / 2,10 | 1,95 → 1,95 | +0,2 % | 16,4 % / 9,4 % | no concluyente |
| rings-beach | 1,28 / 1,28 / 1,28 | 1,27 / 1,29 / 1,38 | 1,28 → 1,29 | +0,4 % | 0,6 % / 8,5 % | no concluyente |
| rings-ice | 1,33 / 1,32 / 1,31 | 1,30 / 1,32 / 1,39 | 1,32 → 1,32 | +0,2 % | 1,8 % / 7,1 % | no concluyente |
| rings-forest | 1,31 / 1,31 / 1,31 | 1,31 / 1,33 / 1,40 | 1,31 → 1,33 | +1,4 % | 0,4 % / 6,6 % | no concluyente |
| rings-fire | 1,36 / 1,34 / 1,32 | 1,34 / 1,35 / 1,41 | 1,34 → 1,35 | +0,6 % | 2,6 % / 5,0 % | no concluyente |

**p50 del intervalo entre frames (ms).** Mediana de las tres corridas, antes → después: menu 1,3 → 1,3; practice 1,3 → 1,3; review 1,6 → 1,6; rings-beach 1,2 → 1,2; rings-ice 1,3 → 1,2; rings-forest 0,7 → 0,7; rings-fire 1,3 → 1,3. Con frames de 1 ms y un reloj de 0,1 ms la dispersión entre corridas va del 0 % al 50 %, así que el p50 no decide nada.

**Lo que no depende del ruido** salió idéntico en las seis corridas, antes y después:

| Escenario | Llamadas de dibujo | Triángulos | Geometrías | Texturas | Programas | Tareas largas | Frames de más de 50 ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| menu | 200 | 40 406 | 132 | 2 | 7 | 0 | 0 |
| practice | 198 | 40 214 | 132 | 2 | 7 | 0 | 0 |
| review | 584 | 122 378 | 133 | 2 | 10 | 0 | 0 |
| rings-beach | 141 | 44 514 | 169 | 2 | 11 | 0 | 0 |
| rings-ice | 168 | 43 946 | 196 | 2 | 11 | 0 | 0 |
| rings-forest | 181 | 66 874 | 207 | 2 | 12 | 0 | 0 |
| rings-fire | 187 | 66 454 | 209 | 2 | 12 | 0 | 0 |

**Conclusión.**

- **Menú y práctica: demostrado** que el p95 no empeora más de un 5 % (ni el hilo principal).
- **Revisión y los cuatro mapas de Rings: no concluyente** con la regla fijada. Ninguna mediana empeora más de un 4 % en p95 ni más de un 1,4 % en hilo principal, y en ningún escenario se cumple la condición de «empeora». Pero la tercera corrida de «después» salió entre un 5 % y un 8 % más lenta que las otras dos en los cuatro mapas, y con esa dispersión una regresión del 5 % no se distinguiría del ruido. La revisión varía más de un 6 % entre corridas en los dos lados.
- No hay un mecanismo por el que separar Rings cambie el coste de un frame: el código de Rings que corre es el mismo, se dibuja lo mismo (tabla anterior) y lo único nuevo en el camino de cada frame es una llamada de delegación en el sustituto. Eso es un argumento, no una medición.
- Para cerrarlo haría falta repetir las corridas con la máquina sin ningún otro trabajo.

Otras observaciones de estas corridas:

- La **revisión** es el escenario más caro en dibujo: 584 llamadas y 122 000 triángulos por frame, casi el triple que el menú, porque dibuja el coche dos veces en dos vistas. Aun así, sin vsync va a más de 500 fps en este equipo. No se ha perfilado más: ningún escenario tuvo una sola tarea larga ni un frame de más de 50 ms, así que el perfil no señala asignaciones por frame ni consultas DOM que justifiquen tocarlas.
- **Coste de las recomendaciones de la guía.** La app ya lo mide (media móvil, visible en Ajustes › Controles) y el arnés lo lee al terminar el escenario de práctica: 0,68 ms por recomendación, unas diez veces por segundo.
- En los escenarios de Rings el coche cayó y reapareció entre 8 y 15 veces durante los 40 s, así que la simulación, la cámara y los avisos trabajan todo el rato.

## Recursos GPU

### Ciclos de mapa

Veinte ciclos por los cuatro mapas (80 cambios) tras el calentamiento. Las seis corridas (tres antes y tres después de separar Rings) dieron lo mismo en GPU:

| Recurso | Primero | Último | Mín. | Máx. | Crecimiento sostenido |
| --- | --- | --- | --- | --- | --- |
| Geometrías | 226 | 226 | 226 | 226 | no |
| Texturas | 2 | 2 | 2 | 2 | no |
| Programas | 15 | 15 | 15 | 15 | no |
| Montón de JS, antes | 9,62–10,04 MB | 10,52–10,53 MB | 9,62 MB | 10,94 MB | no |
| Montón de JS, después | 9,67–10,17 MB | 10,49–10,65 MB | 9,67 MB | 10,85 MB | no |

Los recursos GPU no crecen: el criterio de aceptación de los veinte ciclos se cumple antes y después. El montón de JS sube entre 0,5 y 0,9 MB a lo largo de los veinte ciclos, igual en los dos lados, y con el criterio del arnés no cuenta como crecimiento sostenido. No hay fuga de GPU que corregir en los cambios de mapa (coincide con H-07: «no se confirmó una fuga GPU»).

### Parar y arrancar la app

Diez paradas y arranques seguidos tras el calentamiento, con una carrera de Rings en cada arranque. Objetos WebGL creados y no borrados, contados en el contexto:

| Objeto | Primero | Último | Mín. | Máx. | Crecimiento sostenido | Con la app parada |
| --- | --- | --- | --- | --- | --- | --- |
| Buffers | 586 | 588 | 432 | 593 | no | 15 |
| Texturas | 22 | 62 | 22 | 62 | **sí** | 60 |
| Programas | 19 | 44 | 19 | 44 | **sí** | 35 |
| Vertex arrays | 252 | 250 | 212 | 252 | no | 0 |
| Framebuffers | 51 | 81 | 51 | 81 | **sí** | 45 |
| Montón de JS | 10,37 MB | 12,01 MB | 10,37 MB | 12,01 MB | **sí** | 10,36 MB |

**Aquí sí hay crecimiento:** cada parada y arranque deja 4 texturas, 3 framebuffers y 2 o 3 programas sin borrar. No lo introduce la separación de Rings: la misma comprobación sobre la rama tras la fase A (`e697b82`) da exactamente los mismos números de objetos WebGL (la tabla es idéntica salvo el montón de JS, 10,43 → 12,01 MB). Se ha visto ahora porque la comprobación es nueva. Una corrida de diagnóstico (pilas de creación de los objetos que sobreviven a `dispose`) apunta al origen:

- **Las 4 texturas y los 3 framebuffers** los crea three.js al construir cada `WebGLRenderer` (sus texturas vacías por tipo y sus framebuffers internos) y `renderer.dispose()` no los borra. Cada arranque crea un renderizador nuevo sobre el mismo lienzo.
- **Los 2 o 3 programas** son de materiales iluminados de la app (se ve por sus uniformes de luces). Es coherente con los materiales que `dispose` deja vivos a propósito porque se guardan para toda la sesión (`userData.shared`): el renderizador nuevo compilaría otro programa para ellos y el del anterior no se liberaría. No se ha comprobado material por material.

**Alcance real:** un jugador nunca para y arranca la app; solo lo hacen las pruebas (`window.__axis`). No afecta al criterio de los veinte ciclos de mapa. No se ha corregido en esta tarea. Las correcciones posibles son reutilizar el mismo `WebGLRenderer` entre arranques, o llamar a `dispose()` también sobre los materiales compartidos al parar (three.js los vuelve a compilar al usarlos); las dos tocan `Scene3D.dispose`, que es de AXIS-06.

## De qué está hecho el JavaScript del arranque

Reparto del chunk principal minificado (796,8 kB) por módulo de origen, a partir del mapa de fuentes de una build de prueba. El gzip es el de cada parte comprimida por separado, así que orienta pero no suma el total.

| Parte | Minificado | % | gzip aislado |
| --- | --- | --- | --- |
| three.js (núcleo y renderizador WebGL) | 588,4 kB | 73,8 % | 144,9 kB |
| `GLTFLoader` y otras utilidades de `three/addons` | 48,0 kB | 6,0 % | 14,0 kB |
| `i18n.ts` (los dos idiomas, incluidos los textos de Rings) | 27,7 kB | 3,5 % | 9,4 kB |
| `scene.ts` | 19,9 kB | 2,5 % | 7,2 kB |
| `ui-views.ts` (menú, ajustes) | 10,8 kB | 1,4 % | 3,3 kB |
| `controller.ts` | 8,8 kB | 1,1 % | 3,2 kB |
| `core/guide.ts` (lo usa el coche del menú) | 7,3 kB | 0,9 % | 3,4 kB |
| `actions.ts` | 7,1 kB | 0,9 % | 2,5 kB |
| `store-decode.ts` | 6,6 kB | 0,8 % | 2,6 kB |
| Pantallas que no se ven en el menú (pausa y demás overlays, HUD, tarjetas, práctica, revisión, modos, `core/touch`, `core/rounds`, `core/roundsim`) | unos 38 kB | 4,8 % | unos 15 kB |
| Lo que queda de Rings en el arranque (`rings/lazy.ts`, `core/rings/constants.ts`, `core/rings/format.ts`, `modes/rings.ts`) | 3,0 kB | 0,4 % | 1,7 kB |
| Resto de la app | unos 30 kB | 3,7 % | — |

El 80 % es three.js con su cargador. Todo el código propio de la app suma unos 160 kB minificados.

## Qué falta para el 20 %

Faltan 28,77 kB gzip. Lo que se ha medido o estimado, sin aplicar nada de ello:

| Palanca | Ahorro gzip | Cómo se obtuvo | Riesgo |
| --- | --- | --- | --- |
| Sustituir `GLTFLoader` por un lector mínimo de los `.glb` propios | hasta 19,1 kB | Medido en la fase A con un sustituto vacío: es una cota superior. Un lector real costaría 1–2 kB. | Medio: los `.glb` los genera `npm run cars`, pero hay que cubrir materiales y nombres de malla. Cambia `scene.ts`. No se ha hecho en esta pasada por ese riesgo: queda a decisión del responsable. |
| Cargar bajo demanda el idioma que no se usa | 4,48 kB | Medido sobre la fase B con el diccionario español vacío (213,96 → 209,48 kB): cota superior. | Bajo-medio: el cambio de idioma pasa a ser asíncrono y quien use el idioma diferido espera una petición más antes de ver el menú. |
| Mover los textos de Rings al chunk de Rings | 2,17 kB (cerca de 1,1 kB si además se difiere un idioma) | Medido sobre la fase B quitando las 134 entradas `rings.*` de los dos diccionarios: cota superior. | Bajo-medio: parte el tipo `Key` y el diccionario en dos. El menú usa algunos de esos textos (nombre de mapa y de modo), que tendrían que quedarse. |
| Separar las pantallas de juego (partida, práctica, revisión, ajustes) | unos 12 kB | **Estimado**, no medido: suma del gzip aislado de esos módulos (unos 15 kB) con un descuento por contexto. | Alto: `actions.ts` las importa todas de forma estática y cada botón pasaría a ser asíncrono. Es otra refactorización como la de Rings, pero sobre el camino principal del juego. |

Sumas:

| Combinación | JS hasta el menú, gzip | Frente a v0.3.0 |
| --- | --- | --- |
| Hoy | 213,96 kB | −7,6 % |
| + idioma diferido | 209,48 kB (medido) | −9,5 % |
| + `GLTFLoader` sustituido (lector real de 1–2 kB) | unos 192 kB | unos −17 % |
| + textos de Rings | unos 191 kB | unos −17,5 % |
| + pantallas de juego separadas | unos 179 kB | unos −23 % |

La meta solo se alcanzaría aplicando las cuatro palancas, y la última no está medida. Sin tocar three.js no hay otra fuente de ahorro: el renderizador y el núcleo son 144,9 kB gzip que el menú necesita para dibujar. La recomendación es decidir primero si el lector de `.glb` merece el riesgo, porque sin él la suma de las otras tres se queda en torno al 15 %.

## Mejora gráfica (rama `feat/graphics-pass`, 2026-12-30)

Oclusión ambiental, mapa de rugosidad, sombra suave, gradación de color y modelos más redondos, con la condición de no perder rendimiento frente a `main` (`bfbe97b`). No hay post-procesado: ninguna pasada a pantalla completa ni búfer intermedio.

| Efecto | Cómo se hace | Coste por frame |
| --- | --- | --- |
| Oclusión ambiental | Horneada en los colores de vértice: los coches al exportarlos (`scripts/bake-ao.ts`), el escenario al construirse. Bajo el coche, un parche en la plataforma | Una llamada de dibujo (el parche) |
| Rugosidad | Una textura de ruido de 128 px generada en código (`surface-maps.ts`) | Una lectura de textura |
| Sombra suave | Un mapa de 512 px ceñido al coche, que proyecta una silueta simplificada | Una llamada de dibujo y cinco lecturas donde puede caer |
| Gradación de color | Dentro del shader de los materiales iluminados (`grade.ts`) | Unas pocas operaciones por píxel |

Lo que lo compensa: cada coche se une por material (de unas 80 mallas a un par de docenas), el coche fantasma se dibuja en una pasada y no en dos, el suelo y las plataformas se dibujan al final de lo opaco, y los aros lejanos llevan menos triángulos que antes. Con la resolución dinámica en 0,6 o menos se apagan la sombra proyectada, la rugosidad de suelo y plataformas y el detalle fino de los aros. «Efectos gráficos», en Ajustes › Interfaz, fuerza ese mismo modo a mano.

Coste de un frame completo, con `readPixels` para esperar a la GPU, resolución fija (escala 0,5) y las dos versiones intercaladas en la misma máquina. Mediana de 48 frames, en ms, con WebGL por software (SwiftShader), el peor caso:

| | `main` | Rama (bajo detalle) |
| --- | --- | --- |
| Menú | 19,7 | 17,6 |
| Beach | 21,0 | 21,6 |
| Ice | 21,6 | 21,3 |
| Forest | 27,9 | 27,4 |
| Fire | 29,8 | 28,8 |
| Caves | 24,0 | 24,2 |
| Jungle | 25,5 | 25,3 |

Con todos los efectos forzados en software, Rings cuesta entre un 8 y un 18 % más que `main`; por eso se apagan ahí. No se ha medido en una gráfica integrada ni en un móvil.

## Comparar dos versiones

`scripts/perf/look.ts` saca una imagen de cada escenario y mide el coste de un frame entero de una o varias versiones servidas, intercaladas:

```bash
# cada versión, en su carpeta: la build de medición (lleva los contadores) y su servidor
VITE_PERF=1 npx vite build --mode production --outDir dist-perf
npx vite preview --outDir dist-perf --host 127.0.0.1 --port 4331 --strictPort --bypass-lock

node scripts/perf/look.ts antes=http://127.0.0.1:4331 despues=http://127.0.0.1:4332
```

Para la versión de referencia sirve una copia hecha con `git archive` (véase «Cómo repetir las mediciones»). El script abre cada escenario (menú y los siete mapas de Rings, en el nivel 1 y con el coche quieto en la plataforma), deja la resolución fija con `?diag=fixres`, quita el límite de frecuencia del navegador y lee un píxel en cada frame para que la gráfica termine antes de mirar el reloj. Da la mediana de 120 frames por corrida y, de la build de medición, las llamadas de dibujo, los triángulos y los programas.

| Variable | Por defecto | Para qué |
| --- | --- | --- |
| `LOOK_GL` | `gpu` | `swiftshader` fuerza WebGL por software. |
| `LOOK_EFFECTS` | activados | `off` apaga «Efectos gráficos». |
| `LOOK_SCENES` | todos | Lista separada por comas; `gauntlet@6` arranca un mapa en un nivel. |
| `LOOK_ROUNDS` | `3` | Corridas por escenario y versión. |
| `LOOK_DRIVE` | apagado | `1` mantiene gas y boost mientras se mide: el coche sale de la plataforma, vuela, cae y reaparece, con su llama, su estela y sus destellos. |
| `LOOK_SIZE` / `LOOK_DPR` | `1280x800` / `1` | Tamaño de la ventana y su densidad de píxeles. |
| `LOOK_REALISTIC` | — | Versiones (por nombre, separadas por comas) que se abren con «Imagen realista en Rings» encendido. |
| `LOOK_QUERY` | — | Algo más en la dirección de una versión, como `antes:kit=old`. |
| `LOOK_SHOTS` | — | Carpeta donde guardar una imagen por escenario y versión. Para una galería de antes y después, véase [COMPARATIVAS.md](COMPARATIVAS.md). |
| `LOOK_OUT` | — | Archivo JSON con los números. |

En un equipo con gráfica rápida un frame cuesta unos 2 ms y el reloj del navegador avanza de 0,1 en 0,1 ms: ahí lo que decide son los contadores, que no dependen de la carga del equipo. Una imagen con el coche quieto no enseña lo que solo ocurre al volar (un destello, una estela): para eso hay que avanzar el reloj de la página a mano con `page.clock` de Playwright y capturar frame a frame.

## Pasada de look (rama `feat/look-pass`, 2026-12-31)

Luz propia por mapa, un destello en el aro siguiente, una estela en el boost y, en el audio, una salida única con limitador. (El ambiente por mapa que traía se quitó el 2027-01-01: era ruido filtrado y sonaba como tal.) La condición es la misma que en la mejora gráfica: no perder rendimiento frente a `main` (`f8256b3`). Sigue sin haber post-procesado.

| Cambio | Cómo se hace | Coste por frame |
| --- | --- | --- |
| Luz por mapa | Cada tema lleva su `light` (`light-rig.ts`): color e intensidad de las tres luces de siempre. No cambia su número ni su dirección, así que ningún shader se compila de nuevo y las sombras pintadas del Retro siguen cuadrando. El Retro mezcla la luz de un mundo con la del siguiente, como hace con el cielo | Ninguno: son valores que los shaders ya leían |
| Destello del aro siguiente | Una malla compartida por todos los aros, visible un tercio de segundo tras pasar uno. Su material es igual que el de la llama del boost, así que usan el mismo shader | Una llamada de dibujo mientras dura |
| Estela del boost | Los mismos puntos que el humo de las ruedas (`puffs.ts`), con otro aspecto; solo en Rings | Una llamada de dibujo y hasta 96 puntos mientras se usa el boost |
| Salida de audio con limitador | Todas las voces pasan por un nodo; el limitador actúa por encima de un pico de 0,89 | Nada en el render |

El destello y la estela se apagan en bajo detalle. En la sala del simulador (menú, rondas, práctica y revisión) la luz es la de antes (`ROOM_LIGHT`) y no hay estela: ahí el coche vuela en el sitio.

Contadores con el coche quieto. Las llamadas y los triángulos son idénticos en `main` y en la rama en los ocho escenarios; los programas, no:

| | Llamadas | Triángulos | Programas en `main` | Programas en la rama |
| --- | --- | --- | --- | --- |
| Menú | 54 | 38 701 | 10 | 10 |
| Beach | 98 | 60 150 | 20 | 22 |
| Ice | 123 | 52 472 | 20 | 22 |
| Forest | 136 | 64 199 | 21 | 23 |
| Fire | 140 | 63 029 | 21 | 23 |
| Caves | 106 | 53 852 | 21 | 23 |
| Jungle | 128 | 66 136 | 21 | 23 |
| Retro | 144 | 95 741 | 21 | 23 |

Los dos programas de más no son nuevos: son el de la llama del boost y el de los puntos del humo, que `main` también acaba teniendo. `main` los compila la primera vez que hacen falta, en pleno vuelo (uno al primer boost, otro al primer derrape); la rama los prepara en el primer frame de Rings (`warmShaders` en `scene.ts`: todo objeto con `userData.warm` pasa por `renderer.compile` aunque esté oculto). El destello y la estela no añaden ninguno: comparten esos dos. Medido en Beach, del reposo a después del primer boost y el primer aro: `main` pasa de 20 a 21 programas, la rama se queda en 22. Antes de prepararlos la rama pasaba de 20 a 23, es decir, tres compilaciones en vuelo frente a una; por software cada una es un tirón de 50 a 270 ms.

Coste de un frame entero, mediana de tres corridas intercaladas, en ms:

| | `main`, GPU | Rama, GPU | `main`, software (dos veces) | Rama, software |
| --- | --- | --- | --- | --- |
| Menú | 1,5 | 1,5 | 19,7 y 19,8 | 19,9 |
| Beach | 2,0 | 2,0 | 32,5 y 32,0 | 32,1 |
| Ice | 2,0 | 2,0 | — | — |
| Forest | 2,0 | 2,2 | — | — |
| Fire | 2,2 | 2,1 | 33,6 y 33,4 | 33,4 |
| Caves | 1,9 | 1,9 | — | — |
| Jungle | 1,9 | 2,1 | — | — |
| Retro | 2,0 | 2,0 | 46,6 y 46,7 | 47,9 |

GPU: Apple M5 Pro, 1280×800, tres corridas. Software: SwiftShader, 640×400, con los efectos encendidos en todas las versiones; cinco corridas en Menú y Fire, tres en Beach y Retro. Con la GPU las diferencias caben en la resolución del reloj (0,1 ms).

Por software `main` se midió dos veces en la misma tanda, como control: lo que separa a `main` de sí mismo es lo que hay que descontar al leer la rama. En Menú, Beach y Fire la rama cae dentro de ese margen. En Retro su mediana queda 1,2 ms por encima (un 2,7 %), con corridas que se solapan (47,9, 46,3 y 49,2 frente a 48,5, 46,6 y 46,3): no se distingue del ruido, y tampoco queda demostrado que sea cero. Una tanda suelta sin control llegó a dar un 7 % de diferencia en el menú en un sentido y un 2 % en el otro; por eso la comparación se hace con control.

En vuelo, con gas y boost mantenidos (`LOOK_DRIVE=1`), por software, cuatro corridas, `main` dos veces como control:

| | `main` (dos veces) | Rama | Llamadas `main` / rama |
| --- | --- | --- | --- |
| Beach | 28,9 y 27,7 | 28,9 | 95 / 96 |
| Fire | 29,9 y 29,3 | 29,6 | 135 / 136 |

La llamada de más es la estela. El tiempo de la rama cae dentro de lo que separa a `main` de sí mismo. Esta medida no recoge el destello: dura un tercio de segundo y la mediana de 120 frames lo deja fuera.

Preparar los shaders no quita trabajo, lo cambia de sitio: las dos compilaciones pasan del vuelo a la entrada al mapa, que ya es una parada. Entrada a Beach por software, un navegador nuevo por medida (el navegador guarda los shaders compilados de una página a la siguiente), seis corridas, desde el clic en «empezar» y durante tres segundos:

| | `main` | `main` otra vez | Rama |
| --- | --- | --- | --- |
| Hueco más largo entre frames, ms | 1283 a 1767, mediana 1500 | 1367 a 1750, mediana 1560 | 1283 a 1783, mediana 1570 |
| Suma de los huecos de más de 100 ms | 1900 a 3550, mediana 3000 | 2850 a 3900, mediana 3450 | 2900 a 3483, mediana 3200 |

La entrada de la rama cae entre las dos medidas de `main`: lo que añaden las dos compilaciones no se distingue del ruido de la propia carga, y tampoco queda demostrado que sea cero.

Sin medir: el coste del destello mientras se ve (una llamada de dibujo de una malla de 768 triángulos sin luz), una gráfica integrada y un móvil. Los tiempos de Retro por software son de antes de preparar los shaders; con el coche quieto eso no cambia lo que se dibuja. Nadie ha escuchado todavía el ambiente ni el limitador: sus niveles salen de un render fuera de línea en Chromium y WebKit, no del oído.

## Color por mapa y polvo al aterrizar (rama `feat/look-grade-dust`, 2026-12-31)

Cada mapa y cada mundo del Retro revela su imagen a su manera, y un aterrizaje fuerte levanta polvo. La condición es la de siempre: no perder rendimiento frente a `main` (`1fcef37`) y no tocar la sala del simulador.

| Cambio | Cómo se hace | Coste por frame |
| --- | --- | --- |
| Color y exposición por mapa | La corrección de color ya iba dentro del shader (`grade.ts`). Cada mapa le pone encima la suya (`Grade`, junto a su luz): exposición, un filtro sobre las sombras y otro sobre las luces, y algo más o menos de saturación y contraste. Son dos valores que comparten todos los shaders con luz, más la exposición que three.js ya enviaba | Unas pocas operaciones más por píxel con luz; ninguna pasada, ningún shader de más |
| Polvo al aterrizar | Una ráfaga de 12 a 32 puntos bajo las cuatro ruedas, con el mismo efecto que el humo (`puffs.ts`), cuando el coche cae sobre una plataforma a más de 16 u/s; toda la fuerza a partir de 37 u/s, la caída desde la altura habitual de un aro | Una llamada de dibujo durante menos de un segundo |

Lo que hay que saber del color:

- La corrección de base (`grade.ts`) solo alcanza al material estándar: coches, plataformas, aros y piezas. El paisaje usa el material Lambert y three.js lo identifica después de ese paso del shader, así que el paisaje nunca la tuvo y se ve tal como está pintado. Eso no cambia.
- La parte del mapa sí llega al paisaje, porque sus dos materiales lo piden (`gradedByMap`): así la imagen con luz se mueve entera. El cielo, la niebla, el horizonte y lo que no lleva luz no cambian.
- En la sala la parte del mapa vale «por uno» y «más nada» en cada paso, y la imagen sale idéntica a la de `main` píxel a píxel (práctica a 1280×800, recién cargada y después de una partida en Fire: 0 píxeles distintos).
- Los valores compartidos funcionan porque three.js copia los uniformes de cada material pero pasa tal cual un `Float32Array`. Una prueba (`tests/light-rig.test.ts`) fija ese comportamiento: si una versión nueva de three.js lo cambia, falla ahí y no en pantalla.

El polvo no sale en paredes, techos ni curvas empinadas (el polvo sube según el eje Y del mundo), ni en bajo detalle, ni al aparecer el coche, ni al cruzar la junta entre dos plataformas. Tampoco en el aterrizaje que termina un nivel en la ruta por niveles: en ese mismo instante el coche pasa a la salida del nivel siguiente y el polvo se quedaría donde ya no está; en Endless el coche sigue donde cayó y sí lo levanta. Un salto corto no levanta nada; uno largo, apenas. El polvo es claro y discreto: se ve bien sobre una plataforma oscura (Fire), menos sobre arena (Beach) y casi nada sobre la plataforma clara del Retro.

Contadores con el coche quieto, idénticos en `main` y en la rama en los ocho escenarios (llamadas, triángulos y programas: 10 en el menú, 22 en Beach e Ice, 23 en los demás). Del reposo a después del primer boost y el primer aro, y del reposo a después de un doble salto y su aterrizaje, la rama no compila ningún shader: el polvo comparte el del humo y se prepara con él al entrar a Rings.

Coste de un frame entero por software (SwiftShader, 640×400, coche quieto, cinco corridas intercaladas, `main` dos veces como control), en ms:

| | `main` (dos veces) | Rama |
| --- | --- | --- |
| Menú | 20,1 y 19,8 | 19,8 |
| Beach | 32,3 y 32,5 | 32,4 |
| Retro | 46,8 y 47,2 | 46,2 |

Con la GPU (Apple M5 Pro, 1280×800) las dos versiones dan unos 2 ms por frame en todos los escenarios.

Sin medir: el coste del polvo mientras se ve (una llamada de dibujo de hasta 64 puntos, como el humo), una gráfica integrada y un móvil.

## Arranque sin tarjeta gráfica (rama `fix/software-gl-startup`, 2027-01-01)

Con WebGL por software cada shader distinto se compila al dibujarse por primera vez y detiene la imagen entre 30 y 190 ms. La mejora gráfica había añadido variantes y el código de la sombra a casi todos, aunque en esos equipos la sombra acababa apagada a los pocos segundos.

Qué se cambió:

- **Un solo shader para el coche:** todas sus piezas llevan colores de vértice, blancos si no tienen oclusión horneada.
- **La sombra entra en los shaders la primera vez que se dibuja,** no antes, y la silueta que la proyecta se construye entonces. Con «Efectos gráficos» apagado desde el inicio no entra.
- **Con WebGL por software se dibuja en bajo detalle desde el primer frame** (se reconoce por el nombre del renderizador). Ahí el interruptor «Efectos gráficos» no cambia nada.
- **El parche bajo el coche** no se dibuja en bajo detalle.

El suelo de Rings y los peligros de Retro no se tocan: siguen con su material liso, que es el mismo shader que usan los aros y las columnas.

Suma de los primeros dibujos de cada shader por software (Forest, una corrida por versión): menú de 644 a 363 ms; entrar a Rings de 820 a 499 ms.

Primeros segundos frente a `main` (`1280831`), builds de producción intercaladas, mediana de seis corridas, con el equipo ocupado en otras tareas:

| | `main`, software | Rama, software | `main`, GPU (M5 Pro) | Rama, GPU (M5 Pro) |
| --- | --- | --- | --- | --- |
| Hasta ver el menú | 883 ms | 892 ms | 246 ms | 257 ms |
| Peor frame del menú (1,5 s) | 750 ms | 483 ms | 17 ms | 17 ms |
| Peor frame al entrar a Rings (2,5 s) | 1417 ms | 883 ms | 83 ms | 83 ms |
| Frames de Rings en 2,5 s | 10 | 20 | 147 | 146 |

No se ha medido en una gráfica integrada ni en un móvil.

## Escenario continuo en Endless (rama `fix/endless-scenery`, 2027-01-01)

Regla: lo que está en la imagen se dibuja. Nada aparece ni desaparece a la vista. Está en `src/app/rings/rings-stream.ts`.

- **El tramo anterior se queda entero** mientras se recorre el actual; los más viejos se retiran por partes.
- **Cada parte entra o sale** solo fuera de cámara o detrás de la niebla. La niebla se mide en profundidad, así que cierra más tarde a los lados de la imagen: por eso no basta la distancia.
- **Liberar un nivel y construir otro** nunca caen en el mismo frame.
- **El terreno de cada nivel se cierra solo,** bajando hasta el suelo en todos sus bordes, y deja paso a los otros niveles que cruzan la misma zona.

Coste en Chromium con GPU (M5 Pro), Beach, niveles 1 a 6: frame de 0,7 ms de media y 1,2 ms en el p99, ninguno por encima de 16,7 ms. Las llamadas de dibujo de Beach suben de unas 76 a unas 89–109 según el tramo, y hay más geometría en memoria por los niveles que se conservan. No se ha medido en un móvil.

### Lo que no se ve no se dibuja (rama `perf/endless-hidden-parts`, 2027-01-01)

Al conservar más niveles en la escena se dibujaban piezas que las filas del fondo ya tapaban. Ahora se dejan fuera de cada frame, sin retirarlas de la escena. En bajo detalle, y solo en los mapas generados, basta con que la niebla se haya cerrado delante. Comparadas cientos de imágenes con y sin esas piezas en Beach, Ice, Fire, Jungle y Retro: sin diferencias.

Beach, primer tramo, WebGL por software, mediana de tres corridas intercaladas, con el equipo ocupado en otras tareas (cifras orientativas):

| | Antes del escenario continuo | v0.4.5 | Esta rama |
| --- | --- | --- | --- |
| Dibujo por frame | 35,7 ms | 42,6 ms | 40,5 ms |
| Llamadas de dibujo | 49 | 83 | 70 |

Lo que falta por recuperar es sobre todo el nivel siguiente, que ahora se ve desde lejos a propósito. El suelo es lo más caro que queda (unos 8 ms por software), pero abaratarlo cambia su aspecto. No se ha medido con GPU ni en un móvil.

## Modelos rehechos de los seis mapas e «Imagen realista» (rama `feat/realistic-look`, 2027-01-01)

Los modelos de Beach, Ice, Forest, Fire, Caves y Jungle se hicieron de nuevo con las herramientas de Retro (`Form`, en `gauntlet-forms.ts`). Siguen siendo low poly de caras planas, pero cada pieza está cerrada y lleva su sombra pintada en el color. Están en `src/app/rings/fine-*.ts` y son lo que el juego dibuja. Los primeros modelos siguen en `rings-props.ts`: `?kit=old` en la dirección los vuelve a dibujar, para comparar o medir. En Jungle solo se rehicieron el risco, el pie del árbol grande, el montículo de helechos y las lianas de las que cuelgan las cosas; el resto son las piezas de antes.

Reglas que se mantienen:

- **Una llamada de dibujo por modelo y un material por mapa,** como antes. Ningún mapa dibuja más llamadas.
- **Lo que brilla se distingue por el color del vértice,** igual que en los primeros modelos (lava de Fire, cristales de Caves), así que no hay material aparte para el brillo.
- **En Jungle las piezas nuevas llevan el mismo formato de vértice que las de antes** (`plain()` en `fine-jungle.ts`). Mezclar los dos formatos bajo un material costaba dos shaders más.

Con el coche en la salida de cada mapa, Chromium, M5 Pro, 1280×800, la misma compilación con `?kit=old` y sin él, mediana de tres corridas intercaladas (primero los modelos de antes, después los nuevos):

| Mapa | Llamadas | Triángulos | Shaders | Frame con GPU | Frame por software |
| --- | --- | --- | --- | --- | --- |
| Beach | 98 → 98 | 59 780 → 60 579 | 22 → 21 | 1,8 → 1,8 ms | 41,4 → 40,7 ms |
| Ice | 108 → 108 | 45 760 → 46 461 | 22 → 21 | 1,9 → 1,8 ms | 35,8 → 36,5 ms |
| Forest | 117 → 117 | 55 611 → 69 151 | 23 → 21 | 1,8 → 1,9 ms | 38,8 → 42,0 ms |
| Fire | 106 → 106 | 48 195 → 52 035 | 23 → 23 | 1,9 → 1,9 ms | 35,9 → 36,3 ms |
| Caves | 103 → 103 | 52 782 → 58 610 | 23 → 23 | 1,8 → 1,9 ms | 37,7 → 39,8 ms |
| Jungle | 126 → 124 | 65 729 → 65 819 | 23 → 23 | 2,0 → 2,0 ms | 40,7 → 40,4 ms |

Con GPU el frame no cambia. Por software Forest sube un 8 % y Caves un 6 %: es el coste de cerrar las piezas (hasta un 24 % más de triángulos en Forest). El primer nivel de Jungle tiene las mismas 38 mallas con unos modelos y con otros; las dos llamadas de menos son piezas que quedan fuera de la imagen.

### Crear los modelos

Crear los modelos nuevos de un mapa cuesta de 9 a 25 ms en este equipo, contra 3 a 5 ms de los de antes, una vez por mapa y sesión. El primer nivel de una partida se construye entero, así que ese trabajo caía en el frame de entrada. Ahora se adelanta: mientras la pantalla de Rings muestra el mapa elegido, sus modelos se crean de uno en uno en los ratos libres del navegador (`makeKitAhead`; un temporizador corto donde no hay `requestIdleCallback`). Lo que falte al pulsar Jugar se crea con el nivel.

Frame más largo desde que se pulsa Jugar hasta 3 s después, con el procesador frenado 6× (CDP) y 1,5 s en la pantalla de Rings, mediana de cinco corridas:

| Mapa | Modelos de antes | Modelos nuevos |
| --- | --- | --- |
| Beach | 200 ms | 150 ms |
| Ice | 217 ms | 183 ms |
| Forest | 217 ms | 200 ms |
| Fire | 233 ms | 200 ms |
| Caves | 267 ms | 233 ms |
| Jungle | 317 ms | 283 ms |

Si se pulsa Jugar antes de que terminen (medido sin adelantar nada), ese frame es de 33 a 83 ms más largo que con los modelos de antes, también a 6×.

### «Imagen realista en Rings»

Ajuste opcional, apagado de fábrica (Ajustes › Interfaz). Añade sombras del mundo, sombra de contacto y resplandor. Solo se dibuja en el frame de conducción de Rings, nunca en bajo detalle (efectos apagados o WebGL por software), y se suelta para el resto de la partida en cuanto la resolución tiene que bajar. Con el ajuste apagado, las llamadas, los triángulos y los shaders de los seis mapas son los mismos que antes de añadirlo.

No se ha medido nada de esta sección en un móvil.

## Escenario en mid poly, niebla y calidad de imagen (rama `feat/mid-poly-scenery`, 2027-01-02)

El escenario de Rings tiene dos niveles de detalle, a elegir en Ajustes: «Low poly» y «Mid poly». La niebla de Beach, Ice, Fire, Forest y Caves se apaga aparte. «Calidad de imagen» pone los tres ajustes de una vez y dice cuál recomienda para el equipo (`src/app/picture.ts`):

| Calidad | Escenario | Niebla | Efectos | Recomendada para |
| --- | --- | --- | --- | --- |
| Ligera | low | no | no | equipos sin tarjeta gráfica |
| Equilibrada | low | no | sí | móviles y tabletas |
| Alta | mid | sí | sí | computadoras con tarjeta gráfica |

Lo que nadie ha elegido sigue la recomendación; lo elegido se respeta.

**Low poly dibuja lo mismo que `main`:** las llamadas y los triángulos coinciden en todos los casos medidos menos Caves, que también ahí lleva el cielo negro, los picos colgando y las paredes de cueva (entre 7 300 y 7 800 triángulos y de 7 a 9 llamadas más).

Topes de las pruebas por nivel entero: los seis mapas generados, 90 000 triángulos y 48 dibujos en low, 190 000 y 58 en mid; Retro, 220 000 y 48 en low, 330 000 y 64 en mid.

`main` contra mid poly con niebla, coche en la salida, Chromium, M5 Pro, 1280×800, mediana de cinco corridas intercaladas (siete en Caves volando; una sola sin tarjeta gráfica). «Tamaño de móvil» es 844×390 a densidad 2 en el mismo equipo:

| Caso | Llamadas | Triángulos a la vista | Frame |
| --- | --- | --- | --- |
| Beach | 103 → 153 | 58 680 → 119 421 | 2,0 → 2,1 ms |
| Ice | 104 → 153 | 50 851 → 92 342 | 1,8 → 1,8 ms |
| Forest | 108 → 157 | 72 056 → 103 445 | 2,2 → 2,4 ms |
| Fire | 108 → 149 | 58 350 → 117 359 | 1,9 → 2,2 ms |
| Caves | 116 → 184 | 57 143 → 110 121 | 2,0 → 2,1 ms |
| Jungle | 154 → 176 | 79 281 → 98 414 | 2,0 → 1,8 ms |
| Retro, nivel 1 | 132 → 146 | 90 365 → 99 449 | 1,9 → 2,4 ms |
| Retro, nivel 11 | 114 → 125 | 98 836 → 114 830 | 2,0 → 2,1 ms |
| Retro, nivel 20 | 151 → 168 | 111 469 → 119 961 | 2,5 → 2,1 ms |
| Beach, tamaño de móvil | 109 → 167 | 59 581 → 129 909 | 1,8 → 1,6 ms |
| Caves, tamaño de móvil | 130 → 203 | 59 268 → 115 099 | 1,8 → 1,7 ms |
| Beach, volando | 102 → 155 | 60 661 → 125 327 | 1,2 → 1,7 ms |
| Caves, volando | 122 → 190 | 58 121 → 111 099 | 1,2 → 1,5 ms |
| Beach, sin tarjeta gráfica | 91 → 128 | 47 213 → 91 352 | 46,3 → 60,9 ms |
| Caves, sin tarjeta gráfica | 107 → 141 | 45 268 → 81 488 | 44,1 → 53,7 ms |
| Retro nivel 11, sin tarjeta gráfica | 112 → 123 | 91 565 → 107 559 | 58,6 → 63,8 ms |

Con GPU las diferencias caen dentro del ruido o muy cerca (hasta 0,5 ms). Por software mid cuesta de un 9 a un 32 % más, y por eso ahí se recomienda low.

### Abrir un mapa

Frame más largo desde que se pulsa Jugar, con 1,5 s en la pantalla de Rings, mediana de tres corridas:

| Mapa | `main` | Low | Mid | `main`, CPU 4× | Low, CPU 4× | Mid, CPU 4× |
| --- | --- | --- | --- | --- | --- | --- |
| Beach, nivel 13 | 67 ms | 70 ms | 83 ms | 121 ms | 117 ms | 147 ms |
| Caves, nivel 6 | 86 ms | 84 ms | 113 ms | 166 ms | 206 ms | 258 ms |
| Fire, nivel 8 | 69 ms | 73 ms | 80 ms | 156 ms | 149 ms | 184 ms |
| Retro, nivel 11 | 398 ms | 396 ms | 453 ms | 1478 ms | 1448 ms | 1675 ms |

Si se pulsa Jugar sin esperar, mid tarda de 15 a 51 ms más que `main` (de 71 a 198 ms más con el procesador frenado 4×).

Al cambiar de mapa no crece nada en la tarjeta gráfica (209 geometrías, 6 texturas y 34 programas, constantes en veinte ciclos). Al parar y arrancar la app, cosa que solo hacen las pruebas, quedan unos 4 programas por arranque en vez de unos 3; es probable que el de más venga de los dos materiales compartidos del techo de Caves, sin comprobar material por material.

No se ha medido nada de esta sección en un móvil.

## Menos piezas junto al camino, marea en Beach y techo de niebla en Jungle (rama `feat/calmer-path`, 2027-01-02)

Cambia qué se ve cerca del camino en los seis mapas generados, en mid poly:

- Cada islita es una escena: una pieza manda y las demás la acompañan. Entre una y otra el suelo queda libre, con tres islas grandes por nivel. La niebla baja queda a media distancia.
- **Beach:** la niebla son olas en zigzag que avanzan y se retiran (`tide-mist.ts`), y cada islita tiene orilla con espuma (`shore-surf.ts`). Después de medir, `feat/beach-fewer-isles` le quitó un tercio de las islas (de unas 25 a 16 por nivel, contando rocas sueltas) y dejó 1,5 palmas por isla en vez de 2,4. `feat/beach-isle-groups` las dejó en unas 9 por nivel: grupos de tres como mucho, a 190 u o más del siguiente grupo del nivel, y unas cuatro de cada diez son solo arena. En Endless, dos tramos que se ven a la vez nunca juntan sus grupos: salen entre 0 y 6 islas por tramo. Dibuja menos que en la tabla.
- **Caves:** los picos del techo van en parches; no hay placas ni tubos. También en low poly.
- **Jungle:** lo que cuelga sube a una niebla densa (`canopy-mist.ts`) y el cielo es más oscuro, también en low poly. El musgo va en grupos.

`main` (`8568318`) contra esta rama, los dos en mid poly con niebla, Chromium, M5 Pro, 1280×800, mediana de cinco corridas intercaladas:

| Caso | Llamadas | Triángulos a la vista | Frame |
| --- | --- | --- | --- |
| Beach | 150 → 139 | 121 129 → 119 853 | 1,7 → 1,7 ms |
| Ice | 155 → 142 | 88 316 → 85 716 | 1,8 → 1,8 ms |
| Forest | 152 → 132 | 97 371 → 80 129 | 1,7 → 1,7 ms |
| Fire | 146 → 129 | 103 921 → 96 273 | 1,7 → 1,7 ms |
| Caves | 159 → 132 | 98 678 → 72 724 | 1,8 → 1,7 ms |
| Jungle | 153 → 136 | 91 592 → 73 581 | 1,7 → 1,8 ms |
| Beach nivel 7, volando | 158 → 146 | 115 599 → 119 362 | 1,6 → 1,6 ms |
| Jungle nivel 11, volando | 172 → 164 | 95 749 → 83 383 | 1,8 → 1,7 ms |

En low poly y sin niebla (tres corridas): Beach dibuja lo mismo, Caves baja de 110 a 100 llamadas y de 65 905 a 56 916 triángulos, y Jungle queda igual en triángulos (65 819 → 65 851) con cuatro llamadas menos. Los tiempos son iguales dentro del ruido.

Abrir un mapa, frame más largo, mediana de tres: Beach nivel 13, 80 → 76 ms; Caves nivel 6, 109 → 107 ms; Jungle nivel 11, 108 → 106 ms.

En veinte ciclos de mapas no crece nada en la tarjeta gráfica (206 geometrías, 6 texturas, 37 programas). La memoria de JavaScript sube de 14,9 a 16,0 MB en los primeros doce y ahí se queda.

Con el coche en vuelo sobre capas transparentes el coste depende de los píxeles, y eso aquí solo se midió con esta tarjeta gráfica. No se ha medido en un móvil, donde la niebla del suelo y la marea vienen apagadas pero la del techo de Jungle no.
