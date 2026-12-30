import type { PriceChangeRow } from '@megadulces/contracts';
import { PriceChangeNoticesService } from './price-change-notices.service';

/** `[CPK.1.7.6]` Un precio por volumen no depende de la bitácora: se avisa aunque ella no haya llegado, y eso se declara. */
const dia = (n: number): string => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const VOLUMEN: PriceChangeRow = { sku: '1', name: 'P', unidad: 'PZA', precio_anterior: null, precio_nuevo: 9, delta: null, es_baja: false, hora: '10:00:00', volumen: { desde_anterior: null, desde_nuevo: 3 } };

function armar(filas: Record<string, PriceChangeRow[]>) {
  const inserts: unknown[][] = [];
  const trx = { raw: async (sql: string, p: unknown[] = []) => {
    if (/INSERT INTO commercial\.price_change_notices/.test(sql)) { inserts.push(p); return { rows: [{ nuevo: true, id: 'n' }] }; }
    return { rows: /current_tenant_id/.test(sql) ? [{ t: 'T' }] : [] };
  } };
  const labels = {
    branchesIn: async () => ['01', '02'].map((sucursal) => ({ sucursal, nombre: null, ultimo_dia: dia(10) })),
    filasDelDia: async (_t: unknown, plaza: string) => filas[plaza] ?? [],
  };
  const tk = { run: async (a: unknown, b?: unknown) => ((typeof a === 'function' ? a : b) as (t: unknown) => unknown)(trx) };
  return { svc: new PriceChangeNoticesService({} as never, tk as never, labels as never), inserts };
}

describe('[CPK.1.7.6] el aviso con la bitácora atrasada', () => {
  it('⛔ avisa el precio por volumen y sigue diciendo que esa plaza no tiene dato; la otra no cuenta como «sin cambios»', async () => {
    const { svc, inserts } = armar({ '01': [VOLUMEN] });
    const r = await svc.generarParaTenant('T', 'tarde', dia(3));
    expect(inserts.map((p) => p.slice(1, 2).concat(p.slice(4)))).toEqual([['01', 1, 0, 1, 0]]);
    expect(r).toMatchObject({ creados: 1, sin_cambios: 0, sin_dato: ['01', '02'] });
  });

  it('el envío a mano hace lo mismo', async () => {
    const { svc } = armar({ '01': [VOLUMEN] });
    const r = await svc.share({ plazas: ['01', '02'], fecha: dia(3) }, 'yo', null);
    expect(r.map((x) => [x.plaza, x.estado, x.productos])).toEqual([['01', 'enviado', 1], ['02', 'sin_dato', 0]]);
  });
});
