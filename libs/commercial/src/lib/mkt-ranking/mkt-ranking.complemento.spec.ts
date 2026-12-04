import { MktRankingService } from './mkt-ranking.service';
import type { ProductosDePromo } from './mkt-ranking.logic';
import { armarRankings, esPiso, PREFIJO_PISO } from './mkt-venta.logic';

/**
 * `[MKT.58]` Las vistas nuevas de Promociones: el mostrador que la cajera no asignó se carga al PISO
 * (antes no se cargaba a nadie: 0 tickets asignados en toda la historia de prod), las promociones de
 * Kepler sin venta (no activas) y la actividad de TODOS los vendedores. La base se simula; cada
 * consulta se reconoce por lo que lee (mismo arnés que `mkt-ranking.venta.spec.ts`).
 */
type Fila = Record<string, unknown>;
interface Fake {
  keplerLineas?: Fila[];
  asignadas?: Fila[];
  /** Los códigos que Kepler marca como promoción. */
  kepler?: Fila[];
  ultimas?: Fila[];
  actividadKepler?: Fila[];
  actividadCamionetas?: Fila[];
  /** Historia de 4 semanas en la matview (`mv_kepler_sales_daily`): el camino real de las vigentes en prod. */
  hist?: Fila[];
  /** Códigos que Mercadotecnia sacó del ranking (`activo = false`). */
  desactivadas?: Fila[];
  actividadFalla?: boolean;
  /** `[MKT.58]` La plantilla de rutas (vecinal y camionetas) y la venta de sus claves en cualquier canal. */
  plantillaVecinal?: Fila[];
  plantillaCamionetas?: Fila[];
  ventaPlantilla?: Fila[];
  plantillaFalla?: boolean;
}
const D = (s: string) => new Date(`${s}T00:00:00Z`);
const SEMANA_PROMO = [
  { canal: 'mostrador', sku: '62253', warehouse_code: '01', primera: D('2026-11-10'), ultima: D('2026-11-14') },
];

