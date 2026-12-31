import { BadRequestException } from '@nestjs/common';
import { TRIPULACION_EN_GUIAS, validarToma } from './nuevo-embarque.logic';
import { LogisticsShipmentsService } from '../logistics-shipments/logistics-shipments.service';

/**
 * `[EMB.MAS-AYUDANTES]` Tomar el viaje de Kepler (EMB.22) sólo registra lo del EMBARQUE: la tripulación se
 * captura en Guías. Los ayudantes 3 a 6 tampoco entran al tomar: `extra_helper_ids` (lo que mandan las
 * pantallas) y `extra_helpers` (como los devuelve la API) se rechazan con el mismo aviso que `helper1_id`, en
 * vez de tragárselos sin avisar (la guía nacía con `extra_helpers = '[]'` y una respuesta 201).
 *
 * Lo que decide algo y por eso se prueba:
 *   · NEGATIVA: con alguien en cualquiera de las dos listas, `validarToma` responde TRIPULACION_EN_GUIAS;
 *   · NEGATIVA: el POST de la toma responde 400 con ese aviso y no llega a la base;
 *   · CONTROL: una lista vacía, null o sin el campo no es traerlos (una pantalla que siempre manda el campo).
 *
 * Personas y folios de prueba, inventados.
 */

const AYUDANTE = 'aaaaaaaa-0000-4000-8000-0000000000c3';
const base = { delivery_type: 'route' };
const ctx = { ya_tomado_folio: null };

describe('[EMB.MAS-AYUDANTES] validarToma: los ayudantes 3 a 6 se capturan en Guías, no al tomar el viaje', () => {
  it('referencia: con el ayudante 1 el aviso es TRIPULACION_EN_GUIAS', () => {
    expect(validarToma({ ...base, helper1_id: AYUDANTE }, ctx)).toEqual([TRIPULACION_EN_GUIAS]);
  });

  it('NEGATIVA: extra_helper_ids con alguien → el mismo aviso que con helper1_id', () => {
    expect(validarToma({ ...base, extra_helper_ids: [AYUDANTE] }, ctx)).toEqual([TRIPULACION_EN_GUIAS]);
  });

  it('NEGATIVA: extra_helpers (la forma en que la API los devuelve) → el mismo aviso', () => {
    expect(validarToma({ ...base, extra_helpers: [{ driver_id: AYUDANTE, commission: 0 }] }, ctx)).toEqual([TRIPULACION_EN_GUIAS]);
  });

  it('NEGATIVA: algo que no es una lista también cuenta como traerlos', () => {
    expect(validarToma({ ...base, extra_helper_ids: AYUDANTE }, ctx)).toEqual([TRIPULACION_EN_GUIAS]);
  });

  it('CONTROL: la lista vacía, null o sin el campo no es traerlos', () => {
    for (const vacio of [
      {}, { extra_helper_ids: [] }, { extra_helper_ids: null }, { extra_helpers: [] }, { extra_helpers: null },
      { extra_helper_ids: [], extra_helpers: [] },
    ]) {
      expect(validarToma({ ...base, ...vacio }, ctx)).toEqual([]);
    }
  });
});

describe('[EMB.MAS-AYUDANTES] POST de la toma con ayudantes extra: 400 y no se crea nada', () => {
  /** La toma con una hoja de Kepler mínima; la base sólo anota si se llegó a ella. */
  function servicio() {
    const usos: string[] = [];
    const tk = { run: async () => { usos.push('base'); throw new Error('llegó a la base'); } };
    const ctxT = { requireTenantId: () => '00000000-0000-0000-0000-00000000d01c' };
    const erp = { nuevoEmbarque: async () => ({ viaje: { fecha: '2026-12-30' }, tomado: null, paradas: [] }) };
    return { svc: new LogisticsShipmentsService(tk as never, ctxT as never, {} as never, erp as never), usos };
  }

  it('NEGATIVA: con extra_helper_ids responde 400 TRIPULACION_EN_GUIAS sin abrir la transacción', async () => {
    const { svc, usos } = servicio();
    const r = svc.createFromKepler('06', '0009801', { delivery_type: 'route', extra_helper_ids: [AYUDANTE] });
    await expect(r).rejects.toThrow(BadRequestException);
    await expect(r).rejects.toThrow(TRIPULACION_EN_GUIAS);
    expect(usos).toEqual([]);
  });

  it('CONTROL: con la lista vacía la validación pasa y la toma sigue hasta la base', async () => {
    const { svc, usos } = servicio();
    await expect(svc.createFromKepler('06', '0009801', { delivery_type: 'route', extra_helper_ids: [] })).rejects.toThrow('llegó a la base');
    expect(usos).toEqual(['base']);
  });
});
