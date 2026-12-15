#!/usr/bin/env node
/**
 * `[ECA.11]` R0 — **La entrada del ensayo de `md`** (README, paso 3): una nota real del SAT que Kepler todavía no
 * tiene, sobre facturas abiertas de la sucursal, con su nota plantilla y su concepto. Sólo LEE producción.
 *
 *   node ops/prod/ensayo-nota-kepler/preparar-entrada.js [--sucursal 00] [--uuid <uuid>] [--salida <archivo.json>]
 *   node ops/prod/ensayo-nota-kepler/preparar-entrada.js --lista        (sólo enseña las candidatas; no escribe archivo)
 *
 * De dónde sale cada cosa (ley 9: no hay un segundo motor):
 *  - La nota y sus facturas: el motor de ECA.10 (`NotasSatService.leer`, el mismo de la pestaña). Se toman los grupos
 *    `C1`–`C4` de una sola nota, sin marca viva, en los que Kepler no rebajó nada, con todo lo que falta todavía en
 *    saldo abierto de facturas de UN acreedor de la sucursal: lo que R1 aplicaría.
 *  - El IVA, el IEPS, la moneda, la relación (`TipoRelacion`), si está vigente y el día del timbrado: `fiscal.cfdis`,
 *    el CFDI que bajó la Suite (rol `recibidas`).
 *  - La plantilla: la `X-D-55` viva más reciente de la sucursal capturada por una persona, `c31 = 'Not'`, forma A
 *    (póliza D sin `c23` y con `c9 = 0`) y con `c19` y `c20` vacíos (README, «Cómo se elige la plantilla»).
 *  - El concepto (D1: lo elige la persona que aprueba): el que más usa ese acreedor en sus `X-D-55` de la sucursal; si
 *    no tiene, el de la plantilla. Se dice de dónde salió.
 *  - Antes de escribir el archivo se mira el ODS: el saldo de cada factura alcanza (D6) y ninguna `X-D-55` lleva ya el
 *    UUID. El ensayo lo vuelve a leer en el Kepler vivo.
 *
 * ⚠️ El archivo lleva datos reales (UUID, RFC, importes): va a `/tmp` y se borra en `md` después del ensayo; nunca al
 *    repo. No lleva credenciales. Los importes sólo se imprimen en la consola.
 * Candados: imprime el host (nunca la URL), exige el `system_identifier` de prod y lee en una transacción READ ONLY.
 * Sale con 1 si no hay candidata (o la del `--uuid` no sirve, con el motivo).
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const RAIZ = path.resolve(__dirname, '..', '..', '..');
require(path.join(RAIZ, 'node_modules', 'reflect-metadata'));
require(path.join(RAIZ, 'node_modules', 'dotenv')).config({ path: path.join(RAIZ, '.env'), quiet: true });
const { urlDeProd, PROD_CLUSTER_ID } = require(path.join(RAIZ, 'database', 'scripts', 'lib', 'destino-prod.js'));

const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const SUC = arg('--sucursal', '00');
const UUID = (arg('--uuid', '') || '').trim().toLowerCase();
const SALIDA = arg('--salida', path.join(os.tmpdir(), 'nota-eca11.json'));
const SOLO_LISTA = process.argv.includes('--lista');
if (!/^\d{2}$/.test(SUC)) { console.error('--sucursal son dos dígitos'); process.exit(1); }
const T = '00000000-0000-0000-0000-00000000d01c';

// ── El servicio REAL de ECA.10; de platform-core, doble sólo la infraestructura de Nest (como su prueba de base) ──────
const PC = (r) => path.join(RAIZ, 'libs', 'platform-core', 'src', 'lib', r);
const CONTRATOS = path.join(RAIZ, 'libs', 'contracts', 'src');
const STUB = path.join(os.tmpdir(), `.stub-eca11-entrada-${process.pid}.js`);
fs.writeFileSync(STUB, `'use strict';
module.exports = {
  ...require(${JSON.stringify(PC('date/mx-date.ts'))}),
  Permission: require(${JSON.stringify(path.join(CONTRATOS, 'authz', 'permissions.ts'))}).Permission,
  TenantKnexService: class TenantKnexService {}, TenantContextService: class TenantContextService {}, ScopeService: class ScopeService {},
  TenantCacheService: class TenantCacheService {},
  RolesGuard: class RolesGuard {}, RequirePermissions: () => () => undefined, RequireAnyPermission: () => () => undefined,
};
`);
process.on('exit', () => { try { fs.unlinkSync(STUB); } catch { /* ya no está */ } });
const resolver = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) {
  if (req === '@megadulces/platform-core') return STUB;
  if (req === '@megadulces/contracts') return path.join(CONTRATOS, 'index.ts');
  if (req.startsWith('@megadulces/contracts/')) {
    const sub = path.join(CONTRATOS, req.slice('@megadulces/contracts/'.length));
    for (const f of [`${sub}.ts`, `${sub}.contract.ts`, path.join(sub, 'index.ts')]) if (fs.existsSync(f)) return f;
  }
  return resolver.call(this, req, ...rest);
};
require(path.join(RAIZ, 'node_modules', 'ts-node')).register({
  transpileOnly: true, skipProject: true,
  compilerOptions: {
    module: 'commonjs', target: 'es2020', esModuleInterop: true, moduleResolution: 'node', ignoreDeprecations: '6.0',
    experimentalDecorators: true, emitDecoratorMetadata: true,
  },
});
const { Logger } = require(path.join(RAIZ, 'node_modules', '@nestjs', 'common'));
Logger.overrideLogger(['error']);
const { todayMx } = require(PC('date/mx-date.ts'));
const { NotasSatService } = require(path.join(RAIZ, 'libs', 'finance', 'src', 'lib', 'creditor-statements', 'notas-sat.service.ts'));

