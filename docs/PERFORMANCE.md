# Rendimiento: carga, CPU y GPU (AXIS-07)

Mediciones de la tarea AXIS-07 (hallazgos H-06 y H-07 de [la auditoría](AUDITORIA_Y_PLAN_DE_MEJORAS.md)), cómo repetirlas y qué cambió. Estado medido el 2026-12-13.

> **Resumen:** esta es la fase A. La meta de aceptación (reducir al menos un 20 % el JavaScript gzip necesario para llegar al menú) **no está cumplida**: el JavaScript hasta el menú pesa 235,87 kB gzip, un 1,9 % más que en v0.3.0 (231,49 kB). La fase A entrega el arnés de medición, el recorte de fuentes y la carga concurrente de modelos. La separación de Rings es la fase B, y el experimento medido de abajo indica que por sí sola da cerca de un 9 %, no un 20 %. La advertencia de Vite por el chunk de más de 500 kB sigue apareciendo y no se ha silenciado.

## Cómo repetir las mediciones

```bash
npm run perf
```

Compila la aplicación dos veces (la build normal en `dist/` y una build de medición en `dist-perf/`), sirve cada una con `vite preview` y lanza Chromium sin cabeza con Playwright. Tarda unos seis minutos. Los resultados quedan en `tests/.artifacts/perf/<etiqueta>/` (`load.json`, `model-load.json`, `frames.json`, `cycles.json` y un `summary.md`), y `tests/.artifacts/perf/comparison.md` pone lado a lado la carga de todas las etiquetas medidas. Esa carpeta no se versiona.

| Variable | Por defecto | Para qué |
| --- | --- | --- |
| `AXIS_PERF_PORT` | `4320` | Puerto de la build normal. La build de medición usa el siguiente (`4321`). |
| `AXIS_PERF_LABEL` | `current` | Nombre de la carpeta de resultados. |
| `AXIS_PERF_DIST` | — | Ruta a una build ya hecha (por ejemplo, una versión anterior). Solo se mide la carga: no se compila nada ni se corren los escenarios de frames. |
| `AXIS_PERF_GL` | `gpu` | `gpu` pide la tarjeta gráfica del equipo, `swiftshader` fuerza WebGL por software (lo que usa la suite e2e), `auto` no pasa ninguna opción (Chromium sin cabeza cae entonces en software). |
| `AXIS_PERF_VSYNC` | activado | `off` deja a Chromium dibujar sin límite de frecuencia. |
| `AXIS_PERF_WARMUP_S` / `AXIS_PERF_MEASURE_S` | `10` / `30` | Segundos de calentamiento y de medición por escenario. |
| `AXIS_PERF_CYCLES` | `20` | Ciclos de cambio de mapa. |
| `AXIS_PERF_LOAD_RUNS` | `10` | Cargas en frío por condición de red para el tiempo de modelos. |
| `AXIS_PERF_NOTE` | — | Texto libre que se guarda con los resultados. |

Para medir una versión anterior sin tocar el árbol de trabajo:

```bash
mkdir /tmp/axis-v030 && git archive 0982ef0 | tar -x -C /tmp/axis-v030
(cd /tmp/axis-v030 && ln -s "$OLDPWD/node_modules" node_modules && npx vite build)
AXIS_PERF_LABEL=v0.3.0 AXIS_PERF_DIST=/tmp/axis-v030/dist npm run perf
```

Para correr una sola parte: `npm run perf -- -g "model load"` (o cualquier otro filtro de Playwright).

## Método

El arnés vive en `scripts/perf/` y reutiliza los ayudantes de `tests/helpers/` (localizadores de la app y mando falso: el mando real conectado al equipo no llega a la página).

**Carga** (`load.perf.ts`, sobre la build normal). Contexto nuevo con la caché desactivada. Se registra por CDP cada respuesta hasta que el menú es visible, las fuentes están listas y la red queda en reposo. Para cada recurso se guardan los bytes que viajaron y, calculados desde el cuerpo con `zlib` de Node en sus valores por defecto, su tamaño gzip y brotli. La métrica de aceptación, **JS hasta el menú**, es la suma gzip de todos los `.js` pedidos antes de que el menú aparezca. Se repite con la interfaz en español para comprobar qué fuentes se piden. También se inventaría lo que la build publica, se pida o no.

