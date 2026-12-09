/**
 * ⭐⭐ `[ICR.Z1.18]` El buscador de productos DEL FOLIO contra Postgres real, en una transacción que se
 * revierte (arnés de `sin-nombre/sin-nombre.it.spec.ts`). El folio se abre por el camino REAL
 * (`openCount`) y la búsqueda entra por el método del servicio que llama el controlador.
 *
 *  1. «escobon mara» encuentra «PAL ESCOBON BLUE MARA /40» (palabras sueltas, en otro orden) y no
 *     trae el otro producto del folio.
 *  2. «escobn» lo encuentra por el escalón aproximado (trigramas), y lo dice (`aproximado`).
 *  3. Un producto FUERA del folio sale DESPUÉS de los del folio y marcado `fuera_del_folio`, por nombre y
 *     por SKU (`[ICR.13+13.BUSCA]`, 240236cd5: Edgar, 2026-12-08, «no limitemos el buscador… puede que haya
 *     movido producto»; antes esta prueba exigía lo contrario). ⛔ NEGATIVA: uno BORRADO del catálogo no sale.
 *  4. ⛔ NEGATIVA (ciego): la respuesta no trae NINGÚN campo de existencia, teórico, conteo ni
 *     precio, a ninguna profundidad; cada producto trae exactamente la lista blanca (más
 *     `fuera_del_folio: true` el que vino del catálogo).
 *  5. Con anaquel: sin texto, lista lo que el mapa pone en él; con texto, los suyos van primero, y lo
 *     del catálogo al final y nunca «en este anaquel».
 *  6. Por código: el código de barras de la CAJA encuentra el producto, con su presentación.
 *  7. `resolveProduct` (el otro consumidor de la consulta movida) sigue identificando por nombre.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que no sea prod (se compara el `system_identifier`).
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService } from './inventory-count.service';
import { asegurarVistasDelCorte } from './libro-del-corte.arnes-it';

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
if (!URL) console.log('[ICR.Z1.18] NO MEDIDO: sin TP_IT_DB el buscador del folio no se ejerce contra base real.');

/** Lo que NUNCA puede viajar al contador. Cualquier llave que contenga uno de estos pedazos falla. */
const PROHIBIDO = /expected|existen|stock|teoric|theoret|count_[0-9]|qty|cantidad|contad|price|precio|cost|kdil|on_hand|varian/i;

/** La lista blanca de cada producto. */
const LLAVES_PRODUCTO = ['barcode', 'en_este_anaquel', 'marca', 'nombre', 'por', 'presentaciones', 'product_id', 'sku'];

function llavesProfundas(v: unknown, out: string[] = []): string[] {
  if (Array.isArray(v)) v.forEach((x) => llavesProfundas(x, out));
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      out.push(k);
      llavesProfundas(x, out);
    }
  }
  return out;
}

