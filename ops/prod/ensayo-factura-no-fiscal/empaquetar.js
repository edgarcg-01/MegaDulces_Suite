#!/usr/bin/env node
/**
 * `[CSU.40]` Empaqueta `ensayo.ts` de la factura no fiscal —con el adaptador REAL, `pg` y nada más— en UN archivo
 * `.cjs` que corre con `node` pelón en `md`. Ver `README.md`. Mismo molde que `ensayo-traspaso-kepler/empaquetar.js`.
 *
 *   node ops/prod/ensayo-factura-no-fiscal/empaquetar.js <salida.cjs>
 *
 * Desde una copia limpia de `origin/main` (sin `node_modules`), con `NODE_PATH=<repo>/node_modules`.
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
  nodePaths: (process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean),
  alias: {
    // Un mínimo propio: conexión por servidor, contabilidad de Kepler y el plan de la factura. No el barril.
    '@megadulces/platform-core': path.join(__dirname, 'platform-core-minimo.ts'),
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
}).then(() => {
  // esbuild no avisa cuando un re-export de TS se queda sin definición: el paquete arma y truena a media corrida.
  const js = require('node:fs').readFileSync(salida, 'utf8');
  const faltan = ['planFacturaNoFiscal', 'reservarFolioKepler', 'urlDeServidor', 'tablaPolizaDelMes', 'columnasKdc126', 'clonarFila', 'corteComprobado', 'revisarEscrituraFacturaNoFiscal', 'prepararFacturaNoFiscal', 'escribirFacturaNoFiscal']
    .filter((n) => !js.includes('function ' + n + '('));
  if (faltan.length) { console.error('⛔ el paquete salió SIN: ' + faltan.join(', ') + ' — falta un alias o un export en platform-core-minimo.ts'); process.exit(1); }
  console.log(`ok → ${salida}`);
}).catch(() => process.exit(1));
