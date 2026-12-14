import { describe, expect, it } from 'vitest';
import type { CobroClienteDto, CobrosClientesDto } from '@megadulces/contracts';

import { cifras, clienteEnPalabras, filas, noCoinciden, respuesta, sinReferenciaEnPalabras, testigoEnPalabras, vistaPorDefecto } from './bancos-cobros-clientes';

/** `[CAU.1.4]` Bancos › Cobros de clientes: la lógica de la vista (semana en sombra, sólo lee). */
const lista = (o: Partial<CobroClienteDto>): CobroClienteDto => ({
  renglon_banco: 'L1', fecha_banco: '2026-12-08', importe: 1500, evidencia: 'MD06C1001', estado: 'lista', motivo: null, por: 'codigo',
  sucursal: '06', cliente: 'C1001', cliente_nombre: 'ABARROTES LUPITA', cuentas: [{ sucursal: '06', cliente: 'C1001', nombre: 'ABARROTES LUPITA' }],
  factura: { folio: '0000951', fecha: '2026-12-01', saldo: 1500 }, forma_pago: '03', testigo: 'coincide',
  cobro_kepler: { sucursal: '06', folio: '0000671', cliente: 'C1001', total: 1500, fecha_pago: '2026-12-09', forma_pago: '03', facturas: ['0000951'] },
  ...o,
});
const aMano = (o: Partial<CobroClienteDto>): CobroClienteDto => lista({
  estado: 'a_mano', motivo: 'sin_factura_exacta', factura: null, forma_pago: null, testigo: null, cobro_kepler: null, ...o,
});
const bandeja = (renglones: CobroClienteDto[], o: Partial<CobrosClientesDto> = {}): CobrosClientesDto => ({
  desde: '2026-12-01', hasta: '2026-12-14', depositos: 120, renglones,
  resumen: {
    listas: renglones.filter((x) => x.estado === 'lista').length, a_mano: { sin_referencia: 110 },
    testigo: { coincide: renglones.filter((x) => x.testigo === 'coincide').length, otra_factura: 0, otro_cliente: 0, sin_cobro: 0 },
  },
  cartera_al: '2026-12-14T08:00', ...o,
});

describe('[CAU.1.4] Cobros de clientes — la vista', () => {
  it('⭐ lo que Kepler registró distinto va arriba, luego lo que nadie registró, al final lo ya igual', () => {
    const d = bandeja([
      lista({ renglon_banco: 'igual', fecha_banco: '2026-12-10' }),
      lista({ renglon_banco: 'nadie', testigo: 'sin_cobro', cobro_kepler: null }),
      lista({ renglon_banco: 'otra', fecha_banco: '2026-12-02', testigo: 'otra_factura', cobro_kepler: { ...lista({}).cobro_kepler!, facturas: ['0000960'] } }),
      aMano({ renglon_banco: 'mano' }),
    ]);
    expect(filas(d, 'lista', '').map((x) => x.renglon_banco)).toEqual(['otra', 'nadie', 'igual']);
    expect(filas(d, 'a_mano', '').map((x) => x.renglon_banco)).toEqual(['mano']);
    expect(noCoinciden(d).map((x) => x.renglon_banco)).toEqual(['otra']);
    expect(respuesta(d)).toBe('3 de 120 depósitos se registrarían solos; en 1 Kepler dice otra cosa');
  });

  it('el testigo se dice en palabras, con el folio o la factura que lo prueba; el distinto es «bad»', () => {
    expect(testigoEnPalabras(lista({}))).toEqual({ texto: 'Ya registrado igual en Kepler (0000671)', tono: 'ok' });
    expect(testigoEnPalabras(lista({ testigo: 'otro_cliente', cobro_kepler: { ...lista({}).cobro_kepler!, cliente: 'C2002' } })))
      .toEqual({ texto: 'Kepler lo registró a otro cliente (C2002)', tono: 'bad' });
    expect(testigoEnPalabras(lista({ testigo: 'sin_cobro', cobro_kepler: null })).tono).toBe('muted');
  });

  it('se busca por nombre, clave, sucursal, importe y folio', () => {
    const d = bandeja([lista({}), lista({ renglon_banco: 'L2', cliente: 'C2002', cliente_nombre: 'DULCERIA SOL', cuentas: [{ sucursal: '06', cliente: 'C2002', nombre: 'DULCERIA SOL' }], importe: 777 })]);
    expect(filas(d, 'lista', 'lupita').map((x) => x.renglon_banco)).toEqual(['L1']);
    expect(filas(d, 'lista', '777').map((x) => x.renglon_banco)).toEqual(['L2']);
    expect(filas(d, 'lista', '0000671').length).toBe(2);
  });

  it('⛔ sin nombre en la ficha, dice que es una clave; nunca la pinta como nombre', () => {
    expect(clienteEnPalabras({ cliente: 'C1001', cliente_nombre: null })).toBe('Cliente C1001 (sin nombre en Kepler)');
    expect(clienteEnPalabras({ cliente: null, cliente_nombre: null })).toBe('Sin cliente');
  });

  it('⛔ sin depósitos o sin listos, la lectura lo dice; los sin clave se cuentan en palabras, no como cifra', () => {
    expect(respuesta(bandeja([], { depositos: 0 }))).toBe('El banco no muestra depósitos en este periodo');
    const solo = bandeja([aMano({})]);
    expect(respuesta(solo)).toBe('Ninguno de los 120 depósitos se registraría solo');
    expect(vistaPorDefecto(solo)).toBe('a_mano');
    expect(sinReferenciaEnPalabras(solo)).toContain('110 depósitos no traen clave ni RFC');
    expect(cifras(solo).map((c) => c.drill)).toEqual(['lista', 'a_mano']);
  });
});
