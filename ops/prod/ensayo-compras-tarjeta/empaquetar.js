#!/usr/bin/env node
/**
 * `[CB.112]` Empaqueta `ensayo.ts` —con los escritores REALES de la solicitud y del pago, sus revisiones, `pg` y nada
 * más— en UN archivo `.cjs` que corre con `node` pelón dentro de un contenedor en `md`. Ver `README.md`.
 *
 *   node ops/prod/ensayo-compras-tarjeta/empaquetar.js <salida.cjs>
 *
 * Mismo modelo que `../ensayo-solicitud-gasto/empaquetar.js`: `@nestjs/common` se cambia por un sustituto de diez líneas
 * y los alias apuntan a ARCHIVOS, no a barriles.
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
    '@megadulces/contracts/http/warehouse-order': path.join(RAIZ, 'libs/contracts/src/http/warehouse-order.contract.ts'),
    // El armador de la solicitud sólo usa la forma de pago y el comprobante (los mismos que el ensayo de PGP.122).
    '@megadulces/contracts': path.join(RAIZ, 'ops/prod/ensayo-solicitud-gasto/contracts-minimo.ts'),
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