**Tiempo de modelos** (`load.perf.ts`). Diez cargas en frío por condición. Se mide, con el reloj de la página, desde que sale la primera petición de un `.glb` hasta que el menú es visible (descarga, análisis y montaje de los dos coches y de la arena). Dos condiciones: `localhost` tal cual, y una red sintética fija por CDP (100 ms de latencia, 10 Mbit/s de bajada) para que la parte de red sea visible.

**Frames** (`frames.perf.ts`, sobre la build de medición). Un escenario por página nueva: 10 s de calentamiento y 30 s de medición. Se registran los intervalos entre `requestAnimationFrame` (p50, p95, máximo), las tareas largas (`PerformanceObserver`), el tiempo de hilo principal por frame según los contadores de Chromium (`Performance.getMetrics`) y, de `renderer.info`, las llamadas de dibujo y triángulos de cada frame y el número de geometrías, texturas y programas. Con cada escenario se guardan el renderizador WebGL real, el viewport, el DPR, la escala de resolución dinámica al terminar, el agente de usuario y los ajustes guardados de la app.

| Escenario | Qué hace |
| --- | --- |
| `menu` | Menú principal sin tocar. |
| `practice` | Práctica libre con la guía de stick (modo de guía por defecto), sin entrada. |
| `review` | Revisión de una ronda de 2 s fallada: intento y corrección lado a lado, con la reproducción en bucle a 0,5×. |
| `rings-beach`, `rings-ice`, `rings-forest`, `rings-fire` | Rings en cada mapa, nivel 1, con el acelerador pulsado: el coche sale de la plataforma, cae, reaparece y repite. |

**Ciclos de mapa** (`frames.perf.ts`). Tras un ciclo de calentamiento que construye cada mundo y compila cada shader, veinte ciclos por los cuatro mapas cambiando desde la pausa, como lo haría un jugador (80 cambios). Después de cada ciclo se fuerza la recolección de basura y se leen geometrías, texturas, programas y montón de JS. Se marca crecimiento sostenido cuando el valor termina por encima del inicial y toda la segunda mitad queda por encima de toda la primera.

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
- **Los frames de esta fase no son representativos.** Durante las mediciones la máquina estaba cargada por otros trabajos (media de carga entre 10 y 28 con 18 núcleos). Los escenarios de frames se corrieron solo para validar el arnés (tres veces, por cambios en el propio arnés); la tabla de abajo es la última corrida. Las corridas representativas de antes y después se hacen en la fase B.
- **Con vsync activado, un equipo que va sobrado da 16,7 ms en todo.** Es lo que pasa aquí: el intervalo entre frames no distingue un escenario barato de uno caro. Para comparar hay que mirar el hilo principal por frame o correr con `AXIS_PERF_VSYNC=off`.
- **La resolución dinámica esconde parte de una ralentización.** La app baja la resolución cuando los frames se alargan. La escala final se guarda con cada escenario; dos corridas con escalas distintas no se comparan.
- **Sin opciones, Chromium sin cabeza dibuja por software** (SwiftShader). Ahí la escala de resolución cae a 0,5 y la revisión baja a unos 11 fps. Sirve como peor caso, no como referencia.
- **Los bytes, las peticiones y los contadores del renderizador no dependen de la carga** de la máquina y son definitivos.
- **«En el cable» es lo que envía `vite preview`**, que comprime con gzip el HTML, el JS y el CSS, pero no los modelos ni las fuentes. No se ha comprobado qué comprime el alojamiento de producción.
- **El gzip de este documento no coincide exactamente con el que imprime Vite.** Para los mismos archivos Vite da 233,14 kB (v0.3.0), 237,43 kB (antes) y 237,53 kB (después); el arnés, 231,49, 235,76 y 235,87 kB. Las comparaciones usan siempre la cifra del arnés. La build de v0.3.0 rehecha para medir reproduce exactamente los 850,99 kB y 233,14 kB de la versión publicada.
- **«JS hasta el menú» cuenta solo los scripts pedidos antes de que el menú sea visible.** Un chunk que se precargue después, en un momento ocioso, se guarda aparte (`jsAfterMenu`) y no cuenta.

## Resultados de carga

Tres builds: la versión v0.3.0 (`0982ef0`), la punta de la rama antes de este trabajo (`2a6415c`) y la rama después.

