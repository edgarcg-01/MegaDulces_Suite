import { describe, expect, it } from 'vitest';
import type { TarjetaDeEmpresaDto, TarjetasDeEmpresaDto, TramoDeTarjetaDto } from '@megadulces/contracts';

import {
  aFecha, alCambiarModo, avisoDe, conTarjeta, cuerpoDe, deFecha, eleccionCambioDe, eleccionInicialDe, filaDe, filtrarTarjetas, loQueQuedo, pistaEnPalabras, siguienteDe,
  sinConfirmar, sucursalEnPalabras, totalDe, tramoEnPalabras, type EleccionTarjeta,
} from './bancos-tarjetas';

/** `[CB.118]` Las reglas de la vista de tarjetas. Tarjetas, personas e importes inventados. */
const HOY = '2026-12-31';
const LLAVE = '11111111-1111-4111-8111-111111111111';
const tramo = (p: Partial<TramoDeTarjetaDto> = {}): TramoDeTarjetaDto => ({
  id: 'a1', uso: 'Ruta 901', sucursal: '01', empleado: 'E1', nombre: 'Ana Prueba', desde: '2026-11-01', hasta: null, cierre: null, confirmada_por: 'finanzas', confirmada_en: '2026-12-31T12:00:00Z', ...p,
});
const tarjeta = (p: Partial<TarjetaDeEmpresaDto> = {}): TarjetaDeEmpresaDto => ({
  cuenta: '9999', tarjeta: '0001', estado: 'por_confirmar', compras: 3, importe_con_iva: 100.1, primera: '2026-10-05', ultima: '2026-12-20', vigente: null, anteriores: [],
  pista: { uso: null, nombra: [], textos: 0, sucursal: null, sucursales: [] }, ...p,
});
const lista = (tarjetas: TarjetaDeEmpresaDto[]): TarjetasDeEmpresaDto => ({ medido: true, motivo: null, desde: '2026-10-01', hasta: HOY, tarjetas, sucursales: ['00', '01', '05'] });
const confirmada = tarjeta({ tarjeta: '0002', estado: 'confirmada', vigente: tramo() });
const elegida = (t: TarjetaDeEmpresaDto, p: Partial<EleccionTarjeta>): EleccionTarjeta => ({ ...eleccionInicialDe(t, HOY), ...p });

