# AXIS: auditoría y plan de mejoras para agentes

Fecha de revisión: 12 de diciembre de 2026 (Puerto Rico).

Estado (actualizado el 13 de diciembre de 2026): AXIS-01 a AXIS-08 están fusionadas en `main` ([PR #1](https://github.com/Frank004/RL-AXIS-Aerial-control-trainer/pull/1), `ece9ce2`) y publicadas en producción, con los encabezados comprobados allí. **No está cerrado:** la meta de −20 % de JavaScript no se cumple (−7,6 %), y quedan pendientes una prueba inestable de Playwright en Chromium sobre CI, la protección de `main` y la revisión externa de cuentas. El detalle por hallazgo y por tarea, con su evidencia, está en la [sección 6](#6-registro-de-estado). Las secciones 1 a 5 describen el estado inicial y el plan, y se conservan como se escribieron.

## 1. Objetivo y alcance

Reforzar seguridad, rendimiento, limpieza y organización de AXIS, conservando su comportamiento y los datos válidos existentes. Este documento es el backlog de ejecución para agentes; no significa que las correcciones ya estén implementadas.

La revisión incluyó código fuente, almacenamiento, configuración de compilación y despliegue, dependencias y pruebas locales. No incluyó pruebas interactivas de navegador, perfiles GPU, encabezados del despliegue público ni acceso a cuentas de GitHub, Vercel o DNS.

AXIS es una aplicación estática sin backend, autenticación ni sesiones propias identificadas. La revisión de hijacking se centra en ejecución dentro del origen, clickjacking y cadena de suministro. No corresponde añadir controles de SQL o sesiones para servicios inexistentes.

Skills aplicados al análisis: `martin-clean-code` y `threejs-performance`. Las recomendaciones de rendimiento requieren medición antes de implementar cambios.

## 2. Evidencia y hallazgos

### Verificación realizada

- `npm test`: 85 pruebas pasan en seis archivos.
- `npm run build`: TypeScript y build de producción pasan.
- `npm audit --json`: cero vulnerabilidades conocidas reportadas para las dependencias resueltas al momento de la consulta. La primera consulta falló por DNS; una consulta posterior completó correctamente.
- `npx tsc --noEmit --noUnusedLocals --noUnusedParameters`: cuatro declaraciones sin uso en código y pruebas.
- Bundle principal: 850,99 kB minificado y 233,14 kB gzip. Vite advierte sobre el tamaño del chunk.
- Prueba aislada de almacenamiento: se aceptan un idioma desconocido, un objeto anidado nulo y una cadena donde se espera un número. Usar el idioma desconocido en traducciones provoca `TypeError`.

Estos resultados describen el estado revisado; deben repetirse al implementar cada tarea. Una auditoría npm limpia no demuestra ausencia de fallos en el código propio ni de paquetes maliciosos desconocidos.

### Hallazgos priorizados

Las prioridades indican orden de trabajo, no severidad de una explotación ya confirmada.

| ID | Prioridad | Hallazgo | Evidencia e implicación |
| --- | --- | --- | --- |
| H-01 | P1 | Almacenamiento sin validación | `src/app/store.ts` mezcla JSON con valores predeterminados sin validar estructuras, tipos ni rangos. Se reprodujo un fallo con idioma inválido. |
| H-02 | P1 | Datos variables interpolados en HTML | `src/app/game.ts` incorpora configuración, etiquetas de teclas y nombres de controles en plantillas `innerHTML`. Ruta de riesgo de XSS pendiente de validación en navegador y determinación de precondiciones. |
| H-03 | P1 | Protección HTTP no declarada | `vercel.json` no configura CSP ni protección contra framing. Falta comprobar los encabezados efectivos del despliegue. |
| H-04 | P1 | Automatización y cobertura insuficientes | No se encontró configuración CI versionada. Las pruebas se concentran en simulación y lógica, con cobertura insuficiente de almacenamiento, controles y DOM. |
| H-05 | P2 | Orquestación concentrada | `src/app/game.ts`, con 1.483 líneas al revisar, reúne navegación, configuración, simulación, persistencia y presentación. |
| H-06 | P2 | Carga inicial mejorable | Bundle principal único, carga secuencial de modelos y fuentes con múltiples alfabetos. Falta medir el impacto real de cada componente. |
| H-07 | P2 | Ciclo de vida incompleto | No hay interfaz general de destrucción de la aplicación. Listeners y capturas necesitan cancelación explícita. No se confirmó una fuga GPU. |
| H-08 | P3 | Higiene y documentación | Diferencias entre controles documentados y actuales; versión raíz del lockfile `0.1.0` frente a `0.3.0` del paquete. |

### Controles existentes que deben preservarse

- Núcleo de simulación separado del renderizado y pruebas deterministas.
- Pausa y limpieza de entradas al perder foco, ocultar la pestaña o desconectar el control.
- Resolución dinámica con pruebas específicas.
- Límite de 30 sesiones guardadas y límite de muestras de calibración de dos minutos.
- Liberación de recursos de nivel en Rings, con identificación de recursos compartidos.
- Enlaces externos revisados con `rel="noopener"`.
- Recursos principales servidos localmente y lockfile versionado.

## 3. Tareas para agentes

Cada tarea corresponde a un PR independiente. Incluir hallazgos atendidos, cambios, pruebas, evidencia, riesgos pendientes y comandos de verificación. No modificar archivos ajenos a la tarea ni borrar datos locales de investigación.

### AXIS-01 — Validación y recuperación de almacenamiento

**Prioridad:** P1. **Responsable:** agente de seguridad de datos. **Hallazgo:** H-01.

- Sustituir `load<T>` por lectura de `unknown` y decodificadores explícitos de preferencias, perfil y estadísticas.
- Validar objetos anidados, enumeraciones, booleanos, números finitos, rangos y bindings; reutilizar los límites definidos por el producto.
- Reconstruir únicamente propiedades permitidas y descartar claves desconocidas, incluidas claves especiales como `__proto__`.
- Recuperar cada campo inválido con su valor predeterminado, conservando los válidos. Una versión incompatible recupera la sección completa.
- Mantener las claves actuales y compatibilidad con el formato histórico de récords Rings.
- Mantener sesiones limitadas a 30 y tableros al límite existente. Informar de forma no bloqueante cuando guardar falle.

**Pruebas y aceptación:** JSON corrupto, `null`, arrays inesperados, tipos incorrectos, números fuera de rango, índices inválidos, claves desconocidas y almacenamiento no disponible no impiden arrancar ni producen estado no finito. Los datos válidos e históricos conservan su significado.

### AXIS-02 — Cerrar rutas de inyección DOM

**Prioridad:** P1. **Responsable:** agente de seguridad de interfaz. **Dependencia:** AXIS-01. **Hallazgo:** H-02.

- Inventariar entradas y destinos HTML, incluyendo almacenamiento, Gamepad API y bindings.
- Renderizar datos variables mediante `textContent`, propiedades DOM y creación de elementos.
- Reservar plantillas HTML para estructura estática. Documentar y revisar cada interpolación restante según su contexto.
- Reproducir los casos sospechosos en navegador con marcadores inocuos y registrar las precondiciones; distinguir manipulación local de exposición remota.

**Pruebas y aceptación:** cadenas con etiquetas, comillas, entidades y atributos de evento aparecen como texto o son rechazadas. No crean elementos, ejecutan eventos ni alteran atributos. Las pruebas también pasan sin CSP para demostrar que se elimina la causa.

**Referencia:** [OWASP: prevención de DOM XSS](https://cheatsheetseries.owasp.org/cheatsheets/DOM_based_XSS_Prevention_Cheat_Sheet.html).

### AXIS-03 — Encabezados y protección contra clickjacking

**Prioridad:** P1. **Responsable:** agente de despliegue. **Dependencia:** AXIS-02. **Hallazgo:** H-03.

- Configurar CSP, `X-Content-Type-Options: nosniff`, `Referrer-Policy` y permisos mínimos compatibles con Gamepad.
- Partir de recursos del propio origen y CSP con `object-src 'none'`, `base-uri 'none'`, `form-action 'none'` y `frame-ancestors 'none'`.
- Prohibir `unsafe-eval` y scripts inline. Mantener temporalmente estilos inline por los usos existentes; cualquier origen adicional requiere evidencia de necesidad.
- Verificar modelos GLB, fuentes, imágenes, exportación JSON y todos los modos bajo la política.
- Comprobar encabezados reales en preview antes de producción.

**Pruebas y aceptación:** una página externa no puede incrustar AXIS; los flujos legítimos funcionan sin violaciones CSP necesarias para jugar. No trasladar restricciones de producción al servidor de desarrollo sin comprobar compatibilidad con Vite.

**Supuesto:** bloquear iframes por defecto; no se recibió una preferencia explícita sobre incrustar AXIS en otras webs. Si surge ese requisito, reemplazar el bloqueo por dominios autorizados explícitos.

**Referencia:** [MDN: `frame-ancestors`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors).

### AXIS-04 — CI y cadena de suministro

**Prioridad:** P1. **Responsable:** agente de calidad y dependencias. **Hallazgos:** H-04 y H-08.

- Añadir CI con `npm ci`, TypeScript, lint, pruebas, build y auditoría.
- Fijar una versión compatible de Node y alinear paquete y lockfile.
- Bloquear vulnerabilidades altas o críticas sin excepción documentada con responsable y vencimiento. Un fallo de red debe quedar como verificación fallida, nunca como resultado limpio.
- Incorporar detección de secretos y análisis estático de JavaScript/TypeScript; no imprimir valores sensibles encontrados.
- Usar permisos mínimos de workflows y referencias de acciones fijadas por commit.
- Activar comprobación de declaraciones sin uso tras corregir los cuatro casos encontrados. Incluir scripts TypeScript en una comprobación apropiada.

**Pruebas y aceptación:** un checkout limpio ejecuta los controles reproduciblemente. Regresiones de seguridad o pruebas bloquean el PR. Documentar los controles que requieran activación externa de protección de ramas; no afirmar que están activos solo por añadir el workflow.

### AXIS-05 — Pruebas de aplicación y cancelación

**Prioridad:** P1. **Responsable:** agente de pruebas. **Coordinación:** AXIS-01 y AXIS-02. **Hallazgos:** H-04 y H-07.

- Añadir pruebas DOM de almacenamiento, menús y configuración.
- Añadir Playwright para Chromium, Firefox y WebKit: arranque, navegación, idiomas, práctica, partida, Rings, resumen y revisión.
- Simular Gamepad para asignación, desconexión, botones retenidos y cancelación durante captura.
- Cubrir pérdida de foco, pestaña oculta, carga fallida y reintento.
- Reservar validación manual para controles físicos y diferencias de WebGL que los dobles no reproduzcan.

**Pruebas y aceptación:** los flujos críticos pasan sin errores inesperados de consola. Perder foco o desconectar neutraliza entradas y pausa sin reanudar acciones retenidas. Las pruebas de carga fallida esperan únicamente los errores deliberadamente provocados.

### AXIS-06 — Separar responsabilidades y ciclo de vida

**Prioridad:** P2. **Responsable:** agente de arquitectura. **Dependencia:** pruebas de caracterización de AXIS-05. **Hallazgos:** H-05 y H-07.

- Convertir `game.ts` en composición de módulos de navegación, interfaz, coordinación de modos y ejecución del frame.
- Mantener `core` independiente de DOM y Three.js; conservar física, puntuaciones y resultados deterministas.
- Introducir contratos internos `init`, `dispose` y cancelación de capturas mediante `AbortSignal`.
- Hacer inicialización y destrucción idempotentes; cancelar frames y listeners al destruir.
- Eliminar casts inseguros innecesarios y código muerto comprobado, sin reescritura general.

**Pruebas y aceptación:** inicializar y destruir repetidamente no duplica listeners ni loops. Cambiar de modo conserva comportamiento y determinismo. Cancelar capturas libera listeners, termina su loop y resuelve su estado sin dejar la interfaz bloqueada.

### AXIS-07 — Medir y optimizar carga, CPU y GPU

**Prioridad:** P2. **Responsable:** agente de rendimiento Three.js. **Hallazgos:** H-06 y H-07.

- Registrar diez segundos de calentamiento y treinta de medición por escenario: menú, práctica con guía, revisión y Rings de cada mapa.
- Registrar dispositivo, navegador, viewport, DPR y configuración; medir frame p50/p95, tareas largas, coste de recomendaciones, draw calls, geometrías, texturas y bytes de carga.
- Limitar fuentes al subconjunto latino necesario para inglés y español.
- Separar Rings mediante importación dinámica y cargar modelos con concurrencia máxima de dos, preservando progreso y reintentos.
- Optimizar asignaciones por frame, consultas DOM y renderizados auxiliares solo cuando el perfil demuestre coste.
- Comprobar propiedad y liberación de recursos compartidos con ciclos repetidos de cambio de mapa. No liberar cachés compartidas aún activas.

**Pruebas y aceptación:** reducir al menos 20 % el JavaScript gzip necesario para llegar al menú, contando todos los chunks necesarios. No empeorar más de 5 % el p95 de frame en el mismo entorno. Tras calentamiento, veinte ciclos de mapas no muestran crecimiento sostenido de recursos GPU. Si una meta no se alcanza, entregar mediciones y explicación; no ocultar advertencias ni declarar el objetivo completado.

### AXIS-08 — Organización y documentación

**Prioridad:** P3. **Responsable:** agente de mantenimiento. **Hallazgo:** H-08.

- Actualizar controles, requisitos, límites conocidos y comandos de verificación.
- Documentar fronteras de confianza y recuperación del almacenamiento.
- Añadir instrucciones de contribución con verificaciones obligatorias.
- Excluir `data/` del artefacto desplegado y conservar sus archivos locales. Al revisar contiene unos 313 MB y está sin seguimiento.
- Actualizar el registro de hallazgos distinguiendo confirmado, corregido, pendiente y no aplicable, con enlaces a PR y evidencia.

**Pruebas y aceptación:** documentación coherente con la aplicación y artefacto desplegable sin datos de investigación innecesarios. No borrar ni versionar automáticamente el contenido local de `data/`.

## 4. Coordinación y orden de ejecución

1. Primera oleada: AXIS-01, AXIS-04 y estructura de AXIS-05.
2. Segunda oleada: AXIS-02 con sus regresiones; después AXIS-03.
3. Tercera oleada: AXIS-06 y AXIS-07 en ramas separadas. Integrarlas secuencialmente para evitar conflictos en la orquestación.
4. AXIS-08 consolida resultados al cierre.

Los agentes deben acordar propiedad de archivos compartidos antes de editar. Cambios en `game.ts` requieren coordinación explícita. No modificar física ni reglas de puntuación para resolver pruebas de interfaz o rendimiento.

### Interfaces y compatibilidad

- No se añaden APIs públicas, backend, cuentas ni telemetría.
- El almacenamiento incorpora decodificadores internos y conserva claves y formatos válidos existentes.
- El ciclo de vida incorpora inicialización, destrucción y cancelación internas.
- La carga de recursos admite concurrencia y módulos diferidos sin cambiar el significado de progreso, reintento o selección de coche.

### Criterio de cierre global

- Las 85 pruebas existentes siguen pasando y cada cambio incorpora regresiones del comportamiento afectado.
- CI, TypeScript, lint, build, análisis estático y pruebas de navegador pasan.
- Se verifican encabezados efectivos y flujos legítimos en preview.
- Se repite auditoría de dependencias y se documentan excepciones, si existen.
- Se adjuntan comparaciones de rendimiento y recursos, con entorno reproducible.
- Cada hallazgo tiene estado y evidencia; ningún resultado pendiente se presenta como protección implementada.

## 5. Límites y revisión externa pendiente

Este plan reduce riesgos verificables; no promete ausencia absoluta de vulnerabilidades. No hay demostración de explotación remota en la revisión inicial.

Para evaluar secuestro de cuenta, dominio o despliegue, hace falta una revisión posterior de permisos, MFA, tokens, integraciones, protección de ramas y DNS en GitHub y Vercel. Esa revisión no se realizó y no debe confundirse con la auditoría del repositorio.

Las reglas de reserva de tareas de ReciboListo no aplican a AXIS. Este documento no autoriza publicar despliegues ni modificar cuentas externas.

## 6. Registro de estado

Actualizado el 13 de diciembre de 2026 por AXIS-08, sobre la rama de integración `feat/audit-hardening` en `d83a105`. El integrador actualizó después, sobre `14471ec`, las filas que dependían de la fase B de AXIS-07 y de la verificación final.

**Cómo leerlo**

- **confirmado**: el hallazgo se comprobó y sigue abierto, entero o en la parte indicada.
- **corregido**: el cambio está en `feat/audit-hardening` y tiene evidencia local (pruebas, mediciones o lectura del código). No significa desplegado ni verificado fuera de este equipo.
- **pendiente**: trabajo o verificación que no se ha hecho. Nada marcado así debe tomarse como protección activa.
- **no aplicable**: no corresponde a AXIS o no hay nada que corregir.

Cuando un hallazgo o una tarea tiene partes en estados distintos, cada parte lleva su fila.

**Sobre la evidencia**

- Los commits son de la rama local `feat/audit-hardening`. **No hay PR**: la rama no se ha subido a GitHub (`git ls-remote` no la lista; `gh pr list --state all` no devuelve ninguno), así que no hay enlaces de PR que dar. Las ramas de tarea (`axis/01-storage` … `axis/08-docs`) se integraron con commits de merge.
- Los cambios de AXIS-08 (este registro, `README.md`, `CONTRIBUTING.md`, `docs/STORAGE.md`, `.vercelignore`) están en la rama `axis/08-docs`, pendiente de integrar.
- Ejecutado en esta actualización, en local (macOS, Node 22.23.5): `npm run typecheck`, `npm run lint`, `npm test` (330 pruebas en 15 archivos en `d83a105`: las 85 originales, 41 de almacenamiento y 204 de DOM; 338 en `14471ec`, tras la fase B), `npm run build` y `npm run audit` (2026-12-13 05:29 UTC: 0 avisos altos o críticos, sin excepciones registradas).
- **No ejecutado en esta actualización:** `npm run test:e2e`, `npm run test:e2e:headers` y `npm run perf`. Sus resultados se citan de los documentos de cada tarea, medidos en la rama de esa tarea, no en el árbol integrado.

### Hallazgos

| ID | Parte | Estado | Evidencia |
| --- | --- | --- | --- |
| H-01 | Almacenamiento sin validación | corregido | `4debefd` (merge `66d711b`): decodificadores en `src/app/store-decode.ts`. Aviso de guardado fallido en `bc7d593` (`src/app/notice.ts`). Pruebas: `tests/store.test.ts`, `tests/dom/notice.test.ts`. Documento: [STORAGE.md](STORAGE.md) |
| H-02 | Datos variables interpolados en HTML | corregido | `bc7d593` (merge `b33d437`): plantilla `html` en `src/app/dom.ts`; queda un único `innerHTML`, con texto fijo. Pruebas: `tests/dom/dom.test.ts`, `tests/dom/views.test.ts` y la guardia de `tests/dom/notice.test.ts`, que falla si aparece otro destino HTML. Documento: [DOM_SINKS.md](DOM_SINKS.md) |
| H-02 | Precondiciones de la inyección por nombre de mando | pendiente | Se reprodujo en Chromium solo con un mando **simulado** (`navigator.getGamepads` sustituido). No se probó con hardware real, así que no se sabe qué caracteres deja pasar cada navegador desde el dispositivo. No afecta a la corrección ([DOM_SINKS.md](DOM_SINKS.md), secciones 4 y 8) |
| H-02 | Exposición remota | no aplicable | No se encontró vector remoto: la aplicación no lee la URL ni recibe datos de terceros ([DOM_SINKS.md](DOM_SINKS.md), «Local frente a remoto») |
| H-03 | CSP y anti-framing declarados en `vercel.json` | corregido | `a39cf9f`, `420031f` (merge `ca101eb`); `ca3fb0b` (merge `d83a105`) retira `style-src-attr 'unsafe-inline'`: la política no tiene ningún `'unsafe-inline'` ni `'unsafe-eval'`. Verificado **solo** contra un servidor local que aplica `vercel.json` (`scripts/serve-with-headers.ts`). Documento: [SECURITY_HEADERS.md](SECURITY_HEADERS.md) |
| H-03 | Encabezados efectivos en un despliegue real de Vercel | corregido | Comprobado en producción (`https://rlaxistrainer.vercel.app`, commit `ece9ce2`, 2026-12-13) tras fusionar el PR #1. `curl -sI` devuelve la CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy` y `Cross-Origin-Opener-Policy: same-origin` en el HTML, el JS (también el chunk de Rings), el CSS, una fuente `woff2`, los dos GLB y una imagen. En Chromium, Firefox y WebKit la página llega al menú y descarga el chunk de Rings sin ninguna violación de CSP ni error de consola; no se recorrió una partida completa en producción. El preview del PR no se pudo leer: está tras el inicio de sesión de Vercel |
| H-03 | Suite de encabezados sobre el árbol integrado | corregido | La prueba `tests/e2e/headers-response.spec.ts` exigía un `.woff` que la build dejó de publicar tras AXIS-07; se adaptó a `woff2`. `npm run test:e2e:headers` sobre el árbol integrado (`14471ec`, 2026-12-13): 61 pasan, 2 omitidas por diseño, en Chromium, Firefox y WebKit, con Rings cargado por `import()` bajo la CSP. Solo servidor local; el despliegue real sigue pendiente (fila aparte) |
| H-04 | CI versionado, lint, auditoría con fallo en cerrado, acciones fijadas por commit | corregido | `37c1395`, `8b5872e` (merge `597d169`), más `64d985e` y `0c56b9d`, hechos directamente en la rama de integración: `.github/workflows/ci.yml`, `codeql.yml`, `dependabot.yml`, `scripts/audit-check.ts`, `.oxlintrc.json`, `.nvmrc`. Los pasos de typecheck, lint, pruebas, build y auditoría se comprobaron en local. Documento: [CI.md](CI.md) |
| H-04 | Cobertura de almacenamiento, controles y DOM | corregido | `tests/store.test.ts` (`4debefd`), `tests/dom/*` (`bc7d593`, `cd4244c`, `402c88d`, `2c4a6d9`), `tests/e2e/*` (`cd4244c`, merge `7a5ad5a`). De 85 pruebas en 6 archivos a 330 en 15, más las suites de Playwright |
| H-04 | Ejecución de los workflows en GitHub | corregido | Corren desde [PR #1](https://github.com/Frank004/RL-AXIS-Aerial-control-trainer/pull/1) (2026-12-13). Desde el PR #3 pasan todos los checks, Playwright incluido en los tres navegadores: en el PR (`d1156b3`) y en `main` tras fusionarlo (`c53b137`, 2026-12-13). Hicieron falta ajustes de entorno: un job por navegador, pantalla virtual (`xvfb-run`), `webgl.force-enabled` para Firefox y esperas más largas |
| H-04 | Pruebas de una sola pulsación inestables en CI (Chromium y WebKit) | corregido | Síntoma: una pulsación del mando simulado movía el foco dos pasos o ninguno. Falló `tests/e2e/lifecycle.spec.ts` («stopped and started five times») en Chromium y, en `main` (`56d09c8`), `tests/e2e/gamepad.spec.ts` («D-pad and stick move the focus») en WebKit. Causa: `tap()` en `tests/helpers/gamepad.ts` mantenía el botón dos fotogramas; en el runner sin GPU dos fotogramas pueden superar 420 ms, el intervalo de repetición del D-pad en `src/app/controller.ts`, y la pulsación contaba doble. Reproducido en local con cada fotograma retrasado a 450 ms: con el `tap` anterior el foco iba de «start» a «touch»; con el nuevo, a «endless». Corrección: `5547aa9` ([PR #3](https://github.com/Frank004/RL-AXIS-Aerial-control-trainer/pull/3)), el `tap` dura exactamente un fotograma de la app; el código de la app no cambia. En local, las suites de mando, ciclo de vida y navegación ×3 en los tres navegadores: 279 pasan. En CI pasan los tres navegadores en el PR (`d1156b3`) y en `main` (`c53b137`). Una primera ejecución de Firefox en el PR no llegó a correr pruebas: un `403` de `packages.microsoft.com` al instalar dependencias del runner |
| H-04 | Detección de secretos (gitleaks) | corregido | El job pasa en GitHub sobre el historial completo ([PR #1](https://github.com/Frank004/RL-AXIS-Aerial-control-trainer/pull/1)). Sigue sin ejecutarse en local |
| H-04 | Protección de `main` y checks obligatorios | pendiente | No existe: `gh api …/branches/main/protection` → `404 Branch not protected`; `…/rulesets` → `[]` (2026-12-13). Un PR con CI en rojo se puede fusionar y se puede empujar directo a `main`. Lo activa el propietario ([CI.md](CI.md#activación-externa)) |
| H-05 | Orquestación concentrada en `game.ts` | corregido | `0756cb4`, `d22b46e`, `b9ddae2`, `fefabca`, `204e136` (merge `dd35728`): `src/app/game.ts` pasa de 1.483 a 151 líneas y solo arranca y detiene; el resto está en `state.ts`, `actions.ts`, `frame.ts`, `render-views.ts`, `ui/`, `nav/`, `modes/` y `rings/index.ts`. Caracterización previa: `cd4244c` |
| H-06 | Fuentes con múltiples alfabetos | corregido | `c08e4c9`: la build publica 5 fuentes `woff2` latinas en vez de 48 archivos (comprobado en `dist/` el 2026-12-13). Los bytes que descarga el navegador casi no cambian ([PERFORMANCE.md](PERFORMANCE.md)) |
| H-06 | Carga secuencial de modelos | corregido | `7f1d0ab`: dos peticiones a la vez; `tests/e2e/load.spec.ts`. Mediciones en [PERFORMANCE.md](PERFORMANCE.md) |
| H-06 | Falta de medición | corregido | `49ee829`, `42e3a65`, `33825fd` (merge `e697b82`): `npm run perf` y `scripts/perf/`. Los tiempos de frame de la fase A **no son representativos** (máquina cargada); bytes y contadores sí |
| H-06 | Rings fuera del bundle de arranque | corregido | `03de0b5`, `fc19353`, `src/app/rings/lazy.ts`, `tests/e2e/rings-load.spec.ts`. Rings sale a un chunk propio (`rings-*.js`, 26,58 kB gzip) que se pide tras mostrarse el menú, con estado de carga y reintento |
| H-06 | Tamaño del JavaScript de arranque | confirmado | Baja de 231,49 kB (v0.3.0) a 213,96 kB gzip según el arnés (−7,6 %); Vite informa 796,71 kB / 215,46 kB para el chunk principal y sigue advirtiendo del tamaño. La meta de −20 % (185,19 kB) **no se cumple**: el 80 % del arranque es three.js y `GLTFLoader`, que el menú necesita ([PERFORMANCE.md](PERFORMANCE.md)) |
| H-06 | Comparación de frames (p95 dentro del 5 %) | pendiente | Compara solo la separación de Rings (`e697b82` frente a `fc19353`), en Chromium, con tres corridas intercaladas, vsync desactivado y carga media de la máquina de 3–5. En menú y práctica el p95 no empeora más de 5 %; en revisión y los cuatro mapas de Rings es **inconcluso** (ninguna mediana empeora más de 4 %, pero la variación entre corridas es de 6–8 %). **No hay comparación de frames entre v0.3.0 y la build final**: el efecto de AXIS-06 (bucle de frame reescrito) y de AXIS-02 (repintado de avisos solo al cambiar) no está medido. Falta repetir en una máquina en reposo, contra v0.3.0 |
| H-07 | Sin interfaz de destrucción; listeners y capturas sin cancelación | corregido | `402c88d` (`Scope`, `controller.init/dispose`, capturas con `AbortSignal`), `fefabca` (`createApp().init/dispose`), `2c4a6d9`. Pruebas: `tests/dom/lifecycle.test.ts`, `tests/dom/app-lifecycle.test.ts`, `tests/e2e/lifecycle.spec.ts` |
| H-07 | Render target de reflejos y tamaño del lienzo al destruir la escena | corregido | `0b00d20`: se libera el render target de reflejos, y una escena nueva sobre un lienzo ya usado conserva su tamaño (antes se multiplicaba por el pixel ratio en cada reinicio; según el integrador se observó en WebKit, aunque el commit no nombra el motor). Cubierto de forma indirecta por `tests/e2e/lifecycle.spec.ts` (tras cinco reinicios la escena dibuja y el contexto no se pierde). **Alcance:** esto no significa que `dispose` libere todo; la fase B de AXIS-07 midió después objetos WebGL que siguen vivos tras cada reinicio (fila «Objetos WebGL sin liberar…») |
| H-07 | Fuga GPU al cambiar de mapa | no aplicable | No se encontró: veinte ciclos por los cuatro mapas sin crecimiento de geometrías (226), texturas (2) ni programas (15), repetido en la fase B tras la separación de Rings, en seis corridas ([PERFORMANCE.md](PERFORMANCE.md)) |
| H-07 | Objetos WebGL sin liberar al detener y reiniciar la aplicación | confirmado | Hallado en la fase B con una comprobación nueva: cada ciclo de `dispose` + `init` deja 4 texturas, 3 framebuffers y 2–3 programas vivos en el contexto. Ocurre igual antes de la separación de Rings. Solo las pruebas reinician la aplicación; en uso normal no hay reinicio. **Sin corregir**: requiere cambiar `Scene3D.dispose` |
| H-08 | Controles documentados distintos de los reales | corregido | Rama `axis/08-docs`, pendiente de integrar: `README.md` reescribe la tabla desde `defaultProfile()` y `controller.ts`. Diferencias encontradas: Boost era RB/R1 y F (el README decía RT/R2 y Espacio); faltaban Gas, Freno y Salto de Rings y las teclas fijas; no existe el ajuste «Boost» que el README describía |
| H-08 | Versión raíz del lockfile `0.1.0` frente a `0.3.0` | corregido | `64d985e`: `package-lock.json` y `package.json` en `0.3.0` |
| H-08 | Cuatro declaraciones sin uso | corregido | `37c1395`: retiradas en `src/app/cars.ts`, `src/app/rings/rings-props.ts`, `tests/boost.test.ts` y `tests/core.test.ts`; `noUnusedLocals` y `noUnusedParameters` activos en `tsconfig.json` |

### Tareas

| Tarea | Parte | Estado | Evidencia |
| --- | --- | --- | --- |
| AXIS-01 | Decodificadores, recuperación por campo, claves desconocidas descartadas, versión de perfil incompatible, formato histórico de Rings, topes | corregido | `4debefd` (merge `66d711b`), `ff8ec0a`. `tests/store.test.ts` (41 pruebas). [STORAGE.md](STORAGE.md) |
| AXIS-01 | Aviso no bloqueante cuando guardar falla | corregido | `store.onSaveError` en `4debefd`; aviso en pantalla en `bc7d593` (`src/app/notice.ts`). `tests/dom/notice.test.ts` |
| AXIS-01 | Comportamiento con el almacenamiento real de cada navegador (modo privado, cuota llena) | pendiente | Solo probado con un doble de `localStorage` |
| AXIS-02 | Inventario, renderizado como texto, regresiones | corregido | `bc7d593`, `5188a61`, `4837def` (merge `b33d437`); `f7610ae` y `513e553` directos en la rama de integración; `c71059b` actualiza las referencias tras AXIS-06. [DOM_SINKS.md](DOM_SINKS.md) |
| AXIS-02 | Reproducción con un mando real | pendiente | Solo mando simulado |
| AXIS-03 | Política declarada; sin `'unsafe-inline'` tras el seguimiento; anti-framing | corregido | `a39cf9f`, `420031f` (merge `ca101eb`), `ca3fb0b` (merge `d83a105`). Cinco atributos `style` pasados a clases; `tests/dom/notice.test.ts` falla si reaparece uno. Verificación local documentada en [SECURITY_HEADERS.md](SECURITY_HEADERS.md): 61 pasan y 2 omitidas, en `axis/03b-styles` |
| AXIS-03 | Comprobar encabezados reales en preview antes de producción | pendiente | No se hizo **antes** de producción: el preview está tras el inicio de sesión de Vercel. Se comprobaron en producción justo después de fusionar (ver H-03) |
| AXIS-03 | Suite de encabezados en el árbol integrado | corregido | Adaptada a las fuentes solo `woff2` (ver H-03). En local, sobre `14471ec`: 61 pasan, 2 omitidas por diseño. En CI corre tras la suite general en cada job de Playwright y pasa en los tres navegadores (`c53b137`) |
| AXIS-04 | CI, Node fijado, lockfile alineado, auditoría, lint, typecheck de scripts, permisos mínimos, acciones por commit, declaraciones sin uso | corregido | `37c1395`, `8b5872e` (merge `597d169`); `64d985e` y `0c56b9d` directos en la rama de integración. Comprobado en local; [CI.md](CI.md) |
| AXIS-04 | «Un checkout limpio ejecuta los controles» en GitHub | corregido | [PR #1](https://github.com/Frank004/RL-AXIS-Aerial-control-trainer/pull/1); desde el PR #3 pasan todos los checks (ver H-04) |
| AXIS-04 | Detección de secretos | corregido | gitleaks pasa en GitHub; ver H-04 |
| AXIS-04 | Análisis estático (CodeQL) | corregido | `codeql.yml` corre y pasa. Su primera ejecución dio tres alertas en código de pruebas y herramientas (`tests/dom/app-lifecycle.test.ts`, `scripts/serve-with-headers.ts`), corregidas en `456bece` |
| AXIS-04 | «Regresiones bloquean el PR» | pendiente | Sin protección de rama ni checks obligatorios. Requiere activación externa del propietario |
| AXIS-05 | Pruebas DOM y Playwright en Chromium, Firefox y WebKit; mando simulado; foco, pestaña oculta, carga fallida y reintento | corregido | `cd4244c` (merge `7a5ad5a`); `2a6415c` directo en la rama de integración; `2c4a6d9` (AXIS-06). `tests/dom/`, `tests/e2e/`, `tests/helpers/`. Última ejecución de `npm run test:e2e`, sobre el árbol integrado (`14471ec`, 2026-12-13): 231 pasan, 3 omitidas (el resumen de Rings) |
| AXIS-05 | Resumen de Rings en navegador | pendiente | Sigue como `test.fixme` en `tests/e2e/rings.spec.ts`: exige volar los 20 niveles. El flujo está cubierto en happy-dom con una simulación inyectada (`tests/dom/app-lifecycle.test.ts`, «Rings from start to summary») |
| AXIS-05 | Cambio real de ventana y mandos físicos | pendiente | Las pruebas usan eventos sintéticos de `blur` y `visibilitychange` y un mando simulado. El cambio real de ventana, los mandos físicos y las diferencias de WebGL quedan como comprobación manual, sin registro de que se haya hecho |
| AXIS-06 | División de `game.ts`, `init`/`dispose` idempotentes, capturas cancelables, casts retirados | corregido | `402c88d`, `0756cb4`, `d22b46e`, `b9ddae2`, `fefabca`, `204e136`, `3e48401`, `2c4a6d9`, `c71059b` (merge `dd35728`) |
| AXIS-06 | Cinco fallos de comportamiento corregidos, cada uno con su prueba | corregido | (1) `1f0b734`: una tecla en autorrepetición volvía tras una pausa — `tests/dom/controller.test.ts`, `tests/e2e/focus.spec.ts`. (2) `a1b0821`: en Rings, gas, freno, salto y boost mantenidos durante la pausa actuaban al continuar — `tests/e2e/focus.spec.ts`. (3) `2f3a6d3`: el reloj de la ronda corría mientras el HUD pedía soltar — `tests/e2e/focus.spec.ts`. (4) `330a3c7`: el título de la pestaña no seguía el cambio de idioma — `tests/e2e/language.spec.ts`. (5) `0fb912f`: la captura de un botón no avisaba si el mando desaparecía — `tests/dom/lifecycle.test.ts`, `tests/e2e/gamepad.spec.ts` |
| AXIS-06 | Lienzo que crecía en cada reinicio y render target sin liberar | corregido | `0b00d20`; ver H-07 |
| AXIS-06 | Liberación completa de recursos GPU en `dispose` | pendiente | Cada ciclo de `dispose` + `init` deja 4 texturas, 3 framebuffers y 2–3 programas sin liberar (medido en la fase B de AXIS-07; ver H-07). Sin corregir |
| AXIS-06 | `window.__axis` (`init`, `dispose`, `running`) expuesto también en producción | confirmado | `src/main.ts`. Lo usan las pruebas de ciclo de vida. El plan pedía no añadir APIs públicas: queda a decisión del propietario limitarlo a una build de pruebas |
| AXIS-06 | `core` sin DOM ni Three.js; física y puntuación sin cambios | corregido | Hasta `d83a105` ningún commit tocaba `src/core/`. La fase B de AXIS-07 (`03de0b5`) hizo el único cambio: mover el formateador puro `formatRingsTime` de `src/core/rings/sim.ts` a `src/core/rings/format.ts`, reexportado desde `sim.ts`, sin tocar simulación, física ni puntuación. Tampoco importa `three` ni `src/app/` (comprobado con `grep` el 2026-12-13). Las 85 pruebas originales pasan. Ninguna prueba vigila esta regla de forma directa: es una convención ([CONTRIBUTING.md](../CONTRIBUTING.md)) |
| AXIS-07 | Fase A: arnés de medición, fuentes latinas, modelos con concurrencia 2, ciclos de mapa sin crecimiento GPU | corregido | `c08e4c9`, `7f1d0ab`, `49ee829`, `42e3a65`, `9c32e12`, `33825fd`, `5ea8969` (merge `e697b82`). [PERFORMANCE.md](PERFORMANCE.md) |
| AXIS-07 | Reducir al menos un 20 % el JS gzip hasta el menú | pendiente | **No cumplido.** 213,96 kB frente a 231,49 kB de v0.3.0 según el arnés: −7,6 %, a 28,77 kB de la meta (185,19 kB). Palancas restantes, no aplicadas, en [PERFORMANCE.md](PERFORMANCE.md): lector GLB propio en lugar de `GLTFLoader` (hasta 19,1 kB, riesgo medio, decisión del propietario), segundo idioma diferido (4,48 kB), textos de Rings en su chunk (2,17 kB) y pantallas de juego diferidas (unos 12 kB, solo estimado, riesgo alto) |
| AXIS-07 | Fase B: importación dinámica de Rings | corregido | Integrada, con estado de carga y reintento si el chunk falla (ver H-06) |
| AXIS-07 | No empeorar más de 5 % el p95 de frame | pendiente | Compara solo la separación de Rings (`e697b82` frente a `fc19353`), en Chromium, con tres corridas intercaladas, vsync desactivado y carga media de la máquina de 3–5. En menú y práctica el p95 no empeora más de 5 %; en revisión y los cuatro mapas de Rings es **inconcluso** (ninguna mediana empeora más de 4 %, pero la variación entre corridas es de 6–8 %). **No hay comparación de frames entre v0.3.0 y la build final**: el efecto de AXIS-06 (bucle de frame reescrito) y de AXIS-02 (repintado de avisos solo al cambiar) no está medido. Falta repetir en una máquina en reposo, contra v0.3.0 |
| AXIS-07 | Cifras del árbol integrado | corregido | La fase B se midió con el arnés sobre una rama que ya incluía AXIS-06 y la fase A. La build del árbol integrado (`14471ec`) da según Vite 796,71 kB / 215,46 kB gzip (principal) y 76,55 kB / 26,74 kB gzip (Rings) |
| AXIS-08 | Controles, requisitos, límites conocidos y comandos de verificación | corregido | `README.md` (`8aff2d1`, integrado con el PR #1) |
| AXIS-08 | Fronteras de confianza y recuperación del almacenamiento | corregido | [STORAGE.md](STORAGE.md) |
| AXIS-08 | Instrucciones de contribución | corregido | [CONTRIBUTING.md](../CONTRIBUTING.md) |
| AXIS-08 | Excluir `data/` del artefacto desplegado sin borrarlo ni versionarlo | corregido | `.gitignore` ya lo ignora (`554499f`); `.vercelignore` nuevo. `dist/` solo contiene `index.html`, `assets/` (1 JS, 1 CSS, 5 `woff2`) y lo que hay en `public/` (17 archivos, sin mapas de fuentes). Comprobado con una copia de `HEAD` a la que se añadió `data/probe.txt`: tras `npm run build`, `dist/` sigue teniendo los mismos 17 archivos y ni el archivo ni su contenido aparecen. Detalle abajo |
| AXIS-08 | Efecto de `.vercelignore` en Vercel | corregido | El despliegue de producción de `ece9ce2` compila y sirve la aplicación; `/data/`, `/docs/CI.md` y `/tests/store.test.ts` responden 404 (2026-12-13). Si esas rutas no se publican por `.vercelignore` o simplemente porque no están en `dist/` no se distingue desde fuera |
| AXIS-08 | Registro de estado | corregido | Esta sección |

### Criterio de cierre global

| Criterio | Estado | Evidencia |
| --- | --- | --- |
| Las 85 pruebas existentes siguen pasando y cada cambio incorpora regresiones | corregido | Los seis archivos originales siguen dando 85 pruebas; el total es 338 (2026-12-13, `14471ec`) |
| CI, TypeScript, lint, build, análisis estático y pruebas de navegador pasan | corregido | En local, sobre el árbol integrado (`14471ec`, 2026-12-13), pasan TypeScript, lint, 338 pruebas unitarias y DOM, build, auditoría de dependencias, la suite Playwright general (231 pasan, 3 omitidas: el resumen de Rings, `test.fixme`) y la de encabezados (61 pasan, 2 omitidas por diseño). En GitHub pasan todos los checks, Playwright en Chromium, Firefox y WebKit incluido, en el PR #3 (`d1156b3`) y en `main` (`c53b137`, 2026-12-13), tras corregir la prueba inestable de una sola pulsación (ver H-04) |
| Se verifican encabezados efectivos y flujos legítimos en preview | pendiente | Encabezados verificados en producción, no en preview (ver H-03). De los flujos, en producción solo se comprobó el arranque y la apertura de Rings; el resto, solo con el servidor local |
| Se repite auditoría de dependencias y se documentan excepciones | corregido | `npm run audit`, 2026-12-13: 0 altos o críticos; `.github/audit-exceptions.json` vacío |
| Se adjuntan comparaciones de rendimiento y recursos, con entorno reproducible | pendiente | [PERFORMANCE.md](PERFORMANCE.md) recoge tamaños y recursos GPU frente a v0.3.0 y el arnés `npm run perf` para repetirlos. La comparación de frames cubre solo la separación de Rings, no es concluyente en revisión ni en Rings y se hizo con la máquina cargada |
| Cada hallazgo tiene estado y evidencia; nada pendiente se presenta como protección implementada | corregido | Esta sección |
| Revisión externa de cuentas de GitHub, Vercel y DNS (sección 5) | pendiente | **No realizada.** Permisos, MFA, tokens, integraciones y DNS siguen sin revisar. Lo único consultado es que `main` no tiene protección |

### `data/` y el artefacto desplegado

- `data/` (unos 313 MB, `LethIceRings.udk`) existe solo en la copia principal del repositorio, sin seguimiento. No se ha borrado, movido ni versionado.
- Está en `.gitignore` desde `554499f`. Ese commit todavía no está en `main`: allí `git status` sigue mostrando `data/` como no rastreado hasta que se integre la rama.
- Un despliegue por integración con Git solo recibe archivos versionados, así que `data/` nunca llega. El riesgo es un `vercel deploy` por CLI desde la copia principal, que sube el directorio de trabajo. Para ese caso `.vercelignore` excluye `data/` de forma explícita y repite las entradas de `.gitignore`.
- El artefacto que se sirve es `dist/`, y Vite solo pone en él el grafo de importaciones de `index.html` y el contenido de `public/`. Comprobado: una build hecha con un `data/probe.txt` presente no lo incluye.
- **Decisión sobre `tests/`:** se excluye. `npm run build` ejecuta `tsc --noEmit` con `tsconfig.json`, que incluye `tests`; un patrón de `include` sin archivos no es un error mientras `src` exista. Se comprobó extrayendo `HEAD` con `git archive` sin `tests/`, `docs/`, `scripts/`, `.github/`, los `*.md`, las configuraciones de Playwright y Vitest, `tsconfig.scripts.json` ni `.oxlintrc.json`: `npm run build` termina bien y produce el mismo `dist/`. Consecuencia: en Vercel el type-check cubre solo `src/`; las pruebas se comprueban con `npm run typecheck` en local y en CI.

### Otras observaciones de esta actualización

- [PERFORMANCE.md](PERFORMANCE.md) describe como «después» una build que no incluye AXIS-06; ver la fila «Cifras del árbol integrado».
- `Plan-Trainer-Aereo-Web.md` es el plan original y contradice la aplicación actual en varios puntos (sin boost, sin conducción ni salto); lleva una nota fechada al inicio y no se ha reescrito.
- En el teclado, W y S son a la vez pitch (fijo) y Gas y Freno de Rings (predeterminados). Es el comportamiento actual, documentado en el README; no se ha tratado como fallo ni se ha cambiado.
- `THIRD_PARTY_NOTICES.md` no mencionaba el mapa Ice Rings de Lethamyr, que la aplicación sí acredita; se añadió.
