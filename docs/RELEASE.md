# Amphiber: Echo del Abismo — Guía de publicación / Release guide

## Builds

| Objetivo | Comando | Resultado |
|---|---|---|
| Web (PWA, offline) | `npm run build:web` | `dist/` |
| itch.io HTML5 | `npm run build:itch` | `release/amphiber-itch-html5.zip` (index.html en la raíz) |
| Android (sync) | `npm run build:android` | `android/` actualizado con la web |
| APK de prueba | `npm run android:apk` | `android/app/build/outputs/apk/debug/app-debug.apk` |
| AAB de release | `npm run android:aab` | `android/app/build/outputs/bundle/release/app-release.aab` |

Requisitos locales para Android: Node ≥ 24 (Capacitor CLI 9), JDK 21 y Android SDK (Android Studio).
CI: `.github/workflows/build.yml` ejecuta tests, genera el ZIP de itch, el APK debug y el AAB release
y los sube como *artifacts* de cada ejecución.

El build de itch/web **no incluye ningún SDK de Google ni de Capacitor** (eliminado en compilación por
`__AMPHIBER_PLATFORM__`), no hace peticiones externas y funciona dentro de un iframe.

## Lo que depende de las cuentas del desarrollador

Estas tareas no pueden completarse desde el repositorio:

1. **Firma**: crear la keystore de subida
   `keytool -genkeypair -v -keystore amphiber-upload.jks -alias amphiber -keyalg RSA -keysize 2048 -validity 10000`
   - Local: copiar `android/keystore.properties.example` a `android/keystore.properties` (ignorado por git).
   - CI: secretos `AMPHIBER_KEYSTORE_BASE64` (`base64 -w0 amphiber-upload.jks`), `AMPHIBER_KEYSTORE_PASSWORD`,
     `AMPHIBER_KEY_ALIAS`, `AMPHIBER_KEY_PASSWORD`. Sin ellos el AAB sale sin firmar.
   - Activar *Play App Signing* en Play Console.
2. **AdMob**: crear la app y una unidad *Rewarded*, y sustituir los IDs de prueba de Google:
   - `android/app/src/main/AndroidManifest.xml` → `com.google.android.gms.ads.APPLICATION_ID`
   - `.env.android` → `VITE_ADMOB_REWARDED_ID=ca-app-pub-XXXX/YYYY` (con un ID real el modo de prueba se desactiva solo)
   - Configurar el mensaje de consentimiento (UMP / GDPR) en AdMob → Privacidad y mensajes.
3. **Play Console → Productos integrados** (IDs exactos):
   - `pass_premium_s1`: no consumible, pase premium (solo cosméticos y perlas).
   - `pack_abyssal_style`: no consumible, pack cosmético.
   - `supporter_tip`: consumible, propina sin contenido.
4. **Ficha de Play**: textos en `docs/store/listing-es.md` y `listing-en.md`, icono `store/icon-play-512.png`,
   gráfico destacado `store/feature-graphic.png`, capturas `store/screenshots/` (1080×1920).
   Cuestionario de clasificación (sin violencia realista, compras y anuncios opcionales) y formulario de
   *Seguridad de los datos* (ver abajo).
5. **Política de privacidad**: publicar `public/privacy.html` en una URL pública (por ejemplo, la página de
   itch.io o GitHub Pages) y sustituir `[CORREO DE CONTACTO DEL DESARROLLADOR]`.
6. **itch.io**: crear el proyecto como *HTML*, subir el ZIP y marcar «This file will be played in the
   browser». Tamaño recomendado del iframe: 480×800, con «Fullscreen button» y «Mobile friendly».
   Activar contribuciones voluntarias («No payments» → «Donate»). Texto en `docs/store/itch.md`; portada `store/cover.png` (630×500).

## Seguridad de los datos (Play Console)

- El juego no recopila datos propios; el progreso es local.
- AdMob (solo Android) recopila: ID de publicidad, diagnósticos e interacción con anuncios, con fines de
  publicidad y analítica; cifrado en tránsito.
- Play Billing gestiona el historial de compras.

## Lista de comprobación de release

- [ ] `npm run check` (tsc + tests) en verde
- [ ] Probar el APK debug en un dispositivo de gama baja (≥ 30 FPS estables; calidad adaptativa activa)
- [ ] Botón atrás de Android: pausa en partida, minimiza en menús
- [ ] Anuncio recompensado de prueba y consentimiento UMP en un dispositivo de la UE
- [ ] Compra de prueba con *license testers* y «Restaurar compras»
- [ ] Modo avión: el juego arranca y guarda
- [ ] Subir `versionCode` (`AMPHIBER_VERSION_CODE`, en CI = número de ejecución)
- [ ] ZIP de itch probado en el iframe de itch (borrador privado)

## Música

Toda la música es generativa y original (`src/audio/musicEngine.ts`), sintetizada en tiempo real con
Web Audio: no hay samples ni pistas de terceros.

## Monetización justa

Las compras y anuncios solo dan cosméticos, perlas cosméticas o comodidad (doble de perlas tras una partida,
siempre voluntario). Nunca vidas, mejoras de partida ni ventajas de puntuación.

## APK de prueba y actualizaciones

- Los APK de prueba (`apk-prueba`) se firman con una clave **de depuración fija** incluida en el repositorio (`android/app/amphiber-debug.keystore`, contraseña pública `android`). Así cada APK nuevo se instala **encima** del anterior y conserva el progreso guardado. Esa clave es pública y solo sirve para pruebas: nunca se usa para Google Play.
- El `versionCode` sube solo en cada compilación de CI (`github.run_number`), requisito de Android para actualizar.
- La versión de Play (`com.amphiber.echo`) y la de prueba (`com.amphiber.echo.debug`) son apps distintas: pueden convivir en el mismo teléfono y no comparten partidas guardadas.
- Para publicar en Play se usa siempre la clave de release privada (Play App Signing). Debe guardarse con copia de seguridad: si se pierde, no se pueden publicar actualizaciones de la app.

## Pendiente: sincronización con Google Play Juegos (logros y progreso)

Anotado para una fase posterior. Requiere la cuenta del desarrollador en Play Console.

1. **Play Games Services v2:** crear el proyecto de juego en Play Console, vincularlo con la app y obtener el `APP_ID`. Añadir el plugin nativo (p. ej. un plugin de Capacitor para Play Games o un puente propio en `MainActivity`). El inicio de sesión es automático en v2.
2. **Logros:** dar de alta en Play Console los logros de `src/game/content/achievements` (mismo id → id de Play). Al desbloquear uno en `progression.ts`, llamar también a `unlockAchievement`. Los incrementales (p. ej. "usa el sonar 1000 veces") usan `incrementAchievement`.
3. **Tablas de clasificación (opcional):** profundidad máxima, desafío diario y contrarreloj.
4. **Progreso en la nube (Saved Games / Snapshots):** guardar el perfil de `metaStore` (JSON ya versionado y validado por `normalizeMetaProfile`) en un snapshot. Al iniciar, si hay snapshot remoto, fusionar con el local tomando el máximo de cada progreso: XP, perlas, desbloqueos (unión), récords y logros. El campo `updatedAt` decide en caso de conflicto.
5. **Privacidad:** actualizar `public/privacy.html` y la sección "Seguridad de los datos" de Play Console (ID de jugador de Play Games y datos de partida guardados en la nube).
6. **itch.io / web:** no usan Google. Opcional: exportar o importar el progreso como archivo desde Ajustes.
