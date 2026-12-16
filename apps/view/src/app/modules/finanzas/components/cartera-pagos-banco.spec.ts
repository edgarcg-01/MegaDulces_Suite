import { describe, expect, it } from 'vitest';
import type { CobroClienteDto, CobrosDeClienteDto, RegistroCobroClienteDto } from '@megadulces/contracts';

import { pagoEnPalabras, pagosDelBanco, pendienteEnPalabras, resumenEnPalabras, yaEnKepler } from './cartera-pagos-banco';
import { conResultado, renglonesConResultado, testigoEnPalabras } from '../pages/bancos/bancos-cobros-clientes';

/**
 * `[CAU.1.7]` Crédito › detalle del cliente › Pagos del banco. Lo que se espera sale de la regla de la pieza: lo ya en
 * Kepler sólo se cuenta; arriba lo que Kepler dice distinto, luego lo que falta registrar, luego lo que va a mano.
 */
const lista = (o: Partial<CobroClienteDto>): CobroClienteDto => ({
  renglon_banco: 'L1', fecha_banco: '2026-12-15', importe: 1500, evidencia: 'C1010', estado: 'lista', motivo: null, por: 'codigo',
  sucursal: '01', cliente: 'C1010', cliente_nombre: 'ABARROTES PRUEBA', cuentas: [{ sucursal: '01', cliente: 'C1010', nombre: 'ABARROTES PRUEBA' }],
  factura: { folio: '0002587', fecha: '2026-12-01', saldo: 1500 }, forma_pago: '01', testigo: 'sin_cobro',
  cobro_kepler: null, registro: null, registrable: true, bloqueo: null,
  ...o,
});
const aMano = (o: Partial<CobroClienteDto>): CobroClienteDto => lista({
  estado: 'a_mano', motivo: 'sin_factura_exacta', factura: null, forma_pago: null, testigo: null, registrable: false, ...o,
});
const delCliente = (renglones: CobroClienteDto[], sinTimbre = 0): CobrosDeClienteDto => ({
  sucursal: '01', cliente: 'C1010', desde: '2026-11-16', hasta: '2026-12-16', dias: 30, renglones, registro_activo: ['06', '08'],
  sin_timbre: Array.from({ length: sinTimbre }, (_, i) => ({
    renglon_banco: `S${i}`, fecha_banco: '2026-12-10', sucursal: '01', folio: '0000001', cliente: 'C1010', cliente_nombre: null,
    factura: '0002000', importe: 100, forma_pago: '01', registrado_en: '2026-12-10T12:00:00Z', horas: 60,
  })) as CobrosDeClienteDto['sin_timbre'],
});
const res = (estado: RegistroCobroClienteDto['estado'], folio: string | null): RegistroCobroClienteDto =>
  ({ estado, folio, motivo: null } as RegistroCobroClienteDto);

