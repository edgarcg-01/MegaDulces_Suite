import type { DepositoEfectivoDto, DiaEfectivoDto, EfectivoTiendaDto } from '@megadulces/contracts';

import {
  cifras, diaCorto, diaEnPalabras, diasQueNoCuadran, filasDepositos, respuesta, testigoEnPalabras, testigosQueNoCoinciden, vistaPorDefecto,
} from './bancos-efectivo';

/** `[CB.132.1]` Bancos › Efectivo de tienda: la lógica de la vista (ficha en el anexo CB-EF §8). */
const dep = (p: Partial<DepositoEfectivoDto>): DepositoEfectivoDto => ({
  renglon_banco: 'l1', movimiento: null, banco: 'SANTANDER', cuenta: '2169', fecha_banco: '2026-12-12', importe_con_impuestos: 10_000,
  canal: 'ventanilla', concepto: 'DEPOSITO EN EFECTIVO', llave: null, testigo: null, cobros_candidatos: null, ...p,
});
const llave = { sucursal: '06', dia_venta: '2026-12-11', texto: '061211' };
const dia = (p: Partial<DiaEfectivoDto>): DiaEfectivoDto => ({
  sucursal: '06', dia_venta: '2026-12-11', efectivo_arqueo: 10_000, depositado: 10_000, depositos: 1, diferencia: 0, ...p,
});
const datos = (p: Partial<EfectivoTiendaDto>): EfectivoTiendaDto => ({
  desde: '2026-12-01', hasta: '2026-12-12', descarga_hasta: '2026-12-12', ventana_dias: 7,
  resumen: { depositos: 0, importe: 0, con_llave: 0, importe_con_llave: 0, dias_que_no_cuadran: 0, testigos_que_no_coinciden: 0 },
  dias: [], depositos: [], ...p,
});

describe('[CB.132.1] Efectivo de tienda — la vista', () => {
  it('sin llaves, la lectura lo dice y la vista por defecto es «sin referencia»', () => {
    const d = datos({ resumen: { depositos: 3, importe: 30_000, con_llave: 0, importe_con_llave: 0, dias_que_no_cuadran: 0, testigos_que_no_coinciden: 0 } });
    expect(respuesta(d)).toBe('Ningún depósito trae todavía la referencia de la tienda');
    expect(vistaPorDefecto(d)).toBe('sin_llave');
    expect(respuesta(datos({}))).toBe('El banco no muestra depósitos en efectivo en este mes');
  });

  it('con llaves, la lectura cuenta cuántos dicen su tienda y la vista por defecto es «con referencia»', () => {
    const d = datos({ resumen: { depositos: 10, importe: 1, con_llave: 4, importe_con_llave: 1, dias_que_no_cuadran: 0, testigos_que_no_coinciden: 0 } });
    expect(respuesta(d)).toBe('4 de 10 depósitos dicen de qué tienda y de qué día son');
    expect(vistaPorDefecto(d)).toBe('con_llave');
  });

  it('el cobro de la tienda en palabras: igual, otro día, todavía no, varios', () => {
    expect(testigoEnPalabras(dep({})).texto).toBe('—');
    expect(testigoEnPalabras(dep({ llave, testigo: { sucursal: '06', folio: '0000900', dias_venta: ['2026-12-11'], coincide: true } })))
      .toEqual({ texto: 'La tienda lo cobró igual (0000900)', tono: 'ok' });
    const otro = testigoEnPalabras(dep({ llave, testigo: { sucursal: '06', folio: '0000900', dias_venta: ['2026-12-10'], coincide: false } }));
    expect(otro.tono).toBe('bad');
    expect(otro.texto).toContain('venta 10 dic');
    expect(otro.texto).not.toMatch(/\b06\b/); // la sucursal se nombra, no se numera
    expect(testigoEnPalabras(dep({ llave, cobros_candidatos: 0 })).texto).toBe('La tienda todavía no lo cobra en Kepler');
    expect(testigoEnPalabras(dep({ llave, cobros_candidatos: 2 })).texto).toBe('2 cobros de la tienda por ese importe');
  });

  it('el día contra su arqueo: cuadra, de más, falta, sin arqueo', () => {
    expect(diaEnPalabras(dia({}))).toEqual({ texto: 'Cuadra con el arqueo', tono: 'ok' });
    expect(diaEnPalabras(dia({ diferencia: 100 })).texto).toMatch(/^Depositó \$100\.00 más que el arqueo$/);
    expect(diaEnPalabras(dia({ diferencia: -50.5 })).texto).toMatch(/^Faltan \$50\.50 por depositar$/);
    expect(diaEnPalabras(dia({ efectivo_arqueo: null, diferencia: null }))).toEqual({ texto: 'El arqueo no tiene ese día', tono: 'bad' });
  });

  it('arriba sólo lo que no cuadra: días con diferencia o sin arqueo, y cobros que dicen otro día', () => {
    const d = datos({
      dias: [dia({}), dia({ dia_venta: '2026-12-10', diferencia: -1 }), dia({ sucursal: '01', efectivo_arqueo: null, diferencia: null })],
      depositos: [
        dep({ renglon_banco: 'a' }),
        dep({ renglon_banco: 'b', llave, testigo: { sucursal: '06', folio: '1', dias_venta: ['2026-12-11'], coincide: true } }),
        dep({ renglon_banco: 'c', llave, testigo: { sucursal: '08', folio: '2', dias_venta: ['2026-12-11'], coincide: false } }),
      ],
    });
    expect(diasQueNoCuadran(d).map((x) => x.sucursal + x.dia_venta)).toEqual(['062026-12-10', '012026-12-11']);
    expect(testigosQueNoCoinciden(d).map((x) => x.renglon_banco)).toEqual(['c']);
  });

  it('la lista: separa con y sin referencia, busca por importe y por nombre de sucursal, lo más nuevo primero', () => {
    const d = datos({
      depositos: [
        dep({ renglon_banco: 'viejo', fecha_banco: '2026-12-01' }), dep({ renglon_banco: 'nuevo', fecha_banco: '2026-12-10', importe_con_impuestos: 777 }),
        dep({ renglon_banco: 'llave', llave }),
      ],
    });
    expect(filasDepositos(d, 'sin_llave', '').map((x) => x.renglon_banco)).toEqual(['nuevo', 'viejo']);
    expect(filasDepositos(d, 'con_llave', '').map((x) => x.renglon_banco)).toEqual(['llave']);
    expect(filasDepositos(d, 'sin_llave', '777').map((x) => x.renglon_banco)).toEqual(['nuevo']);
  });

  it('las cifras: el universo, con referencia y sin referencia; montos con impuestos', () => {
    const c = cifras(datos({ resumen: { depositos: 5, importe: 50_000, con_llave: 2, importe_con_llave: 20_000, dias_que_no_cuadran: 0, testigos_que_no_coinciden: 0 } }));
    expect(c.map((x) => [x.label, x.value])).toEqual([['Depósitos en efectivo', 5], ['Con la referencia de la tienda', 2], ['Sin referencia', 3]]);
    expect(c.every((x) => /con impuestos|no se sabe/.test(x.sub ?? ''))).toBe(true);
  });

  it('el día corto', () => {
    expect(diaCorto('2026-12-11')).toBe('11 dic');
    expect(diaCorto('2027-01-02')).toBe('2 ene');
  });
});
