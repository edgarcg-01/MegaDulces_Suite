import 'reflect-metadata';
import { lineasDelVale, mitadDeLaManiobra, solicitudesDelReporte } from '@megadulces/contracts';
import { maniobraPorRegistrar, TripClosureService } from './trip-closure.service';

/**
 * `[CML.C]` — La mitad de la maniobra del chofer se ve en «Por persona» mientras nadie registra quién
 * cargó, y NO se paga así. Datos inventados; la base de mentira contesta por tabla.
 */
const CHOFER = { id: 'd1', nombre: 'CHOFER PRUEBA' };

describe('[CML.C] mitadDeLaManiobra y maniobraPorRegistrar', () => {
  it('la mitad, al centavo; si sobra uno, es del chofer', () => {
    expect(mitadDeLaManiobra(10)).toBe(5);
    expect(mitadDeLaManiobra(0.21)).toBe(0.11);
  });

  it('PRUEBA NEGATIVA: sin total o en cero no hay renglón, no un $0', () => {
    expect(mitadDeLaManiobra(null)).toBeNull();
    expect(mitadDeLaManiobra(0)).toBeNull();
  });

  it('dice cómo salió y va al concepto de la carga, sin pedirse', () => {
    expect(maniobraPorRegistrar('cliente', CHOFER, 0, 1250, 0.2)).toEqual({
      persona_id: 'd1', persona: 'CHOFER PRUEBA', rol: 'chofer', concepto: 'carga', codigo: '054',
      nombre_concepto: 'COMISION ARRASTRE MERCANCIA', importe: 125, fuente: 'kepler',
      calculo: 'Maniobra: 1,250 cajas × $0.20 = $250.00, la mitad con un ayudante. Falta registrar quién cargó',
    });
  });

  it('PRUEBA NEGATIVA: con un cargador registrado, sin chofer, sin cajas o sin tarifa no sale', () => {
    expect(maniobraPorRegistrar('traspaso', CHOFER, 1, 50, 0.2)).toBeNull();
    expect(maniobraPorRegistrar('traspaso', null, 0, 50, 0.2)).toBeNull();
    expect(maniobraPorRegistrar('traspaso', CHOFER, 0, null, 0.2)).toBeNull();
    expect(maniobraPorRegistrar('traspaso', CHOFER, 0, 50, null)).toBeNull();
    expect(maniobraPorRegistrar('traspaso', CHOFER, 0, 0, 0.2)).toBeNull();
  });
});