| | v0.3.0 | Antes | Después | Después frente a v0.3.0 |
| --- | --- | --- | --- | --- |
| **JS hasta el menú, gzip** | 231,49 kB | 235,76 kB | **235,87 kB** | +1,9 % (meta: −20 %, es decir, 185,19 kB) |
| JS hasta el menú, minificado | 851,00 kB | 860,09 kB | 860,34 kB | +1,1 % |
| Archivos JS hasta el menú | 1 | 1 | 1 | — |
| CSS, gzip (minificado) | 9,47 kB (46,23) | 9,55 kB (46,55) | 8,60 kB (39,27) | −9,2 % |
| Peticiones hasta el menú | 10 | 10 | 10 | — |
| Transferencia total hasta el menú, en el cable | 1172,60 kB | 1176,95 kB | 1176,10 kB | +0,3 % |
| Fuentes descargadas | 5 / 99,20 kB | 5 / 99,20 kB | 5 / 99,20 kB | igual |
| Fuentes publicadas en la build | 48 / 576,25 kB | 48 / 576,25 kB | **5 / 97,60 kB** | −43 archivos, −478,65 kB |
| Modelos (2 `.glb`), sin comprimir | 830,03 kB | 830,03 kB | 830,03 kB | igual |

Reparto de la transferencia hasta el menú en la rama (en el cable): modelos 830,58 kB (71 %), JS 236,42 kB (20 %), fuentes 99,20 kB (8 %), CSS 8,96 kB, HTML 0,94 kB. Si el alojamiento comprimiera también los modelos con gzip serían 316,67 kB.

### Tiempo de carga de modelos

Mediana de 10 cargas en frío, alternando antes y después tres veces seguidas con la máquina tranquila (media de carga cercana a 3). Se muestran las tres medianas de cada lado.

| Primera petición de modelo → menú visible | Antes (secuencial) | Después (dos a la vez) | Diferencia |
| --- | --- | --- | --- |
| `localhost` | 63,2 / 63,7 / 62,9 ms | 49,3 / 45,3 / 47,7 ms | unos −16 ms (−25 %) |
| Red sintética (100 ms, 10 Mbit/s) | 918,4 / 910,6 / 915,7 ms | 767,8 / 789,2 / 770,9 ms | unos −139 ms (−15 %) |

Desde la navegación hasta el menú, en las mismas corridas (media de las tres medianas): de 125 ms a 112 ms en `localhost` y de 1416 ms a 1263 ms en la red sintética. Con solo dos modelos la ganancia es pequeña, como se esperaba. v0.3.0 dio 63,1 ms y 913 ms en una corrida suelta, igual que «antes». La build «después» incluye también el cambio de fuentes, que no toca los modelos.

## Efecto de cada cambio

| Cambio | Efecto medido |
| --- | --- |
| **Fuentes: solo subconjunto latino, solo woff2** (`src/fonts.css`) | La build publica 5 fuentes en vez de 48 (−478,65 kB). El CSS baja 7,28 kB minificado (0,95 kB gzip). **Los bytes que descarga el navegador casi no cambian** (solo el CSS): gracias a `unicode-range` ya pedía únicamente los cinco woff2 latinos. |
| **Modelos: dos peticiones a la vez** (`Scene3D.load` en `scene.ts`) | Unos −16 ms en `localhost` y −139 ms con 100 ms de latencia. Cuesta 0,25 kB de JS minificado (0,11 kB gzip). |
| Sonda de medición | 0 bytes en la build normal (comprobado en cada ejecución del arnés). |
| Importaciones con nombre de `three` en vez de `import * as THREE` | **Descartado: 0 bytes de diferencia** (860,33 kB en ambos casos). Rolldown ya elimina lo que no se usa con la importación de espacio de nombres. |
| `build.target` (`esnext`, `es2022`) | **Descartado: 0 bytes de diferencia.** No se ha creado `vite.config.ts`. |
| Constructores procedurales de coches (`cars.ts`, `car-geometry.ts`) | Ya estaban fuera del bundle (comprobado: sus cadenas no aparecen). Nada que hacer. |

### Fuentes: qué se comprobó

