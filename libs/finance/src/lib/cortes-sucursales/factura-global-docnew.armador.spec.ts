/**
 * `[CSU.GL.2]` El armador de la factura global, con tickets inventados. Lo esperado sale del programa de la pantalla
 * (`md_fac_glob.kpl`, `md_FE4doc_prvGl.kpl`) y de la forma medida en el alta del 2026-12-14. Las dos pruebas de fondo no caben
 * aquí: que reproduce byte por byte el alta capturada corre fuera del repo (lleva el nombre de una persona), y que llega al
 * total de cada global ya timbrada, contra prod (`database/scripts/csugl2-cuentas-global-prod.js`).
 */
import { atributo, campoKepler as v, atributoDeCampo as a, elementos, escribirComandos, hijoKepler as hijo, valorKepler as valor, type KHijo, type KNodo } from '@megadulces/platform-core';
import { armarDocNewGlobal, cajasAbiertas, consultaDeCajas, consultaDeTickets, motivoDeLaFecha, primerDiaTimbrable, type EntradaDocNewGlobal } from './factura-global-docnew.armador';

interface R { precio?: string; q?: string; qo?: string; iva?: string; ieps?: string; desc?: string; moneda?: string }
interface T { caja?: string; folio: string; importe?: number; total?: string; iva?: string; ieps?: string; desc?: string; estado?: string; cliente?: string; fecha?: string; moneda?: string; docto?: string; renglones?: R[] }

const renglon = (r: R, n: number): KHijo =>
  // En el orden en que contesta el servidor: la cantidad viene después de la referencia al ticket.
  v(`r${n}`, '', [
    v('k_parte', `P${n}`), v('k_descr', `PRODUCTO ${n}`), v('k_unidad', 'PZA'), v('k_precio', r.precio ?? '10'), v('k_iva', r.iva ?? '0'),
    ...(r.ieps ? [v('k_ieps', r.ieps)] : []), ...(r.desc ? [v('k_desc1', r.desc)] : []),
    v('k_almacen', '1'), v('k_moneda', r.moneda ?? 'PESOS'), v('k_folPrv', '0000001'), v('k_parPrv', String(n + 1)), v('k_Q', r.q ?? '1'), v('k_QO', r.qo ?? r.q ?? '1'),
    v('k_monto', '999'), v('k_paridad', '1'), v('k_inv', '50'),
  ]);

const doc = (t: T) => `UD10${(t.caja ?? '3').padStart(2, '0')}-${t.folio}`;
function respuesta(ts: T[]): KNodo {
  return {
    nombre: '', valor: '',
    hijos: ts.flatMap((t, i) => [
      v(`dat${i}`, '', [
        v('k_moneda', t.moneda ?? 'PESOS'), v('k_fecha', t.fecha ?? '2026/12/14'), v('k_clave', t.cliente ?? 'CONTADO'), v('k_iva', t.iva ?? '0'), v('k_ieps', t.ieps ?? '0'),
        v('k_monto', t.total ?? '10'), v('k_desc1', t.desc ?? '0'), v('k_desc2'), v('k_desc3'), v('k_paridad', '1'), v('k_status', t.estado ?? 'N'), v('k_docto', t.docto ?? doc(t)),
        v('k_mov', '', (t.renglones ?? [{}]).map(renglon)),
      ]),
      v(`dat2${doc(t).slice(0, 6)}`, '', [a('m16', '99'), v('ok', '1')]),
      v(`cc${i}`, '', [a('c80', '247'), v('ok', '1')]),
    ]),
  };
}

const entrada = (ts: T[] = [{ folio: '0000001' }], c: Partial<EntradaDocNewGlobal> = {}): EntradaDocNewGlobal => ({
  sucursal: { codigo: '04', nombre: 'SUCURSAL PRUEBA' },
  almacen: { codigo: '1', nombre: 'ALMACEN' },
  folioSiguiente: 'UD0601-0000123',
  dia: '2026-12-14',
  cliente: { nombre: 'PUBLICO EN GENERAL', agente: { codigo: '10001', nombre: 'VENDEDOR PRUEBA' } },
  regimenes: { '616': 'Sin obligaciones fiscales' },
  tickets: ts.map((t) => ({ caja: t.caja ?? '3', folio: t.folio, importe: t.importe ?? Number(t.total ?? 10) })),
  respuesta: respuesta(ts),
  sesion: { usuario: 'SUITE', rol: 'ROL', nombreUsuario: 'Usuario Prueba', fechaServidor: '2026-12-15', sucursalDeTrabajo: '04' },
  ...c,
});
const armado = (e: EntradaDocNewGlobal) => {
  const r = armarDocNewGlobal(e);
  if (!r.ok) throw new Error(r.motivo);
  return r.valor;
};
const nombres = (n: KNodo | undefined) => elementos(n).map((x) => x.nombre);

