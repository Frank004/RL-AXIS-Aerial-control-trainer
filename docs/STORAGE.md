# Almacenamiento: fronteras de confianza y recuperación

Qué guarda AXIS en el navegador, de qué datos no se fía, cómo se recupera cuando lo guardado no sirve y qué pierde el jugador en cada caso. Corresponde al hallazgo H-01 y a la tarea AXIS-01 de [la auditoría](AUDITORIA_Y_PLAN_DE_MEJORAS.md); el código está en `src/app/store.ts` (lectura, escritura y operaciones) y `src/app/store-decode.ts` (formas, valores predeterminados, límites y decodificadores). Las pruebas están en `tests/store.test.ts`.

AXIS no tiene servidor, cuentas ni sincronización. Todo lo que persiste vive en el `localStorage` del origen donde se sirve la aplicación, y solo ahí.

## Qué se guarda

| Clave | Sección | Contenido | Cuándo se escribe |
|---|---|---|---|
| `axis.prefs.v1` | Preferencias | Idioma, coche, dificultad, modo de guía, movimiento reducido, avance automático, retardo de la ayuda breve, tiempo de llegada en práctica, air rolls que usa el jugador, caja de zona segura, fantasma en toques de balón, temporizador, hitbox, posición de la guía, diseño del balón, intentos de las carreras sin fin, y mapa, modo, recorrido, cámara, nivel inicial y tanque de boost de Rings | Al cambiar un ajuste |
| `axis.profile.v1` | Perfil de control | `version` (hoy `1`), sensibilidad, zona muerta, inversión de pitch, zona muerta de voltereta, ejes del stick y las asignaciones de mando y de teclado de las nueve acciones (`rollLeft`, `rollRight`, `airRoll`, `boost`, `gas`, `brake`, `jump`, `pause`, `hint`) | Al cambiar un ajuste de control, asignar o borrar una tecla o botón, o restablecer el perfil |
| `axis.stats.v1` | Estadísticas | Récord por dificultad y modo de guía (`records`), últimas sesiones con semilla, generador, versión del simulador y resultado de cada ronda (`sessions`), tres tableros de mejores puntuaciones por modo de guía (`endless`, `touch`, `touchFree`) y mejores tiempos de Rings (`rings`) | Al terminar una partida o una carrera sin fin, al mejorar un tiempo de Rings, o al restablecer las estadísticas |

Cada sección es un único texto JSON. Las claves no han cambiado desde las versiones anteriores a la validación. Solo el perfil lleva un campo `version`; el sufijo `.v1` de las claves forma parte del nombre y no se interpreta.

Lo que **no** se guarda: nada sale del navegador. La única salida de datos es la exportación de calibración de la práctica libre, un archivo JSON que el jugador descarga a mano y que incluye el nombre del mando y el perfil.

### Límites de tamaño

| Qué | Límite | Constante |
|---|---|---|
| Sesiones guardadas | 30, las más recientes | `LIMITS.sessions` |
| Rondas por sesión | 60, las últimas | `LIMITS.sessionRounds` |
| Filas de cada tablero | 10, de mayor a menor puntuación | `LIMITS.board` (`ENDLESS_BOARD_SIZE`) |
| Tableros | 3 tipos de carrera × 3 modos de guía | `RUN_KINDS`, `GUIDE_MODES` |
| Récords de partida | 9 (3 dificultades × 3 modos de guía) | `LEVELS`, `GUIDE_MODES` |
| Tiempos de Rings | 15 claves como máximo (4 mapas × 3 modos, más las 3 claves históricas) | `RINGS_KEYS` |
| Índice de botón o de eje | 0 a 63 | `LIMITS.padIndex` |
| Código de tecla | 32 caracteres, solo letras y dígitos ASCII | `LIMITS.keyCode` |
| Fechas y etiquetas de versión | 64 caracteres | `LIMITS.text` |

Los mismos límites se aplican al leer y al jugar (`finishSession` y `finishEndless` recortan a 30 sesiones; `insertScore` recorta el tablero a 10), de modo que lo almacenado no crece sin tope.

