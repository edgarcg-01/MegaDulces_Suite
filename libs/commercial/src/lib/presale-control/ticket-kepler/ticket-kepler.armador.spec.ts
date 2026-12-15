/**
 * `[MCP.40.1.1]` El pedido revisado en las columnas del ticket de Kepler.
 *
 * Control con respuesta conocida: cinco tickets REALES de la caja 4 de la 01 (ruta 1V001), tal como están en
 * `kepler_ods` el 2026-12-05 —el de la prueba en vivo (`0004012`), dos de la cajera que cuadraron con su pedido
 * (`0004010`, `0004011`), uno con IVA y granel en kg (`0004003`) y uno en bulto de 15 kg (`0003999`)—. Se le da a la
 * función lo que dice el pedido y lo que el escritor leería de la ficha y del saldo, y tiene que devolver lo que
 * Kepler guardó, columna por columna.
 *
 * Esos tickets ya se convirtieron a factura, así que en el ODS el pendiente (`kdm2.c24`), el saldo (`kdm1.c42`), el
 * estado (`c43`) y la apertura del corte (`c27`) ya cambiaron. Al NACER valen lo que midió la prueba en vivo del
 * `0004012`: pendiente = cantidad, saldo = total, `N` y `c27` vacía. Los nombres y domicilios de los clientes se
 * cambiaron (el repo es público): la regla es copiarlos, y eso se prueba igual.
 */
import { armarTicket, impuestosDelDocumento, sumarDias, type CapturaTicket, type ClienteTicket, type FichaTicket, type LineaPedidoTicket, type PlanTicket } from './ticket-kepler.armador';

type Fila = Record<string, string | number>;

interface Caso {
  ticket: string;
  lineas: LineaPedidoTicket[];
  fichas: Map<string, FichaTicket>;
  cliente: ClienteTicket;
  captura: CapturaTicket;
  /** Lo que guardó Kepler (ODS), sólo las columnas que arma la función. */
  kdm1: Fila;
  kdm2: Fila[];
  kdij: Fila[];
  kdue: Fila;
}

const ficha = (p: Partial<FichaTicket> & Pick<FichaTicket, 'unidadBase' | 'costoEstandar' | 'precioLista' | 'costoPromedio' | 'existencia'>): FichaTicket => ({
  nombre: 'PRODUCTO', iva: 0, ieps: -8, costoPresentacion: p.costoEstandar, factorPresentacion: 1, ...p,
});

const cliente = (clave: string, extra: Partial<ClienteTicket> = {}): ClienteTicket => ({
  clave, nombre: `CLIENTE ${clave}`, rfc: 'XAXX010101000', c33: `CALLE ${clave}`, c34: 'CENTRO, LA PIEDAD', c35: 'MICHOACAN 59300',
  condicion: 'Pago de contado', diasCredito: 0, c19: '0', ...extra,
});

const captura = (folio: string, apertura: number, hora: string, usuario: string): CapturaTicket => ({
  caja: 4, apertura, folio, fecha: '2026-12-05', hora, usuario, vendedor: '1V001', marca: 'PD-2026-02937',
});

