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

Pendientes conocidos antes de marcar checks como obligatorios:

- `End-to-end (Playwright, <navegador>)`: un job por navegador, bajo `xvfb-run`, porque el runner no tiene GPU y WebGL se dibuja por software (los tres en un solo job agotaban el límite de tiempo). Corre `npm run test:e2e` y después `npm run test:e2e:headers`. Firefox y WebKit pasan. **No marcar todavía el de Chromium como obligatorio:** queda una prueba inestable en Chromium sobre el runner sin GPU: `tests/e2e/lifecycle.spec.ts`, «stopped and started five times» (tras cinco reinicios, una pulsación del mando simulado no mueve el foco). Falló en cuatro de cinco ejecuciones y pasó en una; pasa en local en los tres navegadores y en Firefox y WebKit en CI. Sin causa confirmada; el reinicio solo lo usan las pruebas. El job no lleva ninguna condición que lo salte a propósito, para que una suite vacía no pase por buena.
- `Secret scan (gitleaks)` no se pudo ejecutar en local al preparar este cambio, y el 2026-12-13 sigue sin haberse ejecutado nunca, ni en local ni en GitHub. Su primera ejecución dirá si el historial está limpio y si hay que ajustar algo.

Notas:

- Si el repositorio pasa a privado, code scanning requiere GitHub Code Security de pago y el job de CodeQL fallará al subir resultados.
- Los permisos por defecto del `GITHUB_TOKEN` del repositorio ya son de solo lectura; los workflows no dependen de ese ajuste porque declaran los suyos.
- Vercel despliega por su cuenta y no espera a CI. Para que un fallo de CI impida un despliegue de producción hace falta la protección de `main` (así nada llega a `main` sin pasar los checks).
