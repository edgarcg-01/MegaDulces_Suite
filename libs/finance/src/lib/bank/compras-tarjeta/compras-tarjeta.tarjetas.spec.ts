import { proponerCompra, type CompraTarjeta, type GastoAnterior } from './compras-tarjeta.armador';
import {
  asignacionDelDia, estadoDeLaTarjeta, pasoDeAsignacion, pasoDeBaja, pistaDeLaTarjeta, revisarAsignacion, revisarBaja, RUTA_SIN_NUMERO, sucursalDeLaTarjeta, usoDesde,
  type AsignacionTarjeta, type NuevaAsignacion,
} from './compras-tarjeta.tarjetas';

/**
 * `[CB.118]` Qué tarjeta es cada una, de qué sucursal y quién la trae. Tarjetas, folios y personas inventados: el repo es
 * público.
 */

const LLAVE = '11111111-2222-4333-8444-555555555555';
const tramo = (x: Partial<AsignacionTarjeta> = {}): AsignacionTarjeta => ({
  id: 'a1', cuenta: '9999', tarjeta: '0001', uso: 'Ruta 901', sucursal: '01', empleado: '77', nombre: 'Ana Prueba', desde: '2026-11-01', hasta: null, cierre: null,
  confirmada_por: 'finanzas', confirmada_en: '2026-12-31T18:00:00.000Z', ...x,
});
const nueva = (x: Partial<NuevaAsignacion> = {}): NuevaAsignacion => ({ cuenta: '9999', tarjeta: '0001', uso: 'Ruta 901', sucursal: '01', empleado: '77', nombre: null, desde: '2026-11-01', llave: LLAVE, ...x });

describe('[CB.118] quién la traía ESE día', () => {
  const antes = tramo({ hasta: '2026-12-14', cierre: 'cambio' });
  const hoy = tramo({ id: 'a2', nombre: 'Luis Prueba', empleado: '88', desde: '2026-12-15' });

  it('el último día del tramo todavía es suyo y el siguiente ya es del otro', () => {
    expect(asignacionDelDia([hoy, antes], '9999', '0001', '2026-12-14')?.nombre).toBe('Ana Prueba');
    expect(asignacionDelDia([hoy, antes], '9999', '0001', '2026-12-15')?.nombre).toBe('Luis Prueba');
  });
  it('⛔ de antes de la primera fecha, de otra tarjeta o de otra cuenta no dice nada', () => {
    expect(asignacionDelDia([hoy, antes], '9999', '0001', '2026-10-31')).toBeNull();
    expect(asignacionDelDia([hoy, antes], '9999', '0002', '2026-12-20')).toBeNull();
    expect(asignacionDelDia([hoy, antes], '8888', '0001', '2026-12-20')).toBeNull();
  });
  it('cambiar de persona no cambia el uso; cambiar de ruta o de sucursal, sí', () => {
    expect(usoDesde([hoy, antes], hoy)).toBeNull();
    const otraRuta = { ...hoy, uso: 'Ruta 902' };
    expect(usoDesde([otraRuta, antes], otraRuta)).toBe('2026-12-15');
    const otraSucursal = { ...hoy, sucursal: '02' };
    expect(usoDesde([otraSucursal, antes], otraSucursal)).toBe('2026-12-15');
    // Tres tramos: la misma ruta con dos personas, y antes otra ruta → el uso empieza con la primera de las dos.
    const viejo = tramo({ id: 'a0', uso: 'Ruta 903', desde: '2026-10-01', hasta: '2026-10-31', cierre: 'cambio' });
    expect(usoDesde([hoy, antes, viejo], hoy)).toBe('2026-11-01');
  });
});

describe('[CB.118] el estado de la tarjeta', () => {
  it('sin nada es por confirmar; con un tramo vigente, confirmada', () => {
    expect(estadoDeLaTarjeta([], '2026-12-30')).toBe('por_confirmar');
    expect(estadoDeLaTarjeta([tramo()], '2026-12-30')).toBe('confirmada');
  });
  it('⭐ una compra posterior a la baja se señala; la del mismo día, no', () => {
    const baja = [tramo({ hasta: '2026-12-10', cierre: 'baja' })];
    expect(estadoDeLaTarjeta(baja, '2026-12-10')).toBe('baja');
    expect(estadoDeLaTarjeta(baja, '2026-12-11')).toBe('usada_tras_baja');
    expect(estadoDeLaTarjeta(baja, null)).toBe('baja');
  });
});