const CASOS: Caso[] = [
  {
    ticket: '0004012 · prueba en vivo, IEPS y exento',
    lineas: [
      { sku: '83400', cantidad: 3, presentacion: 'PZA', factor: 1, importe: 18.63 },
      { sku: '91100', cantidad: 1, presentacion: 'PZA', factor: 1, importe: 3.01 },
    ],
    fichas: new Map([
      ['83400', ficha({ unidadBase: 'PZA', costoEstandar: 5, precioLista: 6.75, costoPromedio: 5, existencia: 286 })],
      ['91100', ficha({ unidadBase: 'PZA', ieps: 0, costoEstandar: 2.4, precioLista: 3.01, costoPromedio: 2.4, existencia: 631 })],
    ]),
    cliente: cliente('10449'),
    captura: captura('0004012', 143, '21:37', '61'),
    kdm1: { c14: '0.00', c15: '1.38', c16: '21.64', c17: '0', c19: '0', c80: '143', c83: '21.64', c97: '21.64|0', c62: '21:37', c69: '21:37', c10: '10449', c12: '1V001' },
    kdm2: [
      { c8: '83400', c9: 3, c11: 'PZA', c12: '6.210000', c13: '18.63', c17: '0', c18: -8, c25: '10449', c26: 15, c27: '1V001', c55: 'PZA', c56: '3', c57: '6.21', c58: '1', c62: '5', c63: '5', c64: '0', c65: '6.21', c66: '6.75' },
      { c8: '91100', c9: 1, c11: 'PZA', c12: '3.010000', c13: '3.01', c17: '0', c18: 0, c25: '10449', c26: 2.4, c27: '1V001', c55: 'PZA', c56: '1', c57: '3.01', c58: '1', c62: '2.4', c63: '2.4', c64: '0', c65: '3.01', c66: '3.01' },
    ],
    kdij: [
      { c3: '83400', c9: '1', c11: 3, c12: 'PZA', c13: '15.00', c14: '18.63', c15: '10449', c16: '1V001', c17: 286, c21: 15, c22: 18.63, c29: '1' },
      { c3: '91100', c9: '2', c11: 1, c12: 'PZA', c13: '2.40', c14: '3.01', c15: '10449', c16: '1V001', c17: 631, c21: 2.4, c22: 3.01, c29: '2' },
    ],
    kdue: { c2: '10449', c9: '0', c10: '2026-12-05', c11: '21.64', c13: '0.00', c14: '1.38', c15: '17.40', c17: '21.64', c18: '1V001' },
  },
  {
    ticket: '0004010 · de la cajera, cuadró con PD-2026-02936',
    lineas: [{ sku: '70103', cantidad: 6, presentacion: 'PAQ', factor: 1, importe: 341.82 }],
    fichas: new Map([['70103', ficha({ unidadBase: 'PAQ', costoEstandar: 47.1, precioLista: 62.57, costoPromedio: 297.3 / 6, existencia: 877 })]]),
    cliente: cliente('10449'),
    captura: captura('0004010', 142, '14:34', '10C04'),
    kdm1: { c14: '0.00', c15: '25.32', c16: '341.82', c17: '0', c19: '0', c80: '142', c83: '341.82', c97: '341.82|0', c62: '14:34', c69: '14:34', c10: '10449', c12: '1V001' },
    kdm2: [{ c8: '70103', c9: 6, c11: 'PAQ', c12: '56.970000', c13: '341.82', c17: '0', c18: -8, c25: '10449', c26: 297.3, c27: '1V001', c55: 'PAQ', c56: '6', c57: '56.97', c58: '1', c62: '47.1', c63: '47.1', c64: '0', c65: '56.97', c66: '62.57' }],
    kdij: [{ c3: '70103', c9: '1', c11: 6, c12: 'PAQ', c13: '297.30', c14: '341.82', c15: '10449', c16: '1V001', c17: 877, c21: 297.3, c22: 341.82, c29: '1' }],
    kdue: { c2: '10449', c9: '0', c10: '2026-12-05', c11: '341.82', c13: '0.00', c14: '25.32', c15: '297.30', c17: '341.82', c18: '1V001' },
  },
  {
    ticket: '0004011 · de la cajera, cuadró con PD-2026-02937',
    lineas: [{ sku: '70056', cantidad: 1, presentacion: 'PAQ', factor: 1, importe: 103.99 }],
    fichas: new Map([['70056', ficha({ unidadBase: 'PAQ', costoEstandar: 78.6, precioLista: 103.99, costoPromedio: 82.52, existencia: 696.9 })]]),
    cliente: cliente('10551'),
    captura: captura('0004011', 142, '14:35', '10C04'),
    kdm1: { c14: '0.00', c15: '7.70', c16: '103.99', c17: '0', c19: '0', c80: '142', c83: '103.99', c97: '103.99|0', c62: '14:35', c69: '14:35', c10: '10551', c12: '1V001' },
    kdm2: [{ c8: '70056', c9: 1, c11: 'PAQ', c12: '103.990000', c13: '103.99', c17: '0', c18: -8, c25: '10551', c26: 82.52, c27: '1V001', c55: 'PAQ', c56: '1', c57: '103.99', c58: '1', c62: '78.6', c63: '78.6', c64: '0', c65: '103.99', c66: '103.99' }],
    kdij: [{ c3: '70056', c9: '1', c11: 1, c12: 'PAQ', c13: '82.52', c14: '103.99', c15: '10551', c16: '1V001', c17: 696.9, c21: 82.52, c22: 103.99, c29: '1' }],
    kdue: { c2: '10551', c9: '0', c10: '2026-12-05', c11: '103.99', c13: '0.00', c14: '7.70', c15: '82.52', c17: '103.99', c18: '1V001' },
  },
  {
    ticket: '0004003 · IVA y granel en kg (con el peso que cobró Kepler)',
    lineas: [{ sku: '17067', cantidad: 20.86, presentacion: 'KG', factor: 1, importe: 1221.77, pesoConfirmado: true }],
    fichas: new Map([['17067', ficha({ unidadBase: 'KG', iva: -16, ieps: 0, costoEstandar: 43.53, precioLista: 63.62, costoPromedio: 908.77 / 20.86, existencia: 12.3 })]]),
    cliente: cliente('10435'),
    captura: captura('0004003', 142, '11:44', '10C04'),
    kdm1: { c14: '168.52', c15: '0.00', c16: '1221.77', c17: '0', c19: '0', c80: '142', c83: '1221.77', c97: '1221.77|0', c62: '11:44', c69: '11:44', c10: '10435', c12: '1V001' },
    kdm2: [{ c8: '17067', c9: 20.86, c11: 'KG', c12: '58.570000', c13: '1221.77', c17: '-16', c18: 0, c25: '10435', c26: 908.77, c27: '1V001', c55: 'KG', c56: '20.86', c57: '58.57', c58: '1', c62: '43.53', c63: '43.53', c64: '0', c65: '58.57', c66: '63.62' }],
    kdij: [{ c3: '17067', c9: '1', c11: 20.86, c12: 'KG', c13: '908.77', c14: '1053.25', c15: '10435', c16: '1V001', c17: 12.3, c21: 908.77, c22: 1053.25, c29: '1' }],
    kdue: { c2: '10435', c9: '0', c10: '2026-12-05', c11: '1221.77', c13: '168.52', c14: '0.00', c15: '908.77', c17: '1221.77', c18: '1V001' },
  },
  {
    ticket: '0003999 · bulto de 15 kg (presentación con factor)',
    lineas: [
      { sku: '83770', cantidad: 15, presentacion: 'BTO', factor: 15, importe: 508.2 },
      { sku: '83771', cantidad: 15, presentacion: 'BTO', factor: 15, importe: 519.3 },
    ],
    fichas: new Map([
      ['83770', ficha({ unidadBase: 'KG', costoEstandar: 28.26, costoPresentacion: 423.95, factorPresentacion: 15, precioLista: 33.882, costoPromedio: 423.7 / 15, existencia: 1029 })],
      ['83771', ficha({ unidadBase: 'KG', costoEstandar: 28.88, costoPresentacion: 433.16, factorPresentacion: 15, precioLista: 34.618, costoPromedio: 432.59 / 15, existencia: 933 })],
    ]),
    cliente: cliente('10402'),
    captura: captura('0003999', 142, '11:39', '10C04'),
    kdm1: { c14: '0.00', c15: '76.11', c16: '1027.50', c17: '0', c19: '0', c80: '142', c83: '1027.5', c97: '1027.5|0', c62: '11:39', c69: '11:39', c10: '10402', c12: '1V001' },
    // ⚠️ c57/c65: Kepler 508.23 y 519.27 (desde el precio sin redondear); el pedido cobra 508.20 y 519.30. Ver la cabecera del armador.
    kdm2: [
      { c8: '83770', c9: 15, c11: 'KG', c12: '33.880000', c13: '508.20', c17: '0', c18: -8, c25: '10402', c26: 423.7, c27: '1V001', c55: 'BTO', c56: '1', c57: '508.2', c58: '15', c62: '423.95', c63: '28.26', c64: '0', c65: '508.2', c66: '33.882' },
      { c8: '83771', c9: 15, c11: 'KG', c12: '34.620000', c13: '519.30', c17: '0', c18: -8, c25: '10402', c26: 432.59, c27: '1V001', c55: 'BTO', c56: '1', c57: '519.3', c58: '15', c62: '433.16', c63: '28.88', c64: '0', c65: '519.3', c66: '34.618' },
    ],
    kdij: [
      { c3: '83770', c9: '1', c11: 15, c12: 'KG', c13: '423.70', c14: '508.20', c15: '10402', c16: '1V001', c17: 1029, c21: 423.7, c22: 508.2, c29: '1' },
      { c3: '83771', c9: '2', c11: 15, c12: 'KG', c13: '432.59', c14: '519.30', c15: '10402', c16: '1V001', c17: 933, c21: 432.59, c22: 519.3, c29: '2' },
    ],
    kdue: { c2: '10402', c9: '0', c10: '2026-12-05', c11: '1027.50', c13: '0.00', c14: '76.11', c15: '856.29', c17: '1027.50', c18: '1V001' },
  },
];

