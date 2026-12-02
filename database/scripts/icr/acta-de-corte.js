'use strict';

/**
 * [ICR.Z0.4] ACTA DE CORTE de un inventario físico (etapa 3 del plan FASE_ICR_PLAN_CUADRE_A_CERO.md).
 *
 * Para la hora de corte dada, y por tipo de documento que mueve inventario (venta POS por caja,
 * recepción de compra, traspaso de salida y de entrada, devolución de cliente y a proveedor, ajuste,
 * inventario físico, carga a ruta), dice:
 *   · el ÚLTIMO documento capturado ANTES del corte y el PRIMERO capturado DESPUÉS (folio, fecha del
 *     documento y momento de captura), para que ningún documento se cuente dos veces ni se pierda;
 *   · el TRÁNSITO al corte: embarques a otra sucursal que salieron antes y no se habían recibido, en
 *     los dos sentidos (no cuentan en ninguna de las dos tiendas hasta que se reciben);
 *   · los documentos con FECHA anterior al corte que se CAPTURARON después (el caso de la etapa 6:
 *     no mueven la existencia contada, sólo explican una diferencia);
 *   · qué tan fresco está el ODS (el documento más reciente que se ve de la sucursal).
 * Al final deja el espacio para las firmas (capitán y encargado).
 *
 * La consulta vive en libs/commercial/src/lib/commercial-inventory/acta-de-corte.ts (la misma del
 * endpoint GET commercial/inventory/counts/:id/cut-act). Fuente única: analytics.v_inventory_cut_documents (derive-no-copy sobre kepler_ods.kdm1, mig
 * 20261201213233). No se lee ninguna otra tabla de Kepler.
 *
 * SÓLO LECTURA contra PROD_DB_URL (transacción READ ONLY, statement_timeout, app.tenant_id fijado
 * porque la vista es security_invoker). Imprime el system_identifier (prod viva =
 * 7688376744939610156); nunca la URL ni el host.
 *
 * Uso:  node database/scripts/icr/acta-de-corte.js <SUCURSAL> '<YYYY-MM-DD HH:MM>' [salida.md]
 *       p. ej. node database/scripts/icr/acta-de-corte.js 04 '2026-12-02 07:00' acta-04.md
 *       La hora es la LOCAL de la sucursal (America/Mexico_City), la misma en que Kepler guarda la
 *       captura (kdm1.c68 + c69).
 *
 * Límites, declarados:
 *  · La captura tiene precisión de MINUTO (kdm1.c69 es HH:MM). Un documento capturado en el mismo
 *    minuto del corte cuenta como «después» (captured_at >= corte). Si el corte cae en un minuto con
 *    ventas, el acta lo marca y hay que decidirlo con el folio en la mano.
 *  · Sólo el almacén PRINCIPAL (kdm1.c1 = sucursal), el mismo universo que la existencia del folio.
 *    Los documentos de las camionetas de ruta no están; lo que la tienda carga a ruta sí (carga_ruta).
 *  · Ventana: se buscan documentos con fecha de hasta 90 días antes del corte. Un tipo sin documento
 *    en esa ventana sale como «sin documentos en 90 días», no como cero.
 *  · El ODS llega con retraso respecto a Kepler (la réplica). Si el acta se genera con la tienda ya
 *    operando, «primero después» puede faltar porque todavía no llegó: la sección 0 dice el documento
 *    más reciente visto. Generarla DESPUÉS de reabrir la tienda para tener los dos lados.
 *  · El tránsito dice que existe un embarque sin recepción viva; no afirma que la mercancía llegó ni
 *    cuántas piezas trae (la vista no lee kdm2).
 */
const path = require('path');
const fs = require('fs');
const R = path.join(__dirname, '..', '..', '..');
require(path.join(R, 'node_modules/dotenv')).config({ path: path.join(R, '.env'), quiet: true });
// timestamp SIN zona (captured_at: hora local de la sucursal) y date se leen como TEXTO: node-pg los
// convertiría con la zona de la máquina y los imprimiría corridos.
const pgTypes = require(path.join(R, 'node_modules/pg')).types;
pgTypes.setTypeParser(1114, (s) => s);
pgTypes.setTypeParser(1082, (s) => s);
const knex = require(path.join(R, 'node_modules/knex'))({ client: 'pg', connection: process.env.PROD_DB_URL, pool: { min: 0, max: 1 } });