describe('[CAU.1.7] Pagos del banco en el detalle del cliente', () => {
  it('lo que Kepler ya tiene igual (o registró la Suite) no se lista: sólo se cuenta', () => {
    const igual = lista({ renglon_banco: 'A', testigo: 'coincide', registrable: false });
    const suite = lista({ renglon_banco: 'B', registro: { estado: 'escrito', folio: '0000700', nota: null }, registrable: false });
    const falta = lista({ renglon_banco: 'C' });
    const p = pagosDelBanco([igual, suite, falta], true);
    expect(p.pagos.map((x) => x.x.renglon_banco)).toEqual(['C']);
    expect(p.enKepler).toBe(2);
    expect(yaEnKepler(lista({ testigo: 'otra_factura', registro: { estado: 'escrito', folio: '1', nota: null } }))).toBe(false);
  });

  it('el orden: revisar, registrar, a mano; dentro, lo más nuevo arriba', () => {
    const p = pagosDelBanco([
      aMano({ renglon_banco: 'M', fecha_banco: '2026-12-16' }),
      lista({ renglon_banco: 'R1', fecha_banco: '2026-12-01' }),
      lista({ renglon_banco: 'R2', fecha_banco: '2026-12-14' }),
      lista({ renglon_banco: 'X', fecha_banco: '2026-11-20', testigo: 'otra_factura', registrable: false,
        cobro_kepler: { sucursal: '01', folio: '0000400', cliente: 'C1010', total: 1500, fecha_pago: '2026-11-21', forma_pago: '01', facturas: ['0002000'] } }),
    ], true);
    expect(p.pagos.map((x) => [x.x.renglon_banco, x.toca])).toEqual([['X', 'revisar'], ['R2', 'registrar'], ['R1', 'registrar'], ['M', 'a_mano']]);
  });

  it('en una sucursal apagada dice que nadie lo registró y que va a mano en Kepler', () => {
    const p = pagoEnPalabras(lista({ registrable: false, bloqueo: 'sucursal_inactiva' }), true);
    expect(p.toca).toBe('registrar');
    expect(p.texto).toMatch(/^Nadie lo ha registrado en Kepler\. En .+ se registra a mano en Kepler\.$/);
  });

  it('sin la llave, el listo dice quién lo registra (no se ofrece el botón)', () => {
    expect(pagoEnPalabras(lista({}), true).texto).toBe('Listo para registrar en Kepler');
    expect(pagoEnPalabras(lista({}), false).texto).toContain('quien tiene la llave');
  });

  it('a mano dice el motivo y no tiene testigo', () => {
    expect(pagoEnPalabras(aMano({}), true)).toMatchObject({ toca: 'a_mano', texto: 'A mano: Ninguna factura debe ese importe exacto', tono: 'muted' });
  });

  it('la línea de arriba cuenta cada grupo; sin nada, vacía (la pieza dice «sin pagos»)', () => {
    const d = delCliente([lista({ renglon_banco: 'A' }), lista({ renglon_banco: 'B', testigo: 'coincide', registrable: false }), aMano({ renglon_banco: 'C' })], 1);
    expect(resumenEnPalabras(d, pagosDelBanco(d.renglones, true))).toBe('1 por registrar · 1 a mano · 1 ya en Kepler · 1 sin timbre');
    const vacio = delCliente([]);
    expect(resumenEnPalabras(vacio, pagosDelBanco([], true))).toBe('');
  });

  it('al registrar, el renglón sale de la lista y pasa a «ya en Kepler», sin volver a leer', () => {
    const antes = [lista({ renglon_banco: 'A' }), lista({ renglon_banco: 'B' })];
    const despues = renglonesConResultado(antes, 'A', res('escrito', '0000672'));
    const p = pagosDelBanco(despues, true);
    expect(p.pagos.map((x) => x.x.renglon_banco)).toEqual(['B']);
    expect(p.enKepler).toBe(1);
    expect(renglonesConResultado(antes, 'A', res('ocupado', null))).toBe(antes);
  });

  it('conResultado de Bancos sigue igual sobre la bandeja entera', () => {
    const d = { ...delCliente([lista({ renglon_banco: 'A' })]), depositos: 1, resumen: { listas: 1, a_mano: {}, testigo: { coincide: 0, otra_factura: 0, otro_cliente: 0, otra_forma_de_pago: 0, sin_cobro: 1 } }, cartera_al: null };
    const nueva = conResultado(d, 'A', res('escrito', '0000672'));
    expect(nueva.renglones[0]).toMatchObject({ registrable: false, registro: { estado: 'escrito', folio: '0000672' } });
    expect(conResultado(d, 'A', res('apagado', null))).toBe(d);
  });
});

describe('[CAU.1.7] la regla «ya en Kepler» es la misma que el tono de Bancos', () => {
  it('en todas las combinaciones de testigo y registro', () => {
    const testigos = ['coincide', 'otra_factura', 'otro_cliente', 'otra_forma_de_pago', 'sin_cobro'] as const;
    const registros = [null, 'escribiendo', 'escrito', 'cedido', 'rechazado', 'en_duda', 'apagado'] as const;
    for (const t of testigos) for (const r of registros) {
      const x = lista({ testigo: t, registro: r ? { estado: r, folio: '1', nota: null } : null });
      expect([t, r, yaEnKepler(x)]).toEqual([t, r, testigoEnPalabras(x).tono === 'ok']);
    }
  });
});

describe('[CAU.1.7] la línea de pendientes de Crédito', () => {
  const p = (depositos: number, revisar: number) => ({ sucursal: '01', cliente: 'C1010', cliente_nombre: null, depositos, importe: 1, revisar, registrables: 0 });
  it('dice cuántos depósitos y si Kepler dice otra cosa', () => {
    expect(pendienteEnPalabras(p(1, 0))).toBe('1 depósito');
    expect(pendienteEnPalabras(p(3, 0))).toBe('3 depósitos');
    expect(pendienteEnPalabras(p(2, 2))).toBe('2 depósitos, Kepler dice otra cosa');
    expect(pendienteEnPalabras(p(3, 1))).toBe('3 depósitos, en 1 Kepler dice otra cosa');
  });
});
