# AXIS: auditoría y plan de mejoras para agentes

Fecha de revisión: 12 de diciembre de 2026 (Puerto Rico).

Estado: análisis inicial completado; tareas pendientes de implementación.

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
