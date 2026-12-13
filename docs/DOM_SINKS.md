# AXIS-02 — Inventario de destinos HTML y cierre de rutas de inyección DOM

Hallazgo H-02 de `AUDITORIA_Y_PLAN_DE_MEJORAS.md`. Este documento lista cada punto del código que convertía texto en HTML, qué datos llegaban a él, quién podía controlarlos, qué se pudo reproducir antes de la corrección y cómo quedó resuelto.

- **Base analizada:** rama `axis/02-dom` en `ff8ec0a` (ya incluye AXIS-01 y AXIS-04).
- **Referencia anterior a AXIS-01:** `0982ef0` (release v0.3.0), usada solo para las pruebas de reproducción.

## 1. Resumen

| | Antes (`ff8ec0a`) | Después |
|---|---|---|
| Asignaciones a `innerHTML` en `src/` | 23 (22 en `game.ts`, 1 en `rings-ui.ts`) | 1, en `src/app/dom.ts`, que solo recibe el texto fijo de una plantilla |
| `insertAdjacentHTML`, `outerHTML`, `document.write`, `DOMParser`, `createContextualFragment`, `srcdoc` | 0 | 0 |
| Datos variables que pasan por el analizador HTML | todos los interpolados | ninguno |
| Sinks en `controller.ts`, `scene.ts`, `i18n.ts`, `stick.ts`, `index.html` | 0 | 0 |

Resultado de la reproducción (detalle en la sección 4):

- **Reproducible en la base `ff8ec0a`:** el nombre del mando (`Gamepad.id`) se interpretaba como HTML en Ajustes › Controles y ejecutaba un manejador. Precondición: un dispositivo, real o virtual, conectado al equipo de la víctima.
- **No reproducible en `ff8ec0a`, sí en `0982ef0`:** todo lo que viene de `localStorage`. Los decodificadores de AXIS-01 lo rechazan antes de llegar a la interfaz. Antes de AXIS-01, 14 de los 17 campos de almacenamiento probados ejecutaban el marcador.
- **Exposición remota:** ninguna encontrada. La aplicación no lee la URL, no tiene servidor ni cuentas y no recibe datos de otros usuarios.

## 2. Cómo se corrigió

`src/app/dom.ts` añade `html`, una plantilla etiquetada sin dependencias:

1. Solo el texto escrito en el código fuente (las partes literales de la plantilla) se analiza como HTML, una vez, dentro de un `<template>`.
2. Cada `${valor}` se coloca después mediante el DOM:
   - entre etiquetas, como **nodo de texto** (`createTextNode`), o como nodo si es otro `html`;
   - dentro del valor de un atributo entre comillas, con **`setAttribute`** sobre el atributo que el autor escribió;
   - `?nombre="${condición}"` añade o quita un atributo booleano (`?checked`, `?selected`, `?data-focus`).
3. Un valor nunca se analiza. Una cadena con `<img onerror=…>`, comillas, entidades o `</script>` aparece con esos mismos caracteres y no puede crear elementos, atributos ni manejadores.
4. `html` **rechaza con un error** un valor en: nombre de etiqueta o de atributo, atributos `on…`, `style`, `href`, `src`, `srcdoc`, `action`, `formaction`, y dentro de `script`, `style`, `textarea` o `title`. También rechaza ser llamada con algo que no sea una plantilla literal.
5. Colores e imágenes que antes se escribían en `style="…"` o `src="…"` se asignan ahora como propiedades (`el.style.setProperty`, `el.style.color`, `img.src`).

No se usa ningún saneador ni se depende de CSP: la causa (concatenar datos en una cadena que luego se analiza) ya no existe.

`mount(el, …)` sustituye el contenido de un elemento con `replaceChildren`.

Además, `t()` en `i18n.ts` inserta sus argumentos con una función, para que `$&` o `$'` dentro de un argumento no se expandan.

### Archivos

