import knexFactory, { Knex } from 'knex';
import { ForbiddenException } from '@nestjs/common';
import type { ConfirmarAvisoEntregaDto } from '@megadulces/contracts/http/supplier-delivery-notice';
import { ScopeService, TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { SupplierDeliveryNoticeService } from './supplier-delivery-notice.service';
import { cancelar as cancelarEnLaBase } from './supplier-delivery-notice.repo';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

/**
 * `[PQ.149]` C2 — `compras/avisos-entrega` (proponer, confirmar, ver, cancelar) contra Postgres REAL, con el payload
 * que mandará la pantalla. Regla 13: un endpoint que escribe no está probado hasta que una prueba lo ejerció contra
 * base real. Lo que un doble de Knex no ve: los conceptos leídos del XML con `xpath`, la equivalencia que la vista
 * REAL de `[PQ.148]` aprende de una compra anterior (liga de `[PQ.150]` refrescada), lo pendiente de la OC con un vale
 * en otra escala, lo en camino de la vista, la RLS forzada, los CHECK de coherencia, el índice único de la factura
 * viva, los privilegios por columna al cancelar y dos personas confirmando la misma factura a la vez.
 *
 *     AVISO_TEST_DB_URL=postgresql://app_runtime:app_runtime@127.0.0.1:5442/postgres_platform \
 *     AVISO_TEST_ADMIN_URL=postgresql://postgres:postgres@127.0.0.1:5442/postgres_platform \
 *       npx vitest run --config libs/commercial/vitest.config.ts supplier-delivery-notice.servicio-real
 *
 * La URL admin sólo siembra y limpia la sucursal `86` (no existe en ninguna base real ni la usa otra prueba) y
 * refresca `analytics.mv_supplier_invoice_application`: NUNCA contra prod. Requiere la migración 20261201194952.
 * ⚠️ Sin las dos variables se SALTA y lo dice.
 */
const URL = process.env.AVISO_TEST_DB_URL;
const ADMIN = process.env.AVISO_TEST_ADMIN_URL;
const T = '00000000-0000-0000-0000-00000000d01c';
const OTRO_T = '00000000-0000-0000-0000-0000000000aa';
const SUC = '86';
const SUC2 = '87';                   // otra sucursal: kdxd trae un renglón por sucursal de cada acreedor
const PRV = 'PQ149PRV';
const OTRO_PRV = 'PQ149OTRO';
const RFC = 'AAA010101AAA';          // con forma de RFC, inventado: no es de nadie
const RFC_OTRO = 'BBB010101BBB';
const FUENTE = 'prueba_pq149';
const sufijo = Date.now().toString(36).toUpperCase().slice(-5);
const OC1 = `C${sufijo}`;            // la OC buena (parcial, R)
// Días de MÉXICO, como los cuenta el servidor (`(now() AT TIME ZONE 'America/Mexico_City')::date`). En UTC, de las 18:00 a la
// medianoche de México ya es el día siguiente: la factura «de 16 días» caía dentro de la ventana de 15 (lo vio la copia limpia del PR).
const hoyMx = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
const haceDias = (n: number) => { const d = new Date(`${hoyMx}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const uuidNuevo = () => crypto.randomUUID();

interface Concepto { cod: string | null; desc: string; q: number; v: number; un?: string }
// El XML empieza con BOM, como muchos CFDI reales: el repo lo quita (`ltrim(xml, chr(65279))`) antes de leerlo. Va
// como escape y no literal: un U+FEFF a la vista es «espacio irregular» para el lint (lo marcó el CI de #677).
const xmlDe = (cs: Concepto[]) => `\uFEFF<?xml version="1.0" encoding="UTF-8"?>
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" Version="4.0" Moneda="MXN"><cfdi:Conceptos>${cs.map((c) =>
  `<cfdi:Concepto${c.cod ? ` NoIdentificacion="${c.cod}"` : ''} Descripcion="${c.desc}" Cantidad="${c.q}" Unidad="${c.un ?? 'PIEZA'}" ValorUnitario="${c.v}" Importe="${(c.q * c.v).toFixed(2)}"/>`).join('')}</cfdi:Conceptos></cfdi:Comprobante>`;

const BASE_REAL = baseRealDisponible('el aviso de entrega no se ejerce contra base real', '[PQ.149]', { variable: 'AVISO_TEST_DB_URL' });
const BASE_REAL_ADMIN = baseRealDisponible('el aviso de entrega no se ejerce: falta el rol administrador de la base de prueba', '[PQ.149]', { variable: 'AVISO_TEST_ADMIN_URL' });
describe.skipIf(!BASE_REAL.medir || !BASE_REAL_ADMIN.medir)('[PQ.149] el aviso de entrega (Postgres real)', () => {
  let knex: Knex;
  let admin: Knex;
  let svc: SupplierDeliveryNoticeService;
  let svcOtroTenant: SupplierDeliveryNoticeService;
  const yo = { userId: 'u-prueba', username: 'prueba_aviso' };
  const NUEVA = uuidNuevo();
  const SEGUNDA = uuidNuevo();
  const CANCELADA_SAT = uuidNuevo();
  const EGRESO = uuidNuevo();

  /** La factura nueva: 5 cajas que cuadran · 12 a otro precio · un código que la historia no conoce · un flete sin código. */
  const CONCEPTOS_NUEVA: Concepto[] = [
    { cod: 'pe-1101', desc: 'GOMITA ENCHILADA 24/100G', q: 5, v: 240, un: 'CAJA' },
    { cod: 'PE-2', desc: 'PALETA SURTIDA', q: 12, v: 55 },
    { cod: 'NUEVO-9', desc: 'CHICLE NUEVO', q: 3, v: 30 },
    { cod: null, desc: 'FLETE', q: 1, v: 150 },
  ];

  /** El payload de la pantalla: cada concepto con su renglón de OC (o ninguno); el tercero lo liga la persona con su factor. */
  const pedido = (o: Partial<ConfirmarAvisoEntregaDto> = {}): ConfirmarAvisoEntregaDto => ({
    uuid: NUEVA, sucursal: SUC, supplier_code: PRV,
    lines: [
      { concepto: 1, oc_line: { subtipo: '1', folio: OC1, renglon: 1 } },
      { concepto: 2, oc_line: { subtipo: '1', folio: OC1, renglon: 2 } },
      { concepto: 3, oc_line: { subtipo: '1', folio: OC1, renglon: 3 }, kepler_factor: 1 },
      { concepto: 4, oc_line: null },
    ],
    ...o,
  });

  async function factura(uuid: string, fecha: string, cs: Concepto[], o: Record<string, unknown> = {}) {
    const total = Math.round(cs.reduce((s, c) => s + c.q * c.v, 0) * 116) / 100;
    await admin('fiscal.cfdis').insert({
      tenant_id: T, uuid, tipo_comprobante: 'I', rol: 'recibidas', emisor_rfc: RFC, receptor_rfc: 'XEXX010101000',
      fecha: `${fecha}T12:00:00-06:00`, total, moneda: 'MXN', estatus_sat: 'vigente', source: FUENTE, xml: xmlDe(cs), ...o,
    });
    return total;
  }

  const cab = (c4: number, c6: string, fecha: string, extra: Record<string, unknown> = {}) =>
    ({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4, c5: 1, c6, c9: `${fecha} 10:00:00`, c10: PRV, c43: '', ...extra });
  const ren = (c4: number, c6: string, r: number, sku: string, cant: number, precio: number, liga: [number, string, number] | null = null) => ({
    sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4, c5: 1, c6, c7: r, c8: sku, c9: cant, c10: `PRODUCTO ${sku}`, c11: 'PZA', c12: precio,
    c13: Math.round(cant * precio * 100) / 100,
    c20: liga ? liga[0] : 0, c21: liga ? 1 : null, c22: liga ? liga[1] : null, c23: liga ? liga[2] : null,
  });

  const ctxDe = (tenant: string) => ({ requireTenantId: () => tenant, get: () => ({ tenantId: tenant, userId: null, username: 'prueba_aviso' }) }) as unknown as TenantContextService;

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL as string, pool: { min: 0, max: 4 } });
    admin = knexFactory({ client: 'pg', connection: ADMIN as string, pool: { min: 0, max: 2 } });
    const scope = {
      assertCanRead: async (_d: string, v: string) => { if (v !== SUC) throw new ForbiddenException(`warehouse ${v} fuera de tu alcance`); },
      assertCanWrite: async (_d: string, v: string) => { if (v !== SUC) throw new ForbiddenException(`warehouse ${v} fuera de tu alcance`); },
    } as unknown as ScopeService;
    svc = new SupplierDeliveryNoticeService(new TenantKnexService(knex, ctxDe(T)), ctxDe(T), scope);
    svcOtroTenant = new SupplierDeliveryNoticeService(new TenantKnexService(knex, ctxDe(OTRO_T)), ctxDe(OTRO_T), scope);

    const falta = (await admin.raw(`SELECT to_regclass('commercial.supplier_delivery_notices') IS NULL AS falta`)).rows[0].falta;
    if (falta) throw new Error('Falta la migración 20261201194952 en esta base.');
    if (await admin('kepler_ods.kdm1').where({ sucursal: SUC }).first()) throw new Error(`La base ya tiene datos de la sucursal ${SUC}.`);
    if (await admin('kepler_ods.kdxd').where({ sucursal: SUC2, c2: PRV }).first()) throw new Error(`La base ya tiene al proveedor ${PRV} en la ${SUC2}.`);

    // El acreedor con RFC (de ahí sale el proveedor) y otro proveedor con OC en la sucursal.
    await admin('kepler_ods.kdxd').insert([{ sucursal: SUC, c2: PRV, c10: RFC }, { sucursal: SUC, c2: OTRO_PRV, c10: RFC_OTRO }]);

    // 1. Una compra ANTERIOR: factura + aplicación X-A-20 con el mismo total. La historia aprende PE-1101 → PQ149-A
    //    con 24 piezas por caja, y PE-2 → PQ149-B pieza por pieza.
    const fHist = haceDias(60);
    const totalHist = await factura(uuidNuevo(), fHist, [{ cod: 'PE-1101', desc: 'GOMITA', q: 2, v: 240, un: 'CAJA' }, { cod: 'PE-2', desc: 'PALETA', q: 10, v: 50 }]);
    await admin('kepler_ods.kdm1').insert(cab(20, `H${sufijo}`, fHist, { c16: totalHist }));
    await admin('kepler_ods.kdm2').insert([ren(20, `H${sufijo}`, 1, 'PQ149-A', 48, 10), ren(20, `H${sufijo}`, 2, 'PQ149-B', 10, 50)]);

    // 2. Las OC: la buena (parcial), una de 200 días, una terminada y una de otro proveedor. Ninguna de las tres últimas sirve.
    await admin('kepler_ods.kdm1').insert([
      cab(35, OC1, haceDias(10), { c43: 'R', c32: 'PROVEEDOR DE PRUEBA' }),
      cab(35, `Z${sufijo}`, haceDias(200)),
      cab(35, `F${sufijo}`, haceDias(5), { c43: 'F' }),
      cab(35, `O${sufijo}`, haceDias(5), { c10: OTRO_PRV }),
    ]);
    await admin('kepler_ods.kdm2').insert([
      ren(35, OC1, 1, 'PQ149-A', 10, 240),          // 10 cajas a $240
      ren(35, OC1, 2, 'PQ149-B', 20, 50),           // 20 piezas a $50
      ren(35, OC1, 3, 'PQ149-C', 6, 30),            // 6 piezas a $30
      ren(35, `Z${sufijo}`, 1, 'PQ149-A', 10, 240),
      ren(35, `F${sufijo}`, 1, 'PQ149-A', 10, 240),
      ren(35, `O${sufijo}`, 1, 'PQ149-A', 10, 240),
    ]);
    // La caja de PQ149-A trae 24 piezas (la ficha de la sucursal).
    await admin('kepler_ods.kdii').insert({ sucursal: SUC, c1: 'PQ149-A', c81: 24, c84: null });
    // 3. Un vale vivo de 48 PIEZAS (2 cajas) contra el renglón 1, y uno cancelado que no cuenta.
    await admin('kepler_ods.kdm1').insert([cab(37, `V${sufijo}`, haceDias(8), { c43: 'N' }), cab(37, `X${sufijo}`, haceDias(8), { c43: 'C' })]);
    await admin('kepler_ods.kdm2').insert([ren(37, `V${sufijo}`, 1, 'PQ149-A', 48, 10, [35, OC1, 1]), ren(37, `X${sufijo}`, 1, 'PQ149-A', 120, 10, [35, OC1, 1])]);

    // 4. Las facturas nuevas.
    await factura(NUEVA, haceDias(2), CONCEPTOS_NUEVA);
    await factura(SEGUNDA, haceDias(1), [{ cod: 'PE-1101', desc: 'GOMITA', q: 5, v: 240, un: 'CAJA' }]);
    await factura(CANCELADA_SAT, haceDias(1), [{ cod: 'PE-2', desc: 'PALETA', q: 1, v: 50 }], { estatus_sat: 'cancelado' });
    await factura(EGRESO, haceDias(1), [{ cod: 'PE-2', desc: 'PALETA', q: 1, v: 50 }], { tipo_comprobante: 'E' });

    await admin.raw('REFRESH MATERIALIZED VIEW analytics.mv_supplier_invoice_application');
  }, 120000);

  afterAll(async () => {
    if (admin) {
      const cfdis = admin('fiscal.cfdis').where({ source: FUENTE }).select('id');
      await admin('commercial.supplier_delivery_notice_lines').whereIn('notice_id', admin('commercial.supplier_delivery_notices').whereIn('cfdi_id', cfdis).select('id')).del();
      await admin('commercial.supplier_delivery_notices').whereIn('cfdi_id', admin('fiscal.cfdis').where({ source: FUENTE }).select('id')).del();
      await admin('fiscal.cfdis').where({ source: FUENTE }).del();
      for (const t of ['kdm2', 'kdm1', 'kdii', 'kdxd']) await admin(`kepler_ods.${t}`).where({ sucursal: SUC }).del();
      await admin('kepler_ods.kdxd').where({ sucursal: SUC2, c2: PRV }).del();
      await admin.raw('REFRESH MATERIALIZED VIEW analytics.mv_supplier_invoice_application');
      await admin.destroy();
    }
    if (knex) await knex.destroy();
  });

  let avisoId = '';

  it('la historia REAL aprendió de la compra anterior (si no, todo lo demás mide otra cosa)', async () => {
    const h = await admin('commercial.v_supplier_item_code_history').where({ proveedor_rfc: RFC }).orderBy('codigo_proveedor')
      .select('codigo_proveedor', 'sku', 'estable', admin.raw('factor_kepler::float8 AS f'));
    expect(h).toEqual([
      { codigo_proveedor: 'PE-1101', sku: 'PQ149-A', estable: true, f: 24 },
      { codigo_proveedor: 'PE-2', sku: 'PQ149-B', estable: true, f: 1 },
    ]);
  });

  it('proponer: el proveedor por el RFC, sólo la OC abierta, lo pendiente en cajas y cada concepto con su renglón o su motivo', async () => {
    const p = await svc.propuesta(NUEVA, SUC, undefined);
    expect(p.supplier_code).toBe(PRV);
    expect(p.supplier_candidates).toEqual([{ supplier_code: PRV, name: 'PROVEEDOR DE PRUEBA', has_open_oc: true }]);
    expect(p.live_notice_id).toBeNull();
    // Sólo la OC parcial: ni la de 200 días, ni la terminada, ni la del otro proveedor.
    expect([...new Set(p.oc_lines.map((r) => r.folio))]).toEqual([OC1]);
    // 10 cajas pedidas − 48 piezas = 2 cajas recibidas (el vale cancelado no cuenta) → 8 pendientes.
    expect(p.oc_lines[0]).toMatchObject({ renglon: 1, ordered_quantity: 10, received_quantity: 2, in_transit_quantity: 0, pending_quantity: 8 });
    expect(p.lines.map((l) => [l.concepto, l.state, l.oc_line?.renglon ?? null])).toEqual([
      [1, 'cuadra', 1], [2, 'precio_distinto', 2], [3, 'sin_equivalencia', null], [4, 'sin_codigo', null],
    ]);
    expect(p.lines[0]).toMatchObject({ supplier_item_code: 'PE-1101', invoiced_quantity: 5, oc_quantity: 5, kepler_factor: 24, pending_before: 8,
      scale: { side: 'oc_en_unidad_mayor', factor: 24 }, comparison: 'igual', amount_before_tax: 1200 });
    expect(p.lines[0].invoiced_price_before_tax).toBeCloseTo(10, 6);
    expect(p.lines[1]).toMatchObject({ comparison: 'sube', oc_quantity: 12 });
    expect(p.passes_alone).toBe(false);
    expect(p.notes).toEqual([]);
  });

  it('confirmar con el payload de la pantalla: guarda la decisión de cada concepto, quién ligó y lo en camino', async () => {
    const a = await svc.confirmar(yo, pedido());
    avisoId = a.id;
    expect(a).toMatchObject({ status: 'confirmado', sucursal: SUC, supplier_code: PRV, created_by: 'prueba_aviso', passes_alone: false });
    expect(a.invoice.uuid).toBe(NUEVA);
    expect(a.lines.map((l) => [l.concepto, l.state, l.linked_by, l.oc_quantity])).toEqual([
      [1, 'cuadra', 'propuesta', 5], [2, 'precio_distinto', 'propuesta', 12], [3, 'cuadra', 'persona', 3], [4, 'sin_codigo', 'propuesta', null],
    ]);
    expect(a.lines[0]).toMatchObject({ description: 'GOMITA ENCHILADA 24/100G', pending_before: 8, kepler_factor: 24, oc_line: { subtipo: '1', folio: OC1, renglon: 1 } });
    // [PQ.151] el producto y la unidad del renglón de OC, leídos de Kepler; sin liga, no vienen.
    expect(a.lines.map((l) => [l.oc_name ?? null, l.oc_unit ?? null])).toEqual([
      ['PRODUCTO PQ149-A', 'PZA'], ['PRODUCTO PQ149-B', 'PZA'], ['PRODUCTO PQ149-C', 'PZA'], [null, null],
    ]);
    expect(a.lines[0].oc_price_equivalent_before_tax).toBeCloseTo(10, 6);
    const camino = await admin('commercial.v_supplier_delivery_in_transit').where({ sucursal: SUC }).orderBy('oc_renglon')
      .select('oc_renglon', admin.raw('in_transit_quantity::float8 AS q'));
    expect(camino).toEqual([{ oc_renglon: 1, q: 5 }, { oc_renglon: 2, q: 12 }, { oc_renglon: 3, q: 3 }]);
  });

  it('ver: el mismo aviso; con otro tenant no existe (RLS)', async () => {
    const a = await svc.ver(avisoId);
    expect(a.lines).toHaveLength(4);
    await expect(svcOtroTenant.ver(avisoId)).rejects.toMatchObject({ status: 404 });
    await expect(svcOtroTenant.propuesta(NUEVA, SUC, undefined)).rejects.toMatchObject({ status: 404 });
  });

  it('lo comprometido ya no está para la siguiente factura: 5 cajas contra las 3 que quedan exceden', async () => {
    const p = await svc.propuesta(SEGUNDA, SUC, undefined);
    expect(p.oc_lines[0]).toMatchObject({ in_transit_quantity: 5, pending_quantity: 3 });
    expect(p.lines[0]).toMatchObject({ state: 'excede_pendiente', pending_before: 3 });
    const otra = await svc.propuesta(NUEVA, SUC, undefined);
    expect(otra.live_notice_id).toBe(avisoId);
    expect(otra.notes[0]).toMatch(/ya tiene un aviso confirmado/);
  });

  it('la misma factura otra vez: 409', async () => {
    await expect(svc.confirmar(yo, pedido())).rejects.toMatchObject({ status: 409 });
  });

  it('cancelar con motivo: no borra, sale de en camino y libera la factura; dos veces es 409, sin motivo 400', async () => {
    await expect(svc.cancelar(yo, avisoId, { reason: 'corto' })).rejects.toMatchObject({ status: 400 });
    const c = await svc.cancelar(yo, avisoId, { reason: 'El proveedor no surte esta semana' });
    expect(c).toMatchObject({ status: 'cancelado', cancelled_by: 'prueba_aviso', cancel_reason: 'El proveedor no surte esta semana' });
    expect(await admin('commercial.v_supplier_delivery_in_transit').where({ sucursal: SUC })).toEqual([]);
    expect((await svc.propuesta(SEGUNDA, SUC, undefined)).lines[0]).toMatchObject({ state: 'cuadra', pending_before: 8 });
    await expect(svc.cancelar(yo, avisoId, { reason: 'Otra vez por error' })).rejects.toMatchObject({ status: 409 });
    expect(await admin('commercial.supplier_delivery_notice_lines').where({ notice_id: avisoId })).toHaveLength(4);
  });

  it('dos personas confirman la misma factura a la vez: una entra y la otra recibe 409', async () => {
    const r = await Promise.allSettled([svc.confirmar(yo, pedido()), svc.confirmar({ userId: 'u2', username: 'otra_persona' }, pedido())]);
    expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((r.find((x) => x.status === 'rejected') as PromiseRejectedResult).reason).toMatchObject({ status: 409 });
    expect(await admin('commercial.supplier_delivery_notices').where({ status: 'confirmado' })
      .whereIn('cfdi_id', admin('fiscal.cfdis').where({ uuid: NUEVA }).select('id'))).toHaveLength(1);
  });

  it('negativas: cada una con su 400 y su motivo, sin escribir nada', async () => {
    const antes = Number((await admin('commercial.supplier_delivery_notices').count('* as n'))[0].n);
    await expect(svc.confirmar(yo, pedido({ uuid: SEGUNDA, supplier_code: OTRO_PRV, lines: [{ concepto: 1, oc_line: null }] })))
      .rejects.toMatchObject({ status: 400, message: expect.stringMatching(/no lleva al proveedor/) });
    await expect(svc.confirmar(yo, pedido({ uuid: SEGUNDA, lines: [{ concepto: 1, oc_line: { subtipo: '1', folio: `O${sufijo}`, renglon: 1 } }] })))
      .rejects.toMatchObject({ status: 400, message: expect.stringMatching(/no es de las OC abiertas/) });
    await expect(svc.confirmar(yo, pedido({ uuid: SEGUNDA, lines: [{ concepto: 2, oc_line: null }] })))
      .rejects.toMatchObject({ status: 400, message: expect.stringMatching(/Falta decir qué pasa con el concepto 1/) });
    await expect(svc.propuesta(CANCELADA_SAT, SUC, undefined)).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/cancelada/) });
    await expect(svc.propuesta(EGRESO, SUC, undefined)).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/no es de ingreso/) });
    await expect(svc.propuesta(uuidNuevo(), SUC, undefined)).rejects.toMatchObject({ status: 404 });
    await expect(svc.propuesta(NUEVA, '85', undefined)).rejects.toMatchObject({ status: 403 });
    expect(Number((await admin('commercial.supplier_delivery_notices').count('* as n'))[0].n)).toBe(antes);
  });

  // ── Lo que encontró la revisión independiente del PR (y lo que salió al escribir su prueba) ──

  it('sin la historia calculada: el proveedor sale UNA vez aunque kdxd lo traiga por sucursal, y la propuesta no truena', async () => {
    await admin('kepler_ods.kdxd').insert({ sucursal: SUC2, c2: PRV, c10: RFC });
    await admin.raw('REFRESH MATERIALIZED VIEW analytics.mv_supplier_invoice_application WITH NO DATA');
    try {
      const p = await svc.propuesta(SEGUNDA, SUC, undefined);
      expect(p.supplier_candidates).toEqual([{ supplier_code: PRV, name: 'PROVEEDOR DE PRUEBA', has_open_oc: true }]);
      expect(p.supplier_code).toBe(PRV);
      expect(p.lines[0]).toMatchObject({ state: 'sin_equivalencia', oc_line: null });
      expect(p.notes.join(' ')).toMatch(/no hay equivalencias aprendidas/);
    } finally {
      await admin.raw('REFRESH MATERIALIZED VIEW analytics.mv_supplier_invoice_application');
      await admin('kepler_ods.kdxd').where({ sucursal: SUC2, c2: PRV }).del();
    }
  });

  it('un concepto SIN código lo liga la persona con su factor; el motivo de cancelar se cuenta en caracteres, como en la base', async () => {
    const TERCERA = uuidNuevo();
    await factura(TERCERA, haceDias(1), [{ cod: null, desc: 'PALETA SIN CLAVE', q: 2, v: 30 }]);
    expect((await svc.propuesta(TERCERA, SUC, undefined)).lines[0]).toMatchObject({ state: 'sin_codigo', oc_line: null });
    const a = await svc.confirmar(yo, {
      uuid: TERCERA, sucursal: SUC, supplier_code: PRV, lines: [{ concepto: 1, oc_line: { subtipo: '1', folio: OC1, renglon: 3 }, kepler_factor: 1 }],
    });
    expect(a.lines.map((l) => [l.state, l.linked_by, l.oc_quantity, l.kepler_factor])).toEqual([['cuadra', 'persona', 2, 1]]);
    // Cinco emojis: 10 unidades para JS, 5 caracteres para Postgres → 400 en el servicio, no 500 en la base.
    await expect(svc.cancelar(yo, a.id, { reason: '👍👍👍👍👍' })).rejects.toMatchObject({ status: 400 });
    // Y si algo así llega a la base, su CHECK sale como «inválida» (400), no como error crudo (red de seguridad del repo).
    await expect(new TenantKnexService(knex, ctxDe(T)).run((trx: Knex.Transaction) => cancelarEnLaBase(trx, T, yo, a.id, '👍👍👍👍👍')))
      .rejects.toMatchObject({ tipo: 'invalida' });
    expect((await svc.cancelar(yo, a.id, { reason: 'Prueba: el proveedor la mandó por error' })).status).toBe('cancelado');
  });

  // ── `[PQ.151]` la pantalla: las facturas de la OC, evaluar sin guardar y el XML ──

  it('[PQ.151] las facturas del proveedor: 15 días, la más nueva primero, con su aviso vivo y si Kepler ya la aplicó', async () => {
    // Una factura que Kepler YA aplicó (su X-A-20 con el mismo total, liga rfc_total de PQ.150), otra de otro RFC y una vieja.
    const APLICADA = uuidNuevo();
    const fAp = haceDias(3);
    const totalAp = await factura(APLICADA, fAp, [{ cod: 'APL-1', desc: 'CARAMELO', q: 7, v: 13 }]);
    await admin('kepler_ods.kdm1').insert(cab(20, `A${sufijo}`, fAp, { c16: totalAp }));
    await admin('kepler_ods.kdm2').insert(ren(20, `A${sufijo}`, 1, 'PQ149-D', 7, 13));
    await factura(uuidNuevo(), haceDias(1), [{ cod: 'PE-2', desc: 'PALETA', q: 1, v: 50 }], { emisor_rfc: RFC_OTRO });
    await factura(uuidNuevo(), haceDias(16), [{ cod: 'PE-2', desc: 'PALETA', q: 1, v: 50 }]);
    await admin.raw('REFRESH MATERIALIZED VIEW analytics.mv_supplier_invoice_application');

    const r = await svc.facturas(SUC, PRV);
    expect(r).toMatchObject({ sucursal: SUC, supplier_code: PRV, window_days: 15, truncated: false, applied_measured: true, notes: [] });
    const porUuid = new Map(r.invoices.map((f) => [f.uuid, f] as const));
    // Ni la cancelada en el SAT, ni la de egreso, ni la de otro RFC, ni la de 16 días, ni la de hace 60.
    expect(r.invoices).toHaveLength(4);
    expect([NUEVA, SEGUNDA, APLICADA].every((u) => porUuid.has(u))).toBe(true);
    expect(r.invoices.map((f) => f.invoice_date)).toEqual([...r.invoices.map((f) => f.invoice_date)].sort().reverse());
    expect(porUuid.get(NUEVA)?.notice).toMatchObject({ sucursal: SUC });
    // Sólo NUEVA tiene aviso VIVO: el de la tercera se canceló en la prueba anterior y ya no la cuenta como emparejada.
    expect(r.invoices.filter((f) => f.notice).map((f) => f.uuid)).toEqual([NUEVA]);
    expect(porUuid.get(NUEVA)?.applied).toBeNull();
    expect(porUuid.get(SEGUNDA)).toMatchObject({ notice: null, applied: null, concept_count: null, sat_status: 'vigente', issuer_rfc: RFC, issuer_rfc_in_kepler: true });
    expect(porUuid.get(APLICADA)?.applied).toEqual({ sucursal: SUC, folio: `A${sufijo}`, date: fAp });
    expect(porUuid.get(APLICADA)?.total_with_tax).toBeCloseTo(totalAp, 2);

    // Un proveedor sin RFC en Kepler ni aprendido: se dice por qué no hay lista, no se pinta vacía como si no tuviera.
    const nada = await svc.facturas(SUC, 'PQ149NADA');
    expect(nada.invoices).toEqual([]);
    expect(nada.notes.join(' ')).toMatch(/no tiene OC abiertas.*Kepler no tiene el RFC/);
    // Otro tenant no ve las facturas; otra sucursal, fuera de alcance.
    expect((await svcOtroTenant.facturas(SUC, PRV)).invoices).toEqual([]);
    await expect(svc.facturas('85', PRV)).rejects.toMatchObject({ status: 403 });
  });

  it('[PQ.151] evaluar: lo que daría confirmar, sin escribir — y un factor mal escrito se ve antes', async () => {
    const antes = Number((await admin('commercial.supplier_delivery_notices').count('* as n'))[0].n);
    const conLiga = (renglon: number, kepler_factor?: number) =>
      ({ uuid: SEGUNDA, sucursal: SUC, supplier_code: PRV, lines: [{ concepto: 1, oc_line: { subtipo: '1', folio: OC1, renglon }, kepler_factor }] });
    // La propuesta tal cual: 5 cajas contra las 3 que dejó el aviso vivo de NUEVA.
    const e = await svc.evaluar(conLiga(1));
    expect(e).toMatchObject({ errors: [], passes_alone: false });
    expect(e.lines.map((l) => [l.state, l.linked_by, l.oc_quantity, l.pending_before])).toEqual([['excede_pendiente', 'propuesta', 5, 3]]);
    // A otro producto sin factor: pide el factor, en SU concepto.
    expect((await svc.evaluar(conLiga(3))).errors).toEqual([{ concepto: 1, kind: 'pide_factor', message: expect.stringMatching(/di cuántas unidades/) }]);
    // Con un factor que no casa con el precio de la OC ($240 la caja contra $30): no cuadra, y se ve ANTES de confirmar.
    expect((await svc.evaluar(conLiga(3, 1))).lines[0]).toMatchObject({ state: 'otra_escala_sin_factor', linked_by: 'persona', oc_quantity: null });
    // Nada se escribió; con la factura que ya tiene aviso, 409 como al confirmar; fuera de alcance, 403.
    expect(Number((await admin('commercial.supplier_delivery_notices').count('* as n'))[0].n)).toBe(antes);
    await expect(svc.evaluar(pedido())).rejects.toMatchObject({ status: 409 });
    await expect(svc.evaluar({ ...conLiga(1), sucursal: '85' })).rejects.toMatchObject({ status: 403 });
  });

  it('[PQ.151] el XML de la factura, tal como lo guarda la Suite; sólo de las del proveedor, y de una que no es recibida de ingreso, 404', async () => {
    const x = await svc.xml(NUEVA, SUC, PRV);
    expect(x.xml).toContain('NoIdentificacion="pe-1101"');
    expect(x.nombre).toMatch(new RegExp(`^${RFC}_.*${NUEVA}\\.xml$`));
    // Con la llave de avisos no se baja el XML de cualquier factura: la de PRV no es del otro proveedor (revisión del PR).
    await expect(svc.xml(NUEVA, SUC, OTRO_PRV)).rejects.toMatchObject({ status: 404 });
    await expect(svc.xml(EGRESO, SUC, PRV)).rejects.toMatchObject({ status: 404 });
    await expect(svc.xml(uuidNuevo(), SUC, PRV)).rejects.toMatchObject({ status: 404 });
    await expect(svcOtroTenant.xml(NUEVA, SUC, PRV)).rejects.toMatchObject({ status: 404 });
  });

  it('[PQ.151] una factura que entra por un RFC que la Suite aprendió (liga «folio + total») dice que no es el RFC de Kepler', async () => {
    // Otra razón social: el proveedor factura con RFC_Y, que Kepler no tiene. La liga de PQ.150 la une a su aplicación por
    // folio y total (sin RFC), y con eso RFC_Y entra a la lista del proveedor. Medido en prod: 33 de 295 facturas de 15 días.
    const RFC_Y = 'CCC010101CCC';
    const LIGADA = uuidNuevo(); const OTRA = uuidNuevo();
    const f = haceDias(2);
    const total = await factura(LIGADA, f, [{ cod: 'Y-1', desc: 'DULCE', q: 3, v: 41 }], { emisor_rfc: RFC_Y, folio: '987654' });
    await factura(OTRA, haceDias(1), [{ cod: 'Y-2', desc: 'DULCE', q: 1, v: 17 }], { emisor_rfc: RFC_Y });
    await admin('kepler_ods.kdm1').insert(cab(20, `Y${sufijo}`, f, { c16: total, c11: '987654' }));
    await admin('kepler_ods.kdm2').insert(ren(20, `Y${sufijo}`, 1, 'PQ149-Y', 3, 41));
    await admin.raw('REFRESH MATERIALIZED VIEW analytics.mv_supplier_invoice_application');
    const liga = await admin('analytics.mv_supplier_invoice_application').where({ cfdi_uuid: LIGADA }).first('metodo', 'proveedor_code');
    expect(liga).toEqual({ metodo: 'folio_total', proveedor_code: PRV });   // control: la liga existe y es la que se quería
    const r = await svc.facturas(SUC, PRV);
    const de = (u: string) => r.invoices.find((x) => x.uuid === u);
    expect(de(OTRA)).toMatchObject({ issuer_rfc: RFC_Y, issuer_rfc_in_kepler: false, applied: null });
    expect(de(LIGADA)).toMatchObject({ issuer_rfc: RFC_Y, issuer_rfc_in_kepler: false, applied: { folio: `Y${sufijo}` } });
    expect(de(SEGUNDA)?.issuer_rfc_in_kepler).toBe(true);
  });
});