describe('[CB.118] La lista de tarjetas', () => {
  it('sin confirmar: lo que dice Kepler se enseña como propuesta, con cuántos gastos lo sostienen', () => {
    const f = filaDe(tarjeta({ pista: { uso: 'Ruta 901', nombra: [{ uso: 'Ruta 901', veces: 4 }], textos: 4, sucursal: null, sucursales: [{ sucursal: '05', gastos: 44 }, { sucursal: '00', gastos: 8 }] } }));
    expect(f).toMatchObject({ uso: 'Ruta 901', notaUso: 'según Kepler', notaSucursal: '44 de 52 gastos', quien: 'Sin confirmar' });
    expect(f.sucursal).not.toMatch(/^0\d$/);
  });

  it('control: si Kepler no dice nada, no se inventa; y lo confirmado no lleva «según Kepler»', () => {
    expect(filaDe(tarjeta())).toMatchObject({ uso: 'Sin identificar', notaUso: '', sucursal: '—', notaSucursal: '' });
    expect(filaDe(confirmada)).toMatchObject({ uso: 'Ruta 901', notaUso: '', quien: 'Ana Prueba', aviso: '' });
    expect(filaDe({ ...confirmada, vigente: tramo({ empleado: null, nombre: null }) }).quien).toBe('Se queda en la sucursal');
  });

  it('si Kepler nombra varias, no se afirma cuál es: se dice qué nombra', () => {
    const con = (usos: string[]) => filaDe(tarjeta({ pista: { uso: null, nombra: usos.map((uso) => ({ uso, veces: 2 })), textos: 9, sucursal: null, sucursales: [] } }));
    expect(con(['Hino 900', 'Kodiak', 'Nissan', 'Ford'])).toMatchObject({ uso: 'Sin identificar', notaUso: 'Kepler dice: Hino 900, Kodiak y 2 más' });
    expect(con(['Hino 900', 'Kodiak']).notaUso).toBe('Kepler dice: Hino 900 y Kodiak');
    expect(con(['Hino 900']).notaUso).toBe('Kepler dice: Hino 900');
  });

  it('cuenta como sin confirmar la que nadie confirmó, la usada tras su baja y la de quien ya no trabaja aquí', () => {
    const d = lista([tarjeta(), confirmada, tarjeta({ tarjeta: '0003', estado: 'usada_tras_baja' }), tarjeta({ tarjeta: '0004', estado: 'sin_persona', vigente: tramo() }), tarjeta({ tarjeta: '0005', estado: 'baja' })]);
    expect(sinConfirmar(d)).toBe(3);
  });

  it('se busca por tarjeta, unidad, sucursal o persona; y el total es el de lo que se ve, al centavo', () => {
    const d = lista([tarjeta({ importe_con_iva: 0.1 }), confirmada, tarjeta({ tarjeta: '0003', importe_con_iva: 0.2 })]);
    expect(filtrarTarjetas(d, 'ana').map((f) => f.tarjeta)).toEqual(['0002']);
    expect(filtrarTarjetas(d, 'ruta 901').map((f) => f.tarjeta)).toEqual(['0002']);
    expect(filtrarTarjetas(d, 'nadie').length).toBe(0);
    expect(totalDe(filtrarTarjetas(d, ''))).toEqual({ compras: 9, importe: 100.4 });
    expect(totalDe(filtrarTarjetas(d, '0003'))).toEqual({ compras: 3, importe: 0.2 });
  });

  it('dice lo que está mal con su fecha, y calla si no hay nada', () => {
    const baja = tramo({ hasta: '2026-12-01', cierre: 'baja' });
    expect(avisoDe(tarjeta({ estado: 'usada_tras_baja', anteriores: [baja] }))).toBe('Se usó el 20/12/2026, después de su baja');
    expect(avisoDe(tarjeta({ estado: 'baja', anteriores: [baja] }))).toContain('01/12/2026');
    expect(avisoDe(tarjeta({ estado: 'sin_persona', vigente: tramo() }))).toBe('Ya es baja en la nómina');
    expect(avisoDe(confirmada)).toBe('');
  });

  it('al guardar, la tarjeta se cambia en su lugar y sigue la que falta después de ella', () => {
    const d = lista([tarjeta(), tarjeta({ tarjeta: '0003' }), confirmada, tarjeta({ tarjeta: '0004' })]);
    const filas = filtrarTarjetas(d, '');
    expect(siguienteDe(filas, d.tarjetas[1])?.tarjeta).toBe('0004');
    expect(siguienteDe(filas, d.tarjetas[3])?.tarjeta).toBe('0001');
    expect(siguienteDe(filtrarTarjetas(lista([tarjeta(), confirmada]), ''), tarjeta())).toBeNull();
    const nueva = conTarjeta(d, { ...d.tarjetas[1], estado: 'confirmada', vigente: tramo() });
    expect(nueva.tarjetas.map((t) => `${t.tarjeta} ${t.estado}`)).toEqual(['0001 por_confirmar', '0003 confirmada', '0002 confirmada', '0004 por_confirmar']);
  });

  it('la misma terminación en otra cuenta es otra tarjeta', () => {
    const d = lista([tarjeta(), tarjeta({ cuenta: '8888' })]);
    expect(conTarjeta(d, { ...d.tarjetas[1], estado: 'baja' }).tarjetas.map((t) => t.estado)).toEqual(['por_confirmar', 'baja']);
  });
});

