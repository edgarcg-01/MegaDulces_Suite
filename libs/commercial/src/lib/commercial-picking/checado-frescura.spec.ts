import { keplerLeidoAl } from './checado.service';

/** `[GP.13.3]` (UI.7) Hasta cuándo trae el ODS los pedidos de Kepler: lo que no se pudo medir es `null`, nunca «ahora». */
const trxCon = (hay: boolean, filas: unknown[]) => ({
  raw: vi.fn(async (sql: string) => (sql.includes('to_regclass') ? { rows: [{ hay }] } : { rows: filas })),
});

describe('[GP.13.3] keplerLeidoAl', () => {
  it('lee la última llegada de kdm1', async () => {
    const t = trxCon(true, [{ last_push_at: new Date('2026-12-14T21:00:00Z') }]);
    expect(await keplerLeidoAl(t as never)).toBe('2026-12-14T21:00:00.000Z');
    expect(t.raw.mock.calls[1][0]).toContain(`table_name = 'kdm1'`);
  });
  it('sin la tabla de estado del ODS: null (no se consulta)', async () => {
    const t = trxCon(false, []);
    expect(await keplerLeidoAl(t as never)).toBeNull();
    expect(t.raw).toHaveBeenCalledTimes(1);
  });
  it('sin renglón de kdm1: null', async () => {
    expect(await keplerLeidoAl(trxCon(true, []) as never)).toBeNull();
  });
});