describe('[CB.118] la pista de Kepler', () => {
  it('la ruta escrita junto a los 4 dígitos basta con un gasto', () => {
    expect(pistaDeLaTarjeta('0001', ['RD 901: 12345 / 0001']).uso).toBe('Ruta 901');
  });
  it('⛔ en un gasto de varias tarjetas sólo cuenta la ruta de ÉSTA', () => {
    const texto = 'RD 901: 12345 / 0001 RD 902: 67890 / 0002';
    expect(pistaDeLaTarjeta('0001', [texto]).nombra).toEqual([{ uso: 'Ruta 901', veces: 1 }]);
    expect(pistaDeLaTarjeta('0003', [texto])).toEqual({ uso: null, nombra: [], textos: 1 });
  });
  it('⛔ dos rutas distintas no se deciden solas', () => {
    const p = pistaDeLaTarjeta('0001', ['RD 901: 1 / 0001', 'RD 902: 2 / 0001']);
    expect(p.uso).toBeNull();
    expect(p.nombra).toHaveLength(2);
  });
  it('un camión pide tres textos; con dos se dice y no se propone', () => {
    expect(pistaDeLaTarjeta('0001', ['DISEL HINO 500', 'DISEL HINO 500'])).toMatchObject({ uso: null, nombra: [{ uso: 'Hino 500', veces: 2 }] });
    expect(pistaDeLaTarjeta('0001', ['DISEL HINO 500', 'DISEL HINO 500', 'DISEL HINO']).uso).toBe('Hino 500');
  });
  it('«RD» sin número se cuenta, y nunca se propone', () => {
    const p = pistaDeLaTarjeta('0001', ['COMBUSTIBLE RD', 'COMBUSTIBLE RD', 'COMBUSTIBLE RD', 'COMBUSTIBLE RD']);
    expect(p.uso).toBeNull();
    expect(p.nombra).toEqual([{ uso: RUTA_SIN_NUMERO, veces: 4 }]);
  });
  it('la sucursal se propone con 9 de cada 10; con menos, se dice el reparto', () => {
    expect(sucursalDeLaTarjeta([...Array(9).fill('01'), '02'])).toEqual({ sucursal: '01', reparto: [{ sucursal: '01', gastos: 9 }, { sucursal: '02', gastos: 1 }] });
    expect(sucursalDeLaTarjeta([...Array(8).fill('01'), '02', '02']).sucursal).toBeNull();
    expect(sucursalDeLaTarjeta([])).toEqual({ sucursal: null, reparto: [] });
  });
});

describe('[CB.118] lo que llega de la pantalla', () => {
  const b = { account: '9999', card: '0001', usage: ' Ruta  901 ', kepler_branch: '01', holder: { employee_code: '77' }, valid_from: '2026-11-01', idempotency_key: LLAVE };
  const HOY = '2026-12-31';
  it('limpia espacios y separa a la persona de la nómina del nombre escrito', () => {
    expect(revisarAsignacion(b, ['01'], HOY)).toEqual({ ok: true, valor: nueva() });
    expect(revisarAsignacion({ ...b, holder: { name: 'Chofer Externo' } }, ['01'], HOY)).toMatchObject({ ok: true, valor: { empleado: null, nombre: 'Chofer Externo' } });
    expect(revisarAsignacion({ ...b, holder: 'branch' }, ['01'], HOY)).toMatchObject({ ok: true, valor: { empleado: null, nombre: null } });
  });
  it.each([
    ['sin uso', { usage: ' ' }, /unidad o ruta/],
    ['otra sucursal', { kepler_branch: '77' }, /sucursal/],
    ['sin decir quién', { holder: undefined }, /quién la trae/],
    ['nombre vacío', { holder: { name: '  ' } }, /quién la trae/],
    ['fecha de mañana', { valid_from: '2027-01-01' }, /después de hoy/],
    ['fecha que no existe', { valid_from: '2026-02-30' }, /desde qué día/],
    ['número completo', { card: '1234567890120001' }, /Falta la tarjeta/],
    ['sin llave del intento', { idempotency_key: '' }, /recarga/],
  ])('⛔ rechaza: %s', (_n, cambio, patron) => {
    const r = revisarAsignacion({ ...b, ...cambio } as never, ['01'], HOY);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivos.join(' ')).toMatch(patron);
  });
  it('⛔ una baja con fecha futura no pasa', () => {
    expect(revisarBaja({ account: '9999', card: '0001', last_day: '2027-01-02', idempotency_key: LLAVE }, HOY).ok).toBe(false);
    expect(revisarBaja({ account: '9999', card: '0001', last_day: HOY, idempotency_key: LLAVE }, HOY).ok).toBe(true);
  });
});

