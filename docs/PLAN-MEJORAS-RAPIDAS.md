# Plan de mejoras rápidas — Amphiber: Echo del Abismo

Basado en las pruebas del APK (`apk-prueba`) y las 4 capturas enviadas.
Estado: **implementado**. Por decisión del desarrollador, los botones de habilidad y sonar se mantienen en su posición actual (punto 5): se implementó el eco cargado con enganche y se eliminaron los solapamientos sin moverlos.

Orden de ejecución propuesto (de mayor a menor impacto en la jugabilidad):
7 → 3 → 4 → 5 → 1 → 2 → 6. Al final se regenera el APK de prueba.

---

## 1. Pantalla completa

**Problema:** se ven la barra de estado (hora, batería) y la barra de navegación de Android, y la interfaz queda debajo de ellas (capturas 1 y 2).

**Cambios**
- **Android (APK/AAB):** modo inmersivo en `MainActivity.java`.
  - Se ocultan las barras de estado y de navegación (`WindowInsetsControllerCompat.hide(systemBars())`).
  - Si deslizas desde el borde, las barras aparecen un momento y se vuelven a ocultar solas (`BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE`).
  - Se reaplica al volver a la app (`onWindowFocusChanged` / `onResume`).
  - El juego usa también la zona de la cámara (`layoutInDisplayCutoutMode = shortEdges`).
  - El tema de la app pasa a ser de pantalla completa, sin franja negra al arrancar.
- **Web / itch.io:**
  - Al pulsar "Jugar" se pide la pantalla completa del navegador (Fullscreen API) si el navegador la soporta.
  - Nuevo interruptor "Pantalla completa" en Ajustes.
  - En `docs/store/itch.md` se indica que hay que activar el botón de pantalla completa de itch.
- **Márgenes seguros:** todos los elementos fijos (HUD, botones, hojas) siguen respetando `env(safe-area-inset-*)`. Así el notch o la cámara no tapan texto aunque las barras estén ocultas.

**Criterio de aceptación:** en el móvil no se ven ni la hora ni los botones de navegación durante el menú y la partida. Ningún texto queda bajo el notch.

---

## 2. Scroll: la interfaz principal no debe moverse

**Problema:** en el menú principal se desplaza toda la pantalla, incluida la barra superior (nivel, perlas, récord), en lugar de solo los submenús. En la captura 2 la barra superior queda montada sobre el logo.

**Cambios**
- `html` y `body`: `overflow: hidden` y `overscroll-behavior: none`. Así no hay rebote, ni "tirar para recargar", ni desplazamiento global.
- **Menú principal** (`#screen-title`, `TitleScreen.tsx`):
  - Pasa a un diseño de 3 franjas fijas a `100dvh`: barra superior fija, contenido central y barra inferior fija (Misiones, Colección, Pase, Perfil, Ajustes).
  - Solo el bloque central puede desplazarse, y únicamente si no cabe.
  - Para que normalmente no haga falta desplazar en pantallas bajas:
    - Los modos de juego pasan a una fila deslizable horizontal.
    - Las evoluciones pasan a un carrusel horizontal compacto.
    - El logo se reduce.
- **Hojas** (Colección, Misiones, Pase, Perfil, Ajustes, Laboratorio):
  - Cabecera y pestañas fijas (`position: sticky`).
  - Solo se desplaza la lista.
  - En la captura 3 las pestañas de Colección se han desplazado fuera de la vista y apenas se ve su borde: eso se corrige aquí.
- **Resultados (Game Over):**
  - La tarjeta tiene su propio scroll interno.
  - Los botones "Bucear de nuevo / Laboratorio / Menú" quedan siempre visibles abajo.

**Criterio de aceptación:**
- A 360×640, 360×800 y 412×915, deslizar en el menú no mueve la barra superior ni la inferior.
- En las hojas solo se mueve la lista.

---

## 3. Corrientes laterales: Amphi en el lado contrario a los obstáculos

**Problema:** cuando la corriente gira a izquierda o derecha, Amphi se queda en el centro de la pantalla. En vertical, la pantalla es estrecha (≈360 px), así que solo se ven unos 180 px de camino por delante.

**Causa técnica:** al girar, `swapFlowFrame()` conserva la posición de Amphi en pantalla. Durante el giro el límite vertical lógico sigue siendo 14 %–80 % del ancho.

