# CI y cadena de suministro (AXIS-04)

Controles automáticos del repositorio, cómo ejecutarlos en local y qué depende de configuración externa en GitHub. Estado verificado el 2026-12-12.

> **Importante:** que estos workflows existan no bloquea ningún merge. Hoy `main` no tiene protección de rama ni rulesets (comprobado con `gh api repos/Frank004/RL-AXIS-Aerial-control-trainer/branches/main/protection` → `404 Branch not protected`, y `.../rulesets` → `[]`). Hasta activar lo descrito en [Activación externa](#activación-externa), un PR con CI en rojo se puede fusionar igual y se puede empujar directo a `main`.

## Controles

| Control | Dónde corre | Job (nombre del check) | En local |
| --- | --- | --- | --- |
| Instalación reproducible | `ci.yml` | `Typecheck, lint, test, build` | `npm ci` |
| TypeScript (app, pruebas, scripts y configs) | `ci.yml` | `Typecheck, lint, test, build` | `npm run typecheck` |
| Lint (oxlint) | `ci.yml` | `Typecheck, lint, test, build` | `npm run lint` |
| Pruebas unitarias (Vitest) | `ci.yml` | `Typecheck, lint, test, build` | `npm test` |
| Build de producción | `ci.yml` | `Typecheck, lint, test, build` | `npm run build` |
| Auditoría de dependencias | `ci.yml` | `Dependency audit` | `npm run audit` |
| Detección de secretos (gitleaks) | `ci.yml` | `Secret scan (gitleaks)` | `gitleaks git --redact --verbose .` |
| Pruebas end-to-end (Playwright) | `ci.yml` | `End-to-end (Playwright, chromium)`, `(…, firefox)`, `(…, webkit)` | `npx playwright install` y `npm run test:e2e` |
| Análisis estático (CodeQL) | `codeql.yml` | `CodeQL (javascript-typescript)` | No aplica; ver resultados en *Security → Code scanning* |
| Actualización de dependencias y acciones | `dependabot.yml` | — | — |

`ci.yml` y `codeql.yml` corren en cada `pull_request` y en cada `push` a `main`; CodeQL además corre los lunes. Una ejecución nueva sobre la misma rama cancela la anterior.

### Node

- `.nvmrc` fija `22.23.5`; CI lo lee con `node-version-file`, así que es la única fuente de la versión.
- `engines.node` es `^22.18.0`. El mínimo sale de la cadena de herramientas (Vitest 5 pide `^22.12.0 || ^24 || >=26`; Vite 8 y oxlint piden `^20.19.0 || >=22.12.0`) y de que `npm run cars` y `npm run audit` ejecutan TypeScript directamente con `node`, algo que no necesita flags desde 22.18. El rango se limita a la versión mayor 22 a propósito: Vercel elige la versión de Node a partir de `engines.node`, y un rango abierto lo dejaría saltar de versión mayor sin pasar por CI.
- Dependabot no actualiza `.nvmrc`. Subir Node es un cambio manual: `.nvmrc`, `engines` y `@types/node` en el mismo PR.

### TypeScript

`npm run typecheck` comprueba dos proyectos:

- `tsconfig.json`: `src` y `tests` (sin `tests/e2e`), tipos de navegador. Tiene activos `noUnusedLocals` y `noUnusedParameters`; un parámetro que deba quedarse sin usar lleva prefijo `_`.
- `tsconfig.scripts.json`: `scripts/`, los `*.config.ts` de la raíz (Vite, Vitest, Playwright) y `tests/e2e`, con tipos de Node. Los patrones no fallan si esos archivos aún no existen.

`npm run build` sigue ejecutando `tsc --noEmit` antes de `vite build`, y es lo que usa Vercel.

### Lint

`oxlint` con `.oxlintrc.json` (ESLint no es opción: `typescript-eslint` no admite TypeScript 7). El script usa `--deny-warnings`, así que cualquier aviso rompe CI. Decisiones de configuración, comentadas también en el archivo:

- Categoría `correctness` como error. `suspicious` queda apagada: al preparar AXIS-04 daba 35 hallazgos (`no-shadow`, `consistent-function-scoping`, `no-array-sort`, `prefer-add-event-listener`), casi todos en `src/app/game.ts` y `src/core/**`. Desde entonces `game.ts` se dividió (AXIS-06) y se añadieron pruebas y scripts: el 2026-12-13, `npx oxlint -D suspicious src tests scripts` da 114, la mayoría en `tests/` y `scripts/perf/`. Hay que volver a contar y limpiar antes de activarla.
- `vitest/no-conditional-expect` y `vitest/expect-expect` apagadas: las pruebas actuales afirman dentro de bucles y condiciones (17 hallazgos). `vitest/valid-expect` admite dos argumentos porque Vitest acepta `expect(valor, mensaje)`.

### Auditoría de dependencias

`npm run audit` ejecuta `scripts/audit-check.ts`, que llama a `npm audit --json` y falla si hay algún aviso **alto o crítico** sin excepción vigente. Sin excepciones equivale a `npm audit --audit-level=high`, que también se puede ejecutar a mano.

Falla en cerrado: si npm no llega al registro, si la salida no es JSON o si el informe no tiene la forma esperada, el resultado es fallo. Un error de red nunca cuenta como auditoría limpia, y el job no usa `continue-on-error` ni `|| true`.

#### Excepciones para vulnerabilidades altas o críticas

La respuesta por defecto es actualizar la dependencia (o forzar la versión corregida con `overrides`). Solo si no hay corrección disponible, o si el aviso no aplica a AXIS, se registra una excepción:

1. Abrir un PR que añada la entrada a `.github/audit-exceptions.json`:

   ```json
   {
     "exceptions": [
       {
         "id": "GHSA-xxxx-xxxx-xxxx",
         "owner": "usuario-de-github",
         "expires": "2027-01-31",
         "reason": "Solo afecta al servidor de desarrollo; sin versión corregida todavía."
       }
     ]
   }
   ```

2. Los cuatro campos son obligatorios. `owner` es la persona que responde por retirar la excepción. `expires` es el último día válido (UTC); usar como máximo 30 días para críticas y 90 para altas.
3. El PR lo aprueba el propietario del repositorio. El motivo debe explicar por qué el riesgo es aceptable en este proyecto.
4. Al vencer, la excepción deja de valer y el job vuelve a fallar, aunque el aviso ya no exista, hasta que se retire la entrada o se renueve con un PR nuevo y su justificación.

Una entrada mal formada (sin responsable, sin fecha o con un id que no sea GHSA) hace fallar el job. Las excepciones vigentes se listan en el log de cada ejecución.

### Detección de secretos

El job descarga gitleaks 8.30.1 desde su release, verifica el SHA-256 del archivo y revisa **todo el historial** (`fetch-depth: 0`). Corre con `--redact`: el log indica archivo, línea, commit y regla, pero nunca el valor encontrado. No se genera ni se sube ningún informe.

Si aparece un hallazgo real, el secreto se considera comprometido: hay que revocarlo y rotarlo. Borrarlo en un commit posterior no basta porque sigue en el historial. Un falso positivo se resuelve con un `.gitleaks.toml` o un `.gitleaksignore` revisado en PR, nunca desactivando el job.

Dependabot no actualiza esta versión; subirla implica cambiar `GITLEAKS_VERSION` y `GITLEAKS_SHA256` juntos en `ci.yml`.

### CodeQL

Analiza `javascript-typescript` con `build-mode: none`. Es el único job con un permiso elevado (`security-events: write`, para subir resultados). Los hallazgos aparecen en *Security → Code scanning* y como anotaciones en el PR.

### Permisos y acciones fijadas

- Los dos workflows declaran `permissions: contents: read` a nivel global; solo el job de CodeQL añade `security-events: write`.
- Todos los `checkout` usan `persist-credentials: false`.
- Cada acción está fijada a un SHA de commit completo, con la versión en un comentario. Los SHA se resolvieron con `gh api repos/<owner>/<repo>/git/ref/tags/<tag>` (y `git/tags/<sha>` cuando el tag es anotado):

| Acción | Versión | Commit |
| --- | --- | --- |
| `actions/checkout` | v7.0.1 | `3d3c42e5aac5ba805825da76410c181273ba90b1` |
| `actions/setup-node` | v7.2.0 | `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` |
| `actions/upload-artifact` | v7.0.2 | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` |
| `github/codeql-action` (`init`, `analyze`) | v4.39.6 | `819595899d1cfe1cc8699600736abce75d59edb3` |

Dependabot (`github-actions`, semanal) propone las actualizaciones de estos SHA. Al revisarlas, comprobar que el SHA corresponde al tag indicado.

## Fallos conocidos en `main`

Anotados el 2027-01-01 sobre `7c3b1b2` ([ejecución 53106572106](https://github.com/Frank004/RL-AXIS-Aerial-control-trainer/actions/runs/53106572106)). Ya estaban antes de los PR #11, #12 y del arreglo del escenario de Endless. Quien corrija uno, que borre su apartado.

### 1. El piloto de Retro no termina 13 niveles en CI — sin asignar

`tests/rings-gauntlet-pilot.test.ts`, job `Typecheck, lint, test, build`. Es el que mantiene ese job en rojo.

- Falla en CI (Linux x64, Node 22.23.5) y pasa en un Mac con Apple M5 Pro (arm64, mismo Node): 21 de 21.
- No es intermitente: fallan los mismos 13 niveles en `main` y en los PR #11 y #12.

| Nivel | Dónde se detiene | Motivo |
| --- | --- | --- |
| 2 Rise and Fall | 69 % | `miss_wall` |
| 3 Launch and Catch | 97 % | `miss_wall` |
| 4 Horseshoe | 66 % | `miss_wall` |
| 5 Left and Right | 36 % | `miss_wall` |
| 8 Under the Arch | 59 % | `miss_wall` |
| 9 Long Climb | 87 % | `miss_wall` |
| 10 Tunnel | 92 % | `oob` |
| 12 Wall to Roof | 75 % | `miss_wall` |
| 15 Column | 86 % | `oob` |
| 16 Blockers | 50 % | `miss_wall` |
| 18 Needle | 96 % | `miss_wall` |
| 19 Clockwork | 81 % | `oob` |
| 20 Gauntlet | 87 % | `oob` |

**Hipótesis, sin comprobar:** el último decimal de alguna operación (`Math.sin`, `Math.pow`…) difiere entre arm64 y x64, y el piloto, cuyos ajustes están buscados al límite, amplifica esa diferencia hasta salirse de la línea.

**Por dónde empezar:**

1. Reproducirlo en Linux x64 (contenedor `linux/amd64` o un runner) y comparar tick a tick con el Mac el nivel 5, que es el que antes se desvía. Buscar el primer valor distinto.
2. Si se confirma, buscar con `scripts/gauntlet-sweep.ts` ajustes que terminen el nivel en las dos plataformas y con margen, no solo en una. Van en `tests/helpers/gauntlet-clears-N.ts`.
3. No aflojar la prueba, no saltarla en CI y no tocar la física ni los niveles solo para que pase. Si ningún ajuste termina un nivel, el hallazgo es del nivel.

**Terminado cuando:** los 21 casos pasan en CI y en un Mac arm64, tres ejecuciones seguidas.

### 2. `tests/puffs.test.ts` falla a veces — sin asignar

«lays the trail along the way the car came, so a fast car leaves a line and not beads»: `expected 0 to be greater than 0` (línea 44). Falló en `main` y pasó en los PR #11 y #12 sin que nadie tocara ese código. Causa probable: `Puffs` reparte las partículas del tramo con `Math.random()` (`src/app/puffs.ts:144`), y a veces ninguna cae donde la prueba mira. Fijar el azar en la prueba, no bajar lo que exige. Terminado cuando pase 200 veces seguidas.

### 3. Pruebas de WebKit que fallan una vez y pasan al reintentar — sin asignar

- `navigation.spec.ts:46`: no encuentra el título «Credits» (13,8 s; no es tiempo agotado). Visto en el PR #13; en el PR #11 también falló esta prueba.
- `small-screens.spec.ts:160` y `:309`: un `click` se queda esperando hasta agotar el minuto. La primera suele tardar menos de 20 s, así que no es solo lentitud.

Causa desconocida. Empezar por la traza (`trace: 'retain-on-failure'`) de una ejecución fallida: qué tapa el botón o qué pantalla hay abierta. No subir el límite para esconderlas.

### Con arreglo en curso

- **Pruebas de WebKit que tardan casi lo mismo que su límite**: `rings.spec.ts:99`, `small-screens.spec.ts:367` y `:389` rondan de 45 a 60 s en el runner cuando pasan, con un límite de 60. En el PR #11 el runner iba un 29 % más lento (mediana de 107 pruebas) y cayeron las tres. La rama `fix/endless-scenery` sube el límite a 120 s solo en CI. Si alguna agota también ese margen, ya no es lentitud: hay que investigarla.
- **Dos avisos altos de `ws`** (`GHSA-25qv-j4h4-x525`, `GHSA-8862-65x6-997w`), job `Dependency audit`: los corrige el PR #11.
- **`tests/rings-scene.test.ts`, «gives the making of the next level a few milliseconds of each frame…»**: agotaba los 5 s en el runner. La rama `fix/endless-scenery` le da 30 s.

## Activación externa

Nada de esto queda activo por añadir los archivos. Lo configura el propietario en GitHub:

| Qué | Dónde | Estado el 2026-12-12 |
| --- | --- | --- |
| Protección de `main`: exigir PR y exigir que pasen los checks | *Settings → Rules → Rulesets* (o *Branches*) | **No activo**: sin protección ni rulesets (comprobado de nuevo el 2026-12-13: mismo `404` y `[]`; el repositorio tiene 0 ejecuciones de Actions y ningún PR) |
| Checks obligatorios | En la misma regla, tras la primera ejecución de los workflows | **No activo** |
| Alertas y PR de seguridad de Dependabot | *Settings → Advanced Security* | Sin comprobar; las actualizaciones de versión de `dependabot.yml` no lo requieren |
| Secret scanning y push protection de GitHub | *Settings → Advanced Security* | Sin comprobar; gratis en repositorios públicos y complementa a gitleaks |
| Code scanning (CodeQL) | — | Disponible por ser repositorio público. La configuración por defecto está en `not-configured` y debe seguir así: activarla entra en conflicto con `codeql.yml` |

Checks que conviene marcar como obligatorios (los nombres aparecen para elegir después de que cada job corra al menos una vez):

- `Typecheck, lint, test, build`
- `Dependency audit`
- `Secret scan (gitleaks)`
- `End-to-end (Playwright, chromium)`
- `End-to-end (Playwright, firefox)`
- `End-to-end (Playwright, webkit)`
- `CodeQL (javascript-typescript)`

Notas sobre estos checks antes de marcarlos como obligatorios:

- `End-to-end (Playwright, <navegador>)`: un job por navegador, bajo `xvfb-run`, porque el runner no tiene GPU y WebGL se dibuja por software (los tres en un solo job agotaban el límite de tiempo). Corre `npm run test:e2e` y después `npm run test:e2e:headers`. La inestabilidad de las pruebas de una sola pulsación en Chromium y WebKit venía del `tap()` del mando simulado, que duraba dos fotogramas y en el runner lento disparaba la repetición del D-pad (420 ms); se corrigió en el PR #3 (ver el registro de hallazgos, H-04). El job no lleva ninguna condición que lo salte a propósito, para que una suite vacía no pase por buena. Si el paso `npx playwright install --with-deps` falla por un error de red del runner (por ejemplo un `403` de `packages.microsoft.com`), no es un fallo de la suite: se vuelve a lanzar solo el job fallido.
- `Secret scan (gitleaks)` corre en GitHub desde el PR #1 y pasa sobre el historial completo.

Notas:

- Si el repositorio pasa a privado, code scanning requiere GitHub Code Security de pago y el job de CodeQL fallará al subir resultados.
- Los permisos por defecto del `GITHUB_TOKEN` del repositorio ya son de solo lectura; los workflows no dependen de ese ajuste porque declaran los suyos.
- Vercel despliega por su cuenta y no espera a CI. Para que un fallo de CI impida un despliegue de producción hace falta la protección de `main` (así nada llega a `main` sin pasar los checks).
