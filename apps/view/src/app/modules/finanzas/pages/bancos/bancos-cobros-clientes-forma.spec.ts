import { describe, expect, it } from 'vitest';
import type { CobroClienteDto, CobrosClientesDto } from '@megadulces/contracts';

import { filas, noCoinciden, respuesta, testigoEnPalabras } from './bancos-cobros-clientes';

/**
 * `[CAU.1.5]` Kepler registró el cobro con otra forma de pago: no es «Ya registrado igual», va arriba en «Kepler dice
 * otra cosa» y dice cuál forma tiene cada lado (2026-12-15: un SPEI que la persona capturó como efectivo).
 */
const lista = (o: Partial<CobroClienteDto>): CobroClienteDto => ({
  renglon_banco: 'L1', fecha_banco: '2026-11-27', importe: 6575.29, evidencia: 'C2035', estado: 'lista', motivo: null, por: 'codigo',
  sucursal: '08', cliente: 'C2035', cliente_nombre: 'ABARROTES LUPITA', cuentas: [{ sucursal: '08', cliente: 'C2035', nombre: 'ABARROTES LUPITA' }],
  factura: { folio: '0000902', fecha: '2026-11-20', saldo: 6575.29 }, forma_pago: '03', testigo: 'otra_forma_de_pago',
  cobro_kepler: { sucursal: '08', folio: '0000500', cliente: 'C2035', total: 6575.29, fecha_pago: '2026-11-28', forma_pago: '01', facturas: ['0000902'] },
  registro: null, registrable: false, bloqueo: null,
  ...o,
});
const bandeja = (renglones: CobroClienteDto[]): CobrosClientesDto => ({
  desde: '2026-11-15', hasta: '2026-11-30', depositos: 50, renglones, registro_activo: [],
  resumen: { listas: renglones.length, a_mano: {}, testigo: { coincide: 1, otra_factura: 0, otro_cliente: 0, otra_forma_de_pago: 1, sin_cobro: 0 } },
  cartera_al: null, sin_timbre: [],
});

describe('[CAU.1.5] Cobros de clientes — otra forma de pago en Kepler', () => {
  it('dice las dos formas y el folio de Kepler, en «bad»', () => {
    expect(testigoEnPalabras(lista({}))).toEqual({ texto: 'Kepler lo registró como efectivo (0000500); el banco dice transferencia', tono: 'bad' });
  });

  it('va en «Kepler dice otra cosa», arriba de lo que coincide, y la lectura de arriba lo cuenta', () => {
    const igual = lista({ renglon_banco: 'L2', fecha_banco: '2026-11-29', testigo: 'coincide' });
    const d = bandeja([igual, lista({})]);
    expect(noCoinciden(d).map((x) => x.renglon_banco)).toEqual(['L1']);
    expect(filas(d, 'lista', '').map((x) => x.renglon_banco)).toEqual(['L1', 'L2']);
    expect(respuesta(d)).toBe('2 de 50 depósitos se registrarían solos; en 1 Kepler dice otra cosa');
  });

  it('⛔ aunque la Suite lo haya registrado, la diferencia con Kepler gana', () => {
    const x = lista({ registro: { estado: 'escrito', folio: '0000672', nota: null } });
    expect(testigoEnPalabras(x).tono).toBe('bad');
  });
});