| Archivo | Cambio |
|---|---|
| `src/app/dom.ts` | Nuevo. `html` y `mount`. |
| `src/app/ui-views.ts` | Nuevo. Vistas con datos externos extraídas de `game.ts` sin cambios de contenido: menú, ajustes, chips, tabla de puntuaciones, y sus auxiliares (`deviceLine`, `rollsNote`, `navHint`, `menuGlyphs`, `livesTag`, `touchKind`). No importa three.js, así se puede probar sin WebGL. |
| `src/app/notice.ts` | Nuevo. Aviso no bloqueante y `warnOnSaveError`, que completa el aviso de guardado de AXIS-01 ([STORAGE.md](STORAGE.md)). |
| `src/app/game.ts` | Cada `innerHTML = \`…\`` pasa a `mount(el, html\`…\`)`. |
| `src/app/rings/rings-ui.ts` | Igual. Las funciones devuelven un `DocumentFragment` y pierden el sufijo `Html`. |
| `src/app/i18n.ts` | Textos `store.saveFailed` (en/es) y el cambio en `t()`. |
| `src/style.css` | Regla `.notice`. |

## 3. Inventario

Las líneas son las de `ff8ec0a`. «Origen» usa estas categorías:

- **A — externo en bruto:** cadena que entrega el navegador o el almacenamiento sin forma fija (`Gamepad.id`, códigos de tecla, etiquetas de botón).
- **B — número almacenado:** valores de `localStorage` (preferencias, perfil, estadísticas).
- **C — enumeración almacenada que elige un texto:** `t(\`level.${p.level}\`)` y similares. `t()` devuelve la propia clave si no existe, así que un valor inválido se repetía tal cual en el HTML.
- **D — estático:** constantes del código (i18n, `core/`, `package.json`, glifos).
- **E — calculado en la sesión:** números de la simulación, del reloj o del generador.

«Precondición» es lo que un atacante necesita para controlar el dato: **almacenamiento** (escribir en `localStorage` de este origen), **dispositivo** (conectar un mando con nombre manipulado) o **ninguna** (no es controlable).

Las referencias `game.ts:línea` son las del archivo antes de la corrección. Desde AXIS-06 esas funciones viven, con el mismo nombre, en `src/app/ui/` (vistas), `src/app/modes/` (modos) y `src/app/nav/screens.ts` (`setScreen`); `game.ts` solo compone y arranca la aplicación.