const SID_PROD = '7688376744939610156';
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const USO = "Uso: node database/scripts/icr/acta-de-corte.js <SUCURSAL> '<YYYY-MM-DD HH:MM>' [salida.md]";
const SUC = process.argv[2];
const CORTE = process.argv[3];
if (!/^[0-9]{2}$/.test(SUC || '') || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(CORTE || '')) {
  console.error(USO);
  process.exit(1);
}

// [ICR.Z0.4] La consulta del acta vive en libs (ADR-056): el endpoint GET counts/:id/cut-act y este
// script leen el MISMO primitivo. Se carga el TypeScript con ts-node (sólo transpila, sin el tsconfig del
// repo; `import type` se borra, así que no hace falta resolver los alias de Nx).
require(path.join(R, 'node_modules/ts-node')).register({ transpileOnly: true, skipProject: true, compilerOptions: { module: 'commonjs', target: 'es2020', ignoreDeprecations: '6.0' } });
const { leerActaDeCorte } = require(path.join(R, 'libs/commercial/src/lib/commercial-inventory/acta-de-corte.ts'));
const { CLASES_ACTA_DE_CORTE: CLASES } = require(path.join(R, 'libs/contracts/src/http/acta-de-corte.contract.ts'));

const hm = (v) => (v == null ? '—' : String(v).slice(0, 16));
const md = (v) => (v == null ? '—' : String(v).replace(/\|/g, '\\|'));
const tabla = (cols, filas) => [
  `| ${cols.join(' | ')} |`,
  `|${cols.map(() => '---').join('|')}|`,
  ...filas.map((f) => `| ${f.map(md).join(' | ')} |`),
];

