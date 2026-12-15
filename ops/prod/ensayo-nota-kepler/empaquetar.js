#!/usr/bin/env node
/**
 * `[ECA.11]` R0 — Empaqueta `ensayo.ts` —con el escritor REAL de la nota, su revisión, `pg` y nada más— en UN archivo
 * `.cjs` que corre con `node` pelón dentro de un contenedor en `md`. Ver `README.md`.
 *
 *   node ops/prod/ensayo-nota-kepler/empaquetar.js <salida.cjs>
 *
 * Mismo modelo que `../ensayo-comprobacion-gasto/empaquetar.js`: `@nestjs/common` se cambia por un sustituto de diez
 * líneas y los alias apuntan a ARCHIVOS, no a barriles (el de platform-core trae media API; el de contracts, cientos
 * de contratos). La nota toma el acreedor y las constantes del armador del pago, que importa `clabe`.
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
    '@megadulces/platform-core': path.join(__dirname, 'platform-core-minimo.ts'),
    '@megadulces/contracts/finance/clabe': path.join(RAIZ, 'libs/contracts/src/finance/clabe.contract.ts'),
    // El nombre de cada servidor, que `kepler-servidor` usa en sus mensajes.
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