const esNumero = (v: unknown): boolean => v !== '' && v != null && Number.isFinite(Number(v));

/** Compara lo armado contra lo medido; devuelve las columnas que difieren (vacío = idénticas). */
function diferencias(armado: Fila, medido: Fila, texto: ReadonlySet<string>): string[] {
  const d: string[] = [];
  for (const [k, m] of Object.entries(medido)) {
    const a = armado[k];
    const igual = texto.has(k) || !esNumero(m) ? String(a ?? '').trim() === String(m).trim() : Number(a) === Number(m);
    if (!igual) d.push(`${k}: armado ${JSON.stringify(a)} · Kepler ${JSON.stringify(m)}`);
  }
  return d;
}

const plan = (c: Caso): PlanTicket => {
  const r = armarTicket({ lineas: c.lineas, descuentoCanasta: 0 }, c.fichas, c.cliente, c.captura);
  if (!r.ok) throw new Error(r.motivos.join('; '));
  return r.plan;
};

// Columnas de TEXTO cuyo formato es parte de la regla: se comparan como texto exacto; el resto, como número.
// En kdm1, `c10`/`c12` son claves; en kdm2 y kdij `c9`/`c11`/`c18` son números y `c17` de kdm2 es texto.
const TEXTO_KDM1 = new Set(['c10', 'c12', 'c17', 'c19', 'c80', 'c83', 'c97', 'c62', 'c69']);
const TEXTO_KDM2 = new Set(['c8', 'c11', 'c17', 'c25', 'c27', 'c55', 'c56', 'c57', 'c58', 'c62', 'c63', 'c64', 'c65', 'c66']);
const TEXTO_KDIJ = new Set(['c3', 'c9', 'c12', 'c15', 'c16', 'c29']);
const TEXTO_KDUE = new Set(['c2', 'c9', 'c10', 'c18']);