describe('[CB.118] confirmar, cambiar, corregir y dar de baja', () => {
  it('la primera vez abre; lo mismo otra vez no hace nada', () => {
    expect(pasoDeAsignacion([], nueva())).toEqual({ hacer: 'abrir' });
    expect(pasoDeAsignacion([tramo()], nueva())).toEqual({ hacer: 'nada' });
  });
  it('un cambio con fecha posterior cierra la vigente el día anterior', () => {
    expect(pasoDeAsignacion([tramo()], nueva({ empleado: '88', desde: '2026-12-15' }))).toEqual({ hacer: 'cambiar', cerrar: 'a1', hasta: '2026-12-14' });
  });
  it('con la misma fecha es una corrección: anula, no cierra', () => {
    expect(pasoDeAsignacion([tramo()], nueva({ uso: 'Ruta 902' }))).toEqual({ hacer: 'corregir', anular: 'a1', recortar: null });
  });
  it('⭐ el cambio que se anotó con la fecha equivocada se puede corregir, y el tramo anterior termina antes', () => {
    const antes = tramo({ id: 'a0', hasta: '2026-12-14', cierre: 'cambio' });
    const vigente = tramo({ id: 'a1', empleado: '88', desde: '2026-12-15' });
    expect(pasoDeAsignacion([vigente, antes], nueva({ empleado: '88', desde: '2026-12-10' }))).toEqual({ hacer: 'corregir', anular: 'a1', recortar: { id: 'a0', hasta: '2026-12-09' } });
    // Antes de que empezara el anterior ya no es una corrección de la fecha: lo diría de alguien que no la traía.
    expect(pasoDeAsignacion([vigente, antes], nueva({ empleado: '88', desde: '2026-10-01' })).hacer).toBe('no');
  });
  it('⛔ después de una baja sólo se puede reasignar con fecha posterior', () => {
    const baja = [tramo({ hasta: '2026-12-10', cierre: 'baja' })];
    expect(pasoDeAsignacion(baja, nueva({ desde: '2026-12-10' }))).toMatchObject({ hacer: 'no', motivo: expect.stringContaining('10/12/2026') });
    expect(pasoDeAsignacion(baja, nueva({ desde: '2026-12-11' }))).toEqual({ hacer: 'abrir' });
  });
  it('la baja pide una tarjeta confirmada y no puede ser antes de que empezara', () => {
    expect(pasoDeBaja([], '2026-12-10').ok).toBe(false);
    expect(pasoDeBaja([tramo()], '2026-10-31').ok).toBe(false);
    expect(pasoDeBaja([tramo()], '2026-12-10')).toEqual({ ok: true, cerrar: 'a1' });
  });
});

describe('[CB.118] la sucursal confirmada manda en la propuesta de la compra', () => {
  const compra: CompraTarjeta = { id: 'c1', cuenta: '9999', fechaBanco: '2026-12-20', fechaCompra: '2026-12-19', fechaDe: 'concepto', importe: 100, rfc: 'XAXX010101000', tarjeta: '0001', comercio: 'GASOLINERA PRUEBA' };
  const gasto = (x: Partial<GastoAnterior>): GastoAnterior => ({
    sucursal: '01', folio: '0000001', fecha: '2026-11-20', tarjeta: '0001', acreedor: 'A1', total: 100,
    partes: [{ concepto: '27', cuenta: '610-001', texto: 'x', proyecto: 'P-01', departamento: 'D-01', importe: 100 }], ...x,
  });
  const ctx = {
    sucursalDeTarjeta: new Map([['0001', { valor: '01', evidencia: 3, de: 3 }]]), acreedorDeRfc: new Map([['XAXX010101000', { valor: 'A1', evidencia: 3, de: 3 }]]),
    factura: { estado: 'ninguna' as const }, anteriores: [gasto({}), gasto({ folio: '0000002', fecha: '2026-11-25' })],
  };

  it('sin nada confirmado queda exactamente como estaba', () => {
    expect(proponerCompra(compra, { ...ctx, tarjeta: null })).toEqual(proponerCompra(compra, ctx));
    expect(proponerCompra(compra, ctx).sucursal).toEqual({ valor: '01', evidencia: 3, de: 3 });
  });
  it('⭐ si se confirmó otra sucursal, propone ésa y NO copia el reparto de la deducida', () => {
    const p = proponerCompra(compra, { ...ctx, tarjeta: { sucursal: '02', desde: null } });
    expect(p.sucursal?.valor).toBe('02');
    expect(p.reparto).toBeNull();
    expect(p.pendientes.join(' ')).toContain('repartir el gasto');
  });
  it('confirmar la misma sucursal no le quita su reparto', () => {
    expect(proponerCompra(compra, { ...ctx, tarjeta: { sucursal: '01', desde: null } }).reparto?.de.folio).toBe('0000002');
  });
  it('⭐ si la tarjeta cambió de ruta, los gastos de la ruta anterior no se copian', () => {
    expect(proponerCompra(compra, { ...ctx, tarjeta: { sucursal: '01', desde: '2026-12-01' } }).reparto).toBeNull();
    const conNuevo = { ...ctx, anteriores: [...ctx.anteriores, gasto({ folio: '0000009', fecha: '2026-12-05' })] };
    expect(proponerCompra(compra, { ...conNuevo, tarjeta: { sucursal: '01', desde: '2026-12-01' } }).reparto?.de.folio).toBe('0000009');
  });
  it('una tarjeta sin historia y ya confirmada no pide elegir la sucursal', () => {
    const sin = { ...ctx, sucursalDeTarjeta: new Map() };
    expect(proponerCompra(compra, sin).pendientes.join(' ')).toContain('elegirla');
    expect(proponerCompra(compra, { ...sin, tarjeta: { sucursal: '01', desde: null } }).pendientes.join(' ')).not.toContain('elegirla');
  });
});
