import { describe, expect, it } from 'vitest';
import type { VerificadorSnapshot, VerificadorSnapshotItem } from '@megadulces/contracts';
import { mezclarCopia } from './precios-al-dia';

const item = (c: string, p: number, pv?: number): VerificadorSnapshotItem =>
  ({ c, b: [c + '0'], n: 'PROD ' + c, p, pv } as unknown as VerificadorSnapshotItem);

const copia = (): VerificadorSnapshot => ({
  v: 3, total: 3, sucursal: '04', generado: '2026-12-21T10:00:00.000Z',
  pr: ['BARCEL', 'BIMBO'],
  productos: [item('A', 10, 0), item('B', 20, 1), item('C', 30)],
});

describe('mezclarCopia — sólo entra lo que cambió', () => {
  it('reemplaza el precio cambiado y deja intactos los demás', () => {
    const r = mezclarCopia(copia(), [{ productos: [item('B', 25, 0)], pr: ['BIMBO'] }], [], '2026-12-21T11:00:00.000Z');
    const p = Object.fromEntries(r.productos.map((x) => [x.c, x]));
    expect((p['B'] as unknown as { p: number }).p).toBe(25);
    expect((p['A'] as unknown as { p: number }).p).toBe(10);
    expect(r.generado).toBe('2026-12-21T11:00:00.000Z');
    expect(r.total).toBe(3);
  });

  it('el proveedor del lote se busca por NOMBRE en la copia (pv del lote ≠ pv de la copia)', () => {
    const r = mezclarCopia(copia(), [{ productos: [item('B', 25, 0)], pr: ['BIMBO'] }], [], 'x');
    const b = r.productos.find((x) => x.c === 'B')!;
    expect(r.pr![b.pv!]).toBe('BIMBO');
    // El de A sigue apuntando a BARCEL: no se movió ningún índice existente.
    expect(r.pr![r.productos.find((x) => x.c === 'A')!.pv!]).toBe('BARCEL');
  });

  it('un proveedor nuevo se agrega al final', () => {
    const r = mezclarCopia(copia(), [{ productos: [item('D', 5, 0)], pr: ['RICOLINO'] }], [], 'x');
    expect(r.pr).toEqual(['BARCEL', 'BIMBO', 'RICOLINO']);
    expect(r.productos.find((x) => x.c === 'D')!.pv).toBe(2);
    expect(r.total).toBe(4);
  });

  it('lo quitado sale, y un producto sin proveedor queda sin pv', () => {
    const r = mezclarCopia(copia(), [{ productos: [item('A', 11)], pr: [] }], ['C'], 'x');
    expect(r.productos.map((x) => x.c).sort()).toEqual(['A', 'B']);
    expect(r.productos.find((x) => x.c === 'A')!.pv).toBeUndefined();
  });

  it('no muta la copia original', () => {
    const c = copia();
    mezclarCopia(c, [{ productos: [item('A', 99, 0)], pr: ['NUEVO'] }], ['B'], 'x');
    expect(c.pr).toEqual(['BARCEL', 'BIMBO']);
    expect(c.productos.length).toBe(3);
  });
});
