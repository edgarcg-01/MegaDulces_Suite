import { defineConfig } from 'vitest/config';
import { aliasDeTsconfig, raizCanonica } from '../../vitest.shared';

export default defineConfig({
  root: raizCanonica(__dirname),
  plugins: [aliasDeTsconfig(__dirname)],
  test: {
    name: 'whatsapp',
    environment: 'node',
    globals: true,
    include: ['src/**/*.spec.ts'],
    passWithNoTests: true,
    // ⛔ El tope por omisión de vitest (10 s) NO alcanza acá, y lo que mata no es una prueba
    // lenta: es el `beforeAll` de tres specs, que importa `whatsapp-ingest.service` y con él el
    // barril de `@megadulces/platform-core` (el import es dinámico a propósito: el barril exige
    // `JWT_SECRET` al cargarse, así que tiene que leerse DESPUÉS de fijarlo). Transpilar ese
    // árbol en frío se pasa de 10 s y vitest corta el hook.
    //
    // Medido el 2026-12-08, misma máquina, mismo comando:
    //   tope 10 s (omisión) → 3 archivos FALLAN y los 19 casos quedan SIN CORRER (saltados)
    //   tope 30 s           → 3 archivos pasan, 18 casos verdes (13.4 s de reloj)
    //
    // ⭐ Por qué importa fuera de esta lib: `whatsapp` entra en el conjunto afectado de casi
    // todo PR, el job `Lint & test` tiene `timeout-minutes: 20`, y estos tres specs colgados se
    // comían el presupuesto antes de que los otros 14 proyectos corrieran. Resultado: la
    // compuerta de pruebas quedaba CANCELADA —no medida— en TODOS los PR abiertos, y el tablero
    // lo mostraba como «falló». Subir el tope no esconde un defecto: las pruebas pasan.
    hookTimeout: 30000,
    coverage: {
      provider: 'v8',
      reportsDirectory: '../../coverage/libs/whatsapp',
    },
  },
});