describe('[MCP.40.1.1] armarTicket — contra cinco tickets reales de la caja 4 de la 01', () => {
  describe.each(CASOS)('$ticket', (c) => {
    it('la cabecera es la que guardó Kepler, y nace N con saldo = total y sin apertura de corte', () => {
      const p = plan(c);
      expect(diferencias(p.cabecera, c.kdm1, TEXTO_KDM1)).toEqual([]);
      expect(p.cabecera).toMatchObject({ c42: Number(c.kdm1.c16), c43: 'N', c27: '', c24: 'PD-2026-02937', c6: c.captura.folio });
      expect(p.cabecera).toMatchObject({ c32: c.cliente.nombre, c33: c.cliente.c33, c34: c.cliente.c34, c35: c.cliente.c35, c22: c.cliente.rfc, c30: 'Pago de contado' });
    });

    it('cada renglón es el que guardó Kepler, con el pendiente de facturar = la cantidad', () => {
      const p = plan(c);
      expect(p.renglones).toHaveLength(c.kdm2.length);
      p.renglones.forEach((r, i) => {
        expect(diferencias(r.columnas, c.kdm2[i], TEXTO_KDM2)).toEqual([]);
        expect(r.renglon).toBe(i + 1);
        expect(r.columnas.c24).toBe(r.columnas.c9);
      });
    });

    it('el kárdex es el que guardó Kepler: costo, importe sin IVA y existencia de antes', () => {
      const p = plan(c);
      p.kardex.forEach((k, i) => expect(diferencias(k.columnas, c.kdij[i], TEXTO_KDIJ)).toEqual([]));
    });

    it('la cartera es la que guardó Kepler', () => {
      expect(diferencias(plan(c).cartera, c.kdue, TEXTO_KDUE)).toEqual([]);
    });
  });

  it('el saldo y la caja se mueven como en la prueba en vivo: kdil/kdik +3 y +1, costo +$15.00 y +$2.40, c49 +$21.64', () => {
    const p = plan(CASOS[0]);
    expect(p.saldos).toEqual([
      { sku: '83400', cantidad: 3, importe: 15, fecha: '2026-12-05' },
      { sku: '91100', cantidad: 1, importe: 2.4, fecha: '2026-12-05' },
    ]);
    expect(p.apertura).toEqual({ caja: 4, apertura: 143, suma: 21.64 });
    expect(p.totales).toEqual({ total: 21.64, iva: 0, ieps: 1.38, costo: 17.4 });
  });
});

