import { BadRequestException } from '@nestjs/common';
import { LogisticsGuidesService } from './logistics-guides.service';
import { erroresLiberar, MOTIVO_MINIMO } from './guia-calculada.logic';

// [CML.5] Liberar de la bandeja un viaje cerrado que no cuadró: sólo con motivo; deja quién, cuándo y por qué.

const GID = 'a1aaaaaa-0000-4000-8000-00000000000c';
const USUARIO = 'bbbbbbbb-0000-4000-8000-000000000003';
const CERRADA = { status: 'pendiente', departure_time: '05:30:00', arrival_time: '16:00:00' };

describe('[CML.5] erroresLiberar', () => {
  it('un viaje cerrado con motivo suficiente: se puede', () => {
    expect(erroresLiberar(CERRADA, 'la sucursal ya capturó la entrada')).toEqual([]);
  });
  it('NEGATIVA: sin motivo, motivo corto, viaje sin cerrar o guía cancelada', () => {
    expect(erroresLiberar(CERRADA, undefined)[0]).toMatch(/por qué se libera/);
    expect(erroresLiberar(CERRADA, '  ok  ')[0]).toMatch(new RegExp(`al menos ${MOTIVO_MINIMO}`));
    expect(erroresLiberar({ ...CERRADA, departure_time: null }, 'la sucursal ya capturó la entrada')[0]).toMatch(/todavía no se cierra/);
    expect(erroresLiberar({ ...CERRADA, status: 'cancelada' }, 'la sucursal ya capturó la entrada')[0]).toMatch(/cancelada/);
  });
});

describe('[CML.5] LogisticsGuidesService.liberar', () => {
  function servicio(o: { guia?: Record<string, unknown> } = {}) {
    const updates: any[] = [];
    const trx: any = (tabla: string) => {
      const b: any = {
        where: () => b,
        whereNull: () => b,
        first: async () => (tabla === 'logistics.delivery_guides' ? { id: GID, number: 'G-7', ...CERRADA, ...o.guia } : undefined),
        update: (row: any) => ({
          returning: async () => {
            updates.push(row);
            return [{ id: GID, number: 'G-7', released_at: '2026-11-27T18:00:00.000Z' }];
          },
        }),
      };
      return b;
    };
    trx.fn = { now: () => 'now()' };
    const tk: any = { run: async (fn: any) => fn(trx) };
    const ctx: any = { get: () => ({ tenantId: 't', userId: USUARIO }) };
    return { svc: new LogisticsGuidesService(tk, ctx, {} as any), updates };
  }

  it('deja quién, cuándo y el motivo, y no toca horario, montos ni tripulación', async () => {
    const { svc, updates } = servicio();
    const r = await svc.liberar(GID, { motivo: '  la sucursal ya capturó la entrada ' });
    expect(r).toEqual({ id: GID, number: 'G-7', released_at: '2026-11-27T18:00:00.000Z' });
    expect(updates[0]).toMatchObject({ released_by: USUARIO, release_reason: 'la sucursal ya capturó la entrada' });
    for (const k of ['departure_time', 'arrival_time', 'driver_commission', 'per_diem_total', 'driver_id', 'helper1_id']) {
      expect(updates[0]).not.toHaveProperty(k);
    }
  });

  it('NEGATIVA: motivo corto, viaje sin cerrar o id inválido: no escribe', async () => {
    const a = servicio();
    await expect(a.svc.liberar(GID, { motivo: 'ok' })).rejects.toThrow(BadRequestException);
    const b = servicio({ guia: { arrival_time: null } });
    await expect(b.svc.liberar(GID, { motivo: 'la sucursal ya capturó la entrada' })).rejects.toThrow(/todavía no se cierra/);
    await expect(a.svc.liberar('no-es-uuid', { motivo: 'la sucursal ya capturó la entrada' })).rejects.toThrow(/id inválido/);
    for (const x of [a, b]) expect(x.updates).toHaveLength(0);
  });
});