- **Rangos.** Todos los caracteres de los textos en inglés y español que estas familias pueden dibujar están en el subconjunto `latin` (incluidos á é í ó ú ñ ¡ ¿ º ° · × ½ – — ’ … › ↑ ↓ −). `src/fonts.css` declara las cinco caras con el mismo `unicode-range` que publica @fontsource para `latin`, para que nada cambie de fuente.
- **Símbolos fuera del rango.** ← → ↖ ↗ ↘ ↙ ∞ □ △ ○ ● ▴ ▾ ★ ☆ ✓ ✕ no estaban en ningún subconjunto de los que se cargaban: ya salían de fuentes del sistema (en macOS, Zapf Dingbats, Menlo y la fuente del sistema) y siguen saliendo de ahí.
- **Pesos.** Se mantienen los cinco que ya se cargaban: Saira Condensed 500 y 700, IBM Plex Sans 400 y 600, IBM Plex Mono 500. Ninguno sobra. La hoja de estilos pide además Saira 600, Plex Sans 500 y 700 y Plex Mono 600, que el navegador resuelve con el peso cargado más cercano, igual que antes. Añadirlos cambiaría el aspecto y sumaría bytes.
- **woff2.** Los tres motores de la suite (Chromium, Firefox, WebKit) cargan las cinco caras woff2. No hace falta woff.
- **Comparación visual.** Once pantallas (menú, los tres paneles de ajustes, coches, créditos, práctica, pausa de partida, menú de Rings, selector de nivel de Rings y HUD de Rings) en inglés y español, antes y después, en los tres motores, con los lienzos 3D ocultos y las animaciones paradas. En Chromium la lista de fuentes realmente usadas por pantalla (`CSS.getPlatformFontsForNode`) es idéntica en las 22. Los píxeles son idénticos en 20 de 22 en Firefox y WebKit. Las diferencias no son de fuentes: la pausa de partida muestra el reloj de la ronda, que también cambia entre dos capturas de la misma build, y el menú de Rings difirió en Chromium en 13 píxeles del borde de una miniatura, de forma intermitente.
- **Límite conocido.** Un texto que venga de fuera con caracteres no latinos (por ejemplo, el nombre de un mando en cirílico) se dibuja ahora con una fuente del sistema.

### Modelos: qué se conserva

- Las peticiones salen en el orden de `CAR_KINDS` y hay como mucho dos en vuelo.
- El progreso sigue contando recursos terminados (`n/3`).
- Un modelo que llegó se conserva aunque otro falle: Reintentar pide solo lo que falta. Tras un fallo no se inicia ningún modelo más, se espera a los que están en vuelo y se lanza un único error por intento.
- Cambio de comportamiento: si falla el primer modelo, el segundo ahora sí se pide y se conserva (antes ni se pedía).
- `tests/e2e/load.spec.ts` cubre los casos anteriores y dos nuevos: falla el primero mientras carga el segundo, y las dos peticiones están en vuelo a la vez.

## Frames y recursos GPU (validación del arnés)

**No representativo: máquina cargada (media de carga 28 con 18 núcleos), una sola corrida.** Vsync activado, GPU real.

| Escenario | p50 ms | p95 ms | Máx. ms | Tareas largas | Hilo principal ms/frame (script) | Llamadas de dibujo | Triángulos | Geometrías | Texturas | Programas | Escala |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| menu | 16,7 | 16,8 | 16,8 | 0 | 0,92 (0,64) | 200 | 40 406 | 132 | 2 | 7 | 1 |
| practice | 16,7 | 16,7 | 16,8 | 0 | 1,17 (0,77) | 198 | 40 214 | 132 | 2 | 7 | 1 |
| review | 16,7 | 16,7 | 16,8 | 0 | 1,94 (1,30) | 584 | 122 378 | 133 | 2 | 10 | 1 |
| rings-beach | 16,7 | 16,7 | 16,8 | 0 | 0,80 (0,64) | 141 | 44 514 | 169 | 2 | 11 | 1 |
| rings-ice | 16,7 | 16,8 | 16,8 | 0 | 0,78 (0,62) | 168 | 43 946 | 196 | 2 | 11 | 1 |
| rings-forest | 16,7 | 16,7 | 16,8 | 0 | 0,80 (0,65) | 182 | 67 282 | 207 | 2 | 12 | 1 |
| rings-fire | 16,7 | 16,7 | 16,8 | 0 | 0,84 (0,68) | 187 | 66 454 | 209 | 2 | 12 | 1 |

