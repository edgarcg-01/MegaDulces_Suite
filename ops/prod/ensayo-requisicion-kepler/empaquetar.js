#!/usr/bin/env node
/**
 * `[PGP.122.4]` Empaqueta `ensayo.ts` —con el adaptador REAL de requisición, `pg` y nada más— en UN
 * archivo `.cjs` que corre con `node` pelón dentro de un contenedor en `md`. Espejo del de
 * `ensayo-pago-kepler`. Ver `README.md`.
 *
 *   node ops/prod/ensayo-requisicion-kepler/empaquetar.js <salida.cjs>
 *
 * `@nestjs/common` se cambia por un sustituto de diez líneas (`Injectable` y `Logger` son lo único
 * que el adaptador usa). El alias de `@megadulces/platform-core` apunta al ARCHIVO del servidor de
 * folios (`kepler-servidor.ts`), no al barril. `@megadulces/contracts` es `import type`: se borra.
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
    '@megadulces/platform-core': path.join(RAIZ, 'libs/platform-core/src/lib/kepler/kepler-servidor.ts'),
    // ⛔ 2026-12-02: `kepler-servidor.ts` importa esto desde el 7a9b2acf3 (ALC, 2026-12-01), y sin el
    // alias esbuild no lo resuelve: el empaquetado falla y CON EL EL ENSAYO CONTRA KEPLER VIVO, que es
    // la unica forma de probar una escritura. Un cambio ajeno dejo ciega la compuerta sin que nadie
    // lo notara, porque el ensayo solo se corre a mano.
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
