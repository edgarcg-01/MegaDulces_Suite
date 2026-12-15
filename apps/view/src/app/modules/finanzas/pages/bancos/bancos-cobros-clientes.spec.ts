import { describe, expect, it } from 'vitest';
import type { CobroClienteDto, CobrosClientesDto, RegistroCobroClienteDto } from '@megadulces/contracts';

import {
  alcanceEnPalabras, bloqueoEnPalabras, cifras, clienteEnPalabras, confirmacionEnPalabras, conResultado, errorDeRegistro, filas,
  resultadoEnPalabras,
  noCoinciden, respuesta, sinReferenciaEnPalabras, testigoEnPalabras, vistaPorDefecto } from './bancos-cobros-clientes';

/** `[CAU.1.4]` Bancos › Cobros de clientes: la lógica de la vista (semana en sombra, sólo lee). */
const lista = (o: Partial<CobroClienteDto>): CobroClienteDto => ({
  renglon_banco: 'L1', fecha_banco: '2026-12-08', importe: 1500, evidencia: 'MD06C1001', estado: 'lista', motivo: null, por: 'codigo',
  sucursal: '06', cliente: 'C1001', cliente_nombre: 'ABARROTES LUPITA', cuentas: [{ sucursal: '06', cliente: 'C1001', nombre: 'ABARROTES LUPITA' }],
  factura: { folio: '0000951', fecha: '2026-12-01', saldo: 1500 }, forma_pago: '03', testigo: 'coincide',
  cobro_kepler: { sucursal: '06', folio: '0000671', cliente: 'C1001', total: 1500, fecha_pago: '2026-12-09', forma_pago: '03', facturas: ['0000951'] },
  registro: null, registrable: false, bloqueo: null,
  ...o,
});
const aMano = (o: Partial<CobroClienteDto>): CobroClienteDto => lista({
  estado: 'a_mano', motivo: 'sin_factura_exacta', factura: null, forma_pago: null, testigo: null, cobro_kepler: null, ...o,
});
const bandeja = (renglones: CobroClienteDto[], o: Partial<CobrosClientesDto> = {}): CobrosClientesDto => ({
  desde: '2026-12-01', hasta: '2026-12-14', depositos: 120, renglones, registro_activo: [],
  resumen: {
    listas: renglones.filter((x) => x.estado === 'lista').length, a_mano: { sin_referencia: 110 },
    testigo: { coincide: renglones.filter((x) => x.testigo === 'coincide').length, otra_factura: 0, otro_cliente: 0, sin_cobro: 0 },
  },
  cartera_al: '2026-12-14T08:00', sin_timbre: [], ...o,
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

describe('[CAU.1.3] Cobros de clientes — registrar desde la Suite', () => {
  const nadie = (o: Partial<CobroClienteDto> = {}) => lista({ renglon_banco: 'L9', testigo: 'sin_cobro', cobro_kepler: null, forma_pago: '01', registrable: true, ...o });
  const res = (estado: RegistroCobroClienteDto['estado'], folio: string | null = null, motivo: string | null = null): RegistroCobroClienteDto =>
    ({ estado, folio, uuid: null, motivo });

  it('la línea de arriba dice dónde registra y cuántos hay por registrar, por nombre de sucursal y nunca «06»', () => {
    expect(alcanceEnPalabras(bandeja([]))).toBe('Hoy se registran a mano en Kepler, en todas las sucursales.');
    const t = alcanceEnPalabras(bandeja([nadie()], { registro_activo: ['06'] }));
    expect(t).toMatch(/^1 por registrar desde aquí \(/);
    expect(t).not.toContain('06');
    expect(alcanceEnPalabras(bandeja([], { registro_activo: ['06'] }))).toMatch(/^Se registran desde aquí en /);
  });

  it('lo que lo bloquea se dice en una línea, sin lenguaje de proyecto; sin bloqueo, nada', () => {
    expect(bloqueoEnPalabras(nadie({ bloqueo: 'forma_de_pago' }))).toBe('Las transferencias se registran a mano en Kepler.');
    expect(bloqueoEnPalabras(nadie({ bloqueo: 'sucursal_inactiva' }))).toMatch(/se registra a mano en Kepler\.$/);
    expect(bloqueoEnPalabras(nadie())).toBeNull();
  });

  it('⭐ lo escrito deja de ofrecerse, se cuenta como «ya en Kepler» y la fila dice «Registrado por la Suite» aunque el ODS no lo vea', () => {
    const antes = bandeja([nadie()]);
    const d = conResultado(antes, 'L9', res('escrito', '0000672'));
    const x = d.renglones[0];
    expect(x.registrable).toBe(false);
    expect(testigoEnPalabras(x)).toEqual({ texto: 'Registrado por la Suite (0000672)', tono: 'ok' });
    expect([cifras(antes)[0].sub, cifras(d)[0].sub]).toEqual(['0 ya están en Kepler', '1 ya están en Kepler']);
    expect(filas(d, 'lista', '0000672').map((y) => y.renglon_banco)).toEqual(['L9']);
    expect(resultadoEnPalabras(res('escrito', '0000672'))).toEqual({ texto: 'Registrado en Kepler: cobro 0000672.', mal: false });
  });

  it('⛔ un rechazo o una duda se dicen como problema y se pueden reintentar; apagado, ocupado o no listo no tocan la fila', () => {
    const base = bandeja([nadie()]);
    const duda = conResultado(base, 'L9', res('en_duda', null, 'x')).renglones[0];
    expect(duda.registrable).toBe(true);
    expect(testigoEnPalabras(duda)).toEqual({ texto: 'Sin confirmar en Kepler', tono: 'bad' });
    for (const e of ['apagado', 'ocupado', 'no_listo', 'ensayado'] as const) expect(conResultado(base, 'L9', res(e, null, 'x'))).toBe(base);
  });

  it('⛔ el motivo del servidor NUNCA se pinta: lleva nombres internos y errores de Kepler', () => {
    const crudo = 'KEPLER_COBRO_CFDI_BANCO_ESCRITURA_06 no está «encendida»: Error: ECONNRESET';
    for (const e of ['rechazado', 'en_duda', 'apagado', 'no_listo', 'ocupado', 'ensayado'] as const) {
      const t = resultadoEnPalabras(res(e, null, crudo)).texto;
      expect(t).not.toContain('KEPLER_');
      expect(t).not.toContain('ECONNRESET');
    }
    expect(resultadoEnPalabras(res('ocupado')).texto).toBe('Ya se está registrando. Espera unos minutos y vuelve a abrirlo.');
    expect(resultadoEnPalabras(res('ya_estaba', '0000672')).texto).toContain('No se registró otra vez');
  });

  it('⛔ un error de la petición no promete nada: pudo haber timbrado; el 403 es la llave', () => {
    expect(errorDeRegistro(0)).toMatch(/^No se supo si Kepler lo registró/);
    expect(errorDeRegistro(500)).toMatch(/^No se supo si Kepler lo registró/);
    expect(errorDeRegistro(403)).toBe('No tienes la llave de registrar cobros de clientes.');
  });

  it('⛔ la confirmación de un intento que quedó a medias pide buscarlo en Kepler primero', () => {
    expect(confirmacionEnPalabras(nadie())).toMatch(/^Kepler timbra el cobro de ABARROTES LUPITA \(.+\) por .+ a la factura 0000951; no se deshace desde aquí\.$/);
    for (const estado of ['en_duda', 'escribiendo'] as const) {
      expect(confirmacionEnPalabras(nadie({ registro: { estado, folio: null, nota: null } }))).toMatch(/^La vez anterior quedó sin confirmar: búscalo en Kepler/);
    }
    expect(testigoEnPalabras(nadie({ registro: { estado: 'escribiendo', folio: null, nota: null } })).texto).toBe('Sin confirmar en Kepler');
  });

  it('⛔ lo que Kepler dice distinto gana aun sobre lo que escribió la Suite (puede ser un cobro duplicado)', () => {
    const x = lista({ testigo: 'otra_factura', registro: { estado: 'escrito', folio: '0000672', nota: null } });
    expect(testigoEnPalabras(x).tono).toBe('bad');
    expect(testigoEnPalabras(x).texto).toMatch(/^Kepler lo aplicó a otra factura/);
  });
});