## Fronteras de confianza

La aplicación trata como **datos no confiables** todo lo que no está escrito en su propio código:

| Entrada | Quién puede controlarla | Cómo se trata |
|---|---|---|
| Texto de `localStorage` | Versiones anteriores de la aplicación, el propio jugador con las herramientas del navegador, una extensión, o cualquier otro código que se ejecute en el mismo origen | Se lee como `unknown` y pasa por un decodificador que **reconstruye** la sección leyendo solo las propiedades que conoce. Nunca se copia ni se mezcla un objeto leído con el estado de la aplicación |
| `Gamepad.id` (nombre del mando) | El dispositivo conectado, real o virtual | Solo se usa de dos maneras: una expresión regular elige la familia (Xbox, PS4, PS5, genérico) y con ella los nombres de los botones, y el texto, recortado a 60 caracteres, se muestra en Ajustes › Controles como nodo de texto. Nunca se interpreta como HTML ([DOM_SINKS.md](DOM_SINKS.md)) |
| Botones y ejes del mando | El dispositivo | Se leen por índice; un índice que el mando no tiene vale 0. Los índices almacenados se limitan a 0–63 al cargar |
| `KeyboardEvent.code` | El teclado, o un programa que genere eventos | Se compara con los códigos asignados. Al asignar una tecla se guarda el código tal como llega; en la siguiente carga, un código vacío, de más de 32 caracteres o con algo que no sea letra o dígito ASCII se sustituye por el predeterminado de esa acción. El nombre que se muestra es siempre un nodo de texto |
| URL, red, otros usuarios | — | No hay entrada: el código no lee `location`, no hace peticiones con datos del jugador y no recibe contenido de terceros |

Dos barreras independientes protegen la interfaz de un valor almacenado hostil: la validación al leer (este documento) y el renderizado sin análisis de HTML ([DOM_SINKS.md](DOM_SINKS.md)). Los encabezados de [SECURITY_HEADERS.md](SECURITY_HEADERS.md) son una tercera, y su efecto en el despliegue real sigue sin comprobar.

Lo que la validación **no** hace: no autentica los datos. Quien puede escribir en el `localStorage` del origen puede poner un récord falso con forma válida, igual que podría hacerlo jugando con un programa. El objetivo es que ningún valor almacenado rompa el arranque, produzca un estado no finito o llegue a la interfaz con una forma inesperada.

Si AXIS se sirviera alguna vez bajo un origen compartido con otras aplicaciones (por ejemplo `usuario.github.io/proyecto`), todas ellas podrían leer y escribir estas tres claves. No es el caso del despliegue actual.

## Cómo se recupera al leer

La lectura ocurre una vez, al importar `store.ts`, y **nunca lanza ni escribe**:

1. Si `localStorage` no existe, o tocarlo lanza (almacenamiento bloqueado, marco aislado), o `getItem` lanza, la sección se trata como vacía.
2. Si el texto falta, está vacío o no es JSON, la sección se trata como vacía.
3. Lo analizado pasa por el decodificador de su sección.

Reglas comunes de los decodificadores:

- **Solo propiedades propias y conocidas.** Se leen con `hasOwnProperty`; lo que venga heredado de un prototipo no cuenta. Las claves desconocidas se descartan, incluidas `__proto__`, `constructor` y `prototype`, a cualquier nivel.
- **Cada ajuste por separado.** Un ajuste ausente o inválido toma su valor predeterminado y los demás se conservan.
- **Enumeraciones contra su lista.** Idioma, coche, dificultad, modo de guía, posición de la guía, diseño del balón, temporizador, intentos, y mapa, modo, recorrido (`course` o `endless`) y cámara de Rings solo admiten los valores que el juego ofrece.
- **Números finitos y dentro del rango del producto.** Los mismos rangos que aplican los controles de Ajustes: sensibilidad 0,5–5, zona muerta 0–0,5, zona muerta de voltereta 0,1–0,95, retardo de ayuda breve 0,5–5 s, llegada en práctica 1–10 s, nivel inicial de Rings entero de 1 a 20. `NaN`, `Infinity` y los desbordamientos de JSON (`1e999`) no pasan.
- **Las entradas de lista no tienen valor predeterminado.** Una sesión, una fila de tablero, un récord o un tiempo de Rings inválido se **descarta**; no se repara.

