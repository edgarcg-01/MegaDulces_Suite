/**
 * `[CC.40]` El formulario de `DocNew`. Lo esperado sale del script de la pantalla (`FE4Cobro.kpl`, funciones
 * `Clave`, `Suma` y `CalcTotal`) y de la forma medida en el alta capturada el 2026-12-10 —no de este código—.
 * La prueba de fondo (el armador reproduce los 45,372 bytes del formulario capturado) corre fuera del repo,
 * porque la captura lleva datos de un cliente; aquí, un cliente inventado.
 */
import type { KNodo } from '@megadulces/platform-core';
import { at, clienteDePrueba as cliente } from './cobro-docnew.cliente-de-prueba';
import { armarDocNewCobro, numeroKepler, type EntradaDocNewCobro } from './cobro-docnew.armador';

/** Un tramo del catálogo de regímenes de Kepler (`kepler_ods.kdfe33satrf`), con su texto tal cual. */
const REGIMENES = {
  '616': 'Sin obligaciones fiscales',
  '612': 'Personas Físicas con Actividades Empresariales y Profesionales',
};

const base = (cambios: Partial<EntradaDocNewCobro> = {}): EntradaDocNewCobro => ({
  cliente: cliente(),
  sucursal: { codigo: '08', nombre: 'Sucursal Prueba' },
  folioSiguiente: 'UA0701-0000123',
  banco: { codigo: '1234', nombre: 'BANCO 1234', moneda: 'PESOS' },
  fecha: '2026-12-08',
  pagos: [{ docto: 'UD0801-0000001', monto: 580 }],
  pago: { fecha: '2026-12-08', hora: '14:54', formaPago: { clave: '01', descripcion: 'Efectivo' } },
  sesion: { usuario: 'U1', rol: 'ROL', nombreUsuario: 'Usuario Prueba', fechaServidor: '2026-12-10' },
  regimenes: REGIMENES,
  ...cambios,
});

const nodo = (n: KNodo, nombre: string): KNodo | undefined => {
  for (const h of n.hijos) if (h.tipo === 'elm' && h.nodo.nombre === nombre) return h.nodo;
  return undefined;
};
const valor = (n: KNodo | undefined, nombre: string): string | undefined => (n ? nodo(n, nombre)?.valor : undefined);

