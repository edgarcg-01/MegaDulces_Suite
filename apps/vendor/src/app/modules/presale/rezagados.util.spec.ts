import type { PresaleOrderRow } from '@megadulces/contracts';
import { separar } from './rezagados.util';

const p = (id: string, stage: string, f: string) => ({ id, stage, requested_delivery_date: f }) as unknown as PresaleOrderRow;
const ids = (l: PresaleOrderRow[]) => l.map((x) => x.id);

describe('[MCP.81] rezagados', () => {
  it('ayer no es rezagado; hace dos días sí; y nada se pierde ni se repite', () => {
    const lista = [
      p('cobrado-ayer', 'cobrado', '2026-12-23'), p('cobrado-viejo', 'cobrado', '2026-12-22'),
      p('surtir-ayer', 'por_surtir', '2026-12-23'), p('surtir-viejo', 'por_surtir', '2026-12-22'),
      p('surtido-viejo', 'en_surtido', '2026-12-01'), p('caja-viejo', 'en_caja', '2026-12-01'),
    ];
    const s = separar(lista, '2026-12-24');
    expect(ids(s.listos)).toEqual(['cobrado-ayer']);
    expect(ids(s.cobradosSinLlevar)).toEqual(['cobrado-viejo']);
    expect(ids(s.vencidos)).toEqual(['surtir-viejo']);
    // Lo que ya tomó el surtidor o está en caja no se ofrece para cancelar, por viejo que sea.
    expect(ids(s.enAlmacen)).toEqual(['surtir-ayer', 'surtido-viejo', 'caja-viejo']);
    expect(Object.values(s).flat()).toHaveLength(lista.length);
  });
});
