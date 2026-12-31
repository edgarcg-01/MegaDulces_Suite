import { ShipmentGpsReviewService } from './shipment-gps-review.service';

/**
 * `[EMB.MAS-AYUDANTES]` La revisión con GPS de una guía con ayudantes extra. El viático capturado
 * (`per_diem_total`) ya incluye a los extras; si la revisión no los contara, el viático del GPS saldría
 * por menos personas y se vería una diferencia que no existe.
 *
 * Mismo viaje sintético que `gps-viaje.spec.ts`: sale 08:30 y regresa 17:30 (~0.0018° de latitud ≈ 200 m).
 * Con ese horario sólo toca comida (100 por persona). El doble devuelve de la guía SÓLO las columnas que
 * se piden: si el servicio olvida leer `extra_helpers`, la prueba lo nota. Montos inventados.
 */

const ORIGEN = { lat: 20, lng: -102 };
const at = (hhmm: string) => new Date(`2026-10-07T${hhmm}:00-06:00`);
const p = (hhmm: string, kmAlNorte: number, odometro: number) => ({ en: at(hhmm), lat: ORIGEN.lat + kmAlNorte / 111.2, lng: ORIGEN.lng, odometro });
const DESPUES = new Date('2026-10-20T00:00:00-06:00');
const VIAJE = [p('07:00', 0, 1000), p('08:00', 0.1, 1000), p('08:30', 2, 1002), p('12:00', 20, 1021), p('17:00', 2, 1040), p('17:30', 0.2, 1042)];
const ID = 'aaaaaaaa-0000-4000-8000-0000000000c1';
const VEH = 'bbbbbbbb-0000-4000-8000-0000000000c1';
const DOS_EXTRAS = [{ driver_id: 'aaaaaaaa-0000-4000-8000-0000000000c4', commission: 50 }, { driver_id: 'aaaaaaaa-0000-4000-8000-0000000000c5', commission: 50 }];

function servicio(guia: Record<string, unknown>) {
  const filas: Record<string, Record<string, unknown> | undefined> = {
    'logistics.shipments': { id: ID, shipment_date: '2026-10-07', vehicle_id: VEH, kepler_sucursal: '06', kepler_guia: '0009802', actual_km: 40 },
    'logistics.delivery_guides': {
      driver_id: 'd1', helper1_id: 'h1', helper2_id: 'h2', departure_time: '08:30:00', arrival_time: '17:30:00', overnight: false, ...guia,
    },
    'logistics.trackers': { id: 't1' },
    'commercial.warehouses': { latitude: String(ORIGEN.lat), longitude: String(ORIGEN.lng) },
    'analytics.erp_shipment_stops': { hora: '07:30' },
  };
  const trx = ((tabla: string) => {
    const b = {
      where: () => b, whereNull: () => b, whereNot: () => b, whereNotNull: () => b, orderBy: () => b, min: () => b,
      first: async (...cols: unknown[]) => {
        const f = filas[tabla];
        if (!f || tabla !== 'logistics.delivery_guides' || !cols.length) return f;
        return Object.fromEntries((cols as string[]).map((c) => [c, f[c]]));
      },
      select: async () => tabla === 'logistics.vehicle_positions'
        ? VIAJE.map((x) => ({ captured_at: x.en, lat: x.lat, lng: x.lng, odometer: x.odometro }))
        : tabla === 'logistics.config_finance'
          ? [{ key: 'viatico_cafe', value: 50 }, { key: 'viatico_desayuno', value: 100 }, { key: 'viatico_comida', value: 100 }, { key: 'viatico_cena', value: 100 }]
          : [],
    };
    return b;
  }) as unknown as { (tabla: string): unknown; raw: (sql: string) => string };
  trx.raw = (sql: string) => sql;
  const tk = { run: async (fn: (t: unknown) => unknown) => fn(trx) };
  const ctx = { requireTenantId: () => '00000000-0000-0000-0000-00000000d01c' };
  return new ShipmentGpsReviewService(tk as never, ctx as never);
}

describe('[EMB.MAS-AYUDANTES] ShipmentGpsReviewService.review con ayudantes extra', () => {
  it('una guía con 2 extras que coincide con el GPS: coincide, y el viático del GPS es el de las cinco personas', async () => {
    // Capturado: comida 100 × 5 = 500, igual que lo que pagó la guía.
    const r = await servicio({ extra_helpers: DOS_EXTRAS, per_diem_total: '500.00' }).review(ID, DESPUES);
    expect(r).toMatchObject({ estado: 'coincide', motivo: null, diferencias: [] });
    expect(r.capturado?.viaticos).toBe(500);
    expect(r.gps?.viaticos).toBe(500);
  });

  it('extra_helpers como texto JSON también cuenta (un extra: comida 100 × 4 = 400)', async () => {
    const r = await servicio({ extra_helpers: JSON.stringify(DOS_EXTRAS.slice(0, 1)), per_diem_total: '400.00' }).review(ID, DESPUES);
    expect(r.estado).toBe('coincide');
    expect(r.gps?.viaticos).toBe(400);
  });

  it('NEGATIVA: una diferencia real de horario con extras se dice con los montos de las cinco personas', async () => {
    // Capturado 06:30 → desayuno + comida = 200 × 5 = 1000; con el GPS (08:30) sólo comida = 100 × 5 = 500.
    const r = await servicio({ extra_helpers: DOS_EXTRAS, departure_time: '06:30:00', per_diem_total: '1000.00' }).review(ID, DESPUES);
    expect(r.estado).toBe('difiere');
    expect(r.diferencias).toContain('Viáticos: con el horario del GPS serían $500.00 en vez de $1000.00 (cambia desayuno).');
    expect(r.gps?.viaticos).toBe(500);
  });

  it('REGRESIÓN: una guía sin extras (columna en [] o una fila de antes, sin la columna) queda igual que antes', async () => {
    for (const extras of [{ extra_helpers: [] }, {}]) {
      const r = await servicio({ ...extras, per_diem_total: '300.00' }).review(ID, DESPUES);
      expect(r).toMatchObject({ estado: 'coincide', diferencias: [] });
      expect(r.gps?.viaticos).toBe(300);
    }
  });
});
