import { BadRequestException, ConflictException } from '@nestjs/common';
import { LogisticsGuidesService } from './logistics-guides.service';
import { choferDistintoDelVisto, choferYaEnUnVale } from './guia-calculada.logic';

/**
 * [EMB.SIN-TRIPULACION] Dos huecos de cambiar al chofer mientras falte el horario.
 *
 * 1. La guardia del UPDATE compara contra el chofer que el SERVIDOR leyó en esa misma petición: si otra
 *    persona lo cambió antes, con la pantalla abierta, nadie se daba cuenta y quien guardaba después le
 *    regresaba la guía (y su comisión) al chofer que veía, o la cerraba con el de la otra persona sin
 *    saberlo. Ahora la pantalla manda el chofer que tenía a la vista y, si ya no es ése, 409 sin escribir.
 * 2. Al reabrir un viaje ya pagado, cambiar al chofer dejaba cobrable el mismo viaje para el nuevo con el
 *    renglón del anterior todavía en su vale: se pagaba dos veces. Ahora, con el pago del chofer en un vale
 *    vivo (no rechazado), el chofer no se cambia.
 *
 * Personas, folios y montos de prueba, inventados.
 */

type Fila = Record<string, unknown>;
const GID = 'a1aaaaaa-0000-4000-8000-0000000000f1';
const OTRA_GUIA = 'a1aaaaaa-0000-4000-8000-0000000000f2';
const VISTO = 'aaaaaaaa-0000-4000-8000-0000000000f1';
const OTRO = 'aaaaaaaa-0000-4000-8000-0000000000f2';
const ELEGIDO = 'aaaaaaaa-0000-4000-8000-0000000000f3';
const AYUDANTE = 'aaaaaaaa-0000-4000-8000-0000000000f4';
const VALE = 'cccccccc-0000-4000-8000-0000000000f1';
const VALE_2 = 'cccccccc-0000-4000-8000-0000000000f2';
const USUARIO = 'bbbbbbbb-0000-4000-8000-0000000000f1';
const HOJA = { comision: { driver: 90, helper: 50, sin_tarifa: [], ruta_usada: { clave: 'R9', nombre: 'RUTA INVENTADA', route_id: 'r9' } }, resumen: { paradas_sin_ruta: 0 } };
const TARIFAS = [{ key: 'viatico_cafe', value: '50' }, { key: 'viatico_desayuno', value: '100' }, { key: 'viatico_comida', value: '100' }, { key: 'viatico_cena', value: '100' }];
const HORARIO = { departure_time: '06:00', arrival_time: '15:00', overnight: false };
const CAMBIO_DE_CHOFER = /Otra persona acaba de cambiar al chofer de esta guía/;

/** La base en memoria: la guía, su embarque, el padrón, los renglones de vale y los vales. */
function base(o: { guia?: Fila; lineas?: Fila[]; vales?: Fila[] } = {}) {
  const persona = (id: string, nombre: string): Fila => ({ id, full_name: nombre, active: true, status: 'activo' });
  return {
    guia: {
      id: GID, number: 'GUIA-2026-09951', status: 'pendiente', shipment_id: 'e1', deleted_at: null,
      driver_id: VISTO, helper1_id: null, helper2_id: null, departure_time: null, arrival_time: null, ...o.guia,
    } as Fila,
    embarque: { id: 'e1', status: 'programado', route_id: null, kepler_sucursal: '06', kepler_guia: '0009951', deleted_at: null } as Fila,
    padron: Object.fromEntries([
      persona(VISTO, 'CHOFER INVENTADO UNO'), persona(OTRO, 'CHOFER INVENTADO DOS'),
      persona(ELEGIDO, 'CHOFER INVENTADO TRES'), persona(AYUDANTE, 'AYUDANTE INVENTADO'),
    ].map((p) => [p['id'] as string, p])) as Record<string, Fila>,
    lineas: (o.lineas ?? []) as Fila[],
    vales: (o.vales ?? []) as Fila[],
    escrituras: [] as Fila[],
  };
}
type Base = ReturnType<typeof base>;

/** Un renglón vigente de un vale: lo de esta guía para `driver_id`. */
const renglon = (x: Fila = {}): Fila => ({
  source: 'guia', source_id: GID, driver_id: VISTO, concept: 'comision', vigente: true, expense_proof_id: VALE, ...x,
});