describe('armarDocNewGlobal', () => {
  it('arma la solicitud con la forma de la pantalla', () => {
    const f = armado(entrada()).formulario;
    expect(['Operacion', 'k_clave', 'k_rfc', 'k_regimen', 'k_regimendsc', 'FEnombreDC', 'FE_TipoCFD_a_generar', 'k_modo', 'k_version'].map((c) => valor(f, c))).toEqual([
      'ALTA', 'CONTADO', 'XAXX010101000', '616', 'Sin obligaciones fiscales', 'PUBLICO EN GENERAL', 'I', 'f_global', '9.5-1.07',
    ]);
    // Lo que el servidor lee del periodo y del pago son las filas `r*` del combo, no lo que se ve.
    expect([valor(hijo(f, 'k_periodo'), 'r1'), valor(hijo(f, 'k_meses'), 'r1'), valor(hijo(f, 'k_yearFG'), 'r0')]).toEqual(['01', '12', '2026']);
    expect([valor(hijo(f, 'FEformaPago'), 'r1'), valor(hijo(f, 'FEmetodoPago'), 'r1'), valor(hijo(f, 'FEusoCFDI'), 'r1')]).toEqual(['01', 'PUE', 'S01']);
    expect(atributo(hijo(f, 'k_cfdi'), 'complemento')).toBe('f_global');
    expect(valor(hijo(f, 'k_session'), 'kplName')).toBe('md_fac_glob.kpl');
    expect(nombres(f).slice(0, 4)).toEqual(['k_sucN', 'k_almN', 'grpDoc', 'k_tipoN']);
  });

  it('el documento lleva la fecha de la venta, aunque se timbre al día siguiente', () => {
    const f = armado(entrada()).formulario;
    expect([valor(f, 'k_fecha'), valor(f, 'k_vence')]).toEqual(['2026-12-14', '2026-12-14']);
    expect(atributo(hijo(hijo(f, 'k_session'), 'temp'), 'k_srvDate')).toBe('2026-12-15');
  });

  it('en cada renglón van primero las columnas de la rejilla, y después lo que liga al ticket', () => {
    const [r] = elementos(hijo(armado(entrada([{ folio: '0000001', ieps: '0.8', renglones: [{ ieps: '-8', precio: '10.8' }], total: '10.8' }])).formulario, 'k_mov'));
    expect(nombres(r)).toEqual([
      'k_parte', 'k_descr', 'k_unidad', 'k_precio', 'k_iva', 'k_ieps', 'k_Q', 'k_monto', 'k_desc1', 'k_desc2', 'k_desc3', 'k_ivaDoc',
      'k_almacen', 'k_moneda', 'k_folPrv', 'k_parPrv', 'k_QO', 'k_paridad', 'k_inv', 'montoDesc',
    ]);
    // El importe lo calcula la pantalla: el que traía el servidor (999) se pisa.
    expect([valor(r, 'k_precio'), valor(r, 'k_monto'), valor(r, 'k_ivaDoc'), valor(r, 'montoDesc')]).toEqual(['10.8', '10', '99', '10']);
  });

  it('junta los renglones de todos los tickets, uno tras otro, y suma', () => {
    const x = armado(entrada([
      { folio: '0000001', total: '126', iva: '16', renglones: [{ precio: '116', iva: '-16' }, {}] },
      { caja: '12', folio: '0000002', total: '108', ieps: '8', renglones: [{ precio: '108', ieps: '-8' }] },
    ]));
    expect(nombres(hijo(x.formulario, 'k_mov'))).toEqual(['r0', 'r1', 'r2']);
    expect(x.totales).toEqual({ subtotal: 210, descuento: 0, neto: 210, ieps: 8, iva: 16, total: 234 });
    expect([x.sumaDeTickets, x.renglones]).toEqual([234, 3]);
    expect(['subt', 'k_ieps', 'k_iva', 'k_monto'].map((c) => valor(x.formulario, c))).toEqual(['210', '8', '16', '234']);
    expect(x.cajas).toEqual([{ caja: '3', apertura: '247' }, { caja: '12', apertura: '247' }]);
  });

  it('de un ticket a medias factura lo que falta, y sólo eso', () => {
    // El ticket cobró 40; un renglón ya se facturó aparte (no viene) y del otro queda 1 de 3.
    const x = armado(entrada([{ folio: '0000001', total: '40', importe: 10, renglones: [{ q: '1', qo: '3' }] }]));
    expect([x.totales.total, x.sumaDeTickets]).toEqual([10, 10]);
  });

  it.each(['N', 'A', 'R'])('un ticket en estado «%s» tiene algo por facturar: entra', (estado) => {
    expect(armado(entrada([{ folio: '0000001', estado }])).totales.total).toBe(10);
  });

  it('una venta de miles de piezas no se niega por el redondeo del CFDI: se dice cuánto se aparta', () => {
    const x = armado(entrada([{ folio: '0000001', total: '4272', iva: '589.24', renglones: [{ precio: '1.78', q: '2400', iva: '-16' }] }]));
    expect([x.totales.total, x.sumaDeTickets]).toEqual([4259.52, 4272]);
  });

  it('el descuento del ticket baja a cada renglón', () => {
    const x = armado(entrada([{ folio: '0000001', total: '90', desc: '10', renglones: [{ precio: '100' }] }]));
    expect(x.totales).toMatchObject({ subtotal: 100, descuento: 10, total: 90 });
    expect(valor(elementos(hijo(x.formulario, 'k_mov'))[0], 'k_desc1')).toBe('10');
  });

  const T1 = { folio: '0000001' };
  it.each<[string, EntradaDocNewGlobal, RegExp]>([
    ['un ticket ya facturado', entrada([{ ...T1, estado: 'F' }]), /ya no está por facturar \(estado «F»\)/],
    ['un ticket cancelado', entrada([{ ...T1, estado: 'C' }]), /ya no está por facturar/],
    ['un ticket de un cliente con nombre', entrada([{ ...T1, cliente: 'C0001' }]), /es de C0001/],
    ['un ticket de otro día', entrada([{ ...T1, fecha: '2026/12/13' }]), /es del 2026\/12\/13/],
    ['un ticket en otra moneda', entrada([{ ...T1, moneda: 'DOLAR' }]), /no es en pesos/],
    ['que Kepler conteste otro ticket', entrada([{ ...T1, docto: 'UD1003-0000009' }]), /Kepler contestó UD1003-0000009/],
    ['un ticket que Kepler no dio', { ...entrada([T1, { folio: '0000002' }]), respuesta: respuesta([T1]) }, /no dio el ticket UD1003-0000002/],
    ['un ticket sin renglones pendientes', entrada([{ ...T1, renglones: [] }]), /no trae renglones/],
    ['más de lo que la Suite esperaba', entrada([{ ...T1, importe: 4 }]), /facturaría 10\.00 y la Suite esperaba 4\.00/],
    ['menos de lo que la Suite esperaba', entrada([{ ...T1, importe: 25 }]), /esperaba 25\.00/],
    ['un IEPS que los renglones no dicen', entrada([{ ...T1, ieps: '0.74' }]), /no dicen lo mismo de IEPS/],
    ['un IVA que el ticket no cobró', entrada([{ ...T1, renglones: [{ iva: '-16' }] }]), /no dicen lo mismo de IVA/],
    ['una tasa que no es de la casa', entrada([{ ...T1, renglones: [{ iva: '-8' }] }]), /tasas IVA -8/],
    ['un pendiente mayor que lo vendido', entrada([{ ...T1, renglones: [{ q: '2', qo: '1' }] }]), /pendiente 2 de 1/],
    ['un renglón sin pendiente', entrada([{ ...T1, renglones: [{ q: '0', qo: '1' }] }]), /pendiente 0 de 1/],
    ['el mismo ticket dos veces', entrada([T1, T1]), /viene dos veces/],
    ['sin tickets', entrada([]), /sin tickets/],
    ['un folio que no es de global', entrada([T1], { folioSiguiente: 'UD0501-0000123' }), /folio siguiente/],
    ['sin el nombre del cliente de contado', entrada([T1], { cliente: { nombre: ' ', agente: { codigo: '1', nombre: 'V' } } }), /falta el nombre del cliente/],
    ['sin el régimen en el catálogo', entrada([T1], { regimenes: {} }), /régimen 616/],
    ['un día que no ha llegado', entrada([T1], { dia: '2026-12-16' }), /todavía no llega/],
    ['una venta de hace tres días', entrada([{ ...T1, fecha: '2026/12/12' }], { dia: '2026-12-12' }), /3 días/],
    ['una venta que se timbraría en otro mes', entrada([{ ...T1, fecha: '2026/11/30' }], { dia: '2026-11-30', sesion: { ...entrada().sesion, fechaServidor: '2026-12-01' } }), /otro mes/],
  ])('se niega con %s', (_n, e, motivo) => {
    const r = armarDocNewGlobal(e);
    expect(r).toMatchObject({ ok: false, motivo: expect.stringMatching(motivo) });
  });

  it('[CSU.GL.4] el primer día que se puede timbrar: ése sí, y el de antes ya no', () => {
    const antes = (d: string): string => new Date(Date.parse(`${d}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    for (const [hoy, primero] of [['2026-12-16', '2026-12-14'], ['2026-12-02', '2026-12-01'], ['2026-12-01', '2026-12-01'], ['2027-03-03', '2027-03-01'], ['2028-03-01', '2028-03-01']]) {
      expect(primerDiaTimbrable(hoy)).toBe(primero);
      expect(motivoDeLaFecha(primero, hoy)).toBeNull();
      expect(motivoDeLaFecha(antes(primero), hoy)).not.toBeNull();
    }
  });

  it('se niega si el IVA de la caja no es por producto', () => {
    const e = entrada();
    const sin = { ...e.respuesta, hijos: e.respuesta.hijos.map((h) => (h.tipo === 'elm' && h.nodo.nombre === 'dat2UD1003' ? v('dat2UD1003', '', [a('m16', '16')]) : h)) };
    expect(armarDocNewGlobal({ ...e, respuesta: sin })).toMatchObject({ ok: false, motivo: expect.stringMatching(/IVA por producto/) });
  });
});

describe('lo que se le pregunta a Kepler', () => {
  const dos = [{ caja: '3', folio: '0000001' }, { caja: '3', folio: '0000002' }];

  it('los tickets: pesa lo que pesó el turno capturado con dos tickets de una caja, 1512 bytes', () => {
    expect(escribirComandos(consultaDeTickets({ sucursal: '04', almacen: '1', tickets: dos })).length).toBe(1512);
  });

  it('no pregunta por una lista con un ticket repetido', () => {
    expect(() => consultaDeTickets({ sucursal: '04', almacen: '1', tickets: [dos[0], dos[0]] })).toThrow(/dos veces/);
  });

  it('las cajas: abierta frena, cerrada pasa, y la que no contestó no se da por cerrada', () => {
    const cajas = [{ caja: '3', apertura: '247' }, { caja: '4', apertura: '100' }, { caja: '5', apertura: '80' }, { caja: '6', apertura: '9' }];
    expect(escribirComandos(consultaDeCajas('04', cajas.slice(0, 1))).length).toBe(160);
    const cz = (n: number, ap: string, z4: string) => v(`cz${n}`, '', [a('z1', '04'), a('z2', '3'), a('z3', ap), a('z4', z4), v('ok', '1')]);
    // La cuarta contesta por otra apertura: tampoco dice nada de la que se preguntó.
    const r: KNodo = { nombre: '', valor: '', hijos: [cz(0, '247', '0'), cz(1, '100', '1'), cz(3, '8', '0')] };
    expect(cajasAbiertas(r, cajas)).toEqual([{ caja: '4', estado: 'abierta' }, { caja: '5', estado: 'sin_dato' }, { caja: '6', estado: 'sin_dato' }]);
  });
});
