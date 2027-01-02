# Contribuir a AXIS

Guía corta para cambiar el código sin romper lo que ya está verificado. El detalle de cada control está en [docs/CI.md](docs/CI.md).

## Preparar el entorno

```bash
nvm use                    # Node 22.23.5 (.nvmrc); vale cualquier 22.x desde 22.18
npm ci
npx playwright install     # una vez, solo si vas a correr las suites de navegador
npm run dev                # http://localhost:5173
```

## Antes de abrir un PR

Obligatorio en todo cambio; son los mismos pasos que el job `Typecheck, lint, test, build` de CI, más la auditoría:

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run audit              # necesita red; un fallo de red es un fallo, no un resultado limpio
```

Además, según lo que toques, conviene correr la suite que lo cubre (CI corre las dos de navegador en los jobs `End-to-end (Playwright, <navegador>)`):

| Si cambias… | Suite que lo cubre |
|---|---|
| Algo que se ve o se pulsa en el navegador (`src/app/**`, `src/style.css`, `index.html`) | `npm run test:e2e` |
| `vercel.json`, recursos que carga la página, estilos o plantillas HTML | `npm run test:e2e:headers` |
| Carga de recursos, el bundle, la escena o Rings | `npm run perf` mide; no es una prueba de aceptación. Método y cifras en [docs/PERFORMANCE.md](docs/PERFORMANCE.md) |

Si te piden enseñar un cambio visual antes de aprobarlo (capturas, antes y después), el método está en [docs/COMPARATIVAS.md](docs/COMPARATIVAS.md).

Las tres reconstruyen `dist/`: no las corras a la vez en la misma copia. Un mando real conectado al equipo llega también a los navegadores sin interfaz; las suites lo sustituyen por uno simulado, pero desconéctalo si haces comprobaciones a mano con Playwright.

Hoy CI no bloquea nada por sí solo: `main` no tiene protección de rama y los workflows aún no se han ejecutado en GitHub (ver [docs/CI.md](docs/CI.md#activación-externa)). Pasar los controles en local es responsabilidad de quien abre el PR.

En el PR indica qué hallazgo o tarea atiende, qué cambió, qué pruebas añadiste y qué queda sin verificar. No presentes como hecho algo que solo se comprobó en local o con dobles.

## Reglas

Las que hace cumplir la suite (`tests/dom/notice.test.ts` recorre `src/**/*.ts` e `index.html`):

- **Ningún destino HTML nuevo fuera de `src/app/dom.ts`.** Nada de `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `DOMParser`, `createContextualFragment`, `setHTMLUnsafe` ni `srcdoc`. Las vistas se escriben con la plantilla `html` y `mount`, que colocan cada valor como texto o con `setAttribute`. Contexto en [docs/DOM_SINKS.md](docs/DOM_SINKS.md).
- **Ningún atributo `style` escrito como texto**, ni `setAttribute('style', …)`, `cssText` o elementos `<style>`. Un valor fijo va en una clase de `src/style.css`; uno calculado, por CSSOM (`el.style.width = …`, `el.style.setProperty(…)`). La CSP no tiene `'unsafe-inline'` y no se vuelve a abrir ([docs/SECURITY_HEADERS.md](docs/SECURITY_HEADERS.md)).

Las que se mantienen por convención y revisión (hoy se cumplen, pero ninguna prueba las vigila directamente):

- **`src/core/` no importa DOM, Three.js ni nada de `src/app/`.** Es la simulación determinista y sus pruebas corren en Node sin navegador.
- **No se cambia física, puntuación ni generación de rondas para arreglar una prueba de interfaz o de rendimiento.** Un cambio de `src/core/` que altere resultados es un cambio de producto y se trata aparte, con sus pruebas.
- **Todo lo que se registra fuera de la memoria propia pasa por un `Scope`** (`src/app/lifecycle.ts`): listeners, `requestAnimationFrame`, temporizadores y limpiezas. Así `dispose()` lo retira todo. Las pruebas de `tests/dom/app-lifecycle.test.ts` y `tests/e2e/lifecycle.spec.ts` cuentan listeners y frames tras arrancar y parar varias veces, de modo que una fuga en el arranque sí se detecta. Única excepción actual: el temporizador del aviso en `src/app/notice.ts`, que `clearNotice` cancela al parar.
- **Lo que se lee de `localStorage`, del mando o del teclado es entrada no confiable.** Un campo nuevo en preferencias, perfil o estadísticas necesita su validación en `src/app/store-decode.ts` y su caso en `tests/store.test.ts` ([docs/STORAGE.md](docs/STORAGE.md)).
- **Ningún origen externo ni dependencia de ejecución nueva sin justificarlo.** La CSP solo admite el propio origen.

## Dónde va cada prueba

| Carpeta | Qué prueba | Herramienta |
|---|---|---|
| `tests/*.test.ts` | Simulación, puntuación, generación, Rings, resolución dinámica y almacenamiento | Vitest en Node |
| `tests/dom/*.test.ts` | Vistas con datos hostiles, entrada de teclado y mando, capturas, ciclo de vida, aviso de guardado, i18n | Vitest con happy-dom |
| `tests/e2e/*.spec.ts` | Flujos completos en Chromium, Firefox y WebKit sobre la build de producción | Playwright (`npm run test:e2e`) |
| `tests/e2e/headers-*.spec.ts` | La misma build servida con los encabezados de `vercel.json` | Playwright (`npm run test:e2e:headers`) |
| `tests/helpers/` | Mando simulado, guardia de consola, localizadores | — |
| `scripts/perf/*.perf.ts` | Mediciones, no pruebas de aceptación | Playwright (`npm run perf`) |

Las pruebas e2e fallan ante cualquier error de consola no esperado. happy-dom no ejecuta manejadores en línea ni dibuja WebGL: lo que dependa de eso se comprueba en `tests/e2e`.

## Ramas y commits

La convención que se ve en el historial:

- Una rama por tarea, en su propio worktree junto al repositorio: `axis/NN-nombre` en `../RL-training-axis-NN-nombre` para las tareas de la auditoría (antes, `feat/nombre` para funciones).
- Las ramas de tarea se integran con un commit de merge en una rama de integración (`feat/audit-hardening` para la auditoría), y esa rama es la que va a `main`.
- Mensajes en inglés con la forma `Tipo(ámbito): qué cambia`, con `Feat`, `Fix`, `Refactor`, `Perf`, `Test`, `Docs` o `Chore`, y el identificador de la tarea al final cuando aplica: `Fix(input): … (AXIS-06)`.
- No se versionan `data/`, `dist/`, `dist-perf/` ni `tests/.artifacts/`. No borres ni muevas `data/`: son datos locales de investigación.

Desplegar, cambiar ajustes de GitHub o Vercel y publicar versiones no forma parte de un PR de código y requiere autorización del propietario.