Los contadores (llamadas de dibujo, triángulos, geometrías, texturas, programas) sí son definitivos y salieron idénticos en las tres corridas hechas. Los tiempos no: en una corrida anterior el hilo principal de `rings-fire` dio 2,07 ms por frame y en esta 0,84, sin cambio de código. Lo que se puede decir:

- La **revisión** es el escenario más caro en dibujo: 584 llamadas y 122 000 triángulos por frame, casi el triple que el menú, porque dibuja el coche dos veces en dos vistas. En una prueba corta por software fue el único que bajó de 15 fps. Es el primer candidato a perfilar en la fase B.
- **Coste de las recomendaciones de la guía.** La app ya lo mide (media móvil, visible en Ajustes › Controles) y el arnés lo lee al terminar el escenario de práctica: 0,65 ms y 0,84 ms por recomendación en dos corridas, unas diez veces por segundo.
- En los escenarios de Rings el coche cayó y reapareció entre 8 y 15 veces durante los 40 s, así que la simulación, la cámara y los avisos trabajan todo el rato.

### Ciclos de mapa

Veinte ciclos por los cuatro mapas (80 cambios) tras el calentamiento:

| Recurso | Primero | Último | Mín. | Máx. | Crecimiento sostenido |
| --- | --- | --- | --- | --- | --- |
| Geometrías | 226 | 226 | 226 | 226 | no |
| Texturas | 2 | 2 | 2 | 2 | no |
| Programas | 15 | 15 | 15 | 15 | no |
| Montón de JS | 9,29 MB | 10,08 MB | 9,29 MB | 10,09 MB | no |

Los recursos GPU no crecen: el criterio de aceptación de los veinte ciclos se cumple en la rama actual. El montón de JS sube unos 0,7 MB en los primeros ocho ciclos y después casi se detiene (de 9,97 a 10,08 MB en los doce siguientes). Tres corridas dieron el mismo perfil. Con el criterio del arnés no cuenta como crecimiento sostenido, pero conviene repetirlo con más ciclos en la fase B. No hay fuga de GPU que corregir (coincide con H-07: «no se confirmó una fuga GPU»).

## De qué está hecho el bundle

Reparto del JS minificado (860 kB) por módulo de origen, a partir del mapa de fuentes de una build de prueba. El gzip es el de cada parte comprimida por separado, así que orienta pero no suma el total.

| Parte | Minificado | % | gzip aislado |
| --- | --- | --- | --- |
| three.js (núcleo y renderizador WebGL) | 588,6 kB | 68,4 % | 144,9 kB |
| `GLTFLoader` y otras utilidades de `three/addons` | 48,0 kB | 5,6 % | 14,0 kB |
| `game.ts` | 47,0 kB | 5,5 % | 15,8 kB |
| `i18n.ts` (los dos idiomas) | 27,6 kB | 3,2 % | 9,3 kB |
| Rings, vista (`rings-props`, `rings-scene`, `rings-ui`, `rings-themes`) | 44,3 kB | 5,2 % | — |
| Rings, núcleo (`core/rings/*`) | 30,9 kB | 3,6 % | — |
| `scene.ts` | 18,7 kB | 2,2 % | 6,9 kB |
| Resto de la app | 55 kB | 6,4 % | — |

Tres cuartas partes del JavaScript son three.js, y el menú lo necesita porque ya dibuja la escena 3D. Rings entero es el 8,7 %.

## Plan de la fase B

Después de integrar AXIS-06, que está dividiendo `game.ts`, `controller.ts` y `main.ts`.

### 1. Separar Rings con `import()`

Cargar al abrir Rings por primera vez (y precargar en un momento ocioso tras mostrar el menú, para que el clic no espere):

- `src/app/rings/rings-scene.ts`, que arrastra `rings-props.ts` y `rings-themes.ts`
- `src/app/rings/rings-ui.ts`
- `src/core/rings/` (`sim`, `course`, `flight`, `collision`)

Lo que hay que resolver antes, porque hoy ata Rings al arranque:

