# Amphiber · Echo del Abismo

Juego de supervivencia submarina para navegador. Con Node 24, ejecuta `npm ci` y `npm run dev`. Para jugar sin servidor, ejecuta `npm run offline` y abre `dist/Amphiber.html`. El progreso se guarda en el navegador. El almacenamiento de archivos locales depende del navegador y de la ruta.

## Controles

Arrastra para nadar o usa WASD y las flechas. Toca para lanzar un eco. Al arrastrar puedes tocar con otro dedo. En escritorio usa Espacio. Mantén el toque sin moverlo o Espacio y suelta al cargar. P pausa, M alterna sonido y R reinicia.

- Resonador mantiene visibles las amenazas y lanza un segundo anillo.
- Caparazón bloquea un impacto por zona y aparta criaturas cercanas.
- Anguilín atrae plancton y cruza peligros con un impulso breve.

## Rutas

En Descenso infinito intenta superar tu récord. En Expedición recorre seis zonas, abre las puertas con un eco y derrota al Leviatán a 3000 m. Esquiva la franja roja, carga el sonar y suéltalo durante la ventana verde. Necesitas tres impactos. Cada zona y cada cinco unidades de plancton recuperan una vida hasta tu límite.

Contrarreloj da 120 segundos para puntuar. La semilla cambia los lunes a las 00 UTC. El desafío diario cambia a medianoche UTC, reduce la recarga a la mitad y da un bono por la primera victoria del día. En Arrecife tranquilo reúne 15 unidades de plancton sin perder vidas.

El pase local gratuito ofrece 30 niveles, puntos para el laboratorio y seis colores. No hay compras reales, anuncios, cuentas ni tabla en línea.

## Verificación

`npm run lint`, `npm test` y `npm run offline`. Las simulaciones de expedición usan el controlador de entrada y leen la geometría del escenario. Verifican que las tres formas pueden terminar la ruta en una vista de 360 × 740. La dificultad para jugadores humanos y el rendimiento en dispositivos físicos requieren pruebas adicionales.