/** Un doble de knex: guarda las condiciones y las evalúa al leer o al escribir. */
function trxDe(b: Base) {
  const trx = ((tabla: string) => {
    const conds: Array<(r: Fila) => boolean> = [];
    const filas = (): Fila[] => (
      tabla === 'logistics.delivery_guides' ? [b.guia]
        : tabla === 'logistics.shipments' ? [b.embarque]
          : tabla === 'logistics.drivers' ? Object.values(b.padron)
            : tabla === 'finance.trip_pay_lines' ? b.lineas
              : tabla === 'finance.expense_proofs' ? b.vales : []
    ).filter((r) => conds.every((c) => c(r)));
    const qb = {
      where(x: unknown, v?: unknown) {
        if (typeof x === 'function') {
          const grupo: Array<(r: Fila) => boolean> = [];
          const q = {
            whereNull: (c: string) => { grupo.push((r) => r[c] == null); return q; },
            orWhereNull: (c: string) => { grupo.push((r) => r[c] == null); return q; },
          };
          x(q);
          conds.push((r) => grupo.some((f) => f(r)));
        } else if (typeof x === 'string') conds.push((r) => r[x] === v);
        else if (x && typeof x === 'object') for (const [k, val] of Object.entries(x as Fila)) conds.push((r) => r[k] === val);
        return qb;
      },
      whereNull(c: string) { conds.push((r) => r[c] == null); return qb; },
      whereIn(c: string, vals: unknown[]) { conds.push((r) => vals.includes(r[c])); return qb; },
      whereNot(c: string, v: unknown) { conds.push((r) => r[c] !== v); return qb; },
      async first() { const f = filas()[0]; return f ? { ...f } : undefined; },
      async select() { return tabla === 'logistics.config_finance' ? TARIFAS : filas().map((r) => ({ ...r })); },
      update(patch: Fila) {
        return {
          returning: async () => {
            if (tabla !== 'logistics.delivery_guides' || !conds.every((c) => c(b.guia))) return [];
            const cambios = Object.fromEntries(Object.entries(patch).filter(([k]) => k !== 'updated_at' && k !== 'crew_saved_at'));
            Object.assign(b.guia, cambios);
            b.escrituras.push(cambios);
            return [{ ...b.guia, crew_saved_at: new Date('2026-12-30T08:00:00Z') }];
          },
        };
      },
    };
    return qb;
  }) as unknown as { (tabla: string): unknown; fn: { now: () => string } };
  trx.fn = { now: () => 'now()' };
  return trx;
}

function servicio(b: Base) {
  const tk = { run: async (fn: (t: unknown) => unknown) => fn(trxDe(b)) };
  const ctx = { get: () => ({ tenantId: '00000000-0000-0000-0000-00000000d01c', userId: USUARIO }), requireTenantId: () => '00000000-0000-0000-0000-00000000d01c' };
  return new LogisticsGuidesService(tk as never, ctx as never, { nuevoEmbarque: async () => HOJA } as never);
}

describe('[EMB.SIN-TRIPULACION] regla: ¿otra persona cambió al chofer que vio la pantalla?', () => {
  it('compara el chofer visto con el de la guía; sin chofer visto (pantalla anterior a la regla) no compara', () => {
    expect(choferDistintoDelVisto(VISTO, VISTO)).toBe(false);
    expect(choferDistintoDelVisto(null, null)).toBe(false);
    expect(choferDistintoDelVisto(VISTO, OTRO)).toBe(true);
    expect(choferDistintoDelVisto(null, OTRO)).toBe(true);
    expect(choferDistintoDelVisto(VISTO, null)).toBe(true);
    expect(choferDistintoDelVisto(undefined, OTRO)).toBe(false);
  });

  it('el aviso del vale dice el folio cuando lo tiene; si no, «un vale»', () => {
    expect(choferYaEnUnVale([null, 'VALE-INVENTADO-7'])).toBe(
      'El pago de este viaje al chofer ya está en el vale VALE-INVENTADO-7: para cambiar al chofer, primero hay que rechazar ese vale.');
    expect(choferYaEnUnVale([null])).toContain('ya está en un vale:');
  });
});

