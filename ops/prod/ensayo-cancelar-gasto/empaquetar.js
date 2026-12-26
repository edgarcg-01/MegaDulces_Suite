#!/usr/bin/env node
/**
 * `[PGP.265]` R1 C2 — Empaqueta `ensayo.ts` —con el adaptador REAL que cancela el gasto, su revisión, `pg` y nada más—
 * en UN archivo `.cjs` que corre con `node` pelón dentro de un contenedor en `md`. Ver `README.md`.
 *
 *   node ops/prod/ensayo-cancelar-gasto/empaquetar.js <salida.cjs>
 *
 * Mismo modelo que `../ensayo-comprobacion-gasto/empaquetar.js` (el escritor del gasto), y el mismo sustituto de
 * `@megadulces/platform-core`: `../ensayo-comprobacion-gasto/platform-core-minimo.ts` (un solo lugar dice qué partes de
 * platform-core usan los dos adaptadores del gasto). `@nestjs/common` se cambia por un sustituto de diez líneas.
 */
const path = require('node:path');
const esbuild = require('esbuild');

const RAIZ = path.resolve(__dirname, '..', '..', '..');
const salida = process.argv[2];
if (!salida) { console.error('Uso: node empaquetar.js <salida.cjs>'); process.exit(1); }

const NEST_MINIMO = `
exports.Injectable = () => () => undefined;
class Logger { constructor(n) { this.n = n; }
  log(m) { console.error('[' + this.n + '] ' + m); } warn(m) { console.error('[' + this.n + '] WARN ' + m); } error(m) { console.error('[' + this.n + '] ERROR ' + m); } }
exports.Logger = Logger;`;

esbuild.build({
  entryPoints: [path.join(__dirname, 'ensayo.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  outfile: salida,
  external: ['pg-native'],
  alias: {
    '@megadulces/platform-core': path.join(RAIZ, 'ops/prod/ensayo-comprobacion-gasto/platform-core-minimo.ts'),
    '@megadulces/contracts/http/warehouse-order': path.join(RAIZ, 'libs/contracts/src/http/warehouse-order.contract.ts'),
  },
  plugins: [{
    name: 'nest-minimo',
    setup(b) {
      b.onResolve({ filter: /^@nestjs\/common$/ }, () => ({ path: 'nest-minimo', namespace: 'nest-minimo' }));
      b.onLoad({ filter: /.*/, namespace: 'nest-minimo' }, () => ({ contents: NEST_MINIMO, loader: 'js' }));
    },
  }],
  tsconfigRaw: { compilerOptions: { experimentalDecorators: true } },
  logLevel: 'warning',
}).then(() => console.log(`ok → ${salida}`)).catch(() => process.exit(1));