describe('[MCP.40.2] el mismo producto en dos renglones', () => {
  it('el segundo kárdex parte de la existencia que dejó el primero', () => {
    const fichas = new Map<string, FichaTicket>([
      ['83400|PZA', ficha({ unidadBase: 'PZA', costoEstandar: 5, precioLista: 6.75, costoPromedio: 5, existencia: 286 })],
      ['83400|CJA', ficha({ unidadBase: 'PZA', costoEstandar: 5, costoPresentacion: 60, factorPresentacion: 12, precioLista: 6.5, costoPromedio: 5, existencia: 286 })],
    ]);
    const r = armarTicket({
      lineas: [
        { sku: '83400', cantidad: 3, presentacion: 'PZA', factor: 1, importe: 18.63 },
        { sku: '83400', cantidad: 12, presentacion: 'CJA', factor: 12, importe: 74.52 },
      ],
      descuentoCanasta: 0,
    }, fichas, cliente('10449'), captura('0004012', 143, '21:37', '61'));
    if (!r.ok) throw new Error(r.motivos.join('; '));
    expect(r.plan.kardex.map((k) => k.columnas.c17)).toEqual([286, 283]);
  });
});

describe('[MCP.40.1.1] los impuestos van sobre el documento, por tasa', () => {
  it('reproduce el IVA del 0004003 y el IEPS del 0003999', () => {
    expect(impuestosDelDocumento([{ importe: 1221.77, iva: -16, ieps: 0 }])).toEqual({ iva: 168.52, ieps: 0 });
    expect(impuestosDelDocumento([{ importe: 508.2, iva: 0, ieps: -8 }, { importe: 519.3, iva: 0, ieps: -8 }])).toEqual({ iva: 0, ieps: 76.11 });
  });

  it('control negativo: en el ticket real 0003265, renglón por renglón da $13.14 y Kepler guardó $13.13 (sobre el documento)', () => {
    const porRenglon = [78.92, 98.37].reduce((s, x) => s + Math.round((x - x / 1.08) * 100), 0) / 100;
    expect(porRenglon).toBe(13.14);
    expect(impuestosDelDocumento([{ importe: 78.92, iva: 0, ieps: -8 }, { importe: 98.37, iva: 0, ieps: -8 }]).ieps).toBe(13.13);
  });

  it('el vencimiento de la cartera es la fecha más los días de crédito, cruzando meses', () => {
    expect(sumarDias('2026-12-05', 0)).toBe('2026-12-05');
    expect(sumarDias('2026-12-28', 8)).toBe('2027-01-05');
  });
});