(async () => {
  const out = [];
  await knex.transaction(async (trx) => {
    await trx.raw('SET TRANSACTION READ ONLY');
    await trx.raw("SET LOCAL statement_timeout = '120s'");
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    const { rows: sid } = await trx.raw('SELECT system_identifier::text AS s FROM pg_control_system()');
    const { rows: alm } = await trx.raw(
      `SELECT code, name FROM commercial.warehouses WHERE kepler_code = ? AND deleted_at IS NULL`, [SUC]).catch(() => ({ rows: [] }));

    out.push(`# Acta de corte · sucursal ${SUC}${alm[0] ? ` (${alm[0].name || alm[0].code})` : ''} · corte ${CORTE} (hora local)`, '');
    out.push(`Generada ${new Date().toISOString().slice(0, 16)}Z · base \`${sid[0].s}\` ${sid[0].s === SID_PROD ? '(prod viva)' : '⛔ NO es prod viva'} · fuente \`analytics.v_inventory_cut_documents\` (Kepler, almacén principal, documentos vivos).`, '');
    if (!alm.length) out.push(`⛔ **La sucursal ${SUC} no tiene almacén en commercial.warehouses**: la vista no la ve y el acta sale vacía.`, '');

    // Cada sección corre en su savepoint dentro del primitivo; una que falla vuelve como NO MEDIDO.
    const acta = await leerActaDeCorte(trx, { kepler_code: SUC, corte: CORTE });
    const sec = (x) => (x.medido ? { ok: true, rows: x.filas } : { ok: false, error: x.error });

    // 0 · Frescura
    out.push('## 0 · Qué tan fresco está el dato', '');
    const fr = sec(acta.frescura);
    if (!fr.ok) out.push(`⛔ **NO MEDIDO**: ${fr.error}`, '');
    else {
      const f = fr.rows[0];
      out.push(`- Captura más reciente que se ve de la sucursal (últimos 3 días): **${hm(f.ultima_captura_vista)}**; última venta POS: **${hm(f.ultima_venta_vista)}**.`);
      out.push(`- Documentos capturados desde el corte: **${f.documentos_despues_del_corte}**.${f.documentos_despues_del_corte === 0 ? ' ⚠️ Ninguno todavía: «primero después» sale vacío porque aún no existe o aún no llega al ODS, no porque no haya.' : ''}`, '');
    }

    // 1 · Último antes / primero después
    out.push('## 1 · Último documento antes del corte y primero después, por tipo', '');
    out.push('> «Caja/serie» separa las cajas de la venta POS: cada caja lleva su propio consecutivo. Captura = fecha y hora en que se capturó en Kepler (minuto). «En el minuto» = documentos capturados justo en el minuto del corte: revisar a mano de qué lado quedaron.', '');
    const ad = sec(acta.antes_despues);
    if (!ad.ok) out.push(`⛔ **NO MEDIDO**: ${ad.error}`, '');
    else {
      for (const [clase, titulo] of CLASES) {
        const filas = ad.rows.filter((r) => r.doc_class === clase);
        out.push(`### ${titulo}`, '');
        if (!filas.length) { out.push('_Sin documentos en los 90 días previos ni después del corte._', ''); continue; }
        out.push(...tabla(
          ['Tipo', 'Caja/serie', 'Último ANTES: documento', 'fecha doc.', 'captura', 'Primero DESPUÉS: documento', 'fecha doc.', 'captura', 'En el minuto'],
          filas.map((r) => [r.doc_type, r.serie, r.antes_doc || 'sin documento', r.antes_fecha, hm(r.antes_captura),
            r.despues_doc || 'aún no hay', r.despues_fecha, hm(r.despues_captura), r.en_el_minuto_del_corte ? `⚠️ ${r.en_el_minuto_del_corte}` : '0']),
        ), '');
      }
      const otras = ad.rows.filter((r) => !CLASES.some(([c]) => c === r.doc_class));
      if (otras.length) out.push(`⚠️ ${otras.length} filas de una clase que el acta no conoce: ${[...new Set(otras.map((r) => r.doc_class))].join(', ')}`, '');
    }

    // 2 · Tránsito
    out.push('## 2 · Tránsito al corte (embarques entre sucursales sin recepción)', '');
    out.push('> No cuentan en ninguna de las dos tiendas hasta que se reciben. Entrante = viene hacia esta sucursal; saliente = salió de aquí. «Recepción capturada» con fecha = se recibió DESPUÉS del corte.', '');
    const tr = sec(acta.transito);
    if (!tr.ok) out.push(`⛔ **NO MEDIDO**: ${tr.error}`, '');
    else if (!tr.rows.length) out.push('_Ningún embarque en tránsito al corte (90 días)._', '');
    else {
      out.push(...tabla(['Sentido', 'Origen', 'Destino', 'Embarque', 'Fecha doc.', 'Capturado', 'Recepción', 'Recepción capturada'],
        tr.rows.map((r) => [r.sentido, r.origen, r.destino, r.embarque, r.fecha_doc, hm(r.capturado),
          r.recepcion_folio || 'sin recepción', hm(r.recepcion_capturada)])), '');
      out.push(`_${tr.rows.filter((r) => r.sentido === 'entrante').length} entrantes · ${tr.rows.filter((r) => r.sentido === 'saliente').length} salientes._`, '');
    }

    // 3 · Fecha anterior, capturados después
    out.push('## 3 · Documentos con fecha ANTERIOR al día del corte capturados DESPUÉS', '');
    out.push('> Etapa 6: no mueven la existencia contada (la mercancía ya estaba o ya no estaba al contar); sólo explican una diferencia.', '');
    const ta = sec(acta.tardios);
    if (!ta.ok) out.push(`⛔ **NO MEDIDO**: ${ta.error}`, '');
    else if (!ta.rows.length) out.push('_Ninguno (hasta donde llega el ODS)._', '');
    else out.push(...tabla(['Clase', 'Documento', 'Fecha doc.', 'Capturado', 'Dirección'],
      ta.rows.map((r) => [r.doc_class, r.doc_label, r.fecha_doc, hm(r.capturado), r.direction])), '');
  });
  await knex.destroy();

  out.push('---', '', '## Firmas', '');
  out.push('Hora de corte acordada: ______________________  Tienda cerrada a las: ______________________', '');
  out.push('| Papel | Nombre | Firma | Fecha y hora |', '|---|---|---|---|');
  out.push('| Capitán del inventario |  |  |  |', '| Encargado de la sucursal |  |  |  |', '| Testigo (opcional) |  |  |  |', '');
  out.push('Observaciones: ____________________________________________________________', '');

  const txt = out.join('\n');
  if (process.argv[4]) { fs.writeFileSync(process.argv[4], txt, 'utf8'); console.log('escrito', process.argv[4]); } else console.log(txt);
})().catch(async (e) => { console.error('ERR', String(e.message).slice(-300)); await knex.destroy(); process.exit(1); });
