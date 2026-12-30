import { BadRequestException, ConflictException } from '@nestjs/common';
import { LogisticsGuidesService } from './logistics-guides.service';
import { capturaCompleta, TRIPULACION_YA_CON_HORARIO, validarTripulacion } from './guia-calculada.logic';
import * as logica from './guia-calculada.logic';

/**
 * [EMB.SIN-TRIPULACION] El chofer lo pone Logística, no Kepler. La guía nace sin chofer y, si ya
 * trae uno, se cambia igual que los ayudantes: mientras falte el horario. Con el horario capturado
 * (comisión y viático calculados) ya no se cambia; para eso está reabrir el viaje.
 *
 * Personas, rutas y montos de prueba, inventados.
 */

const GID = 'a1aaaaaa-0000-4000-8000-000000000031';
const CHOFER = 'aaaaaaaa-0000-4000-8000-000000000011';
const OTRO = 'aaaaaaaa-0000-4000-8000-000000000012';
const AYUDANTE = 'aaaaaaaa-0000-4000-8000-000000000013';
const INACTIVO = 'aaaaaaaa-0000-4000-8000-000000000014';
const USUARIO = 'bbbbbbbb-0000-4000-8000-000000000011';

const BODY = { helper1_id: AYUDANTE, helper2_id: null, departure_time: '06:00', arrival_time: '15:00', overnight: false };
const HOJA = { comision: { driver: 90, helper: 50, sin_tarifa: [], ruta_usada: { clave: 'R9', nombre: 'RUTA INVENTADA', route_id: 'r9' } }, resumen: { paradas_sin_ruta: 0 } };

describe('[EMB.SIN-TRIPULACION] reglas: el chofer elegido manda sobre el que trae la guía', () => {
  it('cambiar al chofer de la guía ya no es error', () => {
    expect(validarTripulacion({ driver_id: OTRO, helper1_id: null, helper2_id: null }, { chofer_guia: CHOFER })).toEqual([]);
  });

  it('la captura al completar lleva al chofer elegido; sin elegir, se queda el de la guía', () => {
    expect(capturaCompleta({ ...BODY, driver_id: OTRO }, { chofer_guia: CHOFER }).driver_id).toBe(OTRO);
    expect(capturaCompleta(BODY, { chofer_guia: CHOFER }).driver_id).toBe(CHOFER);
    expect(capturaCompleta({ ...BODY, driver_id: null }, { chofer_guia: CHOFER }).driver_id).toBe(CHOFER);
  });

  it('NEGATIVA: el chofer nuevo no puede ir también como ayudante', () => {
    expect(validarTripulacion({ driver_id: AYUDANTE, helper1_id: AYUDANTE, helper2_id: null }, { chofer_guia: CHOFER }))
      .toEqual(['El chofer no puede ir también como ayudante.']);
  });

  it('NEGATIVA: sin chofer en la guía y sin elegir, falta el chofer', () => {
    expect(validarTripulacion({ helper1_id: AYUDANTE, helper2_id: null }, { chofer_guia: null })).toEqual(['Elige al chofer.']);
  });

  it('ya no existe el aviso «corrígelo en Kepler»', () => {
    expect(Object.keys(logica)).not.toContain('CHOFER_DE_KEPLER');
  });
});

