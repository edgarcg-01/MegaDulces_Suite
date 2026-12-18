// Sin `import ... from 'vitest'`: la config usa `globals: true` (ver requisicion-oc.spec.ts).
import { BadRequestException, ConflictException } from '@nestjs/common';
import { CommercialReplenishmentService } from './commercial-replenishment.service';

/**
 * `[PQ.198]` **Se aparta antes de hablar con Kepler, y se suelta al terminar.** La transacción de la Suite se
 * cierra antes de escribir en el ERP, así que sin el apartado el cierre automático, un segundo clic o la tarea
 * del worker podían tomar la misma requisición mientras se escribía. Con dobles: la carrera de verdad, con dos
 * conexiones, la prueba la base (`test-newdb-traspaso-no-ejecutado.js`).
 */
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const ID = '11111111-2222-4333-8444-555555555555';
const APROBADA = '2026-12-16T17:10:00.000Z';

const TRASPASO = {
  id: ID, folio: 'RQ-2026-04001', estado: 'approved', source_type: 'branch', total_cost: 500,
  kepler_sucursal: null, kepler_folio: null as string | null, wcode: '08', kepler_code: '08',
  prov_code: null, prov_name: null, origen_kepler_code: '07', wname: 'Morelia Abastos', origen_name: 'Morelia Madero',
  approved_at: APROBADA, oc_sucursal: null, oc_folio: null, kepler_error: null as string | null,
};

interface Opciones {
  cab?: Partial<typeof TRASPASO>;
  /** Lo que devuelve el UPDATE que aparta. `[]` = no se pudo apartar. */
  apartar?: Array<{ intentos: number }>;
  /** La fila que se relee cuando no se pudo apartar. */
  fila?: Record<string, unknown>;
  lista?: boolean;
  entregar?: (e: Record<string, unknown>) => Promise<unknown>;
}

function armar(o: Opciones = {}) {
  const pasos: string[] = [];
  const soltados: unknown[] = [];
  const updates: Array<{ tabla: string; set: Record<string, unknown> }> = [];
  const cab = { ...TRASPASO, ...o.cab };
  const lineas = [{ sku: '99064', nombre: 'MINI PAY', final_qty: '2', unit_cost: '80', line_cost: '160', box_factor: '12' }];
  const trx: any = (tabla: string) => {
    const b: any = new Proxy({}, {
      get(_t, prop) {
        if (prop === 'first') {
          return async () => (tabla.startsWith('commercial.purchase_requisitions as r') ? cab
            : tabla === 'commercial.kepler_push_switch' ? { encendida: true, tope_dia: null, genera_orden: false }
              : tabla === 'commercial.purchase_requisitions' ? o.fila : undefined);
        }
        if (prop === 'update') return async (set: Record<string, unknown>) => { updates.push({ tabla, set }); return 1; };
        if (prop === 'then') return tabla.startsWith('commercial.purchase_requisition_lines') ? (ok: (v: unknown) => unknown) => ok(lineas) : undefined;
        return () => b;
      },
    });
    return b;
  };
  trx.fn = { now: () => 'NOW()' };
  trx.raw = async (sql: string, params?: unknown[]) => {
    if (sql.includes(`column_name='kepler_push_status'`)) return { rows: [{ t: o.lista ?? true }] };
    if (sql.includes(`SET kepler_push_status = 'sending'`)) { pasos.push('apartar'); return { rows: o.apartar ?? [{ intentos: 1 }] }; }
    if (sql.includes('UPDATE commercial.purchase_requisitions SET kepler_push_status = ?')) { pasos.push('soltar'); soltados.push(params?.[0]); return { rows: [] }; }
    if (sql.includes('to_regclass')) return { rows: [{ a: 'analytics.mv_warehouse_box_factor' }] };
    return { rows: [{ t: true }] };
  };
  const tk = { run: async (a: unknown, b?: unknown) => (typeof a === 'function' ? a : b as (t: unknown) => unknown)(trx) };
  const tenantCtx = { requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId: null }) };
  const entregar = vi.fn(async (e: Record<string, unknown>) => {
    pasos.push('entregar');
    return o.entregar ? o.entregar(e) : { estado: 'entregada', kepler: { sucursal: '07', folio: '0002100', renglones: 1 } };
  });
  const svc = new CommercialReplenishmentService(tk as never, tenantCtx as never, {} as never, {} as never, { entregar, disponible: async () => true } as never);
  return { svc, pasos, soltados, entregar, updates };
}

