#!/usr/bin/env node
/**
 * `[CB.103]` Empaqueta `ensayo.ts` del cobro de terminal —con el adaptador REAL, `pg` y nada más— en UN archivo `.cjs`
 * que corre con `node` pelón dentro de un contenedor en `md`. Ver `README.md`.
 *
 *   node ops/prod/ensayo-cobro-terminal-kepler/empaquetar.js <salida.cjs> [ensayo.ts | ensayo-cancelar.ts | ensayo-reasignar.ts]
 *
 * `[CB.103.5]` El segundo argumento elige el ensayo: `ensayo.ts` (escribir el cobro, por defecto) o `ensayo-cancelar.ts`
 * (cancelar el duplicado de la tienda).
 *
 * `@nestjs/common` se cambia por un sustituto de diez líneas (`Injectable` y `Logger` son lo único
 * que el adaptador usa): empaquetar Nest entero arrastraría `reflect-metadata` y `rxjs` para nada.
 * Los alias apuntan al ARCHIVO, no al barril: el barril de platform-core trae media API.
 */
const path = require('node:path');
const esbuild = require('esbuild');

const RAIZ = path.resolve(__dirname, '..', '..', '..');
const salida = process.argv[2];
if (!salida) { console.error('Uso: node empaquetar.js <salida.cjs> [ensayo.ts | ensayo-cancelar.ts | ensayo-reasignar.ts]'); process.exit(1); }
const entrada = process.argv[3] || 'ensayo.ts';
if (!/^ensayo(-cancelar|-reasignar)?\.ts$/.test(entrada)) { console.error('Entrada desconocida: ' + entrada); process.exit(1); }

const NEST_MINIMO = `
exports.Injectable = () => () => undefined;
class Logger { constructor(n) { this.n = n; }
  log(m) { console.error('[' + this.n + '] ' + m); } warn(m) { console.error('[' + this.n + '] WARN ' + m); } error(m) { console.error('[' + this.n + '] ERROR ' + m); } }
exports.Logger = Logger;`;

esbuild.build({
  entryPoints: [path.join(__dirname, entrada)],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  outfile: salida,
  external: ['pg-native'],
  alias: {
    // [MCP.40.1.2] A un mínimo propio: además de la conexión, la contabilidad que se mudó a platform-core.
    '@megadulces/platform-core': path.join(__dirname, 'platform-core-minimo.ts'),
    '@megadulces/contracts/finance/clabe': path.join(RAIZ, 'libs/contracts/src/finance/clabe.contract.ts'),
    // `[CB.95]` `kepler-servidor.ts` empezo a importar esto en `7a9b2acf3` (alta de clientes) y el
    // empaquetador se quedo sin saber resolverlo: esbuild no lee los `paths` del tsconfig, asi que
    // cada import nuevo del archivo empaquetado hay que nombrarlo aca o el ensayo deja de armarse.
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
