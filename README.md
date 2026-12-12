# Amphiber: Echo del Abismo

Arcade roguelite submarino (TypeScript + React + Canvas 2D). Un ajolote desciende por un océano a oscuras
guiado por su sonar.

## Desarrollo

```bash
npm install
npm run dev        # http://localhost:3000
npm run check      # tsc + tests (node:test)
```

## Builds

- `npm run build:web`: PWA offline en `dist/`
- `npm run build:itch`: `release/amphiber-itch-html5.zip` (sin SDK de Google)
- `npm run offline`: un único `dist-offline/Amphiber.html` que se abre sin servidor
- `npm run android:apk` / `npm run android:aab`: Capacitor Android (Node ≥ 24, JDK 21, Android SDK)

CI (`.github/workflows/build.yml`) genera el ZIP de itch, el APK de prueba y el AAB.
La guía completa de publicación (firma, AdMob, productos de Play, fichas) está en [docs/RELEASE.md](docs/RELEASE.md).

## Estructura

- `src/game/runtime`: motor (`gameEngine.ts`), bucle, contratos de HUD
- `src/game/systems`: flujos, criaturas, extras roguelite/secretos, jefes
- `src/game/content`: biomas, bonificaciones, secretos, cosméticos, logros, misiones, pase, modos
- `src/game/meta`: perfil versionado, progresión, resumen de partida
- `src/audio`: efectos y música generativa original
- `src/render`: renderer Canvas y calidad adaptativa
- `src/ui`: interfaz React (menú, HUD, paneles, i18n es/en)
- `src/platform`: guardado, hápticos, monetización por plataforma, arranque nativo
