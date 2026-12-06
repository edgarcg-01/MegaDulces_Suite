#!/usr/bin/env node
/**
 * `[MCP.40.2.3]` Empaqueta `ensayo.ts` del ticket de la preventa —con el escritor REAL, `pg` y nada más— en UN archivo `.cjs`
 * que corre con `node` pelón dentro de un contenedor en `md`. Ver `README.md`.
 *
 *   node ops/prod/ensayo-ticket-preventa/empaquetar.js <salida.cjs>
 *
 * `@nestjs/common` se cambia por un sustituto de diez líneas (`Injectable` y `Logger` son lo único que el escritor usa). Los
 * alias apuntan a ARCHIVOS, no a barriles: el de platform-core trae media API.
 *
 * ⛔ esbuild toma un REEXPORT de TS que no encuentra (`export { x } from …`) por un tipo: el paquete sale sin esa función y sin
 * una advertencia (así salieron tres ensayos sin la contabilidad al mudarla, `[MCP.40.1.2]`). Por eso, al terminar, se empaqueta también el mínimo
 * de platform-core, se carga, y cada nombre que los archivos del paquete importan de `@megadulces/platform-core` (salvo los
 * `type`) tiene que existir en él. Si falta uno, sale con 1 y lo nombra.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const esbuild = require('esbuild');

const RAIZ = path.resolve(__dirname, '..', '..', '..');
const salida = process.argv[2];
if (!salida) { console.error('Uso: node empaquetar.js <salida.cjs>'); process.exit(1); }
const MINIMO = path.join(__dirname, 'platform-core-minimo.ts');

const NEST_MINIMO = `
exports.Injectable = () => () => undefined;
class Logger { constructor(n) { this.n = n; }
  log(m) { console.error('[' + this.n + '] ' + m); } warn(m) { console.error('[' + this.n + '] WARN ' + m); } error(m) { console.error('[' + this.n + '] ERROR ' + m); } }
exports.Logger = Logger;`;

const comun = {
  absWorkingDir: RAIZ,
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  external: ['pg-native'],
  alias: {
    '@megadulces/platform-core': MINIMO,
    '@megadulces/contracts/http/warehouse-order': path.join(RAIZ, 'libs/contracts/src/http/warehouse-order.contract.ts'),
    // Sólo `redondear2` y `totalesCotizacion` (valores) salen del barril de contratos; su archivo no arrastra nada más.
    '@megadulces/contracts': path.join(RAIZ, 'libs/contracts/src/money/quote-totals.ts'),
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
};

/**
 * Los nombres de VALOR que un archivo importa —o REEXPORTA— de `@megadulces/platform-core` (sin `type`). El reexport es el caso
 * que esbuild deja pasar callado (`export { x } from …` de un nombre que no existe lo toma por un tipo): así se perdieron las
 * funciones contables por los puentes de finanzas. El import directo de un nombre que falta, esbuild sí lo frena.
 */
function valoresDePlatformCore(archivo) {
  const src = fs.readFileSync(archivo, 'utf8');
  const out = [];
  for (const m of src.matchAll(/(?:import|export)\s+(type\s+)?\{([^}]*)\}\s*from\s*'@megadulces\/platform-core'/g)) {
    if (m[1]) continue;
    for (const parte of m[2].split(',')) {
      const p = parte.trim();
      if (!p || p.startsWith('type ')) continue;
      out.push(p.split(/\s+as\s+/)[0].trim());
    }
  }
  return out;
}

async function main() {
  const r = await esbuild.build({ ...comun, entryPoints: [path.join(__dirname, 'ensayo.ts')], outfile: salida, metafile: true });
  const pedidos = new Map();
  for (const entrada of Object.keys(r.metafile.inputs)) {
    if (!/\.ts$/.test(entrada) || entrada.includes('node_modules')) continue;
    const abs = path.resolve(RAIZ, entrada);
    if (!fs.existsSync(abs)) continue;
    for (const n of valoresDePlatformCore(abs)) pedidos.set(n, [...(pedidos.get(n) || []), path.relative(RAIZ, abs)]);
  }
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mcp40-minimo-')), 'minimo.cjs');
  await esbuild.build({ ...comun, entryPoints: [MINIMO], outfile: tmp });
  const minimo = require(tmp);
  const faltan = [...pedidos.keys()].filter((n) => minimo[n] === undefined);
  if (faltan.length) {
    for (const n of faltan) console.error(`✗ falta en platform-core-minimo.ts: ${n} (lo pide ${pedidos.get(n).join(', ')})`);
    process.exit(1);
  }
  console.log(`ok → ${salida} · ${pedidos.size} funciones de platform-core, todas en el paquete: ${[...pedidos.keys()].sort().join(', ')}`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
