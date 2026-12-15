import { BadRequestException } from '@nestjs/common';
import { Permission, PERMISSIONS_KEY, ANY_PERMISSIONS_KEY } from '@megadulces/platform-core';
import { PosExcepcionesController, PosExcepcionesService, periodoDeExcepciones } from './pos-excepciones.controller';
import { actosDeExcepcion, excepcionesDeCaja } from './pos-excepciones';

/**
 * `[PDV.VAL]` V1 — Las excepciones de la caja las ve quien supervisa los arqueos (`RECONCILIATION_VER`), no la cajera, y
 * el periodo se valida antes de leer. Lo que la consulta hace con la base lo prueba `pos-excepciones.it.spec.ts`.
 */
vi.mock('./pos-excepciones', () => ({ excepcionesDeCaja: vi.fn(), actosDeExcepcion: vi.fn() }));

const T = '00000000-0000-0000-0000-00000000d01c';

describe('[PDV.VAL] excepciones de la caja — llave y periodo', () => {
  it('pide sólo RECONCILIATION_VER (la de la pestaña «Por cajera»), no la llave de la caja', () => {
    const m = PosExcepcionesController.prototype.listar as object;
    expect(Reflect.getMetadata(PERMISSIONS_KEY, m)).toEqual([Permission.RECONCILIATION_VER]);
    expect(Reflect.getMetadata(ANY_PERMISSIONS_KEY, m)).toBeUndefined();
  });

  it('sin fechas es hoy; con una sola, ese día', () => {
    expect(periodoDeExcepciones(undefined, undefined, '2026-12-15')).toEqual({ desde: '2026-12-15', hasta: '2026-12-15' });
    expect(periodoDeExcepciones('2026-12-01', '', '2026-12-15')).toEqual({ desde: '2026-12-01', hasta: '2026-12-01' });
    expect(periodoDeExcepciones('2026-12-01', '2026-12-15', '2026-12-15')).toEqual({ desde: '2026-12-01', hasta: '2026-12-15' });
  });

  it('NEGATIVA: fecha que no existe, al revés o más de 93 días: 400', () => {
    expect(() => periodoDeExcepciones('2026-02-30', undefined, 'x')).toThrow(BadRequestException);
    expect(() => periodoDeExcepciones('2026-12-15', '2026-12-01', 'x')).toThrow(BadRequestException);
    expect(() => periodoDeExcepciones('15/12/2026', undefined, 'x')).toThrow(BadRequestException);
    expect(() => periodoDeExcepciones('2026-09-01', '2026-12-03', 'x')).toThrow(BadRequestException); // 94 días
    expect(periodoDeExcepciones('2026-09-01', '2026-12-02', 'x').hasta).toBe('2026-12-02');            // 93: el borde pasa
  });

  it('lee con el tenant de la sesión; sin eventos, la edad del libro es desconocida, no fresca', async () => {
    const usados: string[] = [];
    const tk = { run: async (t: string, f: (trx: unknown) => unknown) => { usados.push(t); return f({}); } };
    vi.mocked(excepcionesDeCaja).mockResolvedValue({ cajeras: [], ultimo_recibido: null });
    vi.mocked(actosDeExcepcion).mockResolvedValue({ excepciones: [], completas: true });
    const r = await new PosExcepcionesService(tk as never, { requireTenantId: () => T } as never).listar({ desde: '2026-12-15', hasta: '2026-12-15' }, ['04']);
    expect(usados).toEqual([T]);
    expect(vi.mocked(excepcionesDeCaja).mock.calls[0][2]).toEqual({ desde: '2026-12-15', hasta: '2026-12-15', warehouse_codes: ['04'] });
    expect(vi.mocked(actosDeExcepcion).mock.calls[0][3]).toBe(1000);
    expect(r.excepciones_completas).toBe(true);
    expect(r.freshness.status).toBe('unknown');
    expect(Number.isNaN(Date.parse(r.generated_at))).toBe(false);
  });
});