**Cambios** (`gameEngine.ts`, `core/flow.ts`)
- Nuevo "ancla de visión": en corrientes laterales y diagonales, Amphi se desliza suavemente hacia el lado contrario al de llegada de los obstáculos.
  - Queda a ≈18 % del ancho, a unos 2/3 de segundo de recorrido (amortiguado, sin teletransporte).
  - Empieza durante la fase de aviso, antes de que llegue el primer obstáculo.
- **Límite de seguridad:** en esas corrientes Amphi no puede avanzar más allá del 50 % hacia el lado de llegada. Puede esquivar arriba y abajo con total libertad.
- Al volver a la corriente descendente se restaura el comportamiento actual.
- **Tests nuevos:** tras un giro a izquierda o derecha, la distancia visible por delante de Amphi es ≥ 70 % del ancho de pantalla (hoy ≈ 50 %).

**Criterio de aceptación:** en un giro a la derecha Amphi termina pegado al lado izquierdo y ve venir todo el camino, y viceversa.

---

## 4. Enemigos menos visibles a lo lejos + 20 % más de campo de visión

### 4a. Alejar la cámara un 20 %

- Se añade una escala de cámara `zoom = 0.8`:
  - El mundo lógico pasa a medir pantalla ÷ 0.8 (p. ej. 360×800 → 450×1000).
  - El renderizador dibuja con `ctx.scale(0.8)`.
  - La entrada táctil se convierte con la misma escala, así que el control relativo sigue igual de preciso.
- Las velocidades están en píxeles lógicos, por lo que el tiempo de reacción ante lo que aparece por el borde sube ≈ 25 %.
- Se ajustan los elementos que dependen del tamaño de pantalla: radio de luz alrededor de Amphi, nieve marina, jefes y zona inferior.
- El valor queda en `CONFIG.CAMERA_ZOOM` para poder afinarlo con una sola línea si tras probarlo se ve demasiado pequeño.

### 4b. Oscuridad real: solo el sonar revela

Hoy, aun sin sonar, algunos enemigos se intuyen a distancia por tres motivos:
- Brillo ambiental (2,5–4,5 %).
- Ojos que acechan.
- Visibilidad del 42–60 % cuando preparan un ataque, aunque estén lejos.

**Cambios** (`render/art/hazardArt.ts`, `creatureArt.ts`)
- **Fuera del radio de luz de Amphi:**
  - Brillo ambiental = 0.
  - Ojos invisibles.
  - El aviso de ataque solo se ve dentro del radio de luz o si el sonar ya reveló a la criatura.
- **Excepción:** el señuelo del rape abisal sigue brillando, porque es su trampa de diseño. Se reduce a un punto tenue.
- **Para compensar:** la revelación del sonar dura un poco más (≈ +30 %) y se desvanece de forma gradual, así lo que revelas sigue legible mientras te acercas.
- La franja de contraste extra en la parte superior se limita a criaturas ya reveladas.
- **Test nuevo:** cualquier criatura no revelada fuera del radio de luz tiene visibilidad ≤ 1 %.

**Criterio de aceptación:** sin usar el sonar, los enemigos lejanos no se ven. Tras un eco se ven claramente y siguen visibles el tiempo suficiente para esquivarlos.

---

## 5. Controles inferiores más cómodos + eco cargado sin dejar de moverse

**Problema:**
- Los botones de habilidad y sonar abajo a la izquierda son incómodos.
- El medidor "ECO 68 %" se monta encima del botón de habilidad y del texto "Desliza…" (captura 4).
- Para cargar el eco hay que mantener el dedo quieto, y entonces no se puede nadar.

**Cambios**
- **Eco cargado "con enganche"** (`inputController.ts`, `ControlZone.tsx`):
  - Un toque en el botón de sonar empieza a cargar y ya puedes soltar el dedo.
  - Mientras sigues nadando, el anillo del botón se llena.
  - Un segundo toque lo dispara. Si no tocas, se dispara solo al llegar al 100 %.
  - El eco rápido sigue igual: tocar en cualquier parte de la pantalla.
  - Mantener el botón también sigue funcionando, para quien lo prefiera.
  - Con teclado no cambia nada: mantener Espacio carga.
- **Nueva disposición:**
  - Los dos botones van en columna en el borde derecho, a la altura natural del pulgar (≈ 65–78 % de la pantalla). Son algo más grandes (68 px) y semitransparentes.
  - El medidor de eco pasa a ser el anillo exterior del propio botón de sonar, en vez de un arco suelto.
  - Se mantiene la opción de zurdos en Ajustes, que pone la columna a la izquierda.