describe('[EMB.SIN-TRIPULACION] el servicio acepta cambiar al chofer hasta que se captura el horario', () => {
  function servicio(o: { guia?: Record<string, unknown>; embarque?: Record<string, unknown> } = {}) {
    const updates: Record<string, unknown>[] = [];
    const padron: Record<string, Record<string, unknown>> = {
      [CHOFER]: { id: CHOFER, full_name: 'CHOFER INVENTADO UNO', active: true, status: 'activo' },
      [OTRO]: { id: OTRO, full_name: 'CHOFER INVENTADO DOS', active: true, status: 'activo' },
      [AYUDANTE]: { id: AYUDANTE, full_name: 'AYUDANTE INVENTADO', active: true, status: 'activo' },
      [INACTIVO]: { id: INACTIVO, full_name: 'CHOFER INVENTADO DADO DE BAJA', active: false, status: 'baja' },
    };
    const guia = { id: GID, number: 'GUIA-2026-09031', status: 'pendiente', shipment_id: 'e9', driver_id: CHOFER, departure_time: null, arrival_time: null, ...o.guia };
    const embarque = { id: 'e9', status: 'programado', route_id: null, kepler_sucursal: '06', kepler_guia: '0009031', ...o.embarque };
    const trx: any = (tabla: string) => {
      let id: string | undefined;
      const b: any = {
        where: (x: unknown) => {
          if (typeof x === 'function') x({ whereNull: () => ({ orWhereNull: () => ({ orWhereNull: () => b }) }) });
          else if (x && typeof x === 'object' && 'id' in (x as Record<string, unknown>)) id = String((x as Record<string, unknown>)['id']);
          return b;
        },
        whereNull: () => b,
        first: async () => {
          if (tabla === 'logistics.delivery_guides') return guia;
          if (tabla === 'logistics.shipments') return embarque;
          if (tabla === 'logistics.drivers') return id ? padron[id] : undefined;
          return undefined;
        },
        select: async () => tabla === 'logistics.config_finance'
          ? [{ key: 'viatico_cafe', value: '50' }, { key: 'viatico_desayuno', value: '100' }, { key: 'viatico_comida', value: '100' }, { key: 'viatico_cena', value: '100' }]
          : [],
        update: (row: Record<string, unknown>) => ({
          returning: async () => {
            updates.push(row);
            return [{ id: GID, number: guia.number, ...row, crew_saved_at: new Date('2026-12-20T14:00:00Z') }];
          },
        }),
      };
      return b;
    };
    trx.fn = { now: () => 'now()' };
    const tk: any = { run: async (fn: any) => fn(trx) };
    const ctx: any = { get: () => ({ tenantId: '00000000-0000-0000-0000-00000000d01c', userId: USUARIO }) };
    const erp: any = { nuevoEmbarque: async () => HOJA };
    return { svc: new LogisticsGuidesService(tk, ctx, erp), updates };
  }

  it('al salir: la guía con chofer se guarda con el chofer que eligió Logística', async () => {
    const { svc, updates } = servicio();
    const r = await svc.guardarTripulacion(GID, { driver_id: OTRO, helper1_id: AYUDANTE, helper2_id: null });
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ driver_id: OTRO, helper1_id: AYUDANTE, helper2_id: null, crew_saved_by: USUARIO });
    expect(r.driver_id).toBe(OTRO);
  });

  it('al salir: sin mandar chofer, se queda el de la guía', async () => {
    const { svc, updates } = servicio();
    await svc.guardarTripulacion(GID, { helper1_id: AYUDANTE, helper2_id: null });
    expect(updates[0]).toMatchObject({ driver_id: CHOFER });
  });

  it('al completar: la guía con chofer se completa con el elegido y su comisión', async () => {
    const { svc, updates } = servicio();
    await svc.complete(GID, { ...BODY, driver_id: OTRO });
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ driver_id: OTRO, driver_commission: 90, helper1_id: AYUDANTE, helper1_commission: 50, departure_time: '06:00' });
  });

  it('NEGATIVA: el chofer nuevo dado de baja no se guarda, ni al salir ni al completar', async () => {
    const a = servicio();
    await expect(a.svc.guardarTripulacion(GID, { driver_id: INACTIVO, helper1_id: null, helper2_id: null }))
      .rejects.toThrow(/CHOFER INVENTADO DADO DE BAJA no está activo \(driver_id\)/);
    const b = servicio();
    await expect(b.svc.complete(GID, { ...BODY, driver_id: INACTIVO }))
      .rejects.toThrow(/CHOFER INVENTADO DADO DE BAJA no está activo \(driver_id\)/);
    for (const x of [a, b]) expect(x.updates).toHaveLength(0);
  });

  it('NEGATIVA: el chofer nuevo repetido como ayudante es 400 y no toca la guía', async () => {
    const { svc, updates } = servicio();
    await expect(svc.guardarTripulacion(GID, { driver_id: AYUDANTE, helper1_id: AYUDANTE, helper2_id: null }))
      .rejects.toThrow(BadRequestException);
    await expect(svc.complete(GID, { ...BODY, driver_id: AYUDANTE }))
      .rejects.toThrow('El chofer no puede ir también como ayudante.');
    expect(updates).toHaveLength(0);
  });

  it('CONTROL: con el horario ya capturado, el chofer ya no se cambia (ni al salir ni al completar)', async () => {
    const conHorario = { guia: { departure_time: '06:00:00', arrival_time: '15:00:00' } };
    const a = servicio(conHorario);
    await expect(a.svc.guardarTripulacion(GID, { driver_id: OTRO, helper1_id: null, helper2_id: null })).rejects.toThrow(TRIPULACION_YA_CON_HORARIO);
    const b = servicio(conHorario);
    await expect(b.svc.complete(GID, { ...BODY, driver_id: OTRO })).rejects.toThrow(ConflictException);
    for (const x of [a, b]) expect(x.updates).toHaveLength(0);
  });
});