describe('[MCP.40.1.1] falla cerrada: lo que Kepler no habría escrito no se arma', () => {
  const base = CASOS[0];
  const armar = (cambios: { lineas?: LineaPedidoTicket[]; fichas?: Map<string, FichaTicket>; cliente?: Partial<ClienteTicket>; captura?: Partial<CapturaTicket>; descuentoCanasta?: number }) =>
    armarTicket(
      { lineas: cambios.lineas ?? base.lineas, descuentoCanasta: cambios.descuentoCanasta ?? 0 },
      cambios.fichas ?? base.fichas,
      { ...base.cliente, ...cambios.cliente },
      { ...base.captura, ...cambios.captura },
    );
  const motivos = (r: ReturnType<typeof armarTicket>): string[] => (r.ok ? [] : r.motivos);
  const conFicha = (sku: string, p: Partial<FichaTicket>) => new Map([...base.fichas].map(([k, f]) => [k, k === sku ? { ...f, ...p } : f]));

  it('IVA e IEPS en el mismo renglón (0 de 2,949 medidos)', () => {
    expect(motivos(armar({ fichas: conFicha('83400', { iva: -16 }) })).join()).toMatch(/83400: IVA e IEPS a la vez/);
  });

  it('una tasa que no está medida', () => {
    expect(motivos(armar({ fichas: conFicha('83400', { ieps: -26.5 }) })).join()).toMatch(/83400: IEPS -26.5 no medido/);
  });

  it('la presentación del pedido no trae el factor de la ficha', () => {
    const lineas = [{ sku: '83400', cantidad: 12, presentacion: 'CJA', factor: 12, importe: 74.52 }];
    expect(motivos(armar({ lineas, fichas: conFicha('83400', { factorPresentacion: 24 }) })).join()).toMatch(/factor 12 en el pedido y 24 en la ficha/);
    expect(motivos(armar({ lineas, fichas: conFicha('83400', { factorPresentacion: null }) })).join()).toMatch(/no declara la presentación CJA/);
  });

  it('sin costo promedio (sin existencia) no se sabe a qué costo sale', () => {
    expect(motivos(armar({ fichas: conFicha('91100', { costoPromedio: null }) })).join()).toMatch(/91100: sin existencia/);
  });

  it('`[MCP.40.4.2]` con existencia NEGATIVA y costo positivo SÍ se cobra; un costo imposible sigue frenando', () => {
    // Medido en prod el 2026-12-14: el 92609 de la 01 está en −152 y su costo promedio es $18.64, el mismo que
    // en otras cinco sucursales. El SQL lo descartaba con `> 0` y la pantalla decía «no hay costo promedio»,
    // que era falso: de los 959 SKU negativos de la 01, 541 dan costo positivo.
    expect(motivos(armar({ fichas: conFicha('91100', { costoPromedio: 18.64, existencia: -152 }) })).join())
      .not.toMatch(/91100: sin existencia|91100: el costo promedio/);
    // la prueba negativa: un costo que NO se puede usar sigue dando rojo, y lo dice sin inventar una causa
    expect(motivos(armar({ fichas: conFicha('91100', { costoPromedio: -3, existencia: -152 }) })).join())
      .toMatch(/91100: el costo promedio de Kepler/);
  });

  it('a CONTADO, con un vendedor que no es de ruta, sin caja abierta o con descuento de canasta', () => {
    expect(motivos(armar({ cliente: { clave: 'CONTADO' } })).join()).toMatch(/no a CONTADO/);
    expect(motivos(armar({ captura: { vendedor: '00026' } })).join()).toMatch(/no es un vendedor de ruta/);
    expect(motivos(armar({ captura: { apertura: 0 } })).join()).toMatch(/la caja tiene que estar abierta/);
    expect(motivos(armar({ descuentoCanasta: 10 })).join()).toMatch(/descuento de canasta/);
  });

  it('un importe que no se forma con un precio a dos decimales (0 de 13,692 en 30 días)', () => {
    const lineas = [{ sku: '83400', cantidad: 20, presentacion: 'PZA', factor: 1, importe: 124.27 }];
    expect(motivos(armar({ lineas })).join()).toMatch(/no se forma con un precio a dos decimales/);
  });

  it('D10: a granel (kg suelto) sin el peso real confirmado no se escribe; un bulto de 15 kg sí', () => {
    const fichas = new Map([
      ['17067', ficha({ unidadBase: 'KG', iva: -16, ieps: 0, costoEstandar: 43.53, precioLista: 63.62, costoPromedio: 43.56, existencia: 12.3 })],
      ['83770', ficha({ unidadBase: 'KG', costoEstandar: 28.26, costoPresentacion: 423.95, factorPresentacion: 15, precioLista: 33.882, costoPromedio: 28.25, existencia: 1029 })],
    ]);
    const granel = armar({ fichas, lineas: [{ sku: '17067', cantidad: 22, presentacion: 'KG', factor: 1, importe: 1288.54 }] });
    expect(motivos(granel).join()).toMatch(/17067: producto a granel \(kg\): falta confirmar el peso real/);
    const bulto = armar({ fichas, lineas: [{ sku: '83770', cantidad: 15, presentacion: 'BTO', factor: 15, importe: 508.2 }] });
    expect(bulto.ok).toBe(true);
  });

  it('una cantidad con más decimales de los que guarda Kepler', () => {
    const lineas = [{ sku: '83400', cantidad: 2.0005, presentacion: 'PZA', factor: 1, importe: 12.42 }];
    expect(motivos(armar({ lineas })).join()).toMatch(/3 decimales/);
  });

  it('junta TODOS los motivos, no sólo el primero', () => {
    const r = armar({ fichas: new Map([...conFicha('83400', { costoPromedio: null })].map(([k, f]) => [k, k === '91100' ? { ...f, iva: -16, ieps: -8 } : f])) });
    expect(motivos(r)).toHaveLength(2);
  });
});