1. **`formatRingsTime` vive en `core/rings/sim.ts`** y `ui-views.ts` lo usa en el menú. Mientras siga ahí, todo `core/rings` se queda en la ruta del menú. Hay que moverlo a un módulo pequeño (por ejemplo, junto a las constantes). Es un cambio en `src/core/**`, sin cambio de comportamiento.
2. `game.ts` crea `RingsWorld` al arrancar y llama a `RingsWorld.themeFor` y `ringsWorld.setActive` en `setScreen`: pasan a depender de que el módulo esté cargado.
3. `renderRingsSetup`, `renderRingsHud`, `updateRingsHud`, `renderRingsSummary` y `resetReasonText` se usan desde el overlay y el bucle: se obtienen del módulo cargado.
4. Hace falta un estado de carga y de error con reintento para el chunk de Rings.
5. `store-decode.ts` solo importa `core/rings/constants.ts` (1 kB), que se queda en el arranque.

**Ahorro medido** con un experimento desechable en una copia de la rama (las tres importaciones de `game.ts` convertidas en `import()`, sin confirmar nada):

| Variante | JS hasta el menú, gzip | Archivos | Frente a la rama | Frente a v0.3.0 |
| --- | --- | --- | --- | --- |
| Hoy | 235,87 kB | 1 | — | +1,9 % |
| `import()` de Rings sin mover `formatRingsTime` | 224,19 kB | 4 | −5,0 % | −3,2 % |
| `import()` de Rings moviendo `formatRingsTime` | **214,56 kB** | 4 | **−9,0 %** | **−7,3 %** |

En la segunda variante salen del arranque 74,5 kB minificados (26,3 kB gzip) en tres chunks: vista 34,4 kB, núcleo 30,0 kB e interfaz 10,1 kB. Rolldown parte además lo compartido en chunks propios (`three.core` 62,6 kB gzip, `i18n` 21,9 kB, `boost` 2,4 kB), de ahí los cuatro archivos. Unirlos en uno daría 213,9 kB, un 0,3 % menos: no justifica configurar el troceado.

### 2. ¿Se alcanza el 20 %?

**Con la separación de Rings sola, no.** La meta son 185,19 kB y el experimento da 214,56 kB. Faltan unos 29 kB gzip, y el 68 % del bundle es three.js, que el menú necesita.

Qué más se ha medido o estimado:

| Palanca | Ahorro gzip | Cómo se obtuvo | Riesgo |
| --- | --- | --- | --- |
| Sustituir `GLTFLoader` por un lector mínimo de los `.glb` propios | hasta 19,1 kB (−8,1 %) | Medido con un sustituto vacío: es una cota superior. Un lector real costaría 1–2 kB. | Medio: los `.glb` los genera `npm run cars`, pero hay que cubrir materiales y nombres de malla. Cambia `scene.ts`. |
| Cargar bajo demanda el idioma que no se usa | unos 4,5 kB (−1,9 %) | Estimado: la mitad del gzip aislado de `i18n.ts`. Sin experimento. | Bajo-medio: el cambio de idioma pasa a ser asíncrono. |
| Rings + `GLTFLoader` | **195,10 kB: −15,7 % frente a v0.3.0** (−17,3 % frente a la rama) | Medido en una build conjunta (Rings con `import()` y el sustituto vacío del cargador). Sigue siendo cota superior. | — |
| Rings + `GLTFLoader` + idioma | unos 190,6 kB, −17,7 % frente a v0.3.0 | La build anterior menos la estimación del idioma. | — |

Ni sumando las tres palancas se llega al 20 %. Haría falta además sacar del arranque otros 5–6 kB gzip de interfaz que no se ve en el menú (revisión, guía, ajustes), cosa que no se ha medido. La recomendación es hacer la separación de Rings, medirla, y decidir con ese dato si merece la pena el lector de `.glb`. Si la meta no se alcanza, se entregan las mediciones y la explicación, como pide la tarea.

### 3. Frames antes y después

- Correr `npm run perf` en la rama antes y después de la fase B, en el mismo equipo y con la máquina libre, al menos tres veces cada uno.
- Usar `AXIS_PERF_VSYNC=off` y la columna de hilo principal: con vsync todo da 16,7 ms.
- Comprobar que el p95 no empeora más de un 5 % y repetir los ciclos de mapa, que ahora incluirán la primera carga del chunk de Rings.
- Perfilar la revisión (584 llamadas de dibujo) y, si el perfil lo justifica, las asignaciones por frame y las consultas DOM.
