import { describe, expect, it } from 'vitest';
import type { CobroClienteDto, CobrosClientesDto } from '@megadulces/contracts';

import { cifras, filas, testigoEnPalabras } from './bancos-cobros-clientes';

/** `[CAU.4.1]` En «A mano», lo que Crédito ya tecleó en Kepler se dice, va al final y no cuenta como por decidir. */
const aMano = (o: Partial<CobroClienteDto>): CobroClienteDto => ({
  renglon_banco: 'M', fecha_banco: '2026-12-08', importe: 640, evidencia: 'MD06C1001', estado: 'a_mano', motivo: 'sin_factura_exacta', por: 'codigo',
  sucursal: '06', cliente: 'C1001', cliente_nombre: 'ABARROTES UNO', cuentas: [{ sucursal: '06', cliente: 'C1001', nombre: 'ABARROTES UNO' }],
  factura: null, forma_pago: null, testigo: null, cobro_kepler: null, registro: null, registrable: false, bloqueo: null, ...o,
});
const enKepler = (renglon: string, fecha = '2026-12-10') => aMano({
  renglon_banco: renglon, fecha_banco: fecha, testigo: 'coincide',
  cobro_kepler: { sucursal: '06', folio: '0000700', cliente: 'C1001', total: 640, fecha_pago: fecha, forma_pago: '03', facturas: ['0000951'] },
});
const bandeja = (renglones: CobroClienteDto[]): CobrosClientesDto => ({
  desde: '2026-12-01', hasta: '2026-12-14', depositos: 50, renglones, registro_activo: [],
  resumen: { listas: 0, a_mano: { sin_factura_exacta: renglones.length }, testigo: { coincide: 0, otra_factura: 0, otro_cliente: 0, otra_forma_de_pago: 0, sin_cobro: 0 } },
  cartera_al: '2026-12-14T08:00', sin_timbre: [],
});

describe('[CAU.4.1] Cobros de clientes — a mano, ya en Kepler', () => {
  it('dice que ya está en Kepler con su folio', () => {
    expect(testigoEnPalabras(enKepler('k'))).toEqual({ texto: 'Ya está en Kepler (0000700)', tono: 'ok' });
    expect(testigoEnPalabras(aMano({})).texto).toBe('—');
  });

  it('va al final de «A mano», aunque sea más nuevo', () => {
    const d = bandeja([enKepler('ya', '2026-12-12'), aMano({ renglon_banco: 'falta', fecha_banco: '2026-12-02' })]);
    expect(filas(d, 'a_mano', '').map((x) => x.renglon_banco)).toEqual(['falta', 'ya']);
  });

  it('la cifra cuenta sólo lo que falta decidir y dice cuántos más ya están en Kepler', () => {
    const d = bandeja([enKepler('a'), enKepler('b'), aMano({ renglon_banco: 'c' })]);
    const c = cifras(d).find((x) => x.drill === 'a_mano');
    expect(c).toMatchObject({ label: 'A mano, falta decidir', value: 1 });
    expect(c?.sub).toContain('2 más ya están en Kepler');
  });
});
