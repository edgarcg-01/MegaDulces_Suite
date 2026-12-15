/**
 * ⭐⭐ `[ICR.T0]` Prueba de **INTEGRACIÓN** contra Postgres real de lo que T0 cambió en las
 * escrituras del conteo:
 *
 *  1. `advance-pass {forzar:true}` — **NEGATIVA:** sin motivo se rechaza y el folio NO se mueve;
 *     con motivo avanza y el motivo queda ESCRITO en el folio, junto con lo que el sistema ya
 *     sabía (quién, de qué fase a cuál, cuántos faltaban y en qué racks). **Dos supervisores a la
 *     vez** (dos conexiones de verdad) dejan UN solo avance y UNA sola línea.
 *  2. `cancel` — **NEGATIVA:** sin motivo (o uno demasiado corto) se rechaza y el folio sigue
 *     vivo; con motivo se cancela y queda en `notes`; cancelar otra vez → 409 y la nota no se repite.
 *  3. ⭐ **La cadena completa del reparto** (lo que la primera entrega no ejerció): abrir el folio →
 *     agregar personas → la contadora captura en SU anaquel → se ACEPTA. Y **NEGATIVA:** repartir
 *     por rack (`generate-teams` / `aisle-teams`) → 409 sin escribir nada.
 *
 * Regla 13 del repo: un endpoint que escribe no está probado hasta que una prueba lo ejerce contra
 * una base real. Mismo arnés que `inventory-rack-queue.it.spec.ts`.
 *
 * ⚠️ A diferencia de `inventory-count.escrituras.it.spec.ts` (todo en una transacción revertida),
 * acá cada llamada COMMITEA: la prueba de dos supervisores a la vez necesita dos transacciones que
 * se vean entre sí. Todo lo creado se borra en `afterAll`, acotado a lo que esta suite creó.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el
 * `system_identifier`). Sin la variable se salta y lo DICE.
 */
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { InventoryCountService } from './inventory-count.service';
import { InventoryTeamService } from './inventory-team.service';
import { asegurarVistasDelCorte, quitarVistasDelCorte } from './libro-del-corte.arnes-it';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.T0] NO MEDIDO: sin TP_IT_DB el motivo de avanzar/cancelar y la cadena reparto→captura no se ejercen contra base real.');