describe('[PQ.198] el envío se aparta antes de escribir y se suelta al terminar', () => {
  it('⭐ aparta, escribe y suelta, en ese orden', async () => {
    const { svc, pasos, soltados } = armar();
    const r = await svc.pushToKepler(ID);
    expect(r.kepler?.folio).toBe('0002100');
    expect(pasos).toEqual(['apartar', 'entregar', 'soltar']);
    expect(soltados).toEqual([null]);
  });

  it('⛔ se suelta aunque Kepler no conteste (el envío lanza)', async () => {
    const { svc, pasos, soltados } = armar({ entregar: async () => { throw new Error('Connection terminated due to connection timeout'); } });
    await expect(svc.pushToKepler(ID)).rejects.toBeInstanceOf(BadRequestException);
    expect(pasos).toEqual(['apartar', 'entregar', 'soltar']);
    expect(soltados).toEqual([null]);
  });

  it('⛔ si otro lo está mandando, no se manda otra vez y se dice por qué', async () => {
    const { svc, entregar, pasos } = armar({ apartar: [], fila: { estado: 'approved', kepler_folio: null, kepler_push_status: 'sending' } });
    const err = await svc.pushToKepler(ID).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConflictException);
    expect((err as Error).message).toContain('se está mandando a Kepler en este momento');
    expect(entregar).not.toHaveBeenCalled();
    expect(pasos).toEqual(['apartar']);
  });

  it('si salió mientras tanto, contesta «ya estaba» con su folio y no escribe', async () => {
    const { svc, entregar } = armar({ apartar: [], fila: { estado: 'approved', kepler_sucursal: '07', kepler_folio: '0002099', kepler_push_status: null } });
    const r = await svc.pushToKepler(ID);
    expect(r).toMatchObject({ ya_estaba: true, kepler: { sucursal: '07', folio: '0002099' } });
    expect(entregar).not.toHaveBeenCalled();
  });

  it('si la cerraron mientras tanto, no escribe y lo dice', async () => {
    const { svc, entregar } = armar({ apartar: [], fila: { estado: 'cancelled', kepler_folio: null, kepler_push_status: null } });
    const err = await svc.pushToKepler(ID).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect((err as Error).message).toContain('cambió mientras se preparaba el envío (cancelled)');
    expect(entregar).not.toHaveBeenCalled();
  });

  it('CONTROL: sin la migración no aparta ni suelta, y escribe como hasta hoy', async () => {
    const { svc, pasos } = armar({ lista: false });
    await svc.pushToKepler(ID);
    expect(pasos).toEqual(['entregar']);
  });
});

describe('[PQ.198] DT38: desde el segundo intento, el traspaso lleva el freno contra lo ya pedido', () => {
  it('primer intento: no lleva el freno (recién aprobado no hay nada capturado después)', async () => {
    const { svc, entregar } = armar({ apartar: [{ intentos: 1 }] });
    await svc.pushToKepler(ID);
    expect(entregar.mock.calls[0][0]).not.toHaveProperty('sin_repetir_desde');
  });

  it('⭐ segundo intento: lo lleva, desde la aprobación', async () => {
    const { svc, entregar } = armar({ apartar: [{ intentos: 2 }] });
    await svc.pushToKepler(ID);
    expect(entregar.mock.calls[0][0]).toMatchObject({ sin_repetir_desde: APROBADA });
  });

  it('un intento de antes de la migración (sólo dejó su motivo) también cuenta', async () => {
    const { svc, entregar } = armar({ apartar: [{ intentos: 1 }], cab: { kepler_error: 'Tope diario del servidor' } });
    await svc.pushToKepler(ID);
    expect(entregar.mock.calls[0][0]).toMatchObject({ sin_repetir_desde: APROBADA });
  });

  it('NEGATIVA: la compra nunca lo lleva', async () => {
    const { svc, entregar } = armar({ apartar: [{ intentos: 3 }], cab: { source_type: 'supplier', prov_code: 'P1' as never, origen_kepler_code: null as never } });
    await svc.pushToKepler(ID);
    expect(entregar.mock.calls[0][0]).not.toHaveProperty('sin_repetir_desde');
  });

  it('⭐ «Mandar de todos modos» de un traspaso frenado por repetido sale sin el freno', async () => {
    const motivo = 'Ya se pidió en Kepler: después de aprobarse, …';
    const { svc, entregar, updates } = armar({ apartar: [{ intentos: 3 }], cab: { kepler_error: motivo }, fila: { source_type: 'branch', kepler_error: motivo } });
    await svc.pushToKeplerForzado(ID);
    // La constancia de quién lo mandó sabiendo qué se repite, antes de escribir.
    expect(updates[0]).toMatchObject({ tabla: 'commercial.purchase_requisitions', set: { updated_at: 'NOW()' } });
    expect(entregar).toHaveBeenCalledTimes(1);
    expect(entregar.mock.calls[0][0]).not.toHaveProperty('sin_repetir_desde');
  });

  it('NEGATIVA: «Mandar de todos modos» no salta otro freno de un traspaso', async () => {
    const { svc, entregar, updates } = armar({ cab: { kepler_error: 'Tope diario del servidor' }, fila: { source_type: 'branch', kepler_error: 'Tope diario del servidor' } });
    await expect(svc.pushToKeplerForzado(ID)).rejects.toBeInstanceOf(BadRequestException);
    expect(updates).toEqual([]);
    expect(entregar).not.toHaveBeenCalled();
  });
});

describe('[PQ.198] la respuesta perdida de Kepler queda por confirmar, no «no salió»', () => {
  it('⭐ un traspaso que falló al confirmar se suelta como «por confirmar» y lo dice', async () => {
    const { svc, soltados } = armar({ entregar: async () => ({ estado: 'rechazada', motivo: 'No se sabe si quedó en Kepler (falló al confirmar: …)', dudosa: true }) });
    const err = await svc.pushToKepler(ID).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect((err as Error).message).toContain('No se sabe si la RQ-2026-04001 quedó en Kepler');
    expect(soltados).toEqual(['unconfirmed']);
  });

  it('NEGATIVA: un rechazo de Kepler se suelta normal', async () => {
    const { svc, soltados } = armar({ entregar: async () => ({ estado: 'rechazada', motivo: 'Tope diario del servidor 07' }) });
    await svc.pushToKepler(ID).catch(() => undefined);
    expect(soltados).toEqual([null]);
  });
});