| # | Destino (base) | Datos interpolados | Origen | Precondición | Resolución |
|---|---|---|---|---|---|
| 1 | `game.ts:141` `renderPadPanel` → `#padpanel` | Textos i18n | D | ninguna | `mount` + `html` |
| 2 | `game.ts:159` `drawPad` → `#g-chips` (vía `chipsHtml`, `:133`) | Nombre de la tecla o botón asignado (`controller.actionLabel`), textos i18n | A (perfil almacenado, `KeyboardEvent.code`, índice de botón), D | almacenamiento | `chips()` en `ui-views.ts`; la etiqueta es un nodo de texto |
| 3 | `game.ts:179` `setScreen` → `#hud` (HUD de Rings) | Mapa y modo (enumeraciones almacenadas), color del mapa, textos i18n | C, D | almacenamiento | `renderRingsHud`; colores con `style.color` / `style.borderColor` |
| 4 | `game.ts:211` `renderMenu` → `#menu` | Nivel, modo, coche, mapa y modo de Rings; temporizador; récords y mejor tiempo; línea de dispositivo; ayuda de navegación; versión | B, C, D | almacenamiento | `menuView()` en `ui-views.ts` |
| 5 | `game.ts:235` `renderHud` → `#hud` | Textos i18n | D | ninguna | `mount` + `html` |
| 6 | `game.ts:280` `updateHud` → `#h-banner` (cada fotograma) | Número de ronda, porcentaje, nivel de la partida | E, C | almacenamiento (nivel) | Nodos de texto; se reconstruye solo cuando cambia, con una clave guardada en un `WeakMap` (antes se comparaba `innerHTML`) |
| 7 | `game.ts:355` `renderResult` → `#result` | Porcentaje, error, umbral, puntos, glifos | E, D | ninguna | `mount` + `html` |
| 8 | `game.ts:410` `showSummary` → `#summary` | Nivel y modo; segundos; aciertos, medias, puntuación; **tabla de puntuaciones almacenada** (puntos, poses, nivel, racha, fecha); récord; semilla; versiones; `title` de cada ronda | B, C, E, D | almacenamiento | `html`; la tabla pasa a `boardTable()` en `ui-views.ts`; `title` con `setAttribute` |
| 9 | `game.ts:474` `showRingsSummary` → `#summary` | Mapa, modo, tiempo, caídas, aros, mejor tiempo almacenado, ayuda de navegación | B, C, E, D | almacenamiento | `renderRingsSummary` |
| 10 | `game.ts:563` `renderPractice` → `#practice` | Ángulos del objetivo y `practiceArrivalSec` **dentro de `value="…"`**; velocidad de la demo; nombres de poses | B, E, D | almacenamiento | `html`; `value` con `setAttribute`; `checked`/`selected` con `?atributo` |
| 11 | `game.ts:659` `openReview` → `#review` | Duración de la grabación en `max="…"`, textos i18n | E, D | ninguna | `mount` + `html` |
| 12 | `game.ts:707` `updateReview` → `#rv-chips-a` (cada fotograma) | Chips sin etiqueta de tecla | D | ninguna | `chips()`; se reconstruye solo al cambiar |
| 13 | `game.ts:714` `updateReview` → `#rv-chips-b` | Igual que 12 | D | ninguna | Igual que 12 |
| 14 | `game.ts:715` `updateReview` → `#rv-chips-b` | Igual que 12 | D | ninguna | Igual que 12 |
| 15 | `game.ts:743` `closeOverlay` → `#hud` (HUD de Rings) | Igual que 3 | C, D | almacenamiento | Igual que 3 |
| 16 | `game.ts:758` `renderOverlay` → `#overlay` | Cadena vacía | D | ninguna | `mount(el)` |
| 17 | `game.ts:772` pausa → `#overlay` | Coche y nivel (enumeraciones almacenadas), motivo de la pausa (clave i18n fija) | C, D | almacenamiento | `mount` + `html` |
| 18 | `game.ts:785` ajustes de Rings → `#overlay` (`renderRingsSetupHtml`, con `controlsSummaryHtml`) | **Nombres de teclas y botones asignados**; mejor tiempo y caídas almacenados; mapa, modo, nivel inicial; títulos de nivel; colores e imágenes de los mapas | A, B, C, D | almacenamiento | `renderRingsSetup`; `--map-accent` con `style.setProperty`; imagen con `img.src` |
| 19 | `game.ts:797` toques de balón → `#overlay` | Nivel, temporizador, intentos, diseño del balón (en atributos `data-*`, `aria-label`, `title`), récord | B, C, D | almacenamiento | `mount` + `html` |
| 20 | `game.ts:806` coches → `#overlay` | Coche seleccionado, lista fija de coches | C, D | almacenamiento | `mount` + `html` |
| 21 | `game.ts:811` créditos → `#overlay` | Textos i18n; enlaces fijos | D | ninguna | `mount` + `html` (los `href` están escritos en la plantilla, sin valores) |
| 22 | `game.ts:821` ajustes → `#overlay` (`settingsHtml`, `:835`) | **`Gamepad.id`** (`:881`); **etiquetas de tecla y de botón** (`:848-849`); sensibilidad, zona muerta, zona muerta de voltereta, `practiceArrivalSec`, `briefDelaySec` **dentro de `value="…"`**; ejes; temporizador, intentos, récords; enumeraciones | A, B, C, D | **dispositivo** (nombre del mando) y almacenamiento | `settingsView()` en `ui-views.ts`; nombre del mando y etiquetas como nodos de texto; `value` con `setAttribute` |
| 23 | `rings-ui.ts:263` `updateRingsHud` → `#r-banner` (cada fotograma) | Título del nivel, motivo del reinicio, nivel siguiente | D, E | ninguna | Nodos de texto; se reconstruye solo al cambiar |

Otros puntos revisados que no son destinos HTML y no cambian:

- `game.ts` `exportCalibration`: `a.href` recibe un `blob:` creado en la misma función y `a.download` una fecha generada por `Date`. El nombre del mando va dentro del JSON descargado, no al DOM.
- `document.title`, `textContent`, `className`, `classList`, `dataset` y `style.width` / `style.transform`: reciben textos i18n, números o valores de una lista fija.
- `controller.ts`, `scene.ts`, `stick.ts`, `i18n.ts`, `index.html`: sin destinos HTML.

### Interpolaciones que permanecen

Ninguna interpolación llega ya al analizador HTML. Lo que sigue escrito como marcado es texto fijo del autor:

| Dónde | Qué queda en la plantilla | Por qué es aceptable |
|---|---|---|
| `dom.ts` `tpl.innerHTML = src` | Las partes literales de una plantilla, con marcadores en el lugar de los valores | `html` exige una plantilla literal (objeto congelado con `raw`); una cadena calculada es rechazada. Es el único `innerHTML` de `src/`, y una prueba falla si aparece otro |
| Créditos (`game.ts`) | Cuatro `href="https://…"` | Escritos en el código, sin valores |
| `rings-ui.ts` | Iconos SVG | Escritos en el código, sin valores |

Los textos de `i18n.ts` (categoría D) son constantes del autor y **no contienen marcado**; aun así pasan como nodos de texto, igual que el resto. Algunos textos contienen `&` («Sources & credits», entre otros) y se muestran igual que antes.

Valores de la categoría D que se asignan por propiedad y no por plantilla: el color de cada mapa (`RINGS_MAP_META[…].accent`, en `core/rings`) y la ruta de su imagen (`import.meta.env.BASE_URL` + nombre fijo).

## 4. Reproducción antes de la corrección

**Método.** Chromium sin interfaz (Playwright 1.66, `chromium-1259`) contra `vite dev`. Marcador inocuo: `<img src=x onerror="window.__axisProbe='…'">`, que solo escribe una propiedad en `window`. Para atributos: `3"><img src=x onerror=…>`. Un caso por campo; en cada uno se recorrieron menú, las tres pestañas de Ajustes, Toques de balón, Coches, ajustes de Rings, práctica libre y una partida sin fin, y se comprobó si existía `window.__axisProbe` y si había un `<img src="x">` dentro de `#ui`.

- El mando se simuló sustituyendo `navigator.getGamepads` antes de cargar la página. **No se probó con hardware real**, así que no está verificado qué caracteres deja pasar cada navegador desde el descriptor USB o Bluetooth del dispositivo.
- El almacenamiento se sembró con `localStorage.setItem` antes de cargar.

| Campo manipulado | `0982ef0` (antes de AXIS-01) | `ff8ec0a` (base de esta tarea) | Dónde se ejecutaba |
|---|---|---|---|
| `Gamepad.id` | **Ejecuta** | **Ejecuta** | Ajustes › Controles |
| `profile.keys.rollLeft` | **Ejecuta** | Rechazado | Ajustes › Controles; chips del panel del mando |
| `profile.keys.gas` | **Ejecuta** | Rechazado | Ajustes › Controles; ajustes de Rings |
| `profile.pad.rollLeft.index` | **Ejecuta** | Rechazado | Ajustes › Controles |
| `profile.tuning.sensitivity` (atributo `value`) | **Ejecuta** | Rechazado | Ajustes › Controles |
| `prefs.level` | **Ejecuta** | Rechazado | Menú (desde el arranque) |
| `prefs.guideMode` | **Ejecuta** | Rechazado | Menú |
| `prefs.car` | **Ejecuta** | Rechazado | Menú |
| `prefs.ringsMap` | **Ejecuta** | Rechazado | Menú |
| `prefs.timerSec` | **Ejecuta** | Rechazado | Menú |
| `prefs.endlessLives` | **Ejecuta** | Rechazado | Ajustes › Juego; Toques de balón |
| `prefs.practiceArrivalSec` (atributo `value`) | **Ejecuta** | Rechazado | Ajustes › Juego; práctica libre |
| `stats.records[…].score` | **Ejecuta** | Rechazado | Menú |
| `stats.endless[…][0].score` | **Ejecuta** | Rechazado | Menú |
| `stats.rings[…].deaths` | **Ejecuta** | Rechazado | Ajustes de Rings |
| `stats.rings[…].timeSec` | No se reprodujo | Rechazado | — (`formatRingsTime` lo convierte en número antes de mostrarlo) |
| `prefs.ballSkin` | No se reprodujo | Rechazado | — |
| `prefs.guidePos` | No se reprodujo | Rechazado | — |