describe('[CML.C] en el reporte de la catorcena', () => {
  //  G1 guía abierta con su chofer, sin horario ni cargadores: 50 cajas → $5 de maniobra.
  //     [EMB.SIN-TRIPULACION] El chofer es el de la guía: el que escribió Kepler ya no cuenta.
  //  G2 viaje cerrado, sin cargadores: 30 cajas → $3 de maniobra.
  //  G3 viaje cerrado con dos cargadores (el chofer es uno): manda lo guardado.
  //  G4 sin chofer: no es de nadie.   G5 guía abierta: traspaso con 40 cajas y carga a ruta con 400 en la misma guía.
  const viaje = (guia: string, chofer: string | null = '00003') => ({
    sucursal: '00', guia_embarque: guia, fecha: '2026-10-22', paradas: 1, chofer_code: chofer, chofer_nombre: chofer && 'CHOFER PRUEBA', total: '1',
  });
  const parada = (guia: string, folio: string, cliente_code = 'TI001') => ({
    sucursal: '00', guia_embarque: guia, serie: 2, folio, cliente_code, destino_nombre: 'SUCURSAL PRUEBA', ruta_clave: 'R1', ruta_nombre: 'RUTA PRUEBA',
  });
  const carga = (folio: string, cajas: string) => ({ sucursal: '00', serie: 2, folio, cajas, sueltos: '0', renglones: 1 });
  const cerrada = (id: string, guia: string) => ({
    shipment_id: id, folio: id, kepler_sucursal: '00', kepler_guia: guia, guide_id: `g-${id}`, driver_id: 'd1', helper1_id: null, helper2_id: null,
    driver_commission: '80', helper1_commission: '0', helper2_commission: '0', viatico_driver: null, viatico_helper1: null, viatico_helper2: null,
    departure_time: '06:00:00', arrival_time: '15:00:00', overnight: false,
    released_at: '2026-10-23T00:00:00Z', release_reason: 'revisado en prueba',
  });
  const abierta = (id: string, guia: string) => ({
    ...cerrada(id, guia), driver_commission: '0', departure_time: null, arrival_time: null, released_at: null, release_reason: null,
  });
  const TABLAS: Record<string, unknown[]> = {
    'analytics.erp_shipment_trips': [viaje('G1'), viaje('G2'), viaje('G3'), viaje('G4', null), viaje('G5')],
    'analytics.erp_shipment_stops': [parada('G1', 'F1'), parada('G2', 'F2'), parada('G3', 'F3'), parada('G4', 'F4'), parada('G5', 'F5'), parada('G5', 'F6', 'RUTA21')],
    'analytics.erp_shipment_stop_load': [carga('F1', '50'), carga('F2', '30'), carga('F3', '20'), carga('F4', '90'), carga('F5', '40'), carga('F6', '400')],
    'logistics.load_details': [
      { shipment_id: 's3', driver_id: 'd1', rate: '2', boxes: '20', rate_per_box: '0.2' },
      { shipment_id: 's3', driver_id: 'a1', rate: '2', boxes: '20', rate_per_box: '0.2' },
    ],
    'logistics.routes': [{ id: 'r1', name: 'RUTA PRUEBA', kepler_code: 'R1', driver_commission: '80', helper_commission: '0', sin_comision: false }],
    'logistics.drivers': [
      { id: 'd1', full_name: 'CHOFER PRUEBA', roles: ['chofer'], kepler_code: '00003' },
      { id: 'a1', full_name: 'AYUDANTE PRUEBA', roles: ['ayudante'], kepler_code: null },
    ],
    suite: [abierta('s1', 'G1'), cerrada('s2', 'G2'), cerrada('s3', 'G3'), abierta('s5', 'G5')],
  };

  async function reporte() {
    const consulta = (filas: unknown[], primero?: unknown) => {
      const b: Record<string, unknown> = { first: async () => primero, then: (ok: never, ko: never) => Promise.resolve(filas).then(ok, ko) };
      return new Proxy(b, { get: (t, k) => (k in t ? t[k as string] : () => new Proxy(t, { get: (u, q) => (q in u ? u[q as string] : () => consulta(filas, primero)) })) });
    };
    const trx = Object.assign(
      (tabla: string) => consulta(TABLAS[tabla] ?? [], tabla === 'logistics.config_finance' ? { id: 'cfg', value: '0.2000', active: true } : undefined),
      { raw: (sql: string) => ({ then: (ok: never, ko: never) => Promise.resolve({ rows: /kepler_ods\./.test(String(sql)) ? [] : TABLAS['suite'] }).then(ok, ko) }) },
    );
    const tk = { run: async (fn: (t: unknown) => unknown) => fn(trx) };
    const ctx = { get: () => ({ username: 'prueba' }), requireTenantId: () => 'tenant-prueba' };
    const svc = new TripClosureService(tk as never, ctx as never, {} as never);
    const rep = await svc.reporte('2026-10-22', '2026-11-04');
    return { rep, por: Object.fromEntries(rep.operaciones.map((o) => [o.guia, o])) };
  }

  it('sin cargadores sale la mitad, cerrado o no el viaje; la carga a ruta no suma', async () => {
    const { por } = await reporte();
    expect(por['G1'].maniobra_por_registrar?.importe).toBe(5);
    expect(por['G2'].maniobra_por_registrar?.importe).toBe(3);
    expect(por['G5'].maniobra_por_registrar?.importe).toBe(4);
  });

  it('PRUEBA NEGATIVA: con cargadores registrados manda el reparto y no se suma encima; sin chofer no es de nadie', async () => {
    const { por } = await reporte();
    expect(por['G3'].maniobra_por_registrar).toBeNull();
    expect(por['G3'].renglones.filter((r) => r.concepto === 'carga').map((r) => r.importe)).toEqual([2, 2]);
    expect(por['G4'].maniobra_por_registrar).toBeNull();
  });

  it('«Por persona»: la maniobra va aparte; no entra en el total, en lo «por cerrar» ni en el vale', async () => {
    const { rep } = await reporte();
    const s = solicitudesDelReporte(rep.operaciones).find((x) => x.persona_id === 'd1')!;
    expect(s.maniobra_por_registrar).toBe(12); // 5 + 3 + 4
    expect(s.por_cerrar).toBe(160); // comisión de G1 y G5
    expect(s.total).toBe(162); // comisión de G2 y G3, y su parte real de la carga de G3
    expect(s.por_concepto.carga).toBe(2);
    expect(s.detalle.filter((d) => d.calculo.startsWith('Maniobra:')).map((d) => [d.guia, d.importe])).toEqual([['G1', 5], ['G2', 3], ['G5', 4]]);
    const { lineas } = lineasDelVale(s, rep.operaciones);
    expect(lineas.reduce((a, l) => a + l.amount, 0)).toBe(162);
  });

  it('PRUEBA NEGATIVA: la operación no la cuenta como repartida ni por cerrar («Mi pago» lee los renglones)', async () => {
    const { por } = await reporte();
    expect(por['G2']).toEqual(expect.objectContaining({ repartido: 80, por_cerrar: 0 }));
    expect(por['G2'].renglones.every((r) => r.concepto !== 'carga')).toBe(true);
  });
});
