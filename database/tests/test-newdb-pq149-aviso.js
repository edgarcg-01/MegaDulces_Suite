#!/usr/bin/env node
/**
 * [PQ.149] C1 — el aviso de entrega contra base REAL: la factura del proveedor ligada a sus OC y lo que deja en camino.
 *
 * ── QUÉ AFIRMA ───────────────────────────────────────────────────────────────────────────
 * `commercial.supplier_delivery_notices`, `commercial.supplier_delivery_notice_lines` y la vista
 * `commercial.v_supplier_delivery_in_transit` (mig 20261201194952, anexo P §4 y §3 punto 15). Antes de que exista la API,
 * lo que tiene que ser verdad en la base:
 *
 *  1. **Las listas del contrato = los CHECK.** `ESTADOS_AVISO`, `ESTADOS_RENGLON_AVISO`, `LIGADO_POR`, `LADOS_ESCALA`
 *     y `COMPARACIONES_OC` de `libs/contracts/src/http/supplier-delivery-notice.contract.ts`, leídas del CÓDIGO.
 *  2. **Cada estado entra sólo con la forma de SU grupo** (ligado · sin cantidad · sin liga, también del contrato) y
 *     rebota con la de los otros dos: es el CHECK de coherencia, probado por comportamiento y no leyendo su texto.
 *  3. **La factura de la maqueta entra:** un aviso con un renglón que cuadra en cajas, uno a otro precio contra OTRA
 *     OC (DP3), uno ligado sin cantidad (escala sin decidir), uno que la OC no trae (DP2) y uno sin código.
 *  4. **Lo en camino:** suma lo de dos avisos sobre el mismo renglón de OC; un renglón sin cantidad lo vuelve NULL y
 *     lo cuenta (nunca cero); cancelar un aviso lo saca; lo que no va contra una OC no aparece.
 *  5. **Negativas, una por regla**, y una factura = un aviso vivo (cancelarlo la libera).
 *  6. **Como `app_runtime`** (el rol de prod): no borra ninguna de las dos; los renglones no se editan; del aviso sólo
 *     cambia lo de cancelar; con otro tenant (RLS) no ve nada ni escribe, y la llave por tenant no deja colgar un
 *     aviso de la factura de otro tenant ni un renglón del aviso de otro.
 *
 * Todo dentro de una transacción que se REVIERTE: no deja filas (tampoco las facturas de prueba en fiscal.cfdis).
 * ⚠️ Sin las tablas (migración sin aplicar) sale con 2 = NO MEDIDO, nunca ✔.
 * ⛔ Escribe (aunque revierta): exige `assert-safe-target`, nunca contra producción.
 */
const { Client } = require('pg');
const fs = require('fs');
const path = require('path');

const DST = process.env.DATABASE_URL_NEW_RUNTIME || process.env.DATABASE_URL_NEW
  || (() => { throw new Error('falta DATABASE_URL_NEW_RUNTIME o DATABASE_URL_NEW'); })();
const TENANT = process.env.TENANT_ID || '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000aa';
const RAIZ = path.join(__dirname, '..', '..');
const CONTRATO = path.join(RAIZ, 'libs', 'contracts', 'src', 'http', 'supplier-delivery-notice.contract.ts');
const N = 'commercial.supplier_delivery_notices';
const L = 'commercial.supplier_delivery_notice_lines';
const V = 'commercial.v_supplier_delivery_in_transit';

let ok = 0, fail = 0, nm = 0;
const P = (m) => { ok++; console.log(`  ✔ ${m}`); };
const F = (m) => { fail++; console.log(`  ✘ ${m}`); };
const NM = (m) => { nm++; console.log(`  ○ NO MEDIDO — ${m}`); };

