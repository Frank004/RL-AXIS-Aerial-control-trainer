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

### El piloto de Retro y la plataforma

`tests/rings-gauntlet-pilot.test.ts` vuela cada nivel de Retro con un piloto programado y unos ajustes guardados por nivel (`tests/helpers/gauntlet-clears-N.ts`). Esos ajustes tienen que terminar el nivel **en las dos plataformas donde corren las pruebas**: un Mac (arm64) y CI (Linux x64).

- **Por qué no da igual:** con el mismo Node (22.23.5, V8 12.4), `Math.sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `atan2`, `exp`, `log` y `pow` dan un último bit distinto entre arm64 y x64 en el 0,03 al 1,35 % de las entradas; `sqrt`, `hypot`, `x ** 2` y la aritmética coinciden. Medido el 2027-01-01: la primera llamada distinta al construir los niveles es un `Math.cos` de `LevelBuilder` (`gauntlet-builder.ts`), y en vuelo un `Math.sin` de `hazardPose` (`hazards.ts`), en el tick 4 del nivel 2. El vuelo del piloto amplifica ese bit hasta otra corrida.
- **Qué pasó:** los ajustes se buscaban solo en un Mac y 13 de los 20 no terminaban en CI. De los ajustes que terminan un nivel en el Mac, entre 1 de 32 (nivel 8) y 28 de 50 (nivel 3) terminan también en Linux x64.
- **Cómo se buscan ahora:** `scripts/gauntlet-platforms.ts` (`find` en una plataforma, `replay` en la otra, `margin` para elegir); su cabecera trae la orden de Docker para la parte de Linux x64 en un Mac. El contenedor `linux/amd64` reproduce CI: mismos niveles, mismos porcentajes y mismos motivos.
- **Margen:** es poco. Con la salida del carro movida 1e-9, los ajustes guardados terminan entre 0 y 7 de 20 veces (nivel 3: 11 a 13); los de los niveles 8, 15 y 16 no terminan ninguna en al menos una plataforma. Un cambio de física, de niveles o de versión de Node puede dejarlos sin servir otra vez: tras cada uno, repetir la prueba en las dos plataformas antes de fusionar.
- **Lo que no se hizo:** no se tocó la física ni los niveles, ni se aflojó la prueba. Dar a la simulación las mismas funciones matemáticas en toda plataforma, o un piloto menos sensible, quitaría el problema de raíz; son decisiones del propietario.
- **Pendiente (anotado el 2027-01-01, sin fecha):** decidir si se quita el problema de raíz y por cuál de las dos vías; y una búsqueda más larga de ajustes con margen para los niveles 8, 15 y 16. La búsqueda carga mucho la máquina: se corre cuando el propietario la pida.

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

Corregidos el 2027-01-01 y borrados de aquí: el piloto de Retro en Linux x64 (ver [El piloto de Retro y la plataforma](#el-piloto-de-retro-y-la-plataforma)) y `tests/puffs.test.ts`, que repartía sus partículas con `Math.random()` y fallaba por azar 6 de cada 100 veces (la prueba fija ahora el azar).

### 1. WebKit: el primer clic sobre el menú no abre nada — causa probada para `navigation.spec.ts:46`, espera añadida, en observación

- `navigation.spec.ts:46` (hoy `:47`, «credits, ball touches and rings setup open and go back»): no encuentra el título «Credits» (13,8 s; no es tiempo agotado). Visto en los PR #11, #13 y #15.
- `small-screens.spec.ts:160` y `:309`: un `click` se queda esperando hasta agotar el minuto. La primera suele tardar menos de 20 s, así que no es solo lentitud.
- En `b385df1` ([ejecución 53129637661](https://github.com/Frank004/RL-AXIS-Aerial-control-trainer/actions/runs/53129637661)) `small-screens.spec.ts:309` a 667x375 falló las dos veces, el intento y el reintento, y dejó el job en rojo. En un Mac, sobre ese mismo commit, pasó 9 de 9.
- Del mismo tipo, vistas una vez cada una: `headers-flows.spec.ts:207` (Credits, 13,9 s) y `small-screens.spec.ts:68` (13,3 s).

Todas fallan igual: el primer clic tras abrir la app, sobre Settings o Credits del menú principal, termina sin error y el overlay no se abre. Lo que agota el tiempo es el paso siguiente, que espera algo dentro del overlay.

**La causa, vista en la primera traza** (`navigation.spec.ts:46`, PR #15, [ejecución 53159687514](https://github.com/Frank004/RL-AXIS-Aerial-control-trainer/actions/runs/53159687514), los dos intentos iguales):

- Al entrar el menú (`.enter.intro`), cada botón espera invisible y por debajo de su sitio, y luego sube: Credits espera 1 s y sube 14 px (mide 21); Settings sube 28 px en total (mide 48; 36 en 667x375).
- Playwright encuentra el botón quieto mientras espera y guarda su centro: (1210,96, 787,5) para Credits a 1280x800. Con el menú en reposo el botón ocupa de y 763 a 784; ese punto queda 3,5 px por debajo, sobre el canvas.
- En el runner el clic salió 1,07 s después de verse el menú (0,67 s en dar el botón por quieto, 0,19 s en el desplazamiento, 0,19 s más hasta apretar), con el botón ya subiendo. La captura del fallo muestra el foco en Credits, lo que indica que apretó sobre el botón cuando aún pasaba por ese punto y soltó cuando ya estaba arriba, y un clic así no cuenta para el botón (en WebKit de Linux apretar da el foco; en Safari no). En un Mac el `click()` termina entre 30 y 57 ms después, dentro de la espera, y por eso no se reproducía: 0 perdidos de 520.
- Comprobado en un Mac, en WebKit: un clic en ese punto hasta 0,95 s después de verse el menú abre Credits; desde 1,1 s no abre nada.

**Qué se hizo (2027-01-01):** las pruebas esperan a que termine la entrada del menú antes del primer clic. `menuReady` (`tests/helpers/app.ts`) espera a que no quede ninguna animación de entrada en `#menu` y a que los botones estén en el mismo sitio dos cuadros seguidos; la usan `openApp` y los ayudantes que empiezan con un clic en el menú (`startRings`, `startMatch`, `startPractice`, `setTimer`, `openSettings`), y también las pruebas que recargan la página, reinician la app o vuelven al menú desde otra pantalla y hacen ese clic ellas mismas. Una prueba nueva que recargue y haga clic en el menú sin pasar por un ayudante tiene que llamarla. La prueba «the menu at rest» (`navigation.spec.ts`) comprueba que tras esas esperas ningún botón se mueve más: sin la espera falla en Chromium, Firefox y WebKit, a 1280x800 y a 667x375. No se subió ningún límite.

