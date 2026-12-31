import { describe, expect, it } from 'vitest';
import { enElLibro } from './pos-a-distancia-reporte';

/** `[PDV.DIS]` El cotejo de lo autorizado contra el libro de la caja, sin base: cada dato que no coincide se dice. */
const pedido = { acto: 'cancelar', monto: 184.5, warehouse_code: '08', quien: 'IVETTE' };
const acto = (o = {}) => ({ aut_id: '1', warehouse_code: '08', actor: 'ANA', authorized_by: 'IVETTE', occurred_at: '2027-01-05T18:00:00Z', folio: null, acto: 'cancelar', importe: '184.50', ...o });

describe('[PDV.DIS] lo autorizado contra lo que la caja anotó', () => {
  it.each([
    ['igual', [acto()]],
    ['otro_importe', [acto({ importe: '184.51' })]],
    ['otro_importe', [acto({ importe: null })]],
    ['otro_acto', [acto({ acto: 'devolver' })]],
    ['otro_acto', [acto({ authorized_by: 'RAMON' })]], // la firma quien no la contestó
    ['otro_acto', [acto({ warehouse_code: '07' })]],
    ['repetida', [acto(), acto()]],
    ['sin_acto', []],
  ])('%s', (que, actos) => { expect(enElLibro(pedido, actos).que).toBe(que); });

  it('bajar la última pieza se anota como quitar, y al revés no vale', () => {
    expect(enElLibro({ ...pedido, acto: 'bajar' }, [acto({ acto: 'quitar' })]).que).toBe('igual');
    expect(enElLibro({ ...pedido, acto: 'quitar' }, [acto({ acto: 'bajar' })]).que).toBe('otro_acto');
  });
});