const url = urlDeProd() || process.env.DATABASE_URL_NEW;
if (!url) { console.error('No hay URL de producción en el .env (PROD_DB_URL / DATABASE_URL_NEW)'); process.exit(1); }
console.error(`host: ${new URL(url).hostname}`);
const knex = require(path.join(RAIZ, 'node_modules', 'knex'))({ client: 'pg', connection: url, pool: { min: 0, max: 2 } });

/** Todo en UNA transacción de sólo lectura, contra el clúster de prod y con el tenant puesto. */
async function leyendo(fn) {
  return knex.transaction(async (trx) => {
    await trx.raw('SET TRANSACTION READ ONLY');
    const id = (await trx.raw('SELECT system_identifier::text AS s FROM pg_control_system()')).rows[0].s;
    if (id !== PROD_CLUSTER_ID) throw new Error(`el system_identifier ${id} no es el de prod`);
    await trx.raw(`SET LOCAL statement_timeout = '120s'`);
    await trx.raw(`SET LOCAL app.tenant_id = '${T}'`);
    return fn(trx);
  });
}

const cent = (n) => Math.round(Number(n) * 100) / 100;
const pad2 = (s) => String(s ?? '').trim().padStart(2, '0');
const mes = (d) => String(d).slice(0, 7);

async function main() {
  // 1 · El motor de la pestaña (su propia transacción de sólo lectura, como la API).
  const tk = { run: (a, b) => leyendo(typeof a === 'function' ? a : b) };
  const svc = new NotasSatService(tk, { requireTenantId: () => T, getTenantId: () => T },
    { getOrSet: (_k, _t, f) => f(), invalidate: async () => undefined });
  const r = await svc.leer();
  const hoy = todayMx();

  const fuera = {};
  const descarta = (motivo) => { fuera[motivo] = (fuera[motivo] ?? 0) + 1; return false; };
  const grupos = r.grupos.filter((g) => {
    if (!/^C[1-4]$/.test(g.clase)) return false;
    if (!g.facturas_kepler.length || !g.facturas_kepler.every((f) => pad2(f.sucursal) === SUC)) return false;
    if (UUID && !g.notas.some((n) => n.uuid.toLowerCase() === UUID)) return false;
    if (g.notas.length !== 1) return descarta('más de una nota en el grupo');
    if (g.notas[0].revision) return descarta(`marca viva «${g.notas[0].revision.estado}»`);
    if (g.notas_kepler > 0.005) return descarta('Kepler ya rebajó algo (eso es R6.3, no R1)');
    if (new Set(g.facturas_kepler.map((f) => f.acreedor)).size !== 1) return descarta('facturas de más de un acreedor');
    if (Math.abs((g.falta ?? 0) - g.notas_sat) > 0.01) return descarta('lo que falta no es la nota entera (captura de menos)');
    if ((g.en_saldo_abierto ?? 0) + 0.005 < g.notas_sat) return descarta('la nota no cabe en el saldo abierto (D6)');
    return true;
  });
  // Primero las timbradas en el mes en curso (D4 escribe su fecha), luego las más recientes.
  grupos.sort((a, b) => Number(mes(b.notas[0].fecha) === mes(hoy)) - Number(mes(a.notas[0].fecha) === mes(hoy))
    || b.notas[0].fecha.localeCompare(a.notas[0].fecha));

  // 2 · El CFDI, la plantilla, el concepto y el ODS, en una sola lectura.
  const elegida = await leyendo(async (trx) => {
    const q = async (s, p) => (await trx.raw(s, p)).rows;
    const uuids = grupos.slice(0, 40).map((g) => g.notas[0].uuid.toLowerCase());
    const cfdis = new Map((await q(`
      SELECT DISTINCT ON (lower(uuid)) lower(uuid) AS uuid, upper(btrim(emisor_rfc)) AS rfc, btrim(coalesce(serie, '')) AS serie,
             btrim(coalesce(folio, '')) AS folio, upper(btrim(coalesce(moneda, ''))) AS moneda, estatus_sat,
             (fecha_timbrado AT TIME ZONE 'America/Mexico_City')::date::text AS timbrado, total::numeric AS total,
             coalesce((impuestos->>'iva_trasladado')::numeric, 0) AS iva, coalesce((impuestos->>'ieps_trasladado')::numeric, 0) AS ieps,
             impuestos IS NOT NULL AS con_impuestos, substring(xml from 'TipoRelacion="([0-9]{2})"') AS relacion
        FROM fiscal.cfdis
       WHERE lower(uuid) = ANY(string_to_array(?, ',')) AND tipo_comprobante = 'E' AND rol = 'recibidas'
       ORDER BY lower(uuid), updated_at DESC`, [uuids.join(',')])).map((c) => [c.uuid, c]));

    // La plantilla: la X-D-55 de una persona más reciente que es forma A y trae c19/c20 vacíos.
    const xd55 = `m.sucursal = ? AND m.c1 = ? AND m.c2 = 'X' AND m.c3 = 'D' AND m.c4 = 55 AND coalesce(btrim(m.c43), '') <> 'C'`;
    const posibles = await q(`
      SELECT btrim(m.c6) AS folio, m.c5::int AS serie, btrim(coalesce(m.c12, '')) AS concepto, m.c68::date::text AS capturada
        FROM kepler_ods.kdm1 m
       WHERE ${xd55} AND btrim(m.c31) = 'Not' AND upper(btrim(coalesce(m.c67, ''))) <> 'SUITE'
         AND coalesce(btrim(m.c19::text), '') = '' AND coalesce(btrim(m.c20::text), '') = '' AND m.c68 >= current_date - 120
       ORDER BY m.c68 DESC, m.c69 DESC, m.c6 DESC LIMIT 30`, [SUC, SUC]);
    let plantilla = null;
    for (const p of posibles) {
      const tabla = `kdc2${p.capturada.slice(2, 4)}${p.capturada.slice(5, 7)}`;
      if (!/^kdc2\d{4}$/.test(tabla)) continue;
      const pol = await q(`SELECT btrim(coalesce(c23::text, '')) AS c23, c9::numeric AS c9 FROM kepler_ods.${tabla}
                            WHERE sucursal = ? AND c8 = 'D' AND btrim(c15) = 'X' AND btrim(c16) = 'D' AND c17 = 55 AND btrim(c19) = ?`,
      [SUC, p.folio]).catch(() => []);
      if (pol.length && pol.every((x) => x.c23 === '' && Number(x.c9) === 0)) { plantilla = p; break; }
    }
    if (!plantilla) throw new Error(`No hay en la ${SUC} una X-D-55 de una persona, forma A, con c19 y c20 vacíos en los últimos 120 días`);

    for (const g of grupos) {
      const n = g.notas[0];
      const c = cfdis.get(n.uuid.toLowerCase());
      if (!c) { descarta('sin su CFDI recibido en fiscal.cfdis (más allá de las 40 primeras no se buscó)'); continue; }
      if (c.estatus_sat !== 'vigente') { descarta(`estatus en el SAT «${c.estatus_sat}»`); continue; }
      if (c.relacion !== '01') { descarta(`TipoRelacion «${c.relacion ?? '(sin)'}» (sólo 01; 03 es devolución, R5)`); continue; }
      if (c.moneda !== 'MXN') { descarta(`moneda ${c.moneda}`); continue; }
      if (!c.con_impuestos) { descarta('sin impuestos desglosados'); continue; }
      if (Math.abs(Number(c.total) - g.notas_sat) > 0.01) { descarta('el total del CFDI no es el del grupo'); continue; }
      const acreedor = g.facturas_kepler[0].acreedor;
      // El ODS: el saldo de cada factura y que ninguna X-D-55 lleve ya el UUID.
      const [{ ya }] = await q(`SELECT count(*)::int AS ya FROM kepler_ods.kdm1 m WHERE ${xd55} AND upper(m.c24) LIKE '%UUID ' || upper(?) || '%'`,
        [SUC, SUC, n.uuid]);
      if (ya) { descarta('ya hay una X-D-55 con ese UUID'); continue; }
      let resta = cent(g.notas_sat);
      const facturas = [];
      for (const f of g.facturas_kepler) {
        if (resta <= 0) break;
        const filas = await q(`SELECT c20::numeric AS saldo FROM kepler_ods.kdxe WHERE sucursal = ? AND btrim(c2) = ?
                                 AND c3 = 'A' AND c4 = ? AND c5 = ? AND btrim(c6) = ?`, [SUC, acreedor, f.tipo, f.sub, String(f.folio).trim()]);
        if (filas.length > 1) { resta = -1; break; } // kdxe trae facturas duplicadas (§8.7): no sirve de testigo
        const saldo = cent(filas.length ? filas[0].saldo : 0);
        if (saldo <= 0) continue;
        const aplicado = cent(Math.min(resta, saldo));
        facturas.push({ tipo: Number(f.tipo), subtipo: Number(f.sub), folio: String(f.folio).trim(), aplicado, saldo });
        resta = cent(resta - aplicado);
      }
      if (resta < 0) { descarta('una factura está duplicada en kdxe'); continue; }
      if (resta > 0) { descarta('el saldo del ODS ya no alcanza (D6)'); continue; }
      const [uso] = await q(`SELECT btrim(m.c12) AS c, count(*)::int AS n FROM kepler_ods.kdm1 m
                              WHERE ${xd55} AND btrim(m.c10) = ? AND coalesce(btrim(m.c12), '') <> ''
                              GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 1`, [SUC, SUC, acreedor]);
      return {
        g, c, acreedor, facturas, plantilla,
        concepto: uso ? uso.c : plantilla.concepto,
        deDondeConcepto: uso ? `el que más usa el acreedor (${uso.n} X-D-55)` : 'el de la plantilla (el acreedor no tiene X-D-55 con concepto)',
      };
    }
    return null;
  });

  console.error(`\nGrupos C1–C4 de la ${SUC} que el motor ve: ${r.grupos.filter((g) => /^C[1-4]$/.test(g.clase)
    && g.facturas_kepler.length && g.facturas_kepler.every((f) => pad2(f.sucursal) === SUC)).length}; candidatas: ${grupos.length}`);
  for (const [m, n] of Object.entries(fuera).sort((a, b) => b[1] - a[1])) console.error(`  fuera: ${n} × ${m}`);

  if (SOLO_LISTA) {
    console.table(grupos.slice(0, 20).map((g) => ({ uuid: g.notas[0].uuid, fecha: g.notas[0].fecha, clase: g.clase,
      acreedor: g.facturas_kepler[0].acreedor, facturas: g.facturas_kepler.length, nota: cent(g.notas_sat), en_saldo: cent(g.en_saldo_abierto) })));
    return 0;
  }
  if (!elegida) {
    const enMotor = UUID && r.grupos.some((g) => /^C[1-4]$/.test(g.clase) && g.notas.some((n) => n.uuid.toLowerCase() === UUID));
    const porQue = !UUID ? '' : enMotor ? ` (la ${UUID} no pasó: ver «fuera»)`
      : ` (la ${UUID} no está en ningún grupo C1–C4: el motor no la ve como nota que Kepler no tiene)`;
    console.error(`\nNinguna nota del SAT de la ${SUC} sirve hoy para el ensayo${porQue}.`);
    return 1;
  }
  const { g, c, acreedor, facturas, plantilla, concepto, deDondeConcepto } = elegida;
  const n = g.notas[0];
  const entrada = {
    sucursal: SUC, plantilla: plantilla.folio, serie: String(plantilla.serie), acreedor,
    timbrado: c.timbrado ?? n.fecha, concepto,
    nota: { uuid: n.uuid.toUpperCase(), rfcEmisor: c.rfc, serie: c.serie, folio: c.folio, tipoRelacion: c.relacion, vigente: true,
      moneda: 'MXN', total: cent(c.total), iva: Number(c.iva), ieps: Number(c.ieps) },
    facturas: facturas.map(({ tipo, subtipo, folio, aplicado }) => ({ tipo, subtipo, folio, aplicado })),
  };
  fs.writeFileSync(SALIDA, `${JSON.stringify(entrada)}\n`);
  console.error(`
La nota ${entrada.nota.uuid} (${g.clase}, timbrada ${entrada.timbrado}) de ${acreedor} · total ${entrada.nota.total}, IVA ${entrada.nota.iva}, IEPS ${entrada.nota.ieps}
  facturas: ${facturas.map((f) => `${f.tipo}-${f.subtipo}-${f.folio} (saldo en el ODS ${f.saldo}, aplica ${f.aplicado})`).join(' · ')}
  plantilla X-D-55-${plantilla.serie}-${plantilla.folio} (capturada ${plantilla.capturada}) · concepto ${concepto}: ${deDondeConcepto}
→ ${SALIDA}   (datos reales: a md y se borra después; nunca al repo)
Siguiente: scp ${SALIDA} superoot@192.168.0.222:/tmp/nota-eca11.json   y los pasos 3 y 4 del README (el paquete y correrlo en md).`);
  return 0;
}

main()
  .then(async (rc) => { await knex.destroy(); process.exit(rc); })
  .catch(async (e) => { console.error(`ERROR ${e.message}`); await knex.destroy(); process.exit(1); });