suite('[ICR.Z1.18] buscador de productos del folio (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let marca = '';
  let sup = '';
  let n = 0;
  const sufijo = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
  const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
  const svc = () =>
    new InventoryCountService(
      tk as never,
      { requireTenantId: () => M, get: () => ({ tenantId: M, userId: sup, username: 'icr-z118' }) } as never,
      { emitFolioEvent: () => undefined } as never,
    );
  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;
  const tieneColumna = async (t: string, c: string) =>
    (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = ? AND column_name = ?`, [t, c])).rows.length > 0;

  interface Esc { folio: string; rack: Record<string, string>; p: Record<string, string>; sku: Record<string, string>; caja: string }
  let e: Esc;

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === PROD_SYSTEM_ID) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    // `[ICR.13+13.O3]` Antes exigía UNA base local (la de una laptop): en el CI y en otra máquina abortaba y las
    // pruebas salían SALTADAS, que se leían igual que verdes. La guarda es: host local (arriba) y no-prod (esta línea).
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    if (!(await existe('commercial.v_product_bin_location'))) await migUp(MIG('20261127150434_icr_c0_v_product_bin_location.js'), trx);
    if (!(await tieneColumna('inventory_count_scan_log', 'unit_source'))) await migUp(MIG('20261201134131_icr_m44_procedencia_del_factor_declarado.js'), trx);
    for (const m of [
      '20261202000315_icr_z1_2_rack_cerrado_vacio.js',
      '20261202000427_icr_z1_6_compuerta_recuentos_muestras_fuera_y_acta.js',
      '20261202000453_icr_z0_corte_y_capitan_del_folio_total.js',
      '20261202000639_icr_z1_14_la_captura_suma_y_se_deshace.js',
      '20261202005143_icr_z1_3_la_captura_lleva_el_nivel_y_el_mapa_se_completa.js',
    ])
      await migUp(MIG(m), trx);
    await asegurarVistasDelCorte(trx);
    if (!(await existe('analytics.v_erp_unit_cost')))
      await trx.raw(`CREATE VIEW analytics.v_erp_unit_cost AS SELECT NULL::uuid AS tenant_id, NULL::uuid AS warehouse_id, NULL::uuid AS product_id, NULL::numeric AS costo_unitario WHERE false`);
    const [u] = await trx('identity.users')
      .insert({ tenant_id: M, username: `icrz118_sup_${sufijo().toLowerCase()}`, nombre: 'Sup', password_hash: 'x', role_name: 'admin' })
      .returning('id');
    sup = u.id as string;
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.Z1.18 Marca' }).returning('id');
    marca = b.id as string;

    // ── El escenario: un almacén con dos anaqueles (TC06, TC07), dos productos en el folio y uno FUERA.
    const s = sufijo();
    const kc = `IZ${s}`.slice(0, 10);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `ICRB-${s}`, name: `ICR.Z1.18 almacén ${s}`, kepler_code: kc }).returning('id');
    const wh = w.id as string;
    const bin: Record<string, string> = {};
    for (const [code, rack, nivel, seq] of [['TC061', 6, 1, 1], ['TC062', 6, 2, 2], ['TC071', 7, 1, 3]] as [string, number, number, number][]) {
      const [x] = await trx('commercial.warehouse_bins')
        .insert({ tenant_id: M, warehouse_id: wh, code, familia: 'ubicacion', zona: 'T', pasillo: 'C', rack, nivel, estado: 'activa', pick_sequence: seq })
        .returning('id');
      bin[code] = x.id as string;
    }
    const rack: Record<string, string> = {};
    for (const r of (await trx('commercial.v_warehouse_racks').where({ warehouse_id: wh }).select('id', 'code')) as { id: string; code: string }[]) rack[r.code] = r.id;
    const p: Record<string, string> = {};
    const sku: Record<string, string> = {};
    const defs: [string, string, string | null][] = [
      // clave, nombre, ubicación (null = sin mapa)
      ['escoba', `PAL ESCOBON BLUE MARA /40 ${s}`, 'TC062'],
      ['kinder', `CHOC KINDER DELICE 10P ${s}`, 'TC071'],
      ['fuera', `PAL ESCOBON BLUE MARA FUERADELFOLIO ${s}`, null],
    ];
    for (const [i, [key, nombre, ub]] of defs.entries()) {
      sku[key] = `Y${s}${i}`.slice(0, 20);
      const [x] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre, sku: sku[key], barcode: `7509${s}${i}`.slice(0, 13) }).returning('id');
      p[key] = x.id as string;
      // El que va FUERA no tiene existencia en ESTA sucursal: el folio no lo siembra.
      const suc = key === 'fuera' ? `X${kc}`.slice(0, 10) : kc;
      await trx('kepler_ods.kdil').insert({ sucursal: suc, c1: suc, c2: 0, c3: sku[key], c4: 10, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
      if (ub) await trx('commercial.bin_assignments').insert({ tenant_id: M, warehouse_id: wh, product_id: x.id, bin_id: bin[ub], presentacion: 1, papel: 'exhibicion_tienda' });
    }
    const caja = `1750${s}`.slice(0, 13);
    await trx('catalog.product_barcodes').insert([
      { tenant_id: M, product_id: p['escoba'], sku: sku['escoba'], barcode: `7509${s}0`.slice(0, 13), unit: 'PZA', factor: 1, source: 'kepler_base', is_primary: true },
      { tenant_id: M, product_id: p['escoba'], sku: sku['escoba'], barcode: caja, unit: 'CJA', factor: 40, source: 'kepler_base', is_primary: false },
    ]);
    const folio = (await svc().openCount({ warehouse_id: wh, type: 'full', ritmo: 'trimestral', recount_threshold_pct: 0, recount_threshold_ack: true, blind_double_count: true } as never)).id as string;
    e = { folio, rack, p, sku, caja };

    // Precondición del escenario (si falla, la prueba 3 no prueba nada): qué entró al folio.
    const items = (await trx('commercial.inventory_count_items').where({ count_id: folio }).pluck('product_id')) as string[];
    expect(items).toContain(p['escoba']);
    expect(items).toContain(p['kinder']);
    expect(items).not.toContain(p['fuera']);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const buscar = (q: string | null, aisle: string | null = null) => svc().buscarProductosDelFolio(e.folio, q, aisle, 20);
  // `[ICR.13+13.BUSCA]` (240236cd5) Lo que el folio no alcanza a llenar se completa con el catálogo vivo: DESPUÉS y marcado.
  type Respuesta = Awaited<ReturnType<typeof buscar>>;
  const delFolio = (r: Respuesta) => r.productos.filter((x) => !x.fuera_del_folio).map((x) => x.product_id);
  const delCatalogo = (r: Respuesta) => r.productos.filter((x) => x.fuera_del_folio).map((x) => x.product_id);
  /** Ninguno del folio va después de uno del catálogo. */
  const catalogoAlFinal = (r: Respuesta) => {
    const marcas = r.productos.map((x) => x.fuera_del_folio === true);
    const primero = marcas.indexOf(true);
    return primero === -1 || marcas.slice(primero).every(Boolean);
  };

  it('«escobon mara» encuentra PAL ESCOBON BLUE MARA /40 (palabras sueltas), estricto, sin traer al otro', async () => {
    const r = await buscar('escobon mara');
    expect(r.modo).toBe('busqueda');
    expect(r.aproximado).toBe(false);
    // Del folio, sólo la escoba (el Kinder no casa); después, del catálogo, el homónimo que el folio no trae, marcado.
    expect(delFolio(r)).toEqual([e.p['escoba']]);
    expect(delCatalogo(r)).toEqual([e.p['fuera']]);
    expect(r.productos[0].product_id).toBe(e.p['escoba']);
    expect(catalogoAlFinal(r)).toBe(true);
    expect(r.productos[0].nombre).toMatch(/^PAL ESCOBON BLUE MARA \/40/);
    expect(r.productos[0].marca).toBe('ICR.Z1.18 Marca');
    expect(r.productos[0].por).toBe('nombre');
    // Presentaciones del catálogo de códigos, la nativa primero.
    expect(r.productos[0].presentaciones).toEqual([
      { unidad: 'PZA', factor: 1, es_nativa: true },
      { unidad: 'CJA', factor: 40, es_nativa: false },
    ]);
    // Sinónimo de la casa: «paleta» → PAL; «escobones» → singular.
    expect(delFolio(await buscar('paleta escobones'))).toEqual([e.p['escoba']]);
  });

  it('«escobn» lo encuentra por el aproximado y lo dice', async () => {
    const r = await buscar('escobn');
    expect(r.aproximado).toBe(true);
    expect(r.productos.map((x) => x.product_id)).toContain(e.p['escoba']);
    expect(r.productos.map((x) => x.product_id)).not.toContain(e.p['fuera']);
  });

  it('un producto FUERA del folio sale después y marcado, por su nombre y por su SKU; ⛔ uno BORRADO no sale', async () => {
    const porNombre = await buscar('fueradelfolio');
    expect(porNombre.total).toBe(1);
    expect(porNombre.productos.map((x) => [x.product_id, x.fuera_del_folio, x.por])).toEqual([[e.p['fuera'], true, 'nombre']]);
    const porSku = await buscar(e.sku['fuera']);
    expect(porSku.productos.find((x) => x.product_id === e.p['fuera'])).toMatchObject({ fuera_del_folio: true, por: 'codigo' });
    expect(catalogoAlFinal(porSku)).toBe(true);
    // ⛔ NEGATIVA: el catálogo que completa es el VIVO. El mismo producto, borrado, ya no sale por ningún camino.
    await trx('catalog.products').where({ id: e.p['fuera'] }).update({ deleted_at: trx.fn.now() });
    try {
      expect((await buscar('fueradelfolio')).productos).toEqual([]);
      expect((await buscar(e.sku['fuera'])).productos.map((x) => x.product_id)).not.toContain(e.p['fuera']);
    } finally {
      await trx('catalog.products').where({ id: e.p['fuera'] }).update({ deleted_at: null });
    }
  });

  it('⛔ CIEGO: ni existencia, ni teórico, ni conteos, ni precio, a ninguna profundidad', async () => {
    let delCatalogoRevisados = 0;
    for (const r of [await buscar('escobon'), await buscar(null, e.rack['TC06']), await buscar(e.caja)]) {
      expect(r.productos.length).toBeGreaterThan(0);
      const llaves = llavesProfundas(r);
      expect(llaves.filter((k) => PROHIBIDO.test(k))).toEqual([]);
      for (const prod of r.productos) {
        // El que vino del catálogo trae, además, su marca (240236cd5); nada más.
        expect(Object.keys(prod).filter((k) => k !== 'fuera_del_folio').sort()).toEqual(LLAVES_PRODUCTO);
        if ('fuera_del_folio' in prod) {
          expect(prod.fuera_del_folio).toBe(true);
          delCatalogoRevisados++;
        }
      }
    }
    // Lo del catálogo también se revisó ciego (si no, la lista blanca de arriba no lo midió).
    expect(delCatalogoRevisados).toBeGreaterThan(0);
    // Control del instrumento: el patrón SÍ caza una llave prohibida (si no, la prueba de arriba no prueba nada).
    expect(llavesProfundas({ productos: [{ expected_qty: 1 }] }).filter((k) => PROHIBIDO.test(k))).toEqual(['expected_qty']);
  });

  it('anaquel: sin texto lista lo que el mapa pone ahí; con texto, los suyos van primero', async () => {
    const hojear = await buscar(null, e.rack['TC06']);
    expect(hojear.modo).toBe('anaquel');
    expect(hojear.productos.map((x) => x.product_id)).toEqual([e.p['escoba']]);
    expect(hojear.productos[0].en_este_anaquel).toBe(true);
    expect(hojear.en_el_anaquel).toBe(1);
    // El prefijo del SKU casa con los DOS del folio; con TC07, el Kinder (que vive ahí) va primero.
    const prefijo = e.sku['escoba'].slice(0, -1);
    const enTc07 = await buscar(prefijo, e.rack['TC07']);
    const delFolioEnTc07 = enTc07.productos.filter((x) => !x.fuera_del_folio);
    expect(delFolioEnTc07.map((x) => x.product_id)).toEqual([e.p['kinder'], e.p['escoba']]);
    expect(delFolioEnTc07.map((x) => x.en_este_anaquel)).toEqual([true, false]);
    // Lo del catálogo (el SKU del de fuera comparte el prefijo) va al final y nunca «en este anaquel»: el mapa no lo pone ahí.
    expect(delCatalogo(enTc07)).toEqual([e.p['fuera']]);
    expect(catalogoAlFinal(enTc07)).toBe(true);
    expect(enTc07.productos.filter((x) => x.fuera_del_folio).map((x) => x.en_este_anaquel)).toEqual([false]);
    // Sin texto y sin anaquel: no hay nada que listar (no se vuelca el folio entero).
    expect((await buscar(null)).modo).toBe('nada');
  });

  it('código: el código de barras de la CAJA encuentra el producto, como código', async () => {
    const r = await buscar(e.caja);
    expect(r.productos.map((x) => x.product_id)).toEqual([e.p['escoba']]);
    expect(r.productos[0].por).toBe('codigo');
  });

  it('nada casa: total 0 y el «¿quisiste decir?» corre sobre el vocabulario del folio', async () => {
    const r = await buscar('zzqxw');
    expect(r.total).toBe(0);
    expect(r.sugerencia).toBeNull();
  });

  it('resolveProduct (el otro consumidor de la consulta movida) sigue identificando por nombre', async () => {
    const r = await svc().resolveProduct('escobon mara', undefined, e.folio);
    expect((r as { product_id?: string }).product_id).toBe(e.p['escoba']);
  });
});
