# Ring Endless con plataformas checkpoint

Estado: implementado en la rama `feat/rings-endless` (2026-12-14), pendiente de revisión e integración.
Fecha del plan: 2026-12-14.

## Resumen

Añadir **Endless como opción aparte** del recorrido actual. Conectará los 20 niveles del mapa en una sola corrida: start → rings → end/start compartida → siguientes rings.

## Comportamiento

- Completar cada nivel exige pasar todos sus rings en orden, incluido el último, y después tocar la plataforma end. Coordinar con el cambio del otro agente para reutilizar esa regla.
- Al completar un nivel, su end pasa a ser el start y checkpoint del siguiente. Mantener posición, velocidad, orientación y cámara; no transportar el carro ni detener la corrida.
- Morir o hacer reset manual devuelve el carro detenido al último checkpoint activado, con los rings del nivel pendiente reiniciados. Antes del primer checkpoint, volver al start inicial.
- Esta regla de respawn aplica solo a Endless; las dificultades existentes conservan su comportamiento.
- El reloj corre continuamente entre niveles y sobre las plataformas, pausa durante muerte/respawn y termina al pasar el último ring y tocar end del nivel 20.

## Implementación

- Añadir una selección de recorrido «Actual / Endless», persistida en preferencias y visible en configuración, HUD y resumen. En Endless, usar su propia regla de checkpoints, sin aplicar los retrocesos de Hard/Impossible.
- Extender la configuración y resultado de Ring con el tipo de recorrido. Separar los récords Endless de los actuales y conservar compatibilidad con preferencias y récords guardados.
- Crear una versión conectada del curso sin modificar los niveles originales: trasladar y rotar cada tramo para unir su start al end anterior. Usar una sola plataforma física compartida con espacio suficiente para aterrizar y despegar.
- Preparar el siguiente tramo mucho antes de llegar, por lotes durante varios frames y sin pantalla de carga. Cada zona entra fuera de cámara o detrás de la niebla. (Cambiado el 2027-01-01; antes: en los últimos tres rings.)
- Conservar entero el tramo anterior mientras se recorre el actual. Lo más viejo se retira zona por zona, cuando ya quedó más allá de la niebla y fuera de la imagen. (Cambiado el 2027-01-01; antes: al pasar el primer ring siguiente.)
- Al cambiar de mapa o de recorrido, lo de la partida anterior se retira de una vez.
- Adaptar las colisiones, el objetivo de cámara y la guía para el trayecto entre el último ring y end, evitando repetir el último ring o activar límites incorrectos.
- Al terminar el nivel 20, mostrar el resumen; no generar un nivel 21.

## Verificación

- Comprobar unión y orientación de plataformas, rings y ambiente en los cuatro mapas.
- Verificar que pasar el último ring sin tocar end, o tocar end sin completar los rings, no avance el nivel.
- Probar transiciones sin teleport, pérdida de velocidad, salto de cámara ni plataforma duplicada.
- Probar muerte antes y después de activar checkpoints, reset manual y reinicio de rings pendientes.
- Verificar reloj, final del nivel 20, preferencias y récords separados.
- Ejecutar pruebas existentes de Ring, nuevas pruebas de simulación y UI, typecheck y build; revisar fluidez y liberación de recursos durante una corrida completa.

## Supuestos

- Endless empieza en el nivel 1 y termina en el 20 del mapa elegido.
- Se interpreta el «sí» del usuario como aceptación del reloj continuo, pausando al morir.
- «Tocar la plataforma» usa el contacto válido que establezca el cambio coordinado con el otro agente.

## Cómo quedó hecho

Dónde está cada parte:

| Parte | Archivo |
|---|---|
| Recorrido (`course` / `endless`) | `src/core/rings/constants.ts` (`RINGS_ROUTES`) |
| Curso conectado | `src/core/rings/endless.ts` (`connectCourse`, `getEndlessCourse`) |
| Reglas de la corrida | `src/core/rings/sim.ts` (`RingsConfig.route`, `awaitingPad`, `previousLevel`) |
| Preferencia y récords | `src/app/store-decode.ts` (`ringsRoute`, claves `endless:mapa`), `src/app/store.ts` |
| Configuración, HUD, resumen, menú | `src/app/rings/rings-ui.ts`, `src/app/ui-views.ts`, `src/app/actions.ts`, `src/app/i18n.ts` |
| Escena por tramos | `src/app/rings/rings-scene.ts` |
| Pruebas | `tests/rings-endless.test.ts`, `tests/rings-scene.test.ts`, `tests/store.test.ts`, `tests/dom/rings-ui.test.ts`, `tests/e2e/rings.spec.ts` |

Decisiones tomadas al implementar, que el plan no fijaba:

- **La plataforma compartida es, por referencia, el end del nivel anterior.** `nivel.startPlatform === anterior.endPlatform` para todo nivel después del primero; física, correa de ruta, respawn y escena se apoyan en esa identidad. El borde delantero de la plataforma coincide con el borde delantero del start original, de modo que la distancia de despegue hasta el ring 0 es la del nivel original.
- **Altura.** Cada tramo se eleva lo que haga falta para que su start quede a la altura del end anterior; nada baja del agua porque en los cuatro mapas dominan las subidas. La corrida termina muy alta respecto del suelo: Beach +162, Ice +161, Forest +436, Fire +785 unidades en el nivel 20. El suelo (agua, lava, bosque) sigue siendo el único plano de muerte, en `y = 0`; en los tramos altos la muerte por caída llega por la correa de ruta («fuera de ruta»), a 175 unidades del corredor, antes que por el suelo: una caída cuesta unos cuatro segundos de reloj.
  Consecuencia visual, **pendiente de decisión del propietario**: la niebla acaba a 480–600 unidades según el mapa (`fogFar`). En Beach e Ice el suelo y el decorado siguen viéndose desde todos los tramos; en Forest los últimos tramos (elevación hasta 436, niebla a 480) los ven ya muy difuminados; en Fire, desde el nivel 14 (elevación 500–785, niebla a 480) el suelo, el decorado y las bases de las púas quedan fuera de la niebla: se vuela en un vacío del color del cielo, con púas y pilares de aros estirados cientos de unidades. La alternativa, no implementada, es un suelo que siga al tramo actual (plano de muerte y suelo visual por tramo, con un salto entre tramos en el pad); el plan pedía «ambiente en los cuatro mapas» y este punto no está resuelto para Fire.
- **Obstáculos y decorado con los pies en el suelo real.** Las púas y troncos crecen hasta el corredor elevado (misma altura sobre él que en el original) en vez de flotar; las islas, pinos y piedras quedan en el suelo. Los que caerían sobre la plataforma compartida, más larga que el start original, se omiten: dos obstáculos en los 80 niveles (Forest 13, Fire 13) y un puñado de decorados.
- **El modo de checkpoints no actúa en Endless.** La configuración lo oculta cuando el recorrido es Endless, junto con el nivel inicial (siempre 1), y en su lugar muestra las reglas y el mejor tiempo Endless. El récord es uno por mapa (`endless:mapa`).
- **Reloj.** Sobre la plataforma inicial rige la regla de siempre (empieza en la línea de salida). Tras un respawn en una plataforma compartida, que no tiene línea de salida, el reloj reanuda en cuanto el carro vuelve a moverse.
- **Escena.** Un tramo es un grupo con sus rings, guía, baliza, obstáculos y decorado; las plataformas viven aparte y se retiran cuando ningún tramo en escena las usa. El siguiente tramo se construye un paso por frame (plataformas, rings de seis en seis, guía y baliza, obstáculos, decorado, congelado de matrices) desde tres rings antes del dorado; si el carro llega al pad antes de acabar, se completa en ese frame. Tras el ring dorado la cámara y la guía apuntan al pad, también en el recorrido nivel a nivel.

Verificado:

- `npm run typecheck`, `npm run lint`, `npm test` (363 pruebas, 17 archivos) y `npm run build` en verde. Los dos avisos de tipos que dejaba `tests/rings.test.ts` tras el commit `26fc406` (comparaciones de `phase` que el compilador daba por imposibles) están corregidos.
- Uniones de los 80 niveles en Node: identidad de la plataforma, orientación del morro hacia el ring 0, alturas, caída real desde cada ring dorado hasta su pad con `RocketFlightModel`, ningún obstáculo ni decorado sobre la plataforma compartida, ningún ring de un nivel dentro de un ring del vecino.
- Ciclo de vida de la escena en Node con Three.js sin renderizador: preparación del siguiente tramo por pasos, conservación del anterior hasta pasar el ring 0 y salir del pad, plataforma compartida construida una sola vez, respawn y `dispose`.
- Playwright, un solo worker: `rings.spec.ts` en Chromium, Firefox y WebKit (selección del recorrido, HUD, muerte en Endless sin cambio de nivel y persistencia de la preferencia); `rings-load`, `navigation`, `boot` y `gamepad` en Chromium. La suite e2e completa en los tres navegadores no se ha corrido con esta rama (una tanda con tres workers se quedó sin memoria).

Sin verificar: una corrida completa de 20 niveles en el navegador (misma limitación que el resumen de Rings, `test.fixme` en `rings.spec.ts`), la fluidez durante la construcción por pasos en una máquina lenta y la memoria de GPU a lo largo de una corrida entera. `npm run perf` no se ha repetido con esta rama.
