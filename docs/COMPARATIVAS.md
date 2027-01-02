# Imágenes comparativas (antes y después)

Nota para quien trabaje en este repositorio, persona o agente. Cuando el propietario pida **ver un cambio visual** («enséñame cómo queda», «capturas», «antes y después», «una galería»), se hace así. El resultado es una página con una barra que se arrastra sobre cada imagen: a la izquierda lo de hoy, a la derecha lo nuevo.

## La regla

En cada par solo cambia lo que se compara. Las dos imágenes salen del mismo mapa y nivel, con la misma cámara, el mismo tamaño, la misma luz y en el mismo momento. Si algo más cambia entre un lado y otro (otra resolución, otro punto del vuelo, los efectos en un lado sí y en otro no), el par no sirve.

Y se enseña **antes de fusionar**: el propietario aprueba mirando las imágenes, no la descripción.

## 1. Tener los dos lados servidos

Siempre sobre una compilación servida con `vite preview`, en una copia de trabajo propia (`git worktree`). Nunca sobre el servidor de desarrollo con el que juega el propietario ni en su carpeta.

**Un interruptor, una sola compilación.** Es lo más fiable, porque todo lo demás es idéntico. Si el cambio se puede encender y apagar, se sirve una vez y se abre de dos maneras:

- por la dirección: por ejemplo `?kit=old` dibuja los primeros modelos de los seis mapas;
- por un ajuste guardado: por ejemplo `{"realistic":true}` enciende «Imagen realista en Rings», `{"effects":false}` apaga «Efectos gráficos».

Mientras un cambio se está decidiendo conviene dejarle un interruptor así. Sirve para esto y para medir.

```bash
# la build de medición lleva los contadores que usa look.ts; `dist-perf` ya está fuera de git
VITE_PERF=1 npx vite build --mode production --outDir dist-perf
npx vite preview --outDir dist-perf --host 127.0.0.1 --port 4331 --strictPort --bypass-lock
```

**Dos compilaciones.** Si no hay interruptor, la referencia se saca con `git archive` a una carpeta aparte (está explicado en [PERFORMANCE.md](PERFORMANCE.md), «Cómo repetir las mediciones»), y cada una se sirve en su puerto.

## 2. Sacar las imágenes

`scripts/compare/shoot.ts` abre cada mapa de Rings en cada lado, esconde el HUD y guarda una imagen con el coche en su plataforma (`rest`) y, con `fly=1`, otra en vuelo (`fly`):

```bash
# un interruptor: la misma dirección, abierta de dos maneras
node scripts/compare/shoot.ts before=http://127.0.0.1:4331 after=http://127.0.0.1:4331 \
  query=before:kit=old out=/tmp/comparativa maps=beach,forest fly=1

# un ajuste en uno de los lados
node scripts/compare/shoot.ts before=http://127.0.0.1:4331 after=http://127.0.0.1:4331 \
  'prefs=after:{"realistic":true}' out=/tmp/comparativa fly=1

# dos compilaciones
node scripts/compare/shoot.ts before=http://127.0.0.1:4331 after=http://127.0.0.1:4332 out=/tmp/comparativa fly=1
```

Los archivos se llaman `<mapa>-<momento>-<lado>.jpg`, por ejemplo `beach-fly-before.jpg`. El nombre de cada lado es libre (`before`, `after`, `lights`…) y puede haber más de dos. Las demás opciones (`maps=forest@5` para empezar en un nivel, `size`, `format=png`, `gl=swiftshader`) están en la cabecera del script.

La carpeta de salida va fuera del repositorio. Las imágenes no se guardan en git.

Qué imágenes convencen:

- **En vuelo** es la que más dice: es lo que se ve al jugar. La de la salida sola no enseña lo que queda lejos.
- **De cerca**, cuando lo que cambia son piezas (un árbol, una roca): una página suelta que coloca las piezas sobre el suelo con la luz del mapa, servida con `npm run dev` desde una carpeta sin seguimiento, y una captura de cada lado con la misma cámara. No hay herramienta para esto en el repositorio porque depende de qué pieza se mire.
- **Una vista por cada cosa que se afirma.** Si el texto dice «el pino ya tiene hojas hasta el suelo», hay un par donde se ve ese pino.

## 3. Mirarlas antes de enseñarlas

Abrir cada imagen y comprobar que:

- el par está alineado (mismo encuadre; en vuelo puede variar un poco, y si varía mucho se repite);
- se ve lo que el texto va a decir, y no otra cosa rota que no se había notado;
- el script terminó con `no page errors`.

## 4. Montar la galería

1. Copiar `scripts/compare/gallery.html` como `index.html` en la carpeta de las imágenes.
2. Cambiar solo el bloque «LO QUE SE EDITA»: título, introducción, cómo se llama cada lado, las secciones con sus pares y, si las hay, las cifras y lo pendiente.
3. Abrirla y arrastrar una barra para ver que carga todo.
4. Entregarla como una página privada que el propietario pueda abrir desde cualquier dispositivo (por ejemplo un artifact, con todas las imágenes al lado del `index.html`). Si ya existe una galería del mismo trabajo, **se actualiza esa**, no se crea otra. Al avisar se dice «creé» o «actualicé» la galería; «publiqué» se entiende como compartida con otros.

La plantilla no carga nada de fuera y escribe los textos sin interpretar HTML, así que en los textos no van etiquetas.

## 5. Qué acompaña a las imágenes

- **Qué cambió** en cada sección, en una o dos frases, con palabras de jugador.
- **Lo que cuesta**, medido y no estimado: `scripts/perf/look.ts` con los mismos dos lados da llamadas de dibujo, triángulos, shaders y tiempo por frame ([PERFORMANCE.md](PERFORMANCE.md), «Comparar dos versiones»). En cada celda, primero hoy y después lo nuevo.
- **Lo que no se comprobó**, dicho tal cual: casi siempre, que no se probó en un teléfono.
- **La decisión que se le pide**, una sola y clara.

## Lo que el propietario ya dejó dicho

- La luz de cada mapa se deja como es. Forest y Jungle son un poco oscuros a propósito: no se hace una versión «de día» para que las piezas se vean mejor.
- El cuarto del simulador (suelo de color liso con su rejilla, cielo) no se cambia para la foto.
- Siempre pensando en el móvil: una mejora visual se enseña con su coste al lado.
- Izquierda, lo de hoy; derecha, lo nuevo.

## Tropiezos conocidos

- Vite deja un solo `preview` por proyecto: los demás necesitan `--bypass-lock`. Y `npm run test:e2e` no arranca mientras haya uno vivo en la misma copia.
- Un mando real conectado llega también al navegador sin cabeza. El script lo anula; en comprobaciones a mano, desconectarlo.
- Con WebGL por software el juego dibuja en bajo detalle: para enseñar cómo se ve, siempre con tarjeta gráfica (`gl=gpu`, el valor por defecto).
- Al terminar, apagar los servidores que uno mismo arrancó. Ningún otro.