describe('[EMB.SIN-TRIPULACION] guardar compara contra el chofer que la pantalla tenía a la vista', () => {
  // La pantalla mostró a VISTO; mientras estaba abierta, otra persona lo cambió a OTRO.
  const yaCambiado = () => base({ guia: { driver_id: OTRO } });

  it('NEGATIVA (a): cierra sin tocar al chofer → 409 y no escribe; la guía NO se cierra con el chofer de la otra persona', async () => {
    const b = yaCambiado();
    const r = servicio(b).complete(GID, { helper1_id: AYUDANTE, helper2_id: null, ...HORARIO }, VISTO);
    await expect(r).rejects.toThrow(ConflictException);
    await expect(r).rejects.toThrow(CAMBIO_DE_CHOFER);
    expect(b.escrituras).toEqual([]);
    expect(b.guia['driver_id']).toBe(OTRO);
    expect(b.guia['departure_time']).toBeNull();
  });

  it('NEGATIVA (b): guarda sólo ayudantes al salir → 409 y no escribe', async () => {
    const b = yaCambiado();
    await expect(servicio(b).guardarTripulacion(GID, { helper1_id: AYUDANTE, helper2_id: null }, VISTO)).rejects.toThrow(CAMBIO_DE_CHOFER);
    expect(b.escrituras).toEqual([]);
    expect(b.guia['helper1_id']).toBeNull();
  });

  it('NEGATIVA (c): elige a otro chofer → 409 y no pisa el cambio de la otra persona (ni al salir ni al cerrar)', async () => {
    const b = yaCambiado();
    await expect(servicio(b).guardarTripulacion(GID, { driver_id: ELEGIDO, helper1_id: null, helper2_id: null }, VISTO)).rejects.toThrow(CAMBIO_DE_CHOFER);
    await expect(servicio(b).complete(GID, { driver_id: ELEGIDO, helper1_id: null, helper2_id: null, ...HORARIO }, VISTO)).rejects.toThrow(CAMBIO_DE_CHOFER);
    expect(b.escrituras).toEqual([]);
    expect(b.guia['driver_id']).toBe(OTRO);
  });

  it('NEGATIVA: la pantalla no veía chofer (vacío) y otra persona ya puso uno → 409', async () => {
    const b = yaCambiado();
    await expect(servicio(b).guardarTripulacion(GID, { driver_id: ELEGIDO, helper1_id: null, helper2_id: null }, '')).rejects.toThrow(CAMBIO_DE_CHOFER);
    expect(b.escrituras).toEqual([]);
  });

  it('NEGATIVA: un chofer visto que no es un id es 400 y no escribe (un 409 diría algo que no pasó)', async () => {
    const b = base();
    await expect(servicio(b).guardarTripulacion(GID, { helper1_id: null, helper2_id: null }, 'no-es-un-id')).rejects.toThrow(BadRequestException);
    await expect(servicio(b).complete(GID, { helper1_id: null, helper2_id: null, ...HORARIO }, [VISTO, OTRO] as unknown as string)).rejects.toThrow(BadRequestException);
    expect(b.escrituras).toEqual([]);
  });

  it('CONTROL: con el mismo chofer que vio la pantalla, guarda y cierra, también cambiándolo', async () => {
    const b1 = base();
    await servicio(b1).guardarTripulacion(GID, { driver_id: ELEGIDO, helper1_id: AYUDANTE, helper2_id: null }, VISTO);
    expect(b1.guia).toMatchObject({ driver_id: ELEGIDO, helper1_id: AYUDANTE });
    const b2 = base();
    await servicio(b2).complete(GID, { helper1_id: AYUDANTE, helper2_id: null, ...HORARIO }, VISTO);
    expect(b2.escrituras).toEqual([expect.objectContaining({ driver_id: VISTO, driver_commission: 90, departure_time: '06:00' })]);
  });

  it('CONTROL: la guía sin chofer y la pantalla sin chofer (vacío) → se elige y se guarda', async () => {
    const b = base({ guia: { driver_id: null } });
    await servicio(b).complete(GID, { driver_id: ELEGIDO, helper1_id: null, helper2_id: null, ...HORARIO }, '');
    expect(b.guia['driver_id']).toBe(ELEGIDO);
  });

  it('CONTROL: sin chofer visto (una pantalla anterior a la regla) se comporta como antes', async () => {
    const b = yaCambiado();
    await servicio(b).guardarTripulacion(GID, { helper1_id: AYUDANTE, helper2_id: null });
    expect(b.guia).toMatchObject({ driver_id: OTRO, helper1_id: AYUDANTE });
  });
});