Por sección:

**Preferencias.** Si lo almacenado no es un objeto, se usan todas las predeterminadas. Si lo es, cada campo se valida por separado; `rolls` se repara casilla a casilla.

**Perfil.** Si no es un objeto, perfil predeterminado. Si trae un `version` distinto de `1`, **se descarta la sección entera** y se parte del perfil predeterminado: un perfil escrito por otra versión no se interpreta. Un perfil sin campo `version` se acepta y se valida campo a campo. Las asignaciones se validan una por una: `null` es un valor válido (acción sin asignar) y se conserva; una asignación con forma incorrecta vuelve a la predeterminada de esa acción.

**Estadísticas.** Si no es un objeto, estadísticas vacías. Si lo es:

- `sessions`: se recorren en orden y se conservan las primeras 30 válidas. Una sesión es válida si tiene fecha, semilla, generador, versión del simulador, dificultad, modo de guía, puntuación y mejor racha correctos, y si **todas** sus rondas (se toman las últimas 60) son válidas: una sola ronda dañada descarta la sesión entera, porque un registro con huecos falsearía la partida. Los campos opcionales (`rolls`, `endless`, `run`, `seconds`) inválidos simplemente se omiten.
- Tableros: se descartan las filas inválidas, se ordena de mayor a menor y se corta a 10.
- `records`: solo las nueve claves `dificultad:modo`.
- `rings`: solo las claves conocidas (`mapa:modo`, `endless:mapa` y las tres históricas), con tiempo mayor que cero.
- Las secciones que un guardado antiguo no tenía (`touch`, `touchFree`, `rings`) aparecen vacías.

### Formato histórico de los récords de Rings

Las versiones con un solo mapa guardaban el mejor tiempo bajo el modo a secas: `normal`, `hard`, `impossible`. Hoy la clave es `mapa:modo` (`beach:normal`, `ice:hard`, …). Compatibilidad:

- El decodificador acepta las dos formas y **deja las claves históricas como están**; no las convierte.
- `store.ringsBest(modo, mapa)` busca primero `mapa:modo` y, solo para el mapa `ice`, recurre a la clave histórica. Un récord antiguo cuenta, por tanto, como récord del mapa de hielo y de ningún otro.
- Un tiempo nuevo se guarda siempre como `mapa:modo` y solo si mejora al vigente, histórico incluido. La clave histórica permanece almacenada pero deja de consultarse cuando existe `ice:modo`.
- El recorrido Endless guarda su mejor tiempo aparte, bajo `endless:mapa` (`endless:beach`, …), uno por mapa: el modo de checkpoints no actúa en Endless y no forma parte de la clave. `store.ringsBest(modo, mapa, 'endless')` y `store.finishRings(…, 'endless')` leen y escriben solo esas claves; los récords nivel a nivel no se tocan.

## Cuándo la pérdida se vuelve definitiva

Leer no escribe. Tras una recuperación, el texto original sigue en `localStorage` hasta que esa sección se guarda por primera vez; entonces se escribe el estado en memoria completo y lo que el decodificador descartó desaparece. Mientras tanto, una versión de la aplicación que sí entendiera esos datos todavía podría leerlos.

Cada sección se guarda por separado, así que cambiar un ajuste no reescribe las estadísticas, ni al revés.

## Qué pierde el jugador en cada caso

