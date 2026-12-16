#!/usr/bin/env node
/**
 * `[PQ.112.6]` Empaqueta `ensayo.ts` —con `escribirOrdenEntrada` REAL, `pg` y nada más— en UN archivo `.cjs` que corre con
 * `node` pelón. Mismo esquema que `ops/prod/ensayo-traspaso-kepler/empaquetar.js`.
 *
 *   node ops/prod/ensayo-orden-entrada-kepler/empaquetar.js <salida.cjs>
 *
 * `@megadulces/platform-core` apunta al ARCHIVO `kepler-servidor.ts` (re-exporta `reservarFolioKepler` y trae
 * `CAPTURISTA_SUITE`), no al barril, que trae media API. esbuild no lee los `paths` del tsconfig: cada import nuevo del
 * archivo empaquetado se nombra aquí o el ensayo deja de armarse. No lleva credenciales: la URL entra por stdin.
 */
const path = require('node:path');
const esbuild = require('esbuild');

const RAIZ = path.resolve(__dirname, '..', '..', '..');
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
  alias: {
    '@megadulces/platform-core': path.join(RAIZ, 'libs/platform-core/src/lib/kepler/kepler-servidor.ts'),
    '@megadulces/contracts/http/warehouse-order': path.join(RAIZ, 'libs/contracts/src/http/warehouse-order.contract.ts'),
  },
  logLevel: 'warning',
}).then(() => console.log(`ok → ${salida}`)).catch(() => process.exit(1));