«Rechazado» significa que el decodificador de AXIS-01 sustituyó el valor por el predeterminado y la página no mostró ni ejecutó nada. `ballSkin` y `guidePos` solo se usan para comparar con una lista fija, de ahí que no llegaran al HTML. `deaths` y `timeSec` se sembraron juntos en un mismo caso; el marcador que se ejecutó fue el de `deaths`.

Una primera pasada sobre `ff8ec0a` usó `version: 3` en el perfil y el perfil entero se descartaba por la versión; los casos de perfil se repitieron con `version: 1` y el resultado fue el mismo (rechazados por validación).

**Después de la corrección** (servidor de desarrollo y compilación de producción): con `Gamepad.id = <img src=x onerror="window.__axisProbe='pad'">`, Ajustes › Controles muestra esa cadena como texto, `window.__axisProbe` no existe y no hay ningún `<img src="x">`.

### Local frente a remoto

| Vector | Qué necesita el atacante | Valoración |
|---|---|---|
| Nombre del mando | Conectar al equipo de la víctima un dispositivo (o un controlador virtual) cuyo nombre contenga HTML, y que la víctima abra Ajustes › Controles. El nombre se cortaba a 60 caracteres, suficiente para el marcador | **Local / acceso físico.** Era el único vector vivo en la base. Cerrado |
| `localStorage` | Ejecutar código en el mismo origen, usar las herramientas de desarrollo del navegador de la víctima, o una extensión con acceso a la página | **Local.** Quien ya ejecuta código en el origen no gana nada nuevo; el riesgo real es la persistencia (un valor plantado una vez se ejecutaba en cada arranque). Cerrado dos veces: AXIS-01 valida al leer y esta tarea no analiza valores |
| Origen compartido | Si el juego se sirviera bajo un origen compartido con otras aplicaciones (por ejemplo `usuario.github.io/proyecto`), cualquiera de ellas podría escribir en el mismo `localStorage` | No aplica al despliegue actual (`vercel.json`, origen propio). Conviene tenerlo presente si cambia el alojamiento |
| URL, red, otros usuarios | — | **Sin vector.** El código no lee `location`, no hace peticiones con datos de usuario y no muestra contenido de terceros |

No se encontró ninguna forma de que un tercero remoto, sin acceso al equipo ni al origen, haga llegar datos a estos destinos.

## 5. Pruebas de regresión

`tests/dom/` con happy-dom (`// @vitest-environment happy-dom`), 141 pruebas:

- `dom.test.ts`: `html` y `mount` con siete cadenas hostiles (etiqueta con manejador, comilla que cierra el atributo, manejador suelto, `</script>`, entidades, `javascript:`, patrones `$&`) en texto y en atributos; rechazo de `on…`, `style`, `href`, `src`, `srcdoc`, nombres de etiqueta o atributo y texto en bruto.
- `views.test.ts`: las vistas reales (`settingsView`, `menuView`, `chips`, `boardTable`, `renderRingsSetup`, `renderRingsHud` + `updateRingsHud`, `renderRingsSummary`) con esas cadenas como nombre del mando, tecla asignada, índice de botón o eje, y valores almacenados. Los valores se escriben directamente en `store` en memoria, **saltándose los decodificadores de AXIS-01**, para probar la capa de renderizado por sí sola.
- `notice.test.ts`: el aviso de guardado, y una prueba que recorre `src/**/*.ts` e `index.html` y falla si aparece un destino HTML fuera de `dom.ts`.

Qué comprueba cada caso: los mismos elementos y los mismos nombres de atributo que con un valor inocuo; ningún `script`, `iframe`, `img src=x`, atributo `on…` ni URL `javascript:`; la cadena hostil visible como texto literal; el marcador sin definir.