| Situación | Qué ve | Qué se pierde |
|---|---|---|
| No hay nada guardado | Valores de fábrica | Nada |
| Una sección no es JSON o no es un objeto (`null`, lista, número, texto) | Esa sección arranca de fábrica; las otras dos no se ven afectadas | Todo lo de esa sección: los ajustes, el perfil de control, o todos los récords, sesiones y tableros. Definitivo en el primer guardado de esa sección |
| Un ajuste con tipo incorrecto, fuera de rango o con un valor que el juego no ofrece | Ese ajuste vuelve a su valor predeterminado | Solo ese ajuste |
| Claves desconocidas (de otra versión o añadidas a mano) | Nada | Esas claves, en el primer guardado |
| Perfil con `version` distinto de `1` | Controles predeterminados | Sensibilidad, zonas muertas, ejes y todas las asignaciones. Preferencias y estadísticas se conservan |
| Una asignación inválida (índice fuera de 0–63, tipo desconocido, código de tecla no alfanumérico) | Esa acción vuelve a su botón o tecla predeterminados, que pueden coincidir con otra acción ya reasignada; Ajustes › Controles avisa del duplicado | Esa asignación |
| Una sesión con algún campo o alguna ronda inválidos | La sesión no aparece | Esa sesión entera. Récords y tableros no dependen de ella |
| Más de 30 sesiones, más de 60 rondas en una sesión o más de 10 filas en un tablero | Se muestran las que caben | El exceso: las sesiones más antiguas, las primeras rondas, las filas de menor puntuación |
| Una fila de tablero, un récord o un tiempo de Rings inválido | Esa entrada no aparece; el récord vuelve a 0 o a «sin completar» | Esa entrada |
| `localStorage` ausente o bloqueado | El juego funciona con valores de fábrica y, al primer intento de guardar, muestra el aviso | Nada de lo ya guardado (no se puede leer ni tocar), pero nada de la visita actual persiste |
| Guardar falla (cuota llena, modo privado, almacenamiento bloqueado) | El aviso, una vez; el juego sigue con el estado en memoria | Lo que cambie desde ese momento se pierde al cerrar la página. Lo último que se guardó con éxito sigue almacenado |

## Aviso cuando guardar falla

`save()` no lanza nunca. Si no hay almacenamiento o `setItem` falla, llama a `store.onSaveError` con la sección, la clave y el error. `warnOnSaveError` (`src/app/notice.ts`), conectado al iniciar la aplicación, lo convierte en un aviso:

- texto `store.saveFailed`, en el idioma actual: «No se pudo guardar en este dispositivo. Tus ajustes y récords durarán hasta que cierres la página.»;
- **una vez por arranque de la aplicación**, aunque fallen todos los guardados siguientes (con la cuota llena fallan todos);
- visible 8 segundos en la parte inferior, con `role="status"`, sin tomar el foco ni recibir clics: no pausa ni bloquea el juego;
- no muestra el error del navegador.

Un fallo en el propio aviso tampoco interrumpe el juego: la llamada al oyente está protegida.

No hay reintento automático: el siguiente guardado de esa sección, si funciona, escribe el estado completo en memoria.

## Restablecer a mano

Ajustes › Controles › «Restablecer perfil del mando» escribe el perfil predeterminado. Ajustes › Juego › «Borrar estadísticas y récords» escribe estadísticas vacías. Las preferencias no tienen botón propio; borrar los datos del sitio en el navegador elimina las tres claves.

## Pruebas

`tests/store.test.ts` (Vitest, en Node, con un `localStorage` hecho a mano) cubre: JSON corrupto, `null`, listas y tipos inesperados; números fuera de rango y no finitos; índices inválidos; claves desconocidas y los intentos de contaminación de prototipo; la versión de perfil incompatible; las claves históricas de Rings; los topes de 30 sesiones, 60 rondas y 10 filas; almacenamiento inexistente, que lanza al tocarlo o al leer; el fallo de guardado sin excepción; y que una carga con datos corruptos no escribe nada. `tests/dom/notice.test.ts` cubre el aviso. `tests/dom/views.test.ts` prueba el renderizado con valores hostiles puestos directamente en memoria, sin pasar por los decodificadores.

No verificado: el comportamiento con el almacenamiento real de cada navegador en modo privado o con la cuota agotada; las pruebas usan un doble.