describe('[EMB.SIN-TRIPULACION] con el pago del chofer en un vale vivo, el chofer no se cambia', () => {
  // Viaje reabierto: sin horario (se borró al reabrir), la tripulación se quedó; lo de VISTO ya estaba en un vale.
  const pagado = (vale: Fila = {}, lineas: Fila[] = [renglon(), renglon({ concept: 'viatico' })]) =>
    base({ lineas, vales: [{ id: VALE, status: 'recibida', folio_solicitud: 'VALE-INVENTADO-7', ...vale }] });

  it('NEGATIVA: al salir, cambiar al chofer → 409 con el folio del vale, y no escribe', async () => {
    const b = pagado();
    const r = servicio(b).guardarTripulacion(GID, { driver_id: OTRO, helper1_id: null, helper2_id: null }, VISTO);
    await expect(r).rejects.toThrow(ConflictException);
    await expect(r).rejects.toThrow('ya está en el vale VALE-INVENTADO-7');
    expect(b.escrituras).toEqual([]);
    expect(b.guia['driver_id']).toBe(VISTO);
  });

  it('NEGATIVA: al cerrar otra vez, cambiar al chofer → 409, y no escribe', async () => {
    const b = pagado();
    await expect(servicio(b).complete(GID, { driver_id: OTRO, helper1_id: null, helper2_id: null, ...HORARIO }, VISTO))
      .rejects.toThrow('para cambiar al chofer, primero hay que rechazar ese vale');
    expect(b.escrituras).toEqual([]);
  });

  it('NEGATIVA: el vale todavía sin folio también frena («un vale»); y basta un vale vivo aunque otro esté rechazado', async () => {
    const b1 = pagado({ folio_solicitud: null });
    await expect(servicio(b1).guardarTripulacion(GID, { driver_id: OTRO, helper1_id: null, helper2_id: null })).rejects.toThrow('ya está en un vale');
    const b2 = base({
      lineas: [renglon({ expense_proof_id: VALE_2 }), renglon({ concept: 'viatico' })],
      vales: [{ id: VALE_2, status: 'rechazada', folio_solicitud: 'VALE-INVENTADO-8' }, { id: VALE, status: 'recibida', folio_solicitud: 'VALE-INVENTADO-7' }],
    });
    await expect(servicio(b2).guardarTripulacion(GID, { driver_id: OTRO, helper1_id: null, helper2_id: null })).rejects.toThrow('VALE-INVENTADO-7');
    for (const b of [b1, b2]) expect(b.escrituras).toEqual([]);
  });

  it('CONTROL: con el vale rechazado (el renglón sigue vigente hasta el siguiente vale), sí se cambia', async () => {
    const b = pagado({ status: 'rechazada' });
    await servicio(b).guardarTripulacion(GID, { driver_id: OTRO, helper1_id: null, helper2_id: null }, VISTO);
    expect(b.guia['driver_id']).toBe(OTRO);
  });

  it('CONTROL: renglón ya no vigente, de otra guía o de un ayudante: no frena el cambio de chofer', async () => {
    for (const l of [renglon({ vigente: false }), renglon({ source_id: OTRA_GUIA }), renglon({ driver_id: AYUDANTE })]) {
      const b = pagado({}, [l]);
      await servicio(b).complete(GID, { driver_id: OTRO, helper1_id: null, helper2_id: null, ...HORARIO }, VISTO);
      expect(b.guia['driver_id']).toBe(OTRO);
    }
  });

  it('CONTROL: sin cambiar al chofer (sólo ayudantes, o cerrar con el mismo), el vale no frena', async () => {
    const b1 = pagado();
    await servicio(b1).guardarTripulacion(GID, { helper1_id: AYUDANTE, helper2_id: null }, VISTO);
    expect(b1.guia).toMatchObject({ driver_id: VISTO, helper1_id: AYUDANTE });
    const b2 = pagado();
    await servicio(b2).complete(GID, { driver_id: VISTO, helper1_id: null, helper2_id: null, ...HORARIO }, VISTO);
    expect(b2.guia).toMatchObject({ driver_id: VISTO, departure_time: '06:00' });
  });
});