**Límite de happy-dom:** no ejecuta manejadores en línea, así que «no se ejecutó nada» pasaría también con código vulnerable. Por eso las pruebas se apoyan en la estructura, e incluyen dos controles que construyen el HTML a la antigua y verifican que el detector sí lo ve. La ejecución real se comprobó en Chromium (sección 4). Como control adicional, al hacer que `html` analizara los valores como HTML fallaron 62 de las 141 pruebas.

Ninguna prueba depende de CSP.

## 6. Diferencias observables en el DOM

Se volcó `#ui` en 34 estados (menú, Ajustes con sus tres pestañas y variantes, pausa, Toques de balón, Coches, Créditos, ajustes de Rings cerrado y abierto, práctica, demo, HUD, resultado, repaso, resúmenes de partida y de carrera sin fin, HUD de Rings) antes y después, con y sin mando, y se compararon. Mismos elementos, clases, ids, atributos `data-*` y `aria-*`, texto visible y elemento enfocado. Diferencias:

1. **Atributo `style` de tres elementos de Rings**, ahora asignado por propiedad. `#r-level`: `style="color:#rrggbb"` → `style="color: rgb(r, g, b);"`. `#r-title`: `border-color` en `rgba(…)`. `.rings-map-btn` y `.rings-map-blurb`: `--map-accent:#…` → `--map-accent: #…;`. Mismo color en pantalla; solo cambia cómo se serializa.
2. **Orden de atributos** en las cuatro `<img>` de los mapas (`src` pasa al final) y en los elementos con atributo booleano. No afecta a selectores.
3. **Nuevo elemento `#notice`** (`div.notice[role=status]`), hijo de `#ui`. Solo existe después del primer fallo de guardado; sin controles enfocables y con `pointer-events: none`.
4. **Nodos de texto:** donde había un único nodo de texto con varios valores ahora puede haber varios contiguos. `textContent` e `innerText` son iguales.
5. Los chips del repaso y los dos rótulos (`#h-banner`, `#r-banner`) ya no se reescriben en cada fotograma, solo cuando cambian.

Ruido que no es una diferencia: la clase `enter` de las secciones (dura 0,9 s tras cambiar de pantalla), el texto de `#p-demotext` y los números del reloj cambian también entre dos ejecuciones de la misma compilación. La comparación de referencia fue compilación anterior contra compilación posterior; en modo desarrollo las sugerencias de la guía varían respecto a la compilación, antes y después por igual.

Aviso para quien repita estas comparaciones o escriba pruebas en navegador: un mando real conectado al equipo llega también a Chromium sin interfaz por la Gamepad API, y sus botones mueven los menús (confirmar, atrás) en mitad de la prueba. Ocurrió durante esta tarea, con la compilación anterior y con la posterior por igual. Las comparaciones finales se hicieron sustituyendo `navigator.getGamepads` por una lista vacía (o por el mando simulado) antes de cargar la página.

También se leyó en Chromium el estado vivo de los controles (propiedades `value` y `checked` de los `input` y `select` de Ajustes, práctica y repaso, con valores no predeterminados sembrados en el almacenamiento) en la compilación anterior y en la posterior: idéntico.

No se pudo volcar el resumen final de Rings (exige terminar los 20 niveles); está cubierto por pruebas unitarias y por lectura de la plantilla.

## 7. Aviso de guardado (completa AXIS-01)

`warnOnSaveError(ui)` conecta `store.onSaveError` a un aviso en la parte inferior de la pantalla: una vez por visita, se oculta a los 8 segundos y no bloquea el juego. No muestra el error del navegador, solo el texto `store.saveFailed` (en/es). No había un patrón de aviso previo en la aplicación; se añadió `.notice` en `style.css`.

## 8. Pendiente

- Probar con un mando real cuyo nombre contenga caracteres especiales, para saber qué deja pasar cada navegador. No cambia la corrección, solo afina la valoración del riesgo previo.
- CSP y demás encabezados: declarados en AXIS-03 ([SECURITY_HEADERS.md](SECURITY_HEADERS.md)) como segunda barrera; su efecto en un despliegue real sigue sin comprobar.
- La división de `game.ts` ya se hizo (AXIS-06): las vistas están en `src/app/ui/` y `ui-views.ts`, como indica la nota de la sección 3.
