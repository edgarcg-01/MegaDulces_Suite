#!/usr/bin/env node
/**
 * `[PQ.189]` Empaqueta `ensayo.ts` —con `aplicarDescuento` REAL, `pg` y nada más— en UN archivo `.cjs` que corre con
 * `node` pelón dentro de un contenedor en `md`. Mismo esquema que `ops/prod/ensayo-autorizacion-kepler/empaquetar.js`.
 *
 *   node ops/prod/ensayo-descuento-embarque-kepler/empaquetar.js <salida.cjs>
 *
 * `kepler-descuento-embarque.ts` sólo importa TIPOS de `@megadulces/platform-core` y de `receiving-transfer`: esbuild los
 * borra, así que no arrastra Nest ni Knex. No lleva credenciales: la URL entra por stdin al correrlo.
 */
const path = require('node:path');
const esbuild = require('esbuild');

const salida = process.argv[2];
if (!salida) { console.error('Uso: node empaquetar.js <salida.cjs>'); process.exit(1); }

esbuild.build({
  entryPoints: [path.join(__dirname, 'ensayo.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  outfile: salida,
  external: ['pg-native'],
  logLevel: 'warning',
}).then(() => console.log(`ok → ${salida}`)).catch(() => process.exit(1));