- **Menos estorbos:**
  - La pista "Desliza en cualquier lugar para nadar" solo aparece en las primeras partidas y desaparece al primer movimiento.
  - Desaparece la franja inferior reservada, y el campo de juego gana ese espacio.

**Criterio de aceptación:** se puede cargar y lanzar un eco cargado sin dejar de esquivar, y nada se superpone a los botones.

---

## 6. Textos que no se leen

| Dónde | Problema | Corrección |
|---|---|---|
| Resultados (captura 1) | El título "Perdido en las profundidades" queda cortado arriba | Margen seguro superior y tamaño de título adaptable (`clamp()`) |
| Resultados (captura 1) | "Espacio, Enter o toca fuera para volver a bucear" queda bajo la barra de navegación y habla de teclado en el móvil | En táctil: "Toca fuera para volver a bucear", dentro del margen seguro |
| Menú (captura 2) | La barra superior (nivel, perlas, "Mejor 1004 m · 2990 plancton") se monta sobre el estado y el logo | Barra fija con margen seguro (punto 2) y texto en una línea con recorte |
| Menú (captura 2) | La pista "…· P pausa" menciona teclas en el móvil | En táctil se oculta la parte de teclado |
| Colección (captura 3) | Pestañas fuera de la vista; "Revelada 1 veces" | Pestañas fijas (punto 2); plural correcto: "1 vez" / "1 time" |
| Partida (captura 4) | "DESLIZA…" pisa "ECO 68 %" y los botones; contraste bajo | Punto 5 y contraste mínimo 4,5:1 |
| Partida (captura 4) | El cartel "ZONA DE CRIATURAS" y el aviso "Regeneración" tapan el campo y al jefe | Avisos más compactos en una franja superior, con menos opacidad y duración más corta, que nunca se dibujan sobre el centro de juego |

**Verificación:** capturas automáticas de todas las pantallas a 360×640, 360×800 y 412×915 en español e inglés, revisadas una a una.

---

## 7. Anuncio recompensado: bloquear todo mientras carga

**Problema:** al pulsar "Ver anuncio" no hay indicación de carga. El jugador pulsa "Bucear de nuevo" y el anuncio aparece en mitad de la partida.

**Cambios** (`useMonetization.ts`, `GameOverModal.tsx`, `GameHostShell.tsx`, proveedor AdMob)
- **Capa de bloqueo a pantalla completa** con círculo giratorio y texto "Cargando anuncio…". Mientras está visible quedan bloqueados:
  - Todos los botones y el toque fuera.
  - Las teclas Espacio, Enter y Esc.
  - El botón atrás de Android.
  - El inicio de una partida (comprobado también en el motor).
- **Tiempo límite de 10 s:** si el anuncio no carga, se cierra la capa y aparece "Anuncio no disponible, inténtalo más tarde", sin penalización.
- **Protección extra:** si por cualquier motivo ya no estás en la pantalla de resultados cuando el anuncio termina de cargar, el anuncio se descarta y nunca se muestra durante la partida.
- **Precarga:** el anuncio empieza a cargarse en segundo plano al llegar a resultados, así al pulsar el botón suele aparecer al instante.
- Al cerrar el anuncio se vuelve a resultados con las perlas ×2 ya sumadas y el botón marcado como usado.
- **Test nuevo:** con un anuncio en carga, `startRun` / "Bucear de nuevo" no hace nada.

**Criterio de aceptación:** es imposible empezar una partida mientras el anuncio carga, y siempre se ve que está cargando.

---

## Entrega

1. Tests unitarios nuevos y existentes en verde, y `tsc` sin errores.
2. Capturas de verificación de todas las pantallas.
3. Commit y push a `claude/relaxed-fermi-bsjcte`. El CI regenera el APK en el mismo enlace: https://github.com/Milborne/Amphiber-Go/releases/tag/apk-prueba
4. Te envío el APK nuevo y un resumen de cambios.

## Decisiones que puedes cambiar al aprobar

- **Zoom:** 0.8 (20 % más de visión). Se puede ajustar a 0.85 o 0.75.
- **Botones:** columna en el borde derecho, con opción de zurdos. Alternativa: dejarlos abajo pero separados del medidor.
- **Eco cargado:** toque para empezar a cargar y disparo automático al 100 %. Alternativa: que el segundo toque sea obligatorio.
- **Enemigos:** solo se ven con sonar o muy cerca. El señuelo del rape sigue brillando a propósito.