function fakeTrx(f: Fake) {
  const consultas: string[] = [];
  const parametros: unknown[][] = [];
  const raw = (sql: string, params: unknown[] = []) => {
    consultas.push(sql);
    parametros.push(params);
    // Sólo la historia de `promosVigentes` (lleva `en_ventana`); el dinámico de objetivos también lee la matview.
    if (/mv_kepler_sales_daily/.test(sql) && /en_ventana/.test(sql)) return Promise.resolve({ rows: f.hist ?? [] });
    if (f.actividadFalla && /count\(DISTINCT \(l\.doc_tipo/.test(sql)) return Promise.reject(new Error('canceling statement due to statement timeout'));
    if (/trade\.zones/.test(sql)) return Promise.resolve({ rows: [{ code: '01', name: 'Padre Hidalgo', zona: 'LA PIEDAD RD' }, { code: '06', name: 'Canindo', zona: 'CANINDO' }] });
    if (/mkt:plantilla:vecinal/.test(sql)) return f.plantillaFalla ? Promise.reject(new Error('relation "trade.catalogs" does not exist')) : Promise.resolve({ rows: f.plantillaVecinal ?? [] });
    if (/mkt:plantilla:camionetas/.test(sql)) return Promise.resolve({ rows: f.plantillaCamionetas ?? [] });
    if (/mkt:plantilla:venta/.test(sql)) return Promise.resolve({ rows: f.ventaPlantilla ?? [] });
    if (/daily_assignments|commission_route_config|product_barcodes/.test(sql)) return Promise.resolve({ rows: [] });
    if (/mkt:desactivadas/.test(sql)) return Promise.resolve({ rows: f.desactivadas ?? [] });
    if (/mkt:ultimas-ventas/.test(sql)) return Promise.resolve({ rows: f.ultimas ?? [] });
    if (/mkt:promos-kepler/.test(sql)) return Promise.resolve({ rows: f.kepler ?? [{ code: '62253', nombre: '3 PROD LA ROSA = GRATIS 1' }] });
    if (/count\(DISTINCT sl\.doc_ref\)/.test(sql)) return Promise.resolve({ rows: f.actividadCamionetas ?? [] });
    // La actividad cuenta tickets con la MISMA llave que el ranking (tipo · caja · folio), no con `ticket_id`.
    if (/count\(DISTINCT \(l\.doc_tipo, l\.caja, l\.folio\)\)/.test(sql)) return Promise.resolve({ rows: f.actividadKepler ?? [] });
    if (/WITH tk AS MATERIALIZED/.test(sql) && /v_kepler_sales_lines/.test(sql)) return Promise.resolve({ rows: f.keplerLineas ?? [] });
    if (/WITH tk AS MATERIALIZED/.test(sql)) return Promise.resolve({ rows: [] });
    if (/v_kepler_sales_lines/.test(sql) && /min\(business_date\)/.test(sql)) {
      const canales = params[params.length - 1] as string[];
      return Promise.resolve({ rows: SEMANA_PROMO.filter((r) => canales.includes(r.canal)) });
    }
    return Promise.resolve({ rows: [] });
  };
  const builder = (tabla: string) => {
    const filas = tabla === 'commercial.mkt_promo_ticket_sellers' ? (f.asignadas ?? [])
      : tabla === 'commercial.mkt_ranking_promos' ? (f.desactivadas ?? []) : [];
    const b: Record<string, unknown> = {};
    for (const m of ['whereNull', 'whereNotNull', 'select', 'orderBy', 'whereBetween', 'whereIn', 'where']) b[m] = () => b;
    b['first'] = () => Promise.resolve(undefined);
    b['then'] = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(filas).then(ok, ko);
    return b;
  };
  return { trx: Object.assign((t: string) => builder(t), { raw, fn: { now: () => 'now()' } }), consultas, parametros };
}

function svcCon(trx: unknown) {
  const svc = new MktRankingService(
    { run: (fn: (t: unknown) => unknown) => fn(trx) } as never,
    { requireTenantId: () => '00000000-0000-0000-0000-00000000d01c' } as never,
  );
  const ident: ProductosDePromo = { metodo: 'ticket_y_nombre', tickets: 10, productos: [{ sku: 'R1', nombre: 'PELLERZ', tickets: 10, pct: 1 }], nota: '' };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (svc as any).productosConCache = () => Promise.resolve(new Map([['62253', ident]]));
  return svc;
}

const TICKET_MOSTRADOR = { canal: 'mostrador', warehouse_code: '01', doc_tipo: 10, caja: 'C1', folio: '100', vendor_code: '01:10003', vendor_name: 'PV SUCURSAL PADRE HIDALGO PISO' };
const lineasMostrador = [
  { ...TICKET_MOSTRADOR, sku: '62253', qty: 2, importe: 0.02 },
  { ...TICKET_MOSTRADOR, sku: 'R1', qty: 6, importe: 120 },
];

describe('[MKT.58] el mostrador que la cajera no asignó se carga al piso', () => {
  it('⭐ sin asignación, el ticket sale a nombre del PISO de la tienda (no desaparece) y NO cuenta como asignado', async () => {
    const { trx } = fakeTrx({ keplerLineas: lineasMostrador });
    const v = await svcCon(trx).venta('2026-11-09', {});
    expect(v.vendedores).toHaveLength(1);
    expect(v.vendedores[0]).toMatchObject({ clave: 'mostrador|01|piso:01:10003', nombre: 'Padre Hidalgo · piso', fuente: 'piso', paquetes: 2 });
    expect(v.vendedores[0].detalle).toContain('sin vendedora asignada');
    expect(v.mostrador).toEqual({ tickets_con_promo: 1, tickets_asignados: 0 });
  });

  it('con asignación de la cajera manda la persona (como antes) y sí cuenta como asignado', async () => {
    const { trx } = fakeTrx({
      keplerLineas: lineasMostrador,
      asignadas: [{ warehouse_code: '01', doc_tipo: 10, caja: 'C1', folio: '100', person_code: 'P7', person_name: 'VENDEDORA DEMO' }],
    });
    const v = await svcCon(trx).venta('2026-11-09', {});
    expect(v.vendedores[0]).toMatchObject({ clave: 'mostrador|01|P7', nombre: 'VENDEDORA DEMO', fuente: 'cajera' });
    expect(v.mostrador).toEqual({ tickets_con_promo: 1, tickets_asignados: 1 });
  });

  it('[negativa] un ticket de mostrador sin clave de Kepler (la vista da «01:», sin c12) no se inventa un piso', async () => {
    const { trx } = fakeTrx({ keplerLineas: lineasMostrador.map((l) => ({ ...l, vendor_code: '01:' })) });
    const v = await svcCon(trx).venta('2026-11-09', {});
    expect(v.vendedores).toEqual([]);
  });

  it('una clave de mostrador que Kepler nombra como PERSONA (no «PISO») sale con su nombre, no como piso', async () => {
    const { trx } = fakeTrx({ keplerLineas: lineasMostrador.map((l) => ({ ...l, vendor_code: '03:20002', vendor_name: 'GLORIA CALDERON' })) });
    const v = await svcCon(trx).venta('2026-11-09', {});
    expect(v.vendedores[0]).toMatchObject({ nombre: 'GLORIA CALDERON', fuente: 'kepler' });
    expect(v.vendedores[0].detalle).toContain('la cajera no asignó vendedora');
    // Sigue sin contar como «asignado por la cajera».
    expect(v.mostrador).toEqual({ tickets_con_promo: 1, tickets_asignados: 0 });
  });

  it('la consulta de líneas trae la clave de Kepler también en mostrador (sin ella no hay piso)', async () => {
    const { trx, consultas } = fakeTrx({ keplerLineas: lineasMostrador });
    await svcCon(trx).venta('2026-11-09', {});
    const lineas = consultas.find((s) => /WITH tk AS MATERIALIZED/.test(s) && /v_kepler_sales_lines/.test(s))!;
    expect(lineas).toMatch(/l\.vendor_code,/);
    expect(lineas).not.toMatch(/CASE WHEN l\.canal = 'mostrador' THEN ''/);
  });

  it('la regla del piso vive en la lógica pura: el piso nunca es «asignado»', () => {
    expect(esPiso(PREFIJO_PISO + '01:10003')).toBe(true);
    expect(esPiso('P7')).toBe(false);
    expect(esPiso(null)).toBe(false);
    const r = armarRankings({
      lineas: [{ canal: 'mostrador', warehouse_code: '01', ticket: 't1', sku: 'X', qty: 1, importe: 0, vendedor: PREFIJO_PISO + 'K' }],
      promos: [{ promo_id: 'k-X', code: 'X', nombre: 'X', productos: [], ultima_venta: '2026-11-14', sucursales: ['06', '01'] }],
      objetivos: [], sucursales: new Map(), filtro: {},
    });
    expect(r.mostrador).toEqual({ tickets_con_promo: 1, tickets_asignados: 0 });
    // `[MKT.58]` La promo lleva su última venta y dónde vendía (para la vista Vigentes).
    expect(r.promos[0]).toMatchObject({ ultima_venta: '2026-11-14', vendia_en: ['01', '06'] });
  });
});

describe('[MKT.58] complemento: no activas y la actividad de todos los vendedores', () => {
  const base: Fake = {
    kepler: [{ code: '62253', nombre: '3 PROD LA ROSA = GRATIS 1' }, { code: '09095', nombre: '3 PROD ANAHUAC = GRATIS 1 EXH' }, { code: '00523', nombre: '1 CJ WINIS = GRATIS 5 TIRAS' }],
    ultimas: [{ code: '09095', ultima: '2026-07-17' }],
    actividadKepler: [
      { canal: 'mostrador', warehouse_code: '01', vendor_code: '01:10003', vendor_name: 'PV SUCURSAL PADRE HIDALGO PISO', tickets: 4020 },
      { canal: 'preventa', warehouse_code: '06', vendor_code: '06:1V001', vendor_name: 'RUTA VECINAL CANINDO 01', tickets: 87 },
      { canal: 'credito', warehouse_code: '01', vendor_code: '01:9', vendor_name: 'CREDITO', tickets: 5 },
    ],
    actividadCamionetas: [{ warehouse_code: '06', vendor_code: 'ruta:501', tickets: 140 }],
  };

  it('⭐ no activa = Kepler la marca y no vendió en el periodo ni en sus 4 semanas previas; trae su última venta (o null)', async () => {
    const { trx } = fakeTrx(base);
    const c = await svcCon(trx).complemento('2026-11-09', {});
    expect(c.no_activas.map((p) => p.code)).toEqual(['09095', '00523']);
    expect(c.no_activas[0]).toMatchObject({ ultima_venta: '2026-07-17' });
    expect(c.no_activas[1]).toMatchObject({ ultima_venta: null }); // nunca vendida: se dice, no se inventa
  });

  it('[negativa] la promo que vendió en la ventana NUNCA es no activa', async () => {
    const { trx } = fakeTrx(base);
    const c = await svcCon(trx).complemento('2026-11-09', {});
    expect(c.no_activas.map((p) => p.code)).not.toContain('62253');
  });

  it('⭐ la actividad trae a TODOS los que vendieron (también sin promos), con sus tickets; el canal ajeno al ranking no entra', async () => {
    const { trx } = fakeTrx(base);
    const c = await svcCon(trx).complemento('2026-11-09', {});
    expect(c.vendedores_actividad.map((v) => v.clave)).toEqual(['mostrador|01|piso:01:10003', 'ruta|06|ruta:501', 'preventa|06|06:1V001']);
    expect(c.vendedores_actividad[0]).toMatchObject({ nombre: 'Padre Hidalgo · piso', fuente: 'piso', tickets: 4020 });
    expect(c.vendedores_actividad[2]).toMatchObject({ nombre: 'RUTA VECINAL CANINDO 01', fuente: 'kepler', tickets: 87 });
  });

  it('⭐ la llave del vendedor es LA MISMA que en el ranking: así se unen sin repetir a nadie', async () => {
    const { trx } = fakeTrx({ ...base, keplerLineas: lineasMostrador });
    const svc = svcCon(trx);
    const [v, c] = await Promise.all([svc.venta('2026-11-09', {}), svc.complemento('2026-11-09', {})]);
    expect(c.vendedores_actividad.map((x) => x.clave)).toContain(v.vendedores[0].clave);
  });

  it('los filtros valen para la actividad (canal, sucursal, zona)', async () => {
    const { trx } = fakeTrx(base);
    const svc = svcCon(trx);
    expect((await svc.complemento('2026-11-09', { canal: 'preventa' })).vendedores_actividad.map((v) => v.clave)).toEqual(['preventa|06|06:1V001']);
    expect((await svc.complemento('2026-11-09', { zona: 'LA PIEDAD RD' })).vendedores_actividad.map((v) => v.clave)).toEqual(['mostrador|01|piso:01:10003']);
  });

  it('⭐ la vigente que viene de la matview (el camino de prod) trae su última venta, y con filtro, la de ESE canal', async () => {
    const hist = [
      { canal: 'preventa', sku: '62253', warehouse_code: '06', primera: D('2026-10-20'), ultima: D('2026-11-01'), en_ventana: false },
      { canal: 'mostrador', sku: '62253', warehouse_code: '01', primera: D('2026-10-20'), ultima: D('2026-11-14'), en_ventana: false },
    ];
    const svc = svcCon(fakeTrx({ keplerLineas: [], hist }).trx);
    const todas = await svc.venta('2026-11-16', {});
    expect(todas.promos.find((p) => p.code === '62253')).toMatchObject({ paquetes: 0, ultima_venta: '2026-11-14' });
    const vecinal = await svcCon(fakeTrx({ keplerLineas: [], hist }).trx).venta('2026-11-16', { canal: 'preventa' });
    expect(vecinal.promos.find((p) => p.code === '62253')).toMatchObject({ paquetes: 0, ultima_venta: '2026-11-01' });
  });

  it('[negativa] lo que vendió en la ventana sólo fuera de los 4 canales (crédito) NO es «no activa»: se cuenta aparte', async () => {
    const { trx } = fakeTrx({ ...base, ultimas: [{ code: '09095', ultima: '2026-11-12' }] });
    const c = await svcCon(trx).complemento('2026-11-09', {});
    expect(c.no_activas.map((p) => p.code)).toEqual(['00523']);
    expect(c.fuera).toEqual({ desactivadas: 0, otros_canales: 1 });
  });

  it('[negativa] la que Mercadotecnia sacó del ranking no sale como «no activa» (aunque venda): se cuenta aparte', async () => {
    const { trx } = fakeTrx({ ...base, desactivadas: [{ code: '00523' }] });
    const c = await svcCon(trx).complemento('2026-11-09', {});
    expect(c.no_activas.map((p) => p.code)).toEqual(['09095']);
    expect(c.fuera.desactivadas).toBe(1);
  });

  it('la última venta de las no activas se topa al fin del periodo (una semana pasada no ve lo de después)', async () => {
    const { trx, consultas, parametros } = fakeTrx(base);
    await svcCon(trx).complemento('2026-11-09', {});
    const i = consultas.findIndex((s) => /mkt:ultimas-ventas/.test(s));
    expect(consultas[i]).toMatch(/h\.c9::date <= \?::date/);
    expect(parametros[i][1]).toBe('2026-11-15');
  });

  it('⭐ el ticket que la cajera asignó a una persona sale del PISO DE SU CLAVE (la consulta lo excluye por la llave del ticket)', async () => {
    const { trx, consultas } = fakeTrx(base);
    const c = await svcCon(trx).complemento('2026-11-09', {});
    const sql = consultas.find((s) => /count\(DISTINCT \(l\.doc_tipo/.test(s))!;
    // Se cruza con las asignaciones por sucursal · tipo · caja · folio · día, y en mostrador sólo cuenta lo NO asignado.
    expect(sql).toMatch(/LEFT JOIN commercial\.mkt_promo_ticket_sellers s/);
    expect(sql).toMatch(/s\.doc_tipo = l\.doc_tipo/);
    expect(sql).toMatch(/btrim\(s\.folio\) = btrim\(l\.folio\)/);
    expect(sql).toMatch(/FILTER \(WHERE l\.canal <> 'mostrador' OR s\.person_code IS NULL\)/);
    // La persona no tiene fila de actividad: su total no lo registra Kepler (la pantalla dice «sin dato»).
    expect(c.vendedores_actividad.some((v) => v.fuente === 'cajera')).toBe(false);
  });

  it('[negativa] «desactivada» es la fila MÁS RECIENTE de cada código, no cualquier fila vieja inactiva', async () => {
    const { trx, consultas } = fakeTrx(base);
    await svcCon(trx).complemento('2026-11-09', {});
    const sql = consultas.find((s) => /mkt:desactivadas/.test(s))!;
    expect(sql).toMatch(/DISTINCT ON \(btrim\(code\)\)/);
    expect(sql).toMatch(/ORDER BY btrim\(code\), updated_at DESC/);
  });

  it('[negativa] si la consulta de actividad falla, el endpoint falla (no devuelve una lista vacía que parezca real)', async () => {
    const { trx } = fakeTrx({ ...base, actividadFalla: true });
    await expect(svcCon(trx).complemento('2026-11-09', {})).rejects.toThrow(/timeout/);
  });

  it('las vigentes del ranking traen su última venta (Vigentes dice «hace N días»)', async () => {
    const { trx } = fakeTrx({ keplerLineas: [] });
    const v = await svcCon(trx).venta('2026-11-16', {});
    expect(v.promos[0]).toMatchObject({ code: '62253', paquetes: 0, ultima_venta: '2026-11-14', vendia_en: ['01'] });
  });
});

/**
 * `[MKT.58]` «Sin venta en su canal» por el servicio: la plantilla de rutas cruzada con la actividad (misma llave) y,
 * para los que faltan, su venta en CUALQUIER canal. Casos de la semana 48 en prod (2026-11-23…29): una camioneta sin
 * venta, una ruta vecinal que vendió por otro canal, y una que sí vendió en el suyo (no sale).
 */
describe('[MKT.58] complemento: los de la plantilla de rutas que no vendieron en su canal', () => {
  const conPlantilla: Fake = {
    actividadKepler: [{ canal: 'preventa', warehouse_code: '06', vendor_code: '06:1V001', vendor_name: 'RUTA VECINAL CANINDO 01', tickets: 87 }],
    actividadCamionetas: [{ warehouse_code: '06', vendor_code: 'ruta:501', tickets: 140 }],
    plantillaVecinal: [{ suc: '06', codigo: '1V001' }, { suc: '01', codigo: '20005' }],
    plantillaCamionetas: [{ suc: '06', codigo: '501' }, { suc: '01', codigo: '321' }, { suc: '06', codigo: '1V001' }],
    ventaPlantilla: [{ warehouse_code: '01', vendedor: '01:20005', canal: 'credito', tickets: 29 }, { warehouse_code: '01', vendedor: '01:20005', canal: 'mostrador', tickets: 38 }],
  };

  it('⭐ salen sólo los que no aparecen en su canal: la camioneta sin venta y la vecinal que vendió por otro canal', async () => {
    const { trx } = fakeTrx(conPlantilla);
    const c = await svcCon(trx).complemento('2026-11-23', {});
    expect(c.vendedores_sin_venta?.map((x) => `${x.clave}:${x.estado}`)).toEqual(['ruta|01|ruta:321:sin_venta', 'preventa|01|01:20005:otro_canal']);
    expect(c.vendedores_sin_venta?.[1]).toMatchObject({ otros_canales: ['credito', 'mostrador'], tickets_otros: 67 });
    // 1V001 vendió en su canal y es vecinal (no camioneta aunque esté en la configuración de comisiones): no sale.
    expect(c.plantilla_rutas).toEqual({ vecinal: 2, camionetas: 2 });
  });

  it('la venta de la plantilla se pide SÓLO para los que faltan, por su clave de Kepler', async () => {
    const { trx, consultas, parametros } = fakeTrx(conPlantilla);
    await svcCon(trx).complemento('2026-11-23', {});
    const i = consultas.findIndex((s) => /mkt:plantilla:venta/.test(s));
    expect(i).toBeGreaterThanOrEqual(0);
    expect([...(parametros[i][2] as string[])].sort()).toEqual(['01:20005', '01:321']);
  });

  it('respeta el filtro: en Ruta vecinal sólo la vecinal; en Telemarketing nadie (no tiene plantilla)', async () => {
    const { trx } = fakeTrx(conPlantilla);
    const svc = svcCon(trx);
    expect((await svc.complemento('2026-11-23', { canal: 'preventa' })).vendedores_sin_venta?.map((x) => x.codigo)).toEqual(['20005']);
    expect((await svc.complemento('2026-11-23', { canal: 'mayoreo' })).vendedores_sin_venta).toEqual([]);
  });

  it('[negativa] si la plantilla no se puede leer, se dice (null), no se dibuja «nadie»; el resto del complemento sigue', async () => {
    const { trx } = fakeTrx({ ...conPlantilla, plantillaFalla: true });
    const c = await svcCon(trx).complemento('2026-11-23', {});
    expect(c.vendedores_sin_venta).toBeNull();
    expect(c.plantilla_rutas).toBeNull();
    expect(c.vendedores_actividad.length).toBeGreaterThan(0);
  });

  it('sin plantilla (0 puestos) lo dice con su tamaño: la pantalla no puede afirmar «todos vendieron»', async () => {
    const { trx } = fakeTrx({ actividadKepler: [] });
    const c = await svcCon(trx).complemento('2026-11-23', {});
    expect(c.vendedores_sin_venta).toEqual([]);
    expect(c.plantilla_rutas).toEqual({ vecinal: 0, camionetas: 0 });
  });
});