/** Una lista `export const X = [ … ] as const` del contrato, con sus `...OTRA` resueltas. Una copia aquí se quedaría vieja. */
function listaDelContrato(nombre, src = fs.readFileSync(CONTRATO, 'utf8')) {
  const m = src.match(new RegExp(`export const ${nombre} = \\[([\\s\\S]*?)\\] as const`));
  if (!m) throw new Error(`no encontré ${nombre} en ${CONTRATO}`);
  const out = [];
  for (const parte of m[1].split(',').map((s) => s.trim()).filter(Boolean)) {
    const spread = parte.match(/^\.\.\.(\w+)$/);
    const literal = parte.match(/^'([^']+)'$/);
    if (spread) out.push(...listaDelContrato(spread[1], src));
    else if (literal) out.push(literal[1]);
    else throw new Error(`no entiendo «${parte}» en ${nombre}`);
  }
  return out;
}
const igual = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pq149-aviso', { url: DST });

(async () => {
  const c = new Client({ connectionString: DST });
  await c.connect();
  let dest = (await c.query('SELECT current_user u, current_database() d')).rows[0];
  console.log(`\n[PQ.149] C1 el aviso de entrega  —  ${dest.u}@${dest.d}\n`);

  const existe = async (t) => (await c.query(`SELECT to_regclass($1) IS NOT NULL ok`, [t])).rows[0].ok;
  for (const t of [N, L, V]) {
    if (!(await existe(t))) { NM(`${t} no existe (migración de PQ.149 sin aplicar)`); await c.end(); process.exit(2); }
  }

  // 1. Las listas del contrato = los CHECK.
  const defs = new Map();
  for (const t of [N, L]) {
    for (const r of (await c.query(`SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
                                      WHERE conrelid = $1::regclass AND contype = 'c'`, [t])).rows) defs.set(r.conname, r.def);
  }
  const valoresDe = (conname) => [...(defs.get(conname) ?? '').matchAll(/'([^']+)'::text/g)].map((x) => x[1]);
  for (const [conname, nombre] of [
    ['supplier_delivery_notices_status_chk', 'ESTADOS_AVISO'],
    ['supplier_delivery_notice_lines_estado_chk', 'ESTADOS_RENGLON_AVISO'],
    ['supplier_delivery_notice_lines_ligado_chk', 'LIGADO_POR'],
    ['supplier_delivery_notice_lines_escala_chk', 'LADOS_ESCALA'],
    ['supplier_delivery_notice_lines_comparacion_chk', 'COMPARACIONES_OC'],
  ]) {
    const delContrato = listaDelContrato(nombre), delCheck = valoresDe(conname);
    if (delCheck.length && igual(delContrato, delCheck)) P(`${nombre}: el contrato y el CHECK aceptan lo mismo (${delContrato.join(', ')})`);
    else F(`${nombre}: el contrato dice [${delContrato}] y ${conname} acepta [${delCheck}]`);
  }
  const GRUPOS = {
    ligado: listaDelContrato('ESTADOS_RENGLON_LIGADO'),
    sin_cantidad: listaDelContrato('PROBLEMAS_ESCALA'),
    sin_liga: listaDelContrato('ESTADOS_RENGLON_SIN_LIGA'),
  };

  // Probar como el rol de prod.
  if (dest.u !== 'app_runtime') {
    try { await c.query('SET ROLE app_runtime'); dest = { ...dest, u: (await c.query('SELECT current_user u')).rows[0].u }; console.log('  ⓘ SET ROLE app_runtime (la conexión entró como otro usuario)'); }
    catch { /* se declara abajo */ }
  }
  const comoRuntime = dest.u === 'app_runtime';

  await c.query('BEGIN');
  const sp = async (nombre, fn) => {
    await c.query(`SAVEPOINT ${nombre}`);
    try { return await fn(); } finally { await c.query(`ROLLBACK TO SAVEPOINT ${nombre}`); }
  };
  const rebota = async (nombre, codigo, fn, que) => sp(nombre, async () => {
    try { await fn(); F(`entró: ${que}`); }
    catch (e) { if (e.code === codigo) P(`negativa: ${que} → ${codigo}`); else F(`${que} falló por otra cosa: ${e.code} ${e.message}`); }
  });
  const tenant = (t) => c.query(`SELECT set_config('app.tenant_id', $1, true)`, [t]);

  /** Una factura de prueba en fiscal.cfdis (se revierte con todo). */
  const factura = async (t = TENANT) => (await c.query(`
      INSERT INTO fiscal.cfdis (tenant_id, uuid, tipo_comprobante, emisor_rfc, receptor_rfc, rol, estatus_sat, source, total)
      VALUES ($1, gen_random_uuid()::text, 'I', 'XAXX010101000', 'XEXX010101000', 'recibidas', 'vigente', 'prueba_pq149', 1000)
      RETURNING id`, [t])).rows[0].id;
  const AVISO = { sucursal: '08', proveedor: 'PQ149-PRV', status: 'confirmado', motivo: null, cuando: null, quien: null, por: 'prueba' };
  const avisar = (cfdi, o = {}) => {
    const a = { ...AVISO, ...o };
    return c.query(`
      INSERT INTO ${N} (tenant_id, sucursal, supplier_code, cfdi_id, status, cancel_reason, cancelled_at, cancelled_by, created_by)
      VALUES (coalesce($8::uuid, current_tenant_id()), $1, $2, $3, $4, $5, $6, $7, $9) RETURNING id`,
    [a.sucursal, a.proveedor, cfdi, a.status, a.motivo, a.cuando, a.quien, a.tenant ?? null, a.por]).then((x) => x.rows[0].id);
  };
  // Las tres formas de renglón, una por grupo del contrato.
  const FORMAS = {
    ligado: { sku: 'PQ149-A', factor: 24, sub: '1', folio: 'PQ149-OC1', ren: 1, precio: 240, cant: 2, lado: 'oc_en_unidad_mayor', escala: 24, comp: 'igual', pend: 10 },
    sin_cantidad: { sku: 'PQ149-C', factor: 1, sub: '1', folio: 'PQ149-OC1', ren: 2, precio: 2400, cant: null, lado: null, escala: null, comp: null, pend: 3 },
    sin_liga: { sku: 'PQ149-D', factor: null, sub: null, folio: null, ren: null, precio: null, cant: null, lado: null, escala: null, comp: null, pend: null },
  };
  const renglon = (aviso, idx, estado, forma, o = {}) => {
    const r = { ...FORMAS[forma], estado, por: 'propuesta', creo: 'prueba', ...o };
    return c.query(`
      INSERT INTO ${L} (tenant_id, notice_id, concept_index, sku, kepler_factor, oc_subtipo, oc_folio, oc_renglon, oc_price,
                        oc_quantity, scale_side, scale_factor, price_comparison, line_state, linked_by, created_by, oc_pending_before)
      VALUES (coalesce($16::uuid, current_tenant_id()), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $17) RETURNING id`,
    [aviso, idx, r.sku, r.factor, r.sub, r.folio, r.ren, r.precio, r.cant, r.lado, r.escala, r.comp, r.estado, r.por, r.creo, r.tenant ?? null, r.pend])
      .then((x) => x.rows[0].id);
  };
  const enCamino = async (folio, ren) => (await c.query(
    `SELECT in_transit_quantity::float AS q, unmeasured_lines AS sin, notice_count AS avisos FROM ${V}
      WHERE oc_folio = $1 AND oc_renglon = $2`, [folio, ren])).rows[0] ?? null;

  try {
    await tenant(TENANT);
    const [F1, F2, F3, F4] = [await factura(), await factura(), await factura(), await factura()];

    // 2. Cada estado entra sólo con la forma de su grupo (en un aviso aparte que se revierte).
    await sp('grupos', async () => {
      const a = await avisar(F4);
      let idx = 0;
      const resumen = [];
      for (const [grupo, estados] of Object.entries(GRUPOS)) {
        let entran = 0, rebotan = 0, total = 0;
        for (const estado of estados) {
          for (const forma of Object.keys(FORMAS)) {
            idx++; total++;
            // precio_distinto se compara distinto; los demás ligados, igual.
            const o = forma === 'ligado' && estado === 'precio_distinto' ? { comp: 'sube' } : {};
            const debe = forma === grupo;
            const res = await sp(`g${idx}`, async () => {
              try { await renglon(a, idx, estado, forma, o); return 'entra'; } catch (e) { return e.code; }
            });
            if (debe && res === 'entra') entran++;
            else if (!debe && res === '23514') rebotan++;
            else F(`${estado} con la forma de «${forma}»: ${res} (${debe ? 'debía entrar' : 'debía rebotar 23514'})`);
          }
        }
        resumen.push(`${grupo}: ${estados.length} estado(s) × 3 formas = ${entran} entran con la suya y ${rebotan} rebotan con las otras`);
        if (entran !== estados.length || rebotan !== estados.length * 2) F(`grupo ${grupo}: ${entran}/${estados.length} entran, ${rebotan}/${estados.length * 2} rebotan`);
        else P(`coherencia — ${resumen[resumen.length - 1]}`);
      }
    });
    // Dentro de «ligado», la comparación tiene que decir lo mismo que el estado.
    await sp('comp', async () => {
      const a = await avisar(F4);
      await rebota('c1', '23514', () => renglon(a, 1, 'cuadra', 'ligado', { comp: 'sube' }), '«cuadra» con un precio que sube');
      await rebota('c2', '23514', () => renglon(a, 2, 'excede_pendiente', 'ligado', { comp: 'baja' }), '«excede_pendiente» con un precio que baja');
      await rebota('c3', '23514', () => renglon(a, 3, 'precio_distinto', 'ligado', { comp: 'igual' }), '«precio_distinto» con el precio igual');
    });

    // 3. La factura de la maqueta.
    const A1 = await avisar(F1);
    const r1 = [
      await renglon(A1, 1, 'cuadra', 'ligado'),                                                      // 2 cajas de 24, a su precio
      await renglon(A1, 2, 'precio_distinto', 'ligado', { sku: 'PQ149-B', factor: 1, folio: 'PQ149-OC2', ren: 3, precio: 912, cant: 8,
        lado: 'misma', escala: 1, comp: 'sube' }),                                                    // DP3: otra OC
      await renglon(A1, 3, 'otra_escala_sin_factor', 'sin_cantidad', { por: 'persona' }),            // ligada sin cantidad
      await renglon(A1, 4, 'sin_oc', 'sin_liga'),                                                    // DP2: la OC no lo trae
      await renglon(A1, 5, 'sin_codigo', 'sin_liga', { sku: null }),                                 // sin código ni producto
    ];
    if (A1 && r1.every(Boolean)) P('entra la factura de la maqueta: cuadra en cajas · a otro precio contra otra OC (DP3) · ligada sin cantidad · sin OC (DP2) · sin código');

    // 4. Lo en camino.
    const A2 = await avisar(F2);
    await renglon(A2, 1, 'cuadra', 'ligado', { cant: 3 });
    // Sobre el renglón que A1 dejó sin cantidad, A2 sí trae una: la suma de lo que se sabe (4) NO es lo en camino.
    await renglon(A2, 2, 'cuadra', 'ligado', { sku: 'PQ149-C', factor: 1, ren: 2, precio: 2400, cant: 4, lado: 'misma', escala: 1 });
    const A3 = await avisar(F3);
    await renglon(A3, 1, 'cuadra', 'ligado', { cant: 10 });
    let oc1 = await enCamino('PQ149-OC1', 1);
    if (oc1 && oc1.q === 15 && oc1.avisos === 3 && oc1.sin === 0) P('en camino suma los tres avisos sobre el mismo renglón de OC: 2 + 3 + 10 = 15');
    else F(`en camino de OC1/1: ${JSON.stringify(oc1)} (esperado 15 de 3 avisos)`);
    const oc2 = await enCamino('PQ149-OC2', 3);
    if (oc2 && oc2.q === 8 && oc2.avisos === 1) P('la misma factura compromete también el renglón de OTRA OC (DP3): 8');
    else F(`en camino de OC2/3: ${JSON.stringify(oc2)}`);
    const sinCant = await enCamino('PQ149-OC1', 2);
    if (sinCant && sinCant.q === null && sinCant.sin === 1 && sinCant.avisos === 2) {
      P('un renglón ligado sin cantidad junto a otro con 4: en camino NULL y lo cuenta (1); ni cero ni la suma parcial');
    } else F(`renglón sin cantidad: ${JSON.stringify(sinCant)} (esperado NULL con 1 sin medir, de 2 avisos)`);
    const sinLiga = (await c.query(`SELECT count(*)::int n FROM ${V} WHERE oc_folio IS NULL`)).rows[0].n;
    if (sinLiga === 0) P('lo que no va contra una OC no aparece en lo en camino');
    else F(`en camino trae ${sinLiga} fila(s) sin OC`);

    // Cancelar A3 lo saca de en camino y libera su factura.
    const cancelar = (id, motivo = 'El proveedor no surte esta semana') => c.query(`
      UPDATE ${N} SET status = 'cancelado', cancel_reason = $2, cancelled_at = now(), cancelled_by = 'prueba',
                      updated_at = now(), updated_by = 'prueba'
       WHERE id = $1 AND status = 'confirmado'`, [id, motivo]);
    const can = await cancelar(A3);
    oc1 = await enCamino('PQ149-OC1', 1);
    if (can.rowCount === 1 && oc1 && oc1.q === 5 && oc1.avisos === 2) P('cancelar un aviso (UPDATE de app_runtime) lo saca de en camino: 15 → 5');
    else F(`tras cancelar: actualizó ${can.rowCount}, en camino ${JSON.stringify(oc1)}`);
    const A3b = await sp('libera', () => avisar(F3).then((id) => id).catch((e) => { F(`la factura de un aviso cancelado no quedó libre: ${e.code} ${e.message}`); return null; }));
    if (A3b) P('la factura de un aviso cancelado queda libre para un aviso nuevo');
    const historia = (await c.query(`SELECT count(*)::int n FROM ${N} WHERE id = $1 AND status = 'cancelado'`, [A3])).rows[0].n;
    if (historia === 1) P('el aviso cancelado sigue ahí, como historia (cancelar no borra)');
    else F('el aviso cancelado desapareció');

    // 5. Negativas.
    await rebota('u1', '23505', () => avisar(F1), 'segundo aviso vivo sobre la misma factura');
    await rebota('h1', '23514', () => avisar(F4, { sucursal: '8' }), 'sucursal de un dígito');
    await rebota('h2', '23514', () => avisar(F4, { proveedor: '  ' }), 'proveedor vacío');
    await rebota('h3', '23514', () => avisar(F4, { status: 'borrador' }), 'estado fuera de la lista');
    await rebota('h4', '23514', () => avisar(F4, { status: 'cancelado' }), 'cancelado sin motivo');
    await rebota('h5', '23514', () => avisar(F4, { status: 'cancelado', motivo: 'no vino', cuando: new Date(), quien: 'prueba' }), 'motivo de menos de 10 letras');
    await rebota('h6', '23514', () => avisar(F4, { status: 'cancelado', motivo: 'El proveedor no surte', cuando: new Date() }), 'cancelado sin quién');
    await rebota('h7', '23514', () => avisar(F4, { motivo: 'El proveedor no surte', cuando: new Date(), quien: 'prueba' }), 'confirmado con motivo de cancelación');
    await rebota('h8', '23514', () => avisar(F4, { por: ' ' }), 'sin quién lo confirmó');
    await rebota('h9', '23503', () => avisar('00000000-0000-0000-0000-000000000149'), 'aviso de una factura que no existe');
    await rebota('h10', '23502', () => avisar(null), 'aviso sin factura (NULL)');
    await rebota('l1', '23505', () => renglon(A1, 1, 'cuadra', 'ligado'), 'el mismo concepto dos veces en un aviso');
    await rebota('l2', '23514', () => renglon(A1, 0, 'cuadra', 'ligado'), 'concepto 0 (se cuentan desde 1)');
    await rebota('l3', '23514', () => renglon(A1, 10, 'otro', 'sin_liga'), 'estado de renglón fuera de la lista');
    await rebota('l4', '23514', () => renglon(A1, 11, 'cuadra', 'ligado', { por: 'maquina' }), 'quién ligó fuera de la lista');
    await rebota('l5', '23514', () => renglon(A1, 12, 'cuadra', 'ligado', { lado: 'otra' }), 'lado de escala fuera de la lista');
    await rebota('l6', '23514', () => renglon(A1, 13, 'cuadra', 'ligado', { comp: 'parecido' }), 'comparación fuera de la lista');
    await rebota('l7', '23514', () => renglon(A1, 14, 'cuadra', 'ligado', { ren: null }), 'liga a OC sin renglón');
    await rebota('l8', '23514', () => renglon(A1, 15, 'cuadra', 'ligado', { folio: ' ' }), 'liga a OC con folio vacío');
    await rebota('l9', '23514', () => renglon(A1, 16, 'cuadra', 'ligado', { ren: 0 }), 'renglón de OC 0');
    await rebota('l9b', '23514', () => renglon(A1, 25, 'sin_oc', 'sin_liga', { sub: '1', ren: 5 }), 'renglón sin liga con pedazos de liga (subtipo y renglón, sin folio)');
    await rebota('l9c', '23514', () => renglon(A1, 26, 'sin_oc', 'sin_liga', { pend: 4 }), 'renglón sin liga con pendiente de OC');
    const deMas = await sp('demas', () => renglon(A1, 27, 'excede_pendiente', 'ligado', { pend: -40 }).catch((e) => e.code));
    if (typeof deMas === 'string' && deMas.length > 10) P('un renglón ligado con pendiente negativo (llegó de más) entra: se dice, no se recorta');
    else F(`pendiente negativo: ${deMas}`);
    await rebota('l10', '23514', () => renglon(A1, 17, 'sin_oc', 'sin_liga', { sku: ' ' }), 'producto vacío');
    await rebota('l11', '23514', () => renglon(A1, 18, 'cuadra', 'ligado', { factor: 0 }), 'factor 0');
    await rebota('l12', '23514', () => renglon(A1, 19, 'cuadra', 'ligado', { precio: 0 }), 'precio de OC 0');
    await rebota('l13', '23514', () => renglon(A1, 20, 'cuadra', 'ligado', { cant: 0 }), 'cantidad comprometida 0');
    await rebota('l14', '23514', () => renglon(A1, 21, 'cuadra', 'ligado', { lado: 'misma', escala: 24 }), '«misma» escala con factor 24');
    await rebota('l15', '23514', () => renglon(A1, 22, 'cuadra', 'ligado', { escala: 1 }), 'unidad mayor con factor 1');
    await rebota('l16', '23514', () => renglon(A1, 23, 'cuadra', 'ligado', { escala: 0.5, lado: 'aplicacion_en_unidad_mayor' }), 'factor de escala menor que 1');
    await rebota('l17', '23514', () => renglon(A1, 24, 'cuadra', 'ligado', { creo: '' }), 'renglón sin quién');
    await rebota('l18', '23503', () => renglon('00000000-0000-0000-0000-000000000149', 1, 'cuadra', 'ligado'), 'renglón de un aviso que no existe');

    // 6. Como app_runtime.
    if (!comoRuntime) {
      NM(`la conexión es ${dest.u} y no pudo volverse app_runtime: privilegios y RLS sin medir con el rol de prod`);
    } else {
      const priv = (await c.query(`
        SELECT has_table_privilege('app_runtime', $1, 'DELETE') dn, has_table_privilege('app_runtime', $2, 'DELETE') dl,
               has_table_privilege('app_runtime', $1, 'TRUNCATE') tn, has_table_privilege('app_runtime', $2, 'TRUNCATE') tl,
               has_any_column_privilege('app_runtime', $2, 'UPDATE') ul, has_table_privilege('app_runtime', $3, 'INSERT') iv`, [N, L, V])).rows[0];
      if (!priv.dn && !priv.dl && !priv.tn && !priv.tl) P('app_runtime no tiene DELETE ni TRUNCATE en ninguna de las dos (REVOKE aplicado)');
      else F(`app_runtime conserva DELETE/TRUNCATE: ${JSON.stringify(priv)}`);
      if (!priv.ul) P('app_runtime no tiene UPDATE en ninguna columna de los renglones (inmutables)');
      else F('app_runtime puede editar renglones');
      if (!priv.iv) P('app_runtime no escribe en la vista de en camino');
      else F('app_runtime tiene INSERT sobre la vista');
      await rebota('d1', '42501', () => c.query(`DELETE FROM ${N} WHERE id = $1`, [A2]), 'app_runtime borra un aviso');
      await rebota('d2', '42501', () => c.query(`DELETE FROM ${L} WHERE id = $1`, [r1[0]]), 'app_runtime borra un renglón');
      await rebota('e1', '42501', () => c.query(`UPDATE ${L} SET oc_quantity = 99 WHERE id = $1`, [r1[0]]), 'app_runtime cambia lo comprometido de un renglón');
      await rebota('e2', '42501', () => c.query(`UPDATE ${N} SET cfdi_id = $2 WHERE id = $1`, [A2, F4]), 'app_runtime cambia la factura de un aviso');
      await rebota('e3', '42501', () => c.query(`UPDATE ${N} SET sucursal = '00' WHERE id = $1`, [A2]), 'app_runtime cambia la sucursal de un aviso');
      await rebota('e4', '42501', () => c.query(`UPDATE ${N} SET supplier_code = 'OTRO' WHERE id = $1`, [A2]), 'app_runtime cambia el proveedor de un aviso');

      await sp('rls', async () => {
        await tenant(OTRO);
        const ve = (await c.query(`SELECT (SELECT count(*) FROM ${N})::int n, (SELECT count(*) FROM ${L})::int l, (SELECT count(*) FROM ${V})::int v`)).rows[0];
        if (ve.n === 0 && ve.l === 0 && ve.v === 0) P('con otro tenant no ve avisos, renglones ni en camino (RLS)');
        else F(`con otro tenant ve ${JSON.stringify(ve)}`);
        await rebota('w1', '42501', () => avisar(F4, { tenant: TENANT }), 'con otro tenant escribe un aviso en el tenant ajeno (WITH CHECK)');
        await rebota('w2', '42501', () => renglon(A1, 30, 'sin_oc', 'sin_liga', { tenant: TENANT }), 'con otro tenant escribe un renglón en el tenant ajeno (WITH CHECK)');
        // La llave va por tenant: ni el aviso cuelga de la factura de otro, ni el renglón del aviso de otro.
        await rebota('k1', '23503', () => avisar(F4), 'un aviso del otro tenant sobre la factura de Mega Dulces');
        await rebota('k2', '23503', () => renglon(A1, 31, 'sin_oc', 'sin_liga'), 'un renglón del otro tenant en el aviso de Mega Dulces');
      });
    }
  } finally {
    await c.query('ROLLBACK');
    await c.end();
  }

  console.log(`\n  ${ok} ✔ · ${fail} ✘ · ${nm} no medido\n`);
  process.exit(fail ? 1 : nm ? 2 : 0);
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