Los dos cuadros seguidos hacen falta: en el WebKit del runner una animación se da por terminada hasta un cuadro antes de que el botón se dibuje en su sitio. En la primera ejecución del PR #16 ([53191515012](https://github.com/Frank004/RL-AXIS-Aerial-control-trainer/actions/runs/53191515012)), con solo la primera condición, «the menu at rest» encontró botones a entre 1 y 14 px de su sitio, y solo en WebKit.

- **Coste:** cerca de 1,4 s por prueba que abre la app (la entrada acaba a los 1,4 s). Con unas 150 pruebas y 2 workers, unos 2 minutos más por job de navegador.
- **Sin probar:** que las demás pruebas de la lista fallen por lo mismo; tienen la misma forma, pero ninguna tiene traza propia todavía. Tampoco se reprodujo la falla con el `click()` de Playwright en un Mac (0 de 520, y 0 de 42 más empezados entre 0 y 1,3 s después de verse el menú, con cuadros de 120 ms).
- **En observación:** el job de WebKit ya salía verde a veces sin la espera (en `main` tras el PR #15 pasó a la primera), así que unos pocos verdes no prueban nada. Si vuelve a fallar un primer clic, su traza queda en el artefacto `playwright-report-webkit`: mirar dónde cayó el clic y qué había debajo. Borrar este apartado cuando lleve un tiempo sin verse.
- **Del lado del jugador, abierto:** mientras espera, el botón no se ve, así que nadie apunta a él; pero una pulsación que empieza mientras sube (0,4 s) y termina con el botón ya arriba se pierde igual. La espera de las pruebas no cambia eso. Cambiar la entrada en la app es decisión del propietario.

### 2. Chromium: `rings.spec.ts:60` no ve la muerte en 30 s — vista una vez, causa sin probar

- En `main` tras el PR #15 ([ejecución 53163665705](https://github.com/Frank004/RL-AXIS-Aerial-control-trainer/actions/runs/53163665705), primer intento) la prueba de la ruta Endless falló las dos veces: con W apretada, `#r-deaths` siguió en 0 los 30 s del límite de ese paso. El aviso de salida sí se había quitado, así que la corrida empezó.
- El mismo árbol había pasado esa prueba en el PR 50 minutos antes, y volvió a pasarla al repetir el job.
- Ese job tardó 39,8 min; al repetirlo, 19,8. Apunta a un runner lento, pero no está probado: la traza solo dice que el contador no cambió.
- En un Mac, en Chromium, la muerte llega 4,5 s después de apretar W, y la prueba entera dura 15,5 s; en el runner, cuando pasa, dura unos 46 s.

**Siguiente paso:** si se repite, mirar en la traza (artefacto `playwright-report-chromium`) qué hace el carro en esos 30 s. No subir el límite sin saberlo.

### Con arreglo en curso

- **Pruebas de WebKit que tardan casi lo mismo que su límite**: `rings.spec.ts:99` (hoy `:100`), `small-screens.spec.ts:367` y `:389` rondan de 45 a 60 s en el runner cuando pasan, con un límite de 60. En el PR #11 el runner iba un 29 % más lento (mediana de 107 pruebas) y cayeron las tres. La rama `fix/endless-scenery` sube el límite a 120 s solo en CI. Si alguna agota también ese margen, ya no es lentitud: hay que investigarla.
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