describe('armarDocNewCobro', () => {
  it('arma el formulario de un alta de cobro CFDI con la forma de la pantalla', () => {
    const r = armarDocNewCobro(base());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const f = r.formulario;
    expect(valor(f, 'Operacion')).toBe('ALTA');
    expect(valor(f, 'k_docto')).toBe('UA0701-0000123');
    expect(valor(f, 'k_folio')).toBe('');
    expect(valor(f, 'k_clave')).toBe('C9999');
    expect(valor(f, 'k_regimendsc')).toBe('Sin obligaciones fiscales');
    // frn.setM: líneas unidas por «\» + retorno
    expect(valor(f, 'k_datCve')).toBe('CLIENTE DE PRUEBA\\\rCALLE 1\\\rCOL. CENTRO\\\rCIUDAD');
    expect(valor(f, 'k_coment')).toBe('');
    // limCred = k_limC, saldo = k_saldoC, disp = limCred - saldo
    expect([valor(f, 'limCred'), valor(f, 'saldo'), valor(f, 'disp')]).toEqual(['10000', '12500.5', '-2500.5']);
    expect([valor(f, 'subtotal'), valor(f, 'k_monto'), valor(f, 'k_xasignar')]).toEqual(['580', '580', '0']);
    // CalcTotal: k_81 = iva × monto / monto_orig = 160 × 580 / 1160 = 80
    expect(valor(f, 'k_81')).toBe('80');
    expect(valor(f, 'k_82')).toBe('80');
    expect(valor(nodo(f, 'k_satInfo'), 'k_numop')).toBe('0000123');
    expect(f.hijos.map((h) => (h.tipo === 'elm' ? h.nodo.nombre : '@')).slice(0, 4)).toEqual(['k_sucN', 'grpDoc', 'k_tipoN', 'Operacion']);
    expect(f.hijos.at(-1)).toEqual({
      tipo: 'elm',
      nodo: { nombre: 'k_cfdi', valor: '', hijos: [at('kepType', 'cobro'), at('version', '4.0'), at('complemento', 'pago20')] },
    });
  });

  it('a cada factura le agrega lo de Suma, y k_monto sólo a la que se paga', () => {
    const r = armarDocNewCobro(base());
    if (!r.ok) throw new Error(r.motivo);
    const [r0, r1] = nodo(r.formulario, 'k_movcartera')!.hijos.map((h) => (h.tipo === 'elm' ? h.nodo : null)!);
    expect([valor(r0, 'k_doctoCFDI'), valor(r0, 'k_saldo'), valor(r0, 'k_saldoCFDI'), valor(r0, 'k_monto')]).toEqual([
      'UD0801-0000001', '1160', '1160', '580',
    ]);
    // el saldo .49 de Kepler lo reescribe el script con su cero: 0.5
    expect([valor(r1, 'k_saldo'), valor(r1, 'k_monto')]).toEqual(['0.5', undefined]);
    // orden de la rejilla: k_moneda primero, k_impData al final, k_monto tras k_saldoCFDI
    const nombres = r0.hijos.map((h) => (h.tipo === 'elm' ? h.nodo.nombre : ''));
    expect(nombres[0]).toBe('k_moneda');
    expect(nombres.at(-1)).toBe('k_impData');
    expect(nombres.indexOf('k_monto')).toBe(nombres.indexOf('k_saldoCFDI') + 1);
  });

  it.each([
    ['un régimen sin descripción medida', base({ cliente: cliente('626') }), /régimen fiscal 626/],
    ['una factura que no está en la cartera', base({ pagos: [{ docto: 'UD0801-0009999', monto: 1 }] }), /no están en la cartera/],
    ['un pago mayor que el saldo', base({ pagos: [{ docto: 'UD0801-0000001', monto: 1160.01 }] }), /mayor que su saldo/],
    ['la misma factura dos veces', base({ pagos: [{ docto: 'UD0801-0000001', monto: 1 }, { docto: 'UD0801-0000001', monto: 1 }] }), /dos veces/],
    ['sin facturas', base({ pagos: [] }), /sin facturas/],
    ['un folio que no es de cobro CFDI', base({ folioSiguiente: 'UA0501-0000123' }), /folio siguiente/],
  ])('se niega con %s', (_n, entrada, motivo) => {
    const r = armarDocNewCobro(entrada);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toMatch(motivo);
  });

  it('[CAU.1.3] el régimen y su descripción salen del catálogo de Kepler, no de una lista en el código', () => {
    const r = armarDocNewCobro(base({ cliente: cliente('612') }));
    if (!r.ok) throw new Error(r.motivo);
    expect([valor(r.formulario, 'k_regimen'), valor(r.formulario, 'k_regimendsc')]).toEqual([
      '612', 'Personas Físicas con Actividades Empresariales y Profesionales',
    ]);
  });

  it.each([
    ['un régimen que no está en el catálogo', base({ cliente: cliente('626') }), /régimen fiscal 626 que no está en el catálogo/],
    ['un cliente sin régimen', base({ cliente: cliente('') }), /régimen fiscal \(vacío\)/],
    ['un catálogo vacío', base({ regimenes: {} }), /régimen fiscal 616 que no está en el catálogo/],
    ['una descripción en blanco', base({ regimenes: { '616': '  ' } }), /régimen fiscal 616/],
  ])('[CAU.1.3] niega %s', (_n, e, motivo) => {
    const r = armarDocNewCobro(e);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.motivo).toMatch(motivo);
  });

  it('numeroKepler escribe como el script: sin ceros de más y con su cero a la izquierda', () => {
    expect([numeroKepler(5594.63), numeroKepler(0.49), numeroKepler(30000), numeroKepler(-3056.18), numeroKepler(0.1 + 0.2)]).toEqual([
      '5594.63', '0.49', '30000', '-3056.18', '0.3',
    ]);
  });
});