suite('[ICR.T0] Motivo escrito y cadena reparto→captura, contra Postgres real', () => {
  let knex: Knex;
  /** `[ICR.Z0.1]` Lo que el arnés del corte creó (para quitarlo al final). */
  let vistasDelCorte: string[] = [];
  const folios: string[] = [];
  const almacenes: string[] = [];
  const ubicaciones: string[] = [];
  const pasillosViejos: string[] = [];
  const productos: string[] = [];
  const marcas: string[] = [];
  const quien: Record<string, string> = {};

  const sufijo = () => Math.random().toString(36).slice(2, 9);

  const tkComo = () => ({
    run: <T>(fn: (t: Knex.Transaction) => Promise<T>) =>
      knex.transaction(async (trx) => {
        await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
        return fn(trx);
      }),
  });
  const ctxDe = (uid: string, username: string) => ({
    requireTenantId: () => M,
    get: () => ({ tenantId: M, userId: uid, username }),
  });
  /** El servicio real; el monitor en vivo es el único doble (no hay socket en la prueba). */
  const conteo = (corto: string) =>
    new InventoryCountService(
      tkComo() as never,
      ctxDe(quien[corto], `icrt0_${corto}`) as never,
      { emitFolioEvent: () => undefined } as never,
    );
  const equipos = (corto: string) => new InventoryTeamService(tkComo() as never, ctxDe(quien[corto], `icrt0_${corto}`) as never);

  async function persona(corto: string): Promise<string> {
    const username = `icrt0_${corto}_${sufijo()}`;
    const [u] = await knex('identity.users')
      .insert({ tenant_id: M, username, nombre: username, password_hash: 'x', role_name: 'admin', activo: true })
      .returning('id');
    quien[corto] = u.id as string;
    return u.id as string;
  }

  async function almacen(): Promise<string> {
    const s = sufijo();
    const [w] = await knex('commercial.warehouses')
      .insert({ tenant_id: M, code: `IT0${s}`.slice(0, 10), name: `ICR.T0 ${s}` })
      .returning('id');
    almacenes.push(w.id as string);
    return w.id as string;
  }

  /** Una ubicación del catálogo REAL (fase UB). Cada (pasillo, rack) distinto es un rack de la vista. */
  async function ubicacion(wh: string, pasillo: string, rack: number, nivel: number, orden: number): Promise<string> {
    const code = `T${pasillo}${String(rack).padStart(2, '0')}${nivel}`;
    const [b] = await knex('commercial.warehouse_bins')
      .insert({ tenant_id: M, warehouse_id: wh, code, familia: 'ubicacion', zona: 'T', pasillo, rack, nivel, tipo: 'surtido', pick_sequence: orden })
      .returning('id');
    ubicaciones.push(b.id as string);
    return b.id as string;
  }

  /**
   * Un folio sembrado a mano (para los caminos de avanzar y cancelar, que no dependen de la siembra).
   *
   * ⛔ `[ICR.13+13.O5]` `tipo`: desde `[ICR.Z1.24]` (2-dic) un folio TOTAL (`full`) termina su vuelta por
   * ANAQUELES cerrados, y el avance producto por producto —la lista de lo que falta con su ubicación y la
   * línea «[Avance forzado] … N producto(s) sin contar»— quedó sólo en los CÍCLICOS. Las pruebas que fijan
   * ese avance piden `cycle`; las demás siguen con el total.
   */
  async function folio(wh: string, opts: { status?: string; blind?: boolean; tipo?: 'full' | 'cycle' } = {}): Promise<string> {
    const [f] = await knex('commercial.inventory_counts')
      .insert({
        tenant_id: M,
        warehouse_id: wh,
        folio: `ICRT0-${sufijo()}`,
        type: opts.tipo ?? 'full',
        status: opts.status ?? 'counting',
        blind_double_count: opts.blind !== false,
        notes: 'Conteo total de prueba',
      })
      .returning('id');
    folios.push(f.id as string);
    return f.id as string;
  }

  async function renglon(countId: string, aisleId: string | null, contado: number | null): Promise<void> {
    await knex('commercial.inventory_count_items').insert({
      tenant_id: M,
      count_id: countId,
      product_sku: `ICRT0-${sufijo()}`,
      aisle_id: aisleId,
      expected_qty: 10,
      count_1: contado,
      status: contado == null ? 'pending' : 'counted',
    });
  }

  /** Un producto real del catálogo (la ubicación se asigna por `product_id`). */
  async function producto(): Promise<string> {
    if (!marcas.length) {
      const [m] = await knex('catalog.brands').insert({ tenant_id: M, nombre: `ICR.T0 ${sufijo()}` }).returning('id');
      marcas.push(m.id as string);
    }
    const [p] = await knex('catalog.products')
      .insert({ tenant_id: M, brand_id: marcas[0], nombre: `ICR.T0 producto ${sufijo()}`, sku: `T0${sufijo()}` })
      .returning('id');
    productos.push(p.id as string);
    return p.id as string;
  }

  /** Asigna un producto a una ubicación, como lo hace la captura de `/almacen/ubicaciones`. */
  async function ubicar(wh: string, productId: string, binId: string): Promise<void> {
    await knex('commercial.bin_assignments').insert({
      tenant_id: M, warehouse_id: wh, product_id: productId, bin_id: binId, presentacion: 1, papel: 'exhibicion_tienda',
    });
  }

  /** Un renglón del folio por `product_id` (SIN rack: así nace desde T0). Devuelve el producto. */
  async function renglonDe(countId: string, productId: string, contado: number | null): Promise<string> {
    await knex('commercial.inventory_count_items').insert({
      tenant_id: M, count_id: countId, product_id: productId, expected_qty: 10, count_1: contado,
      status: contado == null ? 'pending' : 'counted',
    });
    return productId;
  }

  const leerFolio = (id: string) =>
    knex('commercial.inventory_counts').where({ id }).first('status', 'current_pass', 'notes', 'updated_by', 'closed_at');
  const asignaciones = (countId: string) =>
    knex('commercial.inventory_count_assignments').where({ count_id: countId }).orderBy(['assignment_role', 'user_id']).select('user_id', 'assignment_role', 'aisle_id');

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 6 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === PROD_SYSTEM_ID) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');

    // La vista de racks reales (`[ICR.M8b]`) y lo que necesita debajo. Si la base ya la tiene
    // (el CI corre todas las migraciones al levantarla), no se toca nada.
    const { rows: vista } = await knex.raw(`SELECT to_regclass('commercial.v_warehouse_racks') AS v`);
    if (!vista[0].v) {
      const { rows: yaTieneUnidad } = await knex.raw(
        `SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'commercial' AND table_name = 'inventory_count_items'
            AND column_name = 'count_1_unit'`,
      );
      if (!yaTieneUnidad.length) await migUp(MIG('20261127102512_ic_f24_unidad_del_conteo.js'), knex);
      await migUp(MIG('20261127171256_icr_m3_captura_por_rack_en_la_bitacora.js'), knex);
      await migUp(MIG('20261127181143_icr_m8_cola_de_racks.js'), knex);
      await migUp(MIG('20261130122553_icr_m8_cola_sobre_ubicaciones_reales.js'), knex);
    }
    // `submitCount` lee la ubicación del producto de esta vista (`[IC.UB1]`)…
    const { rows: ubic } = await knex.raw(`SELECT to_regclass('commercial.v_product_bin_location') AS v`);
    if (!ubic[0].v) await migUp(MIG('20261127150434_icr_c0_v_product_bin_location.js'), knex);
    // …y escribe la procedencia del factor declarado (`[ICR.M44]`).
    const { rows: conProcedencia } = await knex.raw(
      `SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'commercial' AND table_name = 'inventory_count_scan_log' AND column_name = 'unit_source'`,
    );
    if (!conProcedencia.length) await migUp(MIG('20261201134131_icr_m44_procedencia_del_factor_declarado.js'), knex);

    // `[ICR.Z0.1]` Un folio TOTAL se siembra del libro con negativos y guarda su hora de corte: si la
    // base no trae la columna ni las vistas (sus migraciones se omiten sin las vecinas de prod), se
    // ponen aquí; las vistas se quitan en el afterAll (esta suite commitea y limpia a mano).
    const { rows: conCorte } = await knex.raw(
      `SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'commercial' AND table_name = 'inventory_counts' AND column_name = 'cut_at'`,
    );
    if (!conCorte.length) await knex.transaction((t) => migUp(MIG('20261202000453_icr_z0_corte_y_capitan_del_folio_total.js'), t));
    vistasDelCorte = await asegurarVistasDelCorte(knex);

    for (const n of ['sup', 'sup2', 'ana', 'beto']) await persona(n);
  }, 120_000);

  afterAll(async () => {
    if (!knex) return;
    if (folios.length) {
      await knex('commercial.inventory_count_scan_log').whereIn('count_id', folios).del();
      await knex('commercial.inventory_count_assignments').whereIn('count_id', folios).del();
      await knex('commercial.inventory_count_items').whereIn('count_id', folios).del();
      await knex('commercial.inventory_counts').whereIn('id', folios).del();
    }
    if (almacenes.length) await knex('commercial.stock').whereIn('warehouse_id', almacenes).del();
    // `trg_rebalance_stock_lots` (en `commercial.stock`) crea lotes al insertar la existencia.
    if (productos.length) await knex('commercial.stock_lots').whereIn('product_id', productos).del();
    if (almacenes.length) await knex('commercial.bin_assignments').whereIn('warehouse_id', almacenes).del();
    if (productos.length) await knex('catalog.products').whereIn('id', productos).del();
    if (marcas.length) await knex('catalog.brands').whereIn('id', marcas).del();
    if (ubicaciones.length) await knex('commercial.warehouse_bins').whereIn('id', ubicaciones).del();
    if (pasillosViejos.length) await knex('commercial.warehouse_aisles').whereIn('id', pasillosViejos).del();
    if (almacenes.length) await knex('commercial.warehouses').whereIn('id', almacenes).del();
    if (Object.keys(quien).length) await knex('identity.users').whereIn('id', Object.values(quien)).del();
    await quitarVistasDelCorte(knex, vistasDelCorte);
    await knex.destroy();
  });

  // ───────────────────────────────────────────────────────────────────────────────────────
  // 1. Avanzar igual
  // ───────────────────────────────────────────────────────────────────────────────────────
  it('⛔ NEGATIVA: forzar SIN motivo se rechaza y el folio NO se mueve', async () => {
    const wh = await almacen();
    const rack = await ubicacion(wh, 'A', 1, 1, 1);
    const f = await folio(wh);
    await renglon(f, rack, 5);
    await renglon(f, rack, null);
    const antes = await leerFolio(f);

    await expect(conteo('sup').advancePass(f, { forzar: true })).rejects.toThrow(BadRequestException);
    await expect(conteo('sup').advancePass(f, { forzar: true, motivo: 'corto' })).rejects.toThrow(BadRequestException);

    const despues = await leerFolio(f);
    expect(Number(despues.current_pass)).toBe(Number(antes.current_pass));
    expect(despues.status).toBe('counting');
    expect(despues.notes).toBe('Conteo total de prueba'); // ni una letra escrita

    // CONTROL: sin forzar, el 409 de siempre con la lista de lo que falta.
    await expect(conteo('sup').advancePass(f)).rejects.toMatchObject({ response: { code: 'FASE_INCOMPLETA' } });
  });

  it('⭐ forzar CON motivo avanza, y el motivo queda en el folio con lo que el sistema ya sabía', async () => {
    const wh = await almacen();
    // La ubicación por la vía REAL: asignaciones de producto (`bin_assignments`) sobre ubicaciones
    // (`warehouse_bins`), que es lo que lee `v_product_bin_location`. Nada de `items.aisle_id`.
    const binA = await ubicacion(wh, 'A', 1, 1, 1);
    const binB = await ubicacion(wh, 'B', 2, 1, 3);
    const f = await folio(wh, { tipo: 'cycle' }); // el avance producto por producto vive en el cíclico
    const contado = await producto();
    await ubicar(wh, contado, binA);
    await renglonDe(f, contado, 5);
    // Cuentas distintas (4, 3, 2) a propósito: un empate lo desempata la collation de la base.
    for (let i = 0; i < 2; i++) await ubicar(wh, await renglonDe(f, await producto(), null), binA); // pasillo T-A
    for (let i = 0; i < 3; i++) await ubicar(wh, await renglonDe(f, await producto(), null), binB); // pasillo T-B
    for (let i = 0; i < 4; i++) await renglonDe(f, await producto(), null); // sin ubicación, de verdad
    // Uno de los de T-A está TAMBIÉN en T-B: se cuenta en el primero al caminar y se dice.
    const enDos = (await knex('commercial.inventory_count_items as i')
      .join('commercial.bin_assignments as a', 'a.product_id', 'i.product_id')
      .where({ 'i.count_id': f, 'a.bin_id': binA })
      .whereNull('i.count_1')
      .first('i.product_id')) as { product_id: string };
    await ubicar(wh, enDos.product_id, binB);

    // La lista del 409 dice los códigos REALES (los dos, si está en dos lugares) o «sin ubicación».
    const e409 = await conteo('sup').advancePass(f).catch((e: ConflictException) => e.getResponse() as Record<string, unknown>);
    const lista = (e409 as { faltantes: { rack: string; tramos: number }[] }).faltantes;
    expect((e409 as { fase: number }).fase).toBe(1);
    expect(lista).toHaveLength(9);
    expect(lista.filter((x) => x.rack === 'sin ubicación')).toHaveLength(4);
    expect(lista.filter((x) => x.rack === 'TA011')).toHaveLength(1);
    expect(lista.filter((x) => x.rack === 'TB021')).toHaveLength(3);
    expect(lista.filter((x) => x.rack === 'TA011 · TB021' && x.tramos === 2)).toHaveLength(1);
    expect(lista.some((x) => /anaquel/.test(x.rack))).toBe(false);

    const r = await conteo('sup').advancePass(f, {
      forzar: true,
      motivo: '  se acabó el turno,\n los recuenta mañana Beto  ',
      desde_fase: 1,
    });
    expect(r).toEqual({ current_pass: 2, status: 'counting', next: 'count_pass_2' });

    const fila = await leerFolio(f);
    expect(Number(fila.current_pass)).toBe(2);
    expect(fila.updated_by).toBe(quien['sup']);
    const notas = String(fila.notes);
    // La descripción original se conserva y el salto va en su propia línea.
    expect(notas.startsWith('Conteo total de prueba\n[Avance forzado] ')).toBe(true);
    expect(notas).toContain('Fase 1 → fase 2 con 9 producto(s) sin contar');
    // Los pasillos salen solos, del catálogo real de ubicaciones, ordenados por cuántos faltan; el
    // que está en dos pasillos se dice, y lo que no tiene ubicación se declara como tal.
    expect(notas).toContain('faltaban por pasillo: sin ubicación ×4, T-B ×3, T-A ×2; 1 están en más de un pasillo)');
    expect(notas).toContain('icrt0_sup');
    expect(notas).toMatch(/· \d{4}-\d{2}-\d{2} \d{2}:\d{2} ·/);
    // El salto de línea del motivo pasa a UN espacio; los espacios de en medio no se tocan.
    expect(notas).toContain('Motivo: se acabó el turno,  los recuenta mañana Beto');
    expect(notas.split('\n')).toHaveLength(2);

    // Consultable sin migración: así lo encuentra quien audita.
    const { rows } = await knex.raw(
      `SELECT count(*)::int AS n FROM commercial.inventory_counts WHERE id = ? AND notes LIKE '%[Avance forzado]%'`,
      [f],
    );
    expect(rows[0].n).toBe(1);
  });

  it('⛔ DOS supervisores a la vez (dos conexiones): UN avance y UNA línea; el otro recibe 409', async () => {
    const wh = await almacen();
    const f = await folio(wh, { tipo: 'cycle' }); // la línea del avance forzado la escribe el cíclico
    await renglon(f, null, 5);
    await renglon(f, null, null);

    const intento = (corto: string) =>
      conteo(corto).advancePass(f, { forzar: true, motivo: `lo decide ${corto} a propósito`, desde_fase: 1 }).then(
        (ok) => ({ ok }),
        (err) => ({ err }),
      );
    const [a, b] = await Promise.all([intento('sup'), intento('sup2')]);

    const ganaron = [a, b].filter((x) => 'ok' in x);
    const perdieron = [a, b].filter((x) => 'err' in x) as { err: unknown }[];
    expect(ganaron).toHaveLength(1);
    expect(perdieron).toHaveLength(1);
    expect(perdieron[0].err).toBeInstanceOf(ConflictException);
    expect((perdieron[0].err as ConflictException).getResponse()).toMatchObject({ code: 'FASE_YA_AVANZO', current_pass: 2 });

    const fila = await leerFolio(f);
    expect(Number(fila.current_pass)).toBe(2); // NO llegó a revisión
    expect(fila.status).toBe('counting');
    expect(String(fila.notes).match(/\[Avance forzado\]/g)).toHaveLength(1);
  });

  // ───────────────────────────────────────────────────────────────────────────────────────
  // 2. Cancelar
  // ───────────────────────────────────────────────────────────────────────────────────────
  it('⛔ NEGATIVA: cancelar SIN motivo (o con uno de 3 letras) se rechaza y el folio sigue vivo', async () => {
    const wh = await almacen();
    const f = await folio(wh);

    await expect(conteo('sup').cancel(f, undefined, { soloSiEstaAbandonado: false })).rejects.toThrow(BadRequestException);
    await expect(conteo('sup').cancel(f, '   ', { soloSiEstaAbandonado: false })).rejects.toThrow(BadRequestException);
    await expect(conteo('sup').cancel(f, 'dup', { soloSiEstaAbandonado: false })).rejects.toThrow(BadRequestException);

    const fila = await leerFolio(f);
    expect(fila.status).toBe('counting');
    expect(fila.notes).toBe('Conteo total de prueba');
  });

  it('⭐ cancelar CON motivo cancela y lo guarda; cancelar OTRA VEZ → 409 y la nota no se repite', async () => {
    const wh = await almacen();
    const f = await folio(wh);
    const r = await conteo('sup').cancel(f, ' se abrió por error sobre el almacén equivocado ', {
      soloSiEstaAbandonado: false,
    });
    expect(r.status).toBe('cancelled');
    const fila = await leerFolio(f);
    expect(fila.status).toBe('cancelled');
    // `[ICR.R3d]` (D26, firmado por Edgar el 2026-12-15): el motivo queda en el historial de estados, con quién
    // y cuándo; las notas no cambian.
    expect(fila.notes).toBe('Conteo total de prueba');
    const ultimo = (await conteo('sup').getProgress(f)).historial.at(-1);
    expect(ultimo).toMatchObject({ a: 'cancelled', motivo: 'se abrió por error sobre el almacén equivocado' });
    expect(ultimo?.quien).toBeTruthy();

    await expect(conteo('sup2').cancel(f, 'otra vez por las dudas', { soloSiEstaAbandonado: false })).rejects.toThrow(
      ConflictException,
    );
    const despues = await leerFolio(f);
    expect(despues.notes).toBe(fila.notes);
    expect(new Date(despues.closed_at).getTime()).toBe(new Date(fila.closed_at).getTime());
  });

  // ───────────────────────────────────────────────────────────────────────────────────────
  // 3. La cadena del reparto: abrir → agregar personas → capturar en su anaquel
  // ───────────────────────────────────────────────────────────────────────────────────────
  it('⭐⭐ LA CADENA: abrir → agregar personas → la contadora captura en SU anaquel → se ACEPTA', async () => {
    const wh = await almacen();
    const r1 = await ubicacion(wh, 'A', 1, 1, 1);
    const r2 = await ubicacion(wh, 'A', 2, 1, 2);
    // Lo que trae una sucursal vieja: `commercial.stock` con el pasillo del catálogo MUERTO.
    const [viejo] = await knex('commercial.warehouse_aisles')
      .insert({ tenant_id: M, warehouse_id: wh, code: 'P-01', name: 'Pasillo de junio' })
      .returning('id');
    pasillosViejos.push(viejo.id as string);
    const [marca] = await knex('catalog.brands').insert({ tenant_id: M, nombre: `ICR.T0 ${sufijo()}` }).returning('id');
    marcas.push(marca.id as string);
    const [prod] = await knex('catalog.products')
      .insert({ tenant_id: M, brand_id: marca.id, nombre: `ICR.T0 producto ${sufijo()}`, sku: `T0${sufijo()}` })
      .returning('id');
    productos.push(prod.id as string);
    await knex('commercial.stock').insert({ tenant_id: M, warehouse_id: wh, product_id: prod.id, quantity: 12, aisle_id: viejo.id });

    // 1) Abrir, como la pantalla del supervisor.
    const abierto = await conteo('sup').openCount({ warehouse_id: wh, recount_threshold_pct: 0, recount_threshold_ack: true });
    folios.push(abierto.id);
    expect(abierto.expected_items).toBe(1);
    const [item] = await knex('commercial.inventory_count_items').where({ count_id: abierto.id }).select('aisle_id', 'expected_qty');
    // ⛔ El renglón nace SIN rack: el id viejo violaba la llave hacia `warehouse_bins` (23503).
    expect(item.aisle_id).toBeNull();

    // 2) Agregar personas al folio (sin rack), por su endpoint de siempre.
    await conteo('sup').setAssignments(abierto.id, 'counter', [quien['ana']]);

    // 3) Repartir por rack ya no existe: 409 y NADA escrito.
    const antes = await asignaciones(abierto.id);
    await expect(
      equipos('sup').setTeams(abierto.id, { teams: [{ aisle_id: r1, counter_ids: [quien['ana']] }] }),
    ).rejects.toMatchObject({ status: 409, response: { code: 'REPARTO_POR_COLA' } });
    await expect(equipos('sup').generate(abierto.id, { counter_ids: [quien['ana']] })).rejects.toMatchObject({ status: 409 });
    expect(await asignaciones(abierto.id)).toEqual(antes);
    expect(antes).toEqual([{ user_id: quien['ana'], assignment_role: 'counter', aisle_id: null }]);

    // 4) La contadora captura parada en SU anaquel, con el payload de la pantalla: se ACEPTA.
    const cap = await conteo('ana').submitCount(abierto.id, {
      product_id: prod.id as string,
      quantity: 7,
      scan_uuid: randomUUID(),
      capture_pass: 1,
      aisle_id: r1,
    } as never);
    expect(cap).toMatchObject({ slot: 'count_1', aisle_id: r1 });
    // …y en otro anaquel también: la cola, no el candado, decide dónde cuenta cada quien.
    await expect(
      conteo('ana').submitCount(abierto.id, { product_id: prod.id as string, quantity: 2, capture_pass: 1, aisle_id: r2 } as never),
    ).resolves.toMatchObject({ aisle_id: r2 });

    // CONTROL: quien NO está en el folio sigue sin poder contar (el opt-in de siempre, `[I.4]`).
    await expect(
      conteo('beto').submitCount(abierto.id, { product_id: prod.id as string, quantity: 1, capture_pass: 1, aisle_id: r1 } as never),
    ).rejects.toThrow(ForbiddenException);
  });

  it('⛔ el candado PA.4b NO aplica sin asignaciones con rack, aunque el renglón tenga uno — y sigue vivo si alguien las mete por fuera', async () => {
    const wh = await almacen();
    const r1 = await ubicacion(wh, 'C', 1, 1, 1);
    const r2 = await ubicacion(wh, 'C', 2, 1, 2);
    const f = await folio(wh);
    // Un renglón con rack (como lo deja la captura de un sobrante): el candado compararía contra él.
    const [it] = await knex('commercial.inventory_count_items')
      .insert({ tenant_id: M, count_id: f, product_id: knex.raw('gen_random_uuid()'), aisle_id: r1, expected_qty: 3, status: 'pending' })
      .returning(['id', 'product_id']);
    await conteo('sup').setAssignments(f, 'counter', [quien['ana']]);

    // Ana, asignada al folio SIN rack, captura en otro anaquel: se acepta.
    await expect(
      conteo('ana').submitCount(f, { product_id: it.product_id, quantity: 1, capture_pass: 1, aisle_id: r2 } as never),
    ).resolves.toMatchObject({ aisle_id: r2 });

    // ⛔ CONTROL de por qué importa el 409: una fila acotada a rack (lo que el tablero escribía)
    // ENCIENDE el candado, y a Ana la rechaza en un anaquel que no es «el suyo».
    await knex('commercial.inventory_count_assignments').where({ count_id: f }).del();
    await knex('commercial.inventory_count_assignments').insert({
      tenant_id: M, count_id: f, user_id: quien['ana'], assignment_role: 'counter', aisle_id: r2,
    });
    await expect(
      conteo('ana').submitCount(f, { product_id: it.product_id, quantity: 1, capture_pass: 1, aisle_id: r2 } as never),
    ).rejects.toThrow(/no pertenece a tu pasillo asignado/);
  });
});