describe('[CB.118] La ventana de una tarjeta', () => {
  it('lo que dice Kepler, en palabras y con su universo', () => {
    const p = (nombra: { uso: string; veces: number }[]) => pistaEnPalabras(tarjeta({ pista: { uso: null, nombra, textos: 9, sucursal: null, sucursales: [] } }));
    expect(p([])).toBe('Sus gastos en Kepler no dicen qué unidad o ruta es.');
    expect(p([{ uso: 'Ruta 901', veces: 1 }])).toBe('Sus gastos en Kepler nombran Ruta 901 (1 vez).');
    expect(p([5, 4, 3, 2, 1].map((veces) => ({ uso: `U${veces}`, veces })))).toBe('Sus gastos en Kepler nombran varias: U5 (5 veces), U4 (4 veces), U3 (3 veces), U2 (2 veces) y 1 más.');
    const s = (sucursales: { sucursal: string; gastos: number }[]) => sucursalEnPalabras(tarjeta({ pista: { uso: null, nombra: [], textos: 0, sucursal: null, sucursales } }));
    expect(s([])).toBe('Kepler no tiene gastos de esta tarjeta.');
    expect(s([{ sucursal: '05', gastos: 1 }])).toMatch(/^Su único gasto en Kepler es de /);
    expect(s([{ sucursal: '05', gastos: 44 }, { sucursal: '00', gastos: 8 }])).toMatch(/^De sus 52 gastos en Kepler, 44 son de .+ y 8 son de .+\.$/);
  });

  it('la primera vez llega puesto lo que Kepler dice y el día de su primera compra; quién la trae, nunca', () => {
    const t = tarjeta({ pista: { uso: 'Ruta 901', nombra: [], textos: 4, sucursal: '05', sucursales: [] } });
    expect(eleccionInicialDe(t, HOY)).toMatchObject({ uso: 'Ruta 901', sucursal: '05', quien: null, desde: '2026-10-05' });
    expect(cuerpoDe(t, eleccionInicialDe(t, HOY), HOY, LLAVE)).toMatchObject({ ok: false, campo: 'quien' });
  });

  it('dudoso llega sin elegir, y se pide en orden', () => {
    const t = tarjeta();
    expect(cuerpoDe(t, elegida(t, {}), HOY, LLAVE)).toMatchObject({ ok: false, campo: 'uso' });
    expect(cuerpoDe(t, elegida(t, { uso: ' Hino ' }), HOY, LLAVE)).toMatchObject({ ok: false, campo: 'sucursal' });
    expect(cuerpoDe(t, elegida(t, { uso: 'Hino', sucursal: '00', quien: 'nomina' }), HOY, LLAVE)).toMatchObject({ ok: false, campo: 'persona' });
    expect(cuerpoDe(t, elegida(t, { uso: 'Hino', sucursal: '00', quien: 'otra', nombre: '  ' }), HOY, LLAVE)).toMatchObject({ ok: false, campo: 'nombre' });
    expect(cuerpoDe(t, elegida(t, { uso: 'Hino', sucursal: '00', quien: 'sucursal', desde: null }), HOY, LLAVE)).toMatchObject({ ok: false, campo: 'desde' });
    expect(cuerpoDe(t, elegida(t, { uso: 'Hino', sucursal: '00', quien: 'sucursal', desde: '2027-01-01' }), HOY, LLAVE)).toMatchObject({ ok: false, campo: 'desde' });
  });

  it('manda a la persona de una sola forma: de la nómina, por su nombre o la sucursal', () => {
    const t = tarjeta();
    const con = (p: Partial<EleccionTarjeta>) => { const r = cuerpoDe(t, elegida(t, { uso: ' Hino   500 ', sucursal: '00', ...p }), HOY, LLAVE); return r.ok ? r.body : r.falta; };
    expect(con({ quien: 'nomina', empleado: 'E7', nombre: 'sobró de antes' })).toEqual({ account: '9999', card: '0001', usage: 'Hino 500', kepler_branch: '00', holder: { employee_code: 'E7' }, valid_from: '2026-10-05', idempotency_key: LLAVE });
    expect(con({ quien: 'otra', empleado: 'E7', nombre: ' Beto  Prueba ' })).toMatchObject({ holder: { name: 'Beto Prueba' } });
    expect(con({ quien: 'sucursal', empleado: 'E7', nombre: 'x' })).toMatchObject({ holder: 'branch' });
  });

  it('ya confirmada: «cambió» parte de hoy, «estaba mal escrito» de su misma fecha', () => {
    const e = eleccionInicialDe(confirmada, HOY);
    expect(e).toMatchObject({ quien: 'nomina', empleado: 'E1', modo: 'cambio', desde: HOY });
    expect(alCambiarModo(confirmada, e, 'correccion', HOY).desde).toBe('2026-11-01');
    expect(alCambiarModo(confirmada, alCambiarModo(confirmada, e, 'correccion', HOY), 'cambio', HOY).desde).toBe(HOY);
  });

  it('sin cambiar nada no se guarda, ni moviendo sólo la fecha de un «cambió»', () => {
    const igual = (p: Partial<EleccionTarjeta>) => cuerpoDe(confirmada, elegida(confirmada, p), HOY, LLAVE);
    expect(igual({})).toMatchObject({ ok: false, falta: 'Cambia algo para guardar' });
    expect(igual({ modo: 'correccion', desde: '2026-11-01' })).toMatchObject({ ok: false, falta: 'Cambia algo para guardar' });
    expect(igual({ modo: 'correccion', desde: '2026-10-20' })).toMatchObject({ ok: true });
    expect(igual({ empleado: 'E2' })).toMatchObject({ ok: true });
    expect(igual({ uso: 'Ruta 902' })).toMatchObject({ ok: true });
    expect(igual({ quien: 'sucursal' })).toMatchObject({ ok: true });
  });

  it('la fecha tiene que ir con lo que se dice: un cambio no es de antes, una corrección no es de después', () => {
    const r = (p: Partial<EleccionTarjeta>) => cuerpoDe(confirmada, elegida(confirmada, { uso: 'Ruta 902', ...p }), HOY, LLAVE);
    expect(r({ modo: 'cambio', desde: '2026-10-31' })).toMatchObject({ ok: false, campo: 'desde' });
    expect(r({ modo: 'cambio', desde: '2026-11-02' })).toMatchObject({ ok: true });
    expect(r({ modo: 'correccion', desde: '2026-11-02' })).toMatchObject({ ok: false, campo: 'desde' });
    expect(r({ modo: 'correccion', desde: '2026-11-01' })).toMatchObject({ ok: true });
  });

  it('quien la traía ya no trabaja aquí: se conserva qué es y se vuelve a preguntar quién la trae', () => {
    expect(eleccionInicialDe({ ...confirmada, estado: 'sin_persona' }, HOY)).toMatchObject({ uso: 'Ruta 901', sucursal: '01', quien: null, empleado: null });
  });

  it('usada después de su baja: propone lo que era y empieza el día siguiente a la baja', () => {
    const t = tarjeta({ estado: 'usada_tras_baja', anteriores: [tramo({ hasta: '2026-11-30', cierre: 'baja' })] });
    expect(eleccionInicialDe(t, HOY)).toMatchObject({ uso: 'Ruta 901', sucursal: '01', quien: null, desde: '2026-12-01' });
  });

  it('abrir y no tocar nada no pide confirmar al cerrar; tocar algo, sí', () => {
    expect(eleccionCambioDe(confirmada, elegida(confirmada, {}), HOY)).toBe(false);
    expect(eleccionCambioDe(confirmada, elegida(confirmada, { uso: 'Ruta 901 ' }), HOY)).toBe(false);
    expect(eleccionCambioDe(confirmada, elegida(confirmada, { empleado: 'E2' }), HOY)).toBe(true);
  });

  it('dice qué quedó y qué hubo antes', () => {
    expect(loQueQuedo(confirmada)).toMatch(/^Tarjeta 0002: Ruta 901, .+, la trae Ana Prueba desde el 01\/11\/2026\.$/);
    expect(loQueQuedo({ ...confirmada, vigente: tramo({ nombre: null, empleado: null }) })).toContain('se queda en la sucursal desde');
    expect(loQueQuedo(tarjeta({ estado: 'baja', anteriores: [tramo({ hasta: '2026-12-01', cierre: 'baja' })] }))).toContain('de baja, su último día fue el 01/12/2026');
    expect(tramoEnPalabras(tramo({ hasta: '2026-12-01', cierre: 'cambio' }))).toBe('La traía Ana Prueba · del 01/11/2026 al 01/12/2026');
    expect(tramoEnPalabras(tramo({ nombre: null, hasta: '2026-12-01', cierre: 'baja' }))).toBe('Se quedaba en la sucursal · del 01/11/2026 al 01/12/2026 · se dio de baja');
  });

  it('el día del calendario va y viene sin moverse', () => {
    for (const d of ['2026-01-01', '2026-12-31', '2028-02-29']) expect(deFecha(aFecha(d))).toBe(d);
    expect(deFecha(null)).toBeNull();
    expect(aFecha(null)).toBeNull();
  });
});
