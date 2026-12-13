# Plan de implementación — Trainer aéreo 3D para navegador

> **Nota (2026-12-13).** Este es el plan original y se conserva como referencia histórica; no describe la aplicación actual. Desde entonces AXIS añadió boost, carrera sin fin, toques de balón y el modo Rings (con conducción, salto y vuelo), de modo que frases como «sin balón, conducción, salto ni boost» ya no se cumplen, y los menús, controles y ajustes descritos aquí han cambiado. Para el estado real: [README.md](README.md) (controles, requisitos y límites), [docs/CALIBRATION.md](docs/CALIBRATION.md) (qué está verificado) y [docs/AUDITORIA_Y_PLAN_DE_MEJORAS.md](docs/AUDITORIA_Y_PLAN_DE_MEJORAS.md) (hallazgos y su estado).

## Objetivo

Construir un ejercicio de control aéreo en el que el carro del jugador flota en un punto fijo, un carro fantasma señala la orientación objetivo y una guía de joystick enseña cómo corregir la orientación desde la pose y velocidad angular actuales. El jugador realiza la maniobra con su mando y recibe el error angular al contacto. El ejercicio se limita a rotación, sin balón, conducción, salto ni boost.

## Referencias para el agente

- [TKO’s Freeplay Directional Analog Training](https://bakkesplugins.com/plugin/924). La ficha confirma el carro suspendido, el fantasma entrante y el uso de pitch, yaw y air roll para igualar la orientación al contacto.
- [Video proporcionado](https://www.youtube.com/watch?v=KYyMCkFoy5A). No se pudo verificar el video durante la preparación del plan. Si abre en tu entorno, revisa el inicio de una ronda, el acercamiento, el contacto y el reinicio. Si aparecen un indicador de stick o una comparación de poses, registra los timestamps y documenta qué muestran. Usa capturas de esos momentos como referencia interna cuando aclaren el comportamiento. Los modos, la guía y los parámetros descritos abajo son especificaciones propuestas para el trainer.

- [RocketSim — Car.cpp](https://github.com/ZealanL/RocketSim/blob/main/src/Sim/Car/Car.cpp) y [RLConst.h](https://github.com/ZealanL/RocketSim/blob/main/src/RLConst.h). Referencia para la física aérea. Fijar el commit antes de portar, registrar la procedencia y conservar el aviso de licencia MIT.
- [NetickRocketCars — commit revisado](https://github.com/NetickNetworking/NetickRocketCars/tree/907ec50519d61920eefbbd34897aecf2e81e5dc1). Consultar `GoalReplay.cs`, `GoalReplayable.cs` y `GoalReplayableTransform.cs` para registrar y reproducir estados por tick. Tomar de `CarCameraController.cs` el patrón de interpolación entre pasos y mantener la cámara fija para el ejercicio.

## Handoff técnico para el agente

| Referencia | Qué implementar con ella |
|---|---|
| RocketSim | Portar el modelo de rotación aérea a TypeScript. Usar ese mismo núcleo para el carro del jugador, la búsqueda de acciones del joystick y la demostración. |
| NetickRocketCars | Adaptar la captura de estados por tick y la reproducción sincronizada para comparar el intento con la maniobra sugerida. |
| TKOAirRollPractice.dll | Usar los hallazgos de análisis estático como referencia del ejercicio, el momento de evaluación y las métricas de sesión. |

### Hallazgos del DLL de TKO

Se inspeccionó estáticamente el DLL de Windows x86-64 con REA, sin ejecutarlo. El SHA-256 de la copia analizada es `3b618f5f2ecfe35072d39ccb37536c87dc36d6d7ee88b148d3b8deaaddcc0d5a`.

- **Ejercicio.** Los textos y las rutas de diagnóstico indican un jugador centrado, poses de fantasmas aleatorias y un ángulo objetivo que se evalúa al llegar el fantasma. En la web, usar el mismo objetivo lógico para dibujar el fantasma y evaluar la orientación en el instante de contacto.
- **Error angular.** La rutina observada utiliza `atan2` y convierte el resultado a grados. Para el trainer web, calcular el ángulo mínimo entre los dos cuaterniones normalizados como se especifica en la sección 2. La escala porcentual y los umbrales del plan son decisiones del trainer. El análisis estático no estableció la fórmula porcentual ni los cortes exactos del plugin.
- **Sesiones reproducibles.** El DLL registra una semilla y muestra mensajes de posiciones nuevas al reiniciar. Persistir la semilla y la versión del generador junto al resultado. Desde el resumen, ofrecer **Repetir secuencia** para comparar intentos con la misma semilla y **Nuevo reto** para generar otra secuencia. Verificar que semilla, nivel y versión iguales produzcan las mismas poses, puntos de partida y tiempos.
- **Puntuación.** El HUD del plugin expone score, accuracy y combo. Su historial también registra mejor racha y recuentos de Perfect, Great, Good y Miss. El trainer usa los tres niveles, las diez rondas y el resultado verde o rojo ya definidos. Guardar por ronda porcentaje, grados de error, resultado y racha. Mostrar las métricas de sesión en el resumen.
- **Guía del joystick.** El DLL contiene referencias a entradas del vehículo. Eso deja sin confirmar si incluye una recomendación dinámica. Implementar la guía descrita en la sección 4 con predicción de acciones sobre el modelo basado en RocketSim, partiendo de pose y velocidad angular actuales. Para revisar intentos, reproducir los estados registrados siguiendo el patrón de NetickRocketCars.

## Flujo de arranque y menús

1. **Loading screen.** Mostrar progreso según los recursos esenciales disponibles, incluidos ambos carros y la arena. Al terminar, abrir el menú principal. Si falla la carga, ofrecer Reintentar.
2. **Menú principal.** Incluir **Start**, **Dificultad**, **Configuración** y **Seleccionar carro**. Mostrar la dificultad y el carro actuales. El selector permite previsualizar Rally y Box. Configuración abre los ajustes de mando descritos en la sección 3. Start inicia una partida de diez rondas con la configuración elegida.
3. **Partida.** Mantener al jugador en el centro de la arena. El HUD muestra ronda, puntuación, racha, récord del nivel y los indicadores de mando del modo de guía seleccionado. Tras la última ronda, mostrar un resumen con aciertos, promedio de coincidencia, mejor racha, puntuación y récord. Ofrecer Jugar de nuevo y Menú principal.
4. **Pausa.** Abrir con Escape, Start/Options del mando o el botón visible. Incluir **Continuar**, **Cambiar carro**, **Cambiar dificultad**, **Configuración**, **Reiniciar partida** y **Menú principal**. La pausa congela el reloj, el movimiento del fantasma y el registro. Cambiar el carro conserva la ronda y el score. Los ajustes de mando se aplican al continuar con las entradas en neutro. Cambiar dificultad inicia una partida nueva de ese nivel para mantener comparables los récords. Reiniciar vuelve a la ronda 1 con el mismo carro, nivel y perfil de mando, y pone en cero el score y la racha. Menú principal termina la partida activa y mantiene las preferencias y los récords guardados. Registrar el récord al finalizar una partida.

## 1. Carros y escena

| Opción | Forma y proporciones | Marcadores de orientación |
|---|---|---|
| Rally | Carro original compacto tipo rally, inspirado en el perfil deportivo del Octane. Cofre corto inclinado, cabina adelantada, guardalodos voluminosos, ruedas anchas y alerón propio. | Luces delanteras claras, luces traseras rojas y dos franjas en el techo. |
| Box | Carro original tipo hatch cuadrado, inspirado en la silueta del Fennec. Frente más recto, techo plano, cabina alta, guardalodos angulares y parte trasera recortada. | Patrón asimétrico en el techo, parrilla y luces con diseño propio. |

Crear dos GLB originales con proporciones de arcade comparables. Diferenciar contornos, cristales, faros, alerones y detalles de carrocería con geometría y materiales propios. Usar el mismo pivote, escala de referencia y ejes para ambos. Normalizar con el frente local en +Z, techo en +Y y derecha en +X. Colocar el pivote cerca del centro visual para que el carro gire sobre su centro. Asignar la misma física a los dos modelos y persistir la selección. En el selector, mostrar ambos desde un ángulo de tres cuartos con preview de giro.

El carro fantasma usa el modelo elegido para que el jugador pueda cotejar sus formas. Darle contorno cian, cuerpo translúcido y señales diferenciadas para nariz y techo. Mantener visible al jugador durante el cruce mediante contornos y, en el resultado, separar visualmente las dos poses en miniaturas con la misma cámara. Probar solapamiento desde todos los ángulos. Usar una arena original oscura, cuadrícula de profundidad, un punto de llegada y cámara fija de tres cuartos. Añadir una vista lateral opcional para inspección en modo práctica. Diseñar el panel de mandos y el HUD con identidad propia.

## 2. Sesión y posicionamiento del fantasma

El entrenador tiene estados de selección, preparación, ronda activa, resultado y pausa. Al comenzar, elegir carro, nivel y modo de guía. Cada ronda lleva una semilla y contiene pose inicial, pose objetivo, trayectoria, duración y umbral de acierto. En el modo arcade, elegir al azar la orientación objetivo y el punto de partida del fantasma dentro de un arco visible. Evitar poses consecutivas casi idénticas y filtrar objetivos que excedan el presupuesto de tiempo del nivel. El jugador permanece suspendido en el centro y el fantasma converge a ese mismo punto. El reinicio de intento vuelve a esa misma ronda con pose y velocidad iniciales idénticas. Avanzar carga la siguiente.

- **Práctica libre.** Muestra el fantasma fijo junto al jugador, sin cuenta regresiva. Ofrece una biblioteca de poses y un editor manual de orientación con controles pitch, yaw y roll. Permite capturar la pose actual del carro como objetivo y reiniciar el jugador antes de ensayar.
- **Ronda con contacto.** El fantasma parte a distancia y recorre una línea hacia el centro. Su orientación objetivo permanece fija para que el jugador pueda leerla. El tiempo de llegada es explícito y el contacto se dispara por el reloj de simulación, independientemente del modelo visual o FPS.
- **Demostración.** En práctica libre, un tercer carro o una miniatura ejecuta la secuencia calculada desde una instantánea del estado del jugador. Presentar stick y botón durante cada tramo y permitir velocidad de reproducción reducida.

| Nivel | Poses iniciales y objetivo | Tiempo de llegada a igual distancia | Umbral inicial |
|---|---|---|---|
| Fácil | Un eje a la vez, 15°–45° | 4 s · lento | 90% (18°) |
| Intermedio | Dos ejes, incluidas combinaciones con roll, 30°–90° de separación total | 3 s · medio | 94% (10.8°) |
| Difícil | Tres ejes, pose inicial variable e inversiones, hasta 150° de separación total | 2.5 s · rápido | 96% (7.2°) |

Validar las rondas con la simulación y dar margen para reacción humana antes de incluirlas. Construir la biblioteca inicial con secuencias de control reproducibles y derivar el objetivo final de la simulación. Para objetivos manuales, indicar cuándo hace falta más tiempo. Los números son ajustes iniciales para validar con usuarios.

Al contacto, medir el ángulo mínimo entre orientaciones completas. Para cuaterniones normalizados, usar **2 × acos(clamp(abs(dot(qJugador, qObjetivo)), 0, 1))** en grados. Congelar ambos carros unos 800 ms y presentar el error en grados, una indicación de acierto y un comparativo de nariz y techo. Mantener el resultado accesible hasta el siguiente intento en modo manual. Mostrar mediana de error y porcentaje de aciertos de la sesión.

### Validación y puntuación arcade

- Convertir el error angular en coincidencia mediante `100 × (1 − errorEnGrados / 180)`, limitada a 0–100. Comparar el valor sin redondear con el umbral del nivel. Mostrar el porcentaje con dos decimales y acompañarlo del error en grados. Nariz y techo cuentan como parte de la misma orientación.
- **Verde y ✓ Acierto** al alcanzar o superar el umbral. **Rojo y ✕ Fallo** si queda por debajo. Aplicar la señal al contorno del fantasma y al resultado. Si el jugador está dentro del umbral antes de tiempo, la calificación se decide al contacto.
- Cada acierto suma `round(porcentaje × multiplicador)` puntos. Usar ×1.00, ×1.25 y ×1.50 para Fácil, Intermedio y Difícil. Cada fallo suma cero y reinicia la racha. Otorgar 50 puntos extra por cada bloque de tres aciertos consecutivos. Procesar el resultado una sola vez por ronda.
- Guardar récords separados por dificultad y por modo de guía. En el resumen, incluir promedio de coincidencia sobre todas las rondas y aciertos de diez, para que el jugador pueda medir cuánto mejora aunque todavía esté fallando.

### Revisar intento

Desde el resultado, abrir dos vistas sincronizadas con la misma cámara. Una reproduce el intento real. La otra muestra una corrección calculada desde el tick que seleccione el jugador, partiendo de la misma orientación, velocidad angular, configuración y tiempo restante. Ambas vistas muestran la posición del stick, los botones de roll y el error en grados. Incluir pausa, navegación por la línea de tiempo, avance por tick y velocidad reducida. Al cambiar el tick de partida, recalcular la corrección.

Adaptar el patrón de Netick a un registro local acotado a la ronda. Guardar por tick la orientación del jugador y del fantasma, la posición del fantasma, la velocidad angular del jugador, las entradas físicas y los controles efectivos. Asociar la semilla, el perfil del mando y la versión del simulador al registro. Reproducir el intento a partir de estados guardados e interpolar solo la presentación. Generar la rama sugerida con el núcleo de simulación y medir ambas poses en el mismo instante de contacto. Mostrar el error alcanzado incluso cuando el tiempo restante solo permita corregir parte del giro.

## 3. Configuración del mando

| Ajuste | Comportamiento |
|---|---|
| Aerial Sensitivity | Campo numérico y control deslizante, con 1.00 como valor inicial. Aumenta la respuesta del stick hasta saturación. |
| Controller Deadzone | Valor inicial 0.05. Aplicar umbral al centro y reescalar el rango activo. Documentar la forma de deadzone del simulador y calibrarla contra el juego. |
| Invert Pitch | Invierte el eje vertical del stick. |
| Pitch y Yaw | Seleccionar stick y ejes. Mostrar lectura y entrada efectiva en una vista de diagnóstico. |
| Air Roll Left / Right | Acciones independientes, asignables a botón o gatillo detectado. Mantener pitch y yaw disponibles durante estas acciones. Permitir entrada proporcional si se activa el modo analógico del gatillo. |
| Air Roll | Modificador asignable que redirige el eje horizontal de yaw a roll. Mantiene pitch. |
| Velocidad del fantasma | Ajuste de tiempo de llegada por dificultad y valor personalizable en práctica. |
| Restablecer | Recupera el perfil inicial y permite rehacer la asignación. |

Detectar mandos con Gamepad API. Para capturar una asignación, esperar estado neutro, escuchar el primer botón nuevo o el cruce de umbral de un eje y pedir que se suelte antes de terminar. Cancelar con Escape. Advertir duplicados entre acciones activas a la vez. Si se pulsan ambos directional rolls, restarlos. Con directional roll activo, dar prioridad a esa señal de roll y conservar yaw, incluso si se pulsa el modificador genérico. Documentar esta precedencia como decisión inicial del simulador. Dar soporte a teclado con flechas para pitch/yaw y Q/E para roll. Al perder foco, desconectarse el mando o entrar a ajustes, pausar la ronda y vaciar entradas activas. Guardar perfiles versionados en localStorage y proporcionar restablecimiento independiente de estadísticas. Probar al menos un mando Xbox y uno DualSense en escritorio.

## 4. Indicador de joystick y guía de maniobra

Representar el stick con un círculo, un punto relleno para la entrada efectiva del jugador y un aro con flecha para la entrada recomendada. Mostrar debajo el botón **Air Roll Left**, **Air Roll Right**, **Air Roll** o **Suelta el roll**, según corresponda. Cuando el stick deba ir al centro, señalarlo explícitamente. Mostrar las etiquetas del mando conectado o los nombres de acciones cuando el navegador no identifique el modelo. Mantener siempre la referencia en coordenadas del mando, con arriba del HUD igual a empujar físicamente hacia arriba tras considerar Invert Pitch.

| Modo de guía | Qué muestra |
|---|---|
| Aprender | Stick recomendado, botón, fase de corrección y demo disponible. |
| Ayuda breve | La indicación aparece al solicitarla o después de un tiempo configurable sin reducir el error. |
| Evaluación | Fantasma, reloj y stick real. El resultado ofrece revisar la maniobra después del intento. |

### Cálculo de la recomendación

1. Leer pose, velocidad angular, configuración y tiempo disponible. Calcular el error local con qError = inversa(qJugador) × qObjetivo. Elegir el signo equivalente de qError que represente el arco corto. Las orientaciones cercanas a 180° pueden admitir correcciones equivalentes. Usar continuidad con la señal anterior para desempatar.
2. Simular acciones posibles usando la misma función de integración que controla el carro del jugador. Para la primera implementación, probar stick al centro y ocho direcciones con magnitudes 0.5 y 1.0, combinadas con roll neutro, Left, Right y modificador genérico si las acciones están asignadas. Generar comandos en el espacio físico del mando y pasarlos por sensibilidad, zona muerta e inversión.
3. Usar un horizonte de unos 350–600 ms, con tramos de 100–150 ms y búsqueda por haces de ancho inicial 8. Incluir el tiempo restante en la evaluación y probar candidatos de frenado al aproximarse al objetivo. Ordenar por error final y luego por velocidad angular residual, continuidad de la instrucción y cantidad de cambios de botón. En rondas con reloj, priorizar el error en el instante de contacto.
4. Mostrar solo la primera acción de la mejor secuencia. Recalcular aproximadamente 10 veces por segundo en práctica y cambiar el aviso si hay una mejora significativa o si la acción actual deja de ser útil. Mantener estable la indicación visual durante 120–180 ms como punto de partida, con excepción de correcciones urgentes por tiempo restante.
5. Cuando error y velocidad angular sean suficientemente bajos, pedir que centre el stick y suelte roll. Si el carro cruza la pose con inercia, indicar la corrección de frenado que estime la simulación. Si el tiempo disponible no permite empatar la pose, mostrar la mejor corrección alcanzable. La demo reproduce la secuencia con el mismo simulador y puede recalcularla al avanzar.

**Ejemplo para validar.** Comenzar con el carro inclinado de lado y pedir que apunte a un objetivo que requiere pitch y roll simultáneos. Repetir con el carro invertido y con una versión espejada del ejercicio. Las recomendaciones deben adaptarse al nuevo marco local y a la inversión configurada. Ejecutar automáticamente cada secuencia recomendada sobre el estado original y verificar que reduzca el error final frente a dejar el mando neutro en esos casos.

## 5. Implementación y calibración

Usar Vite, TypeScript, Three.js y UI HTML/CSS. Servir como aplicación estática. Mantener un núcleo determinista independiente del render. Implementar entradas normalizadas, física angular, rondas, cálculo de guía, presentación 3D y ajustes como módulos con responsabilidades claras.

- **Física.** Portar a TypeScript el bloque de vuelo libre de RocketSim. Usar torque en los ejes locales, amortiguamiento por eje y límite sobre la magnitud del vector completo de velocidad angular. El amortiguamiento de pitch y yaw disminuye con la entrada efectiva de su eje. El de roll sigue activo durante el giro. Verificar constantes, escalas, signos y conversión de ejes contra el commit fijado. Integrar a paso fijo de 1/120 s, normalizar el cuaternión, interpolar solo para renderizar y puntuar en el instante de llegada. Usar una sola función para el jugador, la guía y la corrección del replay. Permitir pitch desde el primer tick de cada ronda. Pausar al ocultar la pestaña.
- **Paridad con RocketSim.** Generar resultados de referencia desde el simulador C++ fijado. Comparar orientación y velocidad angular por tick en pulsos positivos y negativos de cada eje, giros sostenidos, entradas simultáneas con roll, saturación y liberación. Documentar tolerancias y diferencias. Verificar por separado sensibilidad, zona muerta, inversión y gatillos en Rocket League, ya que el bloque de física recibe controles procesados.
- **Diagnóstico.** Registrar por muestra el tiempo, stick crudo, stick efectivo, acciones de roll, velocidad angular, orientación y error. Permitir exportar una sesión de calibración en JSON.
- **Calibración.** Repetir entradas sostenidas y pulsos en cada eje y combinaciones en Rocket League y en el trainer, con el mismo mando y ajustes. Comparar tiempo hasta 90°/180°, comportamiento al soltar y efecto de diagonales y gatillos. Ajustar primero aceleración, límite y amortiguamiento. Luego verificar sensibilidad y deadzone. Registrar metodología, configuración y margen observado. Describir la respuesta como aproximada mientras falte evidencia de equivalencia.
- **Rendimiento.** Medir la guía separadamente de la escena. Empezar con presupuesto de 3 ms por cálculo en el equipo de prueba y moverla a un worker si interfiere con la fluidez. Mantener 60 FPS como objetivo en escritorio. Soportar modo de movimiento reducido con fantasma estático y reloj visible.
- **Interfaz.** Priorizar escena, cuenta regresiva, joystick y resultado. Asegurar contraste, señales de techo/nariz distinguibles sin color, configuración navegable por teclado y etiquetas de acciones visibles. Probar Chrome y Safari en macOS y Chrome en Windows.

## 6. Orden de implementación y criterios de entrega

| Hito | Entrega | Verificación |
|---|---|---|
| 1. Simulación | Carro de prueba, cámara y entradas | Los ejes giran en el sentido esperado desde cuatro orientaciones iniciales. Roll direccional se combina con ambos ejes del stick. |
| 2. Rondas | Fantasma fijo y entrante, contacto, repetición, resultados | Fixtures con 0°, 90° y 180° dan el resultado esperado. q y −q puntúan igual. La misma repetición da el mismo resultado a 30, 60 y 120 FPS. |
| 3. Guía | Stick real y sugerido, botones, frenado, demo | Casos de un eje, diagonales, inversión y orientaciones espejadas reducen error al seguir instrucciones. La guía corrige cuando el usuario toma otra dirección. |
| 4. Revisión de intentos | Reproducción por tick y corrección lado a lado | Las dos vistas parten de la misma pose y velocidad angular. Pausar, buscar y avanzar un tick recupera el estado correcto. El resultado grabado coincide con la puntuación del intento. |
| 5. Modelos y perfil | Dos GLB originales, selector, mapeo persistente | Cambiar de carro conserva mandos y puntuación de la misma repetición. Funciona remapeo y reconexión de mando. El fantasma se lee al solaparse. |
| 6. Calibración y entrega | App estática y documentación para desarrollo | Ejecutar desde carga hasta resultado tras diez rondas. Verificar las tres velocidades, acierto justo en el umbral, fallo justo por debajo, resultado aplicado una sola vez, bonus de racha y récord tras recargar. Probar cada acción de pausa, incluido el cambio de carro durante una ronda y el reinicio con score en cero. Probar pérdida de foco, mando desconectado, objetivos manuales y pantalla pequeña. Entregar repo, instrucciones de ejecución y build, inventario de assets, perfiles y reporte de calibración. |

Los criterios prioritarios son que la pose objetivo sea legible, el jugador pueda usar sus asignaciones habituales y la guía indique **qué dirección mover el stick y qué botón operar desde la pose actual**, con resultados que se puedan repetir y comprobar.
