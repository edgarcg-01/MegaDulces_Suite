// QA ADVERSARIAL de la caja de mostrador (pedido de Edgar, 2026-12-17): tratar de romperla y buscar por dónde un cajero
// podría llevarse dinero. Sin `import ... from 'vitest'`: la config usa `globals: true`.
//
// Convención: `hallazgo('HALLAZGO …')` afirma lo que DEBERÍA pasar y hoy falla; la prueba pasa MIENTRAS el hallazgo siga
// vivo (cuando lo arreglen, se pone roja y se cambia a `it`). `it.fails` no existe bajo zone.js, por eso el ayudante.
// `it('CUBIERTO …')` es un ataque que la caja ya resiste.
import { leerComando, leerImporte, errorEfectivo, totalesCaja, precioRenglon, importeRenglon, r2, type LineaCaja } from './caja-motor';
import { turnoDelLibro, esperadoEnGaveta } from './caja-libro/turno-del-libro';
import { errorReferencia, formaPorTecla } from './caja-libro/formas-de-pago';
import { ticketDeCaja } from './caja-libro/ticket-de-caja';
import { cuerpoTicketVenta } from '../comercial/ticket-venta';
import { aPc437, ticketEscPos } from './escpos-ticket';
import type { EventoCaja } from '@megadulces/contracts/pos/protocolo-caja';

const linea = (p: Partial<LineaCaja>): LineaCaja => ({
  codigo: '0', nombre: 'X', unidad: 'PZA', lista: 0, escalera: [], ivaPct: 0, iepsPct: 0,
  granel: false, cantidad: 1, quitado: null, presentaciones: [], ...p,
});

/** Un hallazgo vivo: el cuerpo afirma lo correcto y DEBE fallar hoy. Si deja de fallar, la prueba se pone roja. */
function hallazgo(nombre: string, fn: () => void): void {
  it(nombre, () => {
    let fallo: unknown = null;
    try { fn(); } catch (e) { fallo = e; }
    expect(fallo, 'el hallazgo ya no se reproduce: pásalo a `it`').not.toBeNull();
  });
}

describe('QA adversarial · leerComando', () => {
  it('ARREGLADO [PDV.SEG]: «1,000*33061» queda marcado como coma de miles, y la caja lo pregunta si el producto va por pieza (a granel sigue siendo 1.000 kg)', () => {
    expect(leerComando('1,000*33061')).toMatchObject({ tipo: 'codigo', comaDeMiles: '1,000' });
    expect(leerComando('1,000*palomita')).toMatchObject({ tipo: 'texto', comaDeMiles: '1,000' });
    expect(leerComando('1,5*33061')).not.toHaveProperty('comaDeMiles');
    expect(leerComando('1000*33061')).not.toHaveProperty('comaDeMiles');
  });
  it('… y el mismo «1,000» en el cobro sí es mil (la inconsistencia)', () => {
    expect(leerImporte('1,000')).toBe(1000);
    expect(leerComando('1,000*33061')).toMatchObject({ cantidad: 1 });
  });
  hallazgo('HALLAZGO: no hay tope de cantidad: «99999999999999999999*33061» entra (1e20 piezas)', () => {
    expect(leerComando('99999999999999999999*33061').tipo).toBe('invalido');
  });
  it('ese renglón lleva el total a 1.85e21 sin quejarse', () => {
    const l = linea({ lista: 18.5, cantidad: (leerComando('99999999999999999999*33061') as { cantidad: number }).cantidad });
    expect(totalesCaja([l]).total).toBeGreaterThan(1e21);
  });
  hallazgo('HALLAZGO: un peso a granel con más de 3 decimales (1.8845) se acepta; el ticket lo imprime 1.885 y no cuadra', () => {
    expect(leerComando('1.8845*17083').tipo).toBe('invalido');
  });
  it('a granel, 0.00001 kg entra y su importe es $0.00 (renglón gratis)', () => {
    const c = leerComando('0.00001*17083') as { cantidad: number };
    expect(c.cantidad).toBe(0.00001);
    expect(importeRenglon(linea({ lista: 63.99, granel: true, unidad: 'KG', cantidad: c.cantidad }))).toBe(0);
  });
  it('CUBIERTO: vacío, «*», «5*», cero, negativos, dígitos de ancho completo y basura no entran como código', () => {
    for (const v of ['*', '5*', '*33061', '0*33061', '0.0*33061', '-5*33061', '5**33061', '5*33061*2', '５*33061', '12-4', '33061-', '$250'])
      expect(['invalido', 'vacio']).toContain(leerComando(v).tipo);
    expect(leerComando('   ').tipo).toBe('vacio');
    expect(leerComando('\t\n').tipo).toBe('vacio');
  });
  it('CUBIERTO: espacios alrededor del asterisco y del código se toleran', () => {
    expect(leerComando('  5 *  33061 ')).toMatchObject({ tipo: 'codigo', codigo: '33061', cantidad: 5 });
  });
  it('CUBIERTO: 10,000 caracteres no truenan (letras = búsqueda, dígitos = código)', () => {
    expect(leerComando('a'.repeat(10_000)).tipo).toBe('texto');
    expect(leerComando('7'.repeat(10_000)).tipo).toBe('codigo');
    expect(leerComando('🍬'.repeat(5_000)).tipo).toBe('invalido');
  });
  it('«1e9*33061» no se lee como mil millones: se va a buscar por nombre', () => {
    expect(leerComando('1e9*33061').tipo).toBe('texto');
  });
  it('dos escaneos pegados sin Enter se leen como un solo código largo (no suma dos productos)', () => {
    expect(leerComando('75010010001237501001000123')).toMatchObject({ tipo: 'codigo', codigo: '75010010001237501001000123' });
  });
});

describe('QA adversarial · leerImporte y errorEfectivo', () => {
  it('CUBIERTO: formatos raros dan null, no un número inventado', () => {
    for (const v of ['1,2,3', '1,00', '1.234,50', '1e3', '12,34567', '250.555', '-250', 'abc', '', '$'])
      expect(leerImporte(v)).toBeNull();
  });
  it('«.50» (cincuenta centavos sin el cero) no se acepta', () => {
    expect(leerImporte('.50')).toBeNull();
  });
  it('400 nueves = Infinity; errorEfectivo lo frena', () => {
    const n = leerImporte('9'.repeat(400));
    expect(n).toBe(Infinity);
    expect(errorEfectivo(n!, 100)).not.toBeNull();
  });
  it('CUBIERTO: recibido menor que el saldo NO es error (pago parcial), cero y NaN sí', () => {
    expect(errorEfectivo(100, 220.53)).toBeNull();
    expect(errorEfectivo(0, 220.53)).not.toBeNull();
    expect(errorEfectivo(NaN, 220.53)).not.toBeNull();
  });
});

describe('QA adversarial · totales e impuestos', () => {
  it('CUBIERTO: redondeo de centavos en sumas de muchos renglones de 0.1 + 0.2', () => {
    const ls = Array.from({ length: 1000 }, (_, i) => linea({ lista: i % 2 ? 0.1 : 0.2, ivaPct: 16 }));
    expect(totalesCaja(ls).total).toBe(150);
  });
  // [PDV.SEG] Cerrado el 2026-12-19 (la batería e2e lo vio en el ticket impreso): era HALLAZGO; ahora se exige.
  it('CERRADO: un producto con IVA e IEPS a la vez desglosa como manda la ley (IEPS sobre la base, IVA sobre base + IEPS)', () => {
    // $100 con IEPS 8 % y luego IVA 16 %: base = 100 / 1.08 / 1.16 = 79.82 → IEPS 6.39, IVA 13.79.
    const t = totalesCaja([linea({ lista: 100, ivaPct: 16, iepsPct: 8 })]);
    expect(t.ieps).toBe(6.39);
  });
  it('una escalera con escalón desde 0 o negativo cobra mayoreo desde la primera pieza (dato, no código)', () => {
    expect(precioRenglon({ lista: 10, cantidad: 1, escalera: [{ desde: 0, precio: 1 }] }).precio).toBe(1);
  });
  it('un escalón MÁS CARO que la lista se cobra igual (la caja no lo cuestiona)', () => {
    expect(precioRenglon({ lista: 10, cantidad: 5, escalera: [{ desde: 3, precio: 50 }] }).precio).toBe(50);
    expect(totalesCaja([linea({ lista: 10, cantidad: 5, escalera: [{ desde: 3, precio: 50 }] })]).ahorro).toBe(-200);
  });
});

describe('QA adversarial · el turno sale del libro', () => {
  let seq = 0;
  const ev = (kind: string, payload: Record<string, unknown>, actor = 'ANA'): EventoCaja =>
    ({ v: 1, event_id: 'e' + ++seq, device_id: 'd', seq, kind, occurred_at: '2026-12-17T10:00:00-06:00', warehouse_code: '04', actor, authorized_by: null, payload, prev_hash: null, hash: 'h' } as unknown as EventoCaja);
  const venta = (efectivo: number) => ev('ticket_cerrado', { pagos: [{ forma: 'efectivo', aplicado: efectivo }] });

  hallazgo('HALLAZGO: una venta en efectivo anotada DESPUÉS del corte (otra pestaña con el turno en memoria) no entra en ningún esperado', () => {
    seq = 0;
    const libro = [
      ev('turno_abierto', { fondo: 500 }),
      venta(100),
      ev('corte', { contado: 600, esperado: 600 }),
      venta(800), // la pestaña B todavía cree que hay turno y cobra $800
      ev('turno_abierto', { fondo: 500 }),
    ];
    const t = turnoDelLibro(libro)!;
    // Los $800 deberían aparecer en algún esperado; no están en el corte ni en el turno siguiente.
    expect(t.efectivo_cobrado).toBe(800);
  });
  hallazgo('HALLAZGO: un retiro mayor a lo que hay deja el esperado NEGATIVO sin que nada lo frene', () => {
    seq = 0;
    const t = turnoDelLibro([ev('turno_abierto', { fondo: 500 }), venta(100), ev('retiro', { folio: 'R-0001', monto: 5000 })])!;
    expect(esperadoEnGaveta(t)).toBeGreaterThanOrEqual(0);
  });
  it('dos retiros con el MISMO folio (dos pestañas) se suman los dos sin aviso', () => {
    seq = 0;
    const t = turnoDelLibro([ev('turno_abierto', { fondo: 500 }), ev('retiro', { folio: 'R-0001', monto: 100 }), ev('retiro', { folio: 'R-0001', monto: 200 })])!;
    expect(t.retiros.map((r) => r.folio)).toEqual(['R-0001', 'R-0001']);
  });
  it('el turno es de quien lo abrió, aunque los actos los haga OTRA persona (la caja no lo impide; el faltante cae en la que abrió)', () => {
    seq = 0;
    const t = turnoDelLibro([ev('turno_abierto', { fondo: 500 }, 'ANA'), ev('retiro', { folio: 'R-0001', monto: 300 }, 'BETO')])!;
    expect(t.cajera).toBe('ANA');
    expect(t.retiros).toHaveLength(1);
  });
  it('CUBIERTO: un monto que no es número frena (no se suma como cero)', () => {
    seq = 0;
    expect(() => turnoDelLibro([ev('turno_abierto', { fondo: 500 }), ev('ticket_cerrado', { pagos: [{ forma: 'efectivo', aplicado: 'x' }] })])).toThrow();
  });
});

describe('QA adversarial · referencia de tarjeta o transferencia', () => {
  const credito = formaPorTecla('F2')!;
  it('ARREGLADO [PDV.SEG]: «----» (sólo guiones) ya no se acepta como número de autorización', () => {
    expect(errorReferencia(credito, '----')).not.toBeNull();
  });
  it('ARREGLADO [PDV.SEG]: «0000» y «AAAA» ya no se aceptan (un solo signo repetido, o sin números)', () => {
    expect(errorReferencia(credito, '0000')).not.toBeNull();
    expect(errorReferencia(credito, 'AAAA')).not.toBeNull();
    expect(errorReferencia(credito, '012345')).toBeNull();
  });
});

describe('QA adversarial · el ticket impreso', () => {
  const ANCHO = 42;
  const lineasDe = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes.slice(6, bytes.length - 3)).split('\n');
  const base = (over: Partial<Parameters<typeof ticketDeCaja>[0]> = {}) => ticketDeCaja({
    folio: 'P-000001', fecha: '2026-12-17', sucursal: '04', sucursalNombre: 'Yurécuaro', cajero: 'ANA', cliente: null,
    lineas: [linea({ codigo: '33061', nombre: 'PALOMITA', lista: 18.5, ivaPct: 16, cantidad: 2 })],
    pagos: [{ forma: 'Efectivo', recibido: 50, referencia: null, cambio: 13 }], ...over,
  });
  const ahora = new Date('2026-12-17T18:00:00Z');

  it('ARREGLADO [PDV.SEG]: un renglón recortado con «…» mide 42 también en la impresora («…» → «.»)', () => {
    const t = base({ pagos: [{ forma: 'Tarjeta de crédito', recibido: 37, referencia: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123', cambio: 0 }] });
    const largos = lineasDe(ticketEscPos(cuerpoTicketVenta(t, ahora, { ancho: ANCHO, mostrador: true }))).filter((l) => l.length > ANCHO);
    expect(largos).toEqual([]);
  });
  hallazgo('HALLAZGO: la referencia de 30 caracteres sale CORTADA en el papel (no se puede conciliar con el banco)', () => {
    const ref = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123';
    const t = base({ pagos: [{ forma: 'Tarjeta de crédito', recibido: 37, referencia: ref, cambio: 0 }] });
    expect(cuerpoTicketVenta(t, ahora, { ancho: ANCHO, mostrador: true })).toContain(ref);
  });
  hallazgo('HALLAZGO: el peso a granel con 4 decimales se imprime redondeado y «cantidad × precio» no da el importe', () => {
    const t = base({ lineas: [linea({ codigo: '17083', nombre: 'CACAHUATE', unidad: 'KG', granel: true, lista: 63.99, cantidad: 1.8845 })] });
    const txt = cuerpoTicketVenta(t, ahora, { ancho: ANCHO, mostrador: true });
    // impreso: «1.885 KG x $63.99 … $120.59»; 1.885 × 63.99 = 120.62
    expect(r2(1.885 * 63.99)).toBe(r2(1.8845 * 63.99));
    expect(txt).toContain('1.8845');
  });
  it('CUBIERTO: nombres larguísimos, con emojis y con caracteres de control no rompen el ancho ni mandan órdenes a la impresora', () => {
    const t = base({ lineas: [
      linea({ codigo: '1', nombre: 'PALOMITA '.repeat(30), lista: 1, cantidad: 1 }),
      linea({ codigo: '2', nombre: 'DULCE🍬🍭 CON \x1b\x70\x00 ESC Y\tTAB', lista: 1, cantidad: 1 }),
      linea({ codigo: '3', nombre: 'X'.repeat(200), lista: 1, cantidad: 1 }),
    ] });
    const bytes = ticketEscPos(cuerpoTicketVenta(t, ahora, { ancho: ANCHO, mostrador: true }));
    const cuerpo = bytes.slice(6, bytes.length - 3);
    expect([...cuerpo].filter((b) => b < 0x20 && b !== 0x0a)).toEqual([]);
    expect(lineasDe(bytes).filter((l) => l.length > ANCHO)).toEqual([]);
  });
  hallazgo('HALLAZGO menor: un acento DESCOMPUESTO (e + ◌́, como lo pega macOS o algún teclado) sale «e?»', () => {
    expect([...aPc437('José')]).toEqual([...aPc437('José')]);
  });
  it('CUBIERTO: el total impreso es el de la pantalla (misma función)', () => {
    const t = base();
    expect(t.cascada.total).toBe(totalesCaja([linea({ lista: 18.5, ivaPct: 16, cantidad: 2 })]).total);
  });
});

// Los controles de los hallazgos: lo que la caja HACE hoy, medido con su valor exacto (que un hallazgo no «pase» por
// fallar con otro error).
describe('QA adversarial · el valor exacto de cada hallazgo', () => {
  const ahora = new Date('2026-12-17T18:00:00Z');
  const l = (p: Partial<LineaCaja>): LineaCaja => ({ codigo: '0', nombre: 'X', unidad: 'PZA', lista: 0, escalera: [], ivaPct: 0, iepsPct: 0, granel: false, cantidad: 1, quitado: null, presentaciones: [], ...p });
  const tk = (over: Partial<Parameters<typeof ticketDeCaja>[0]>) => ticketDeCaja({
    folio: 'P-000001', fecha: '2026-12-17', sucursal: '04', sucursalNombre: 'Yurécuaro', cajero: 'ANA', cliente: null,
    lineas: [l({ codigo: '33061', nombre: 'PALOMITA', lista: 18.5, ivaPct: 16, cantidad: 2 })], pagos: [], ...over,
  });
  it('el renglón de la referencia: 42 en texto, 44 bytes en la impresora, y la referencia cortada', () => {
    const t = tk({ pagos: [{ forma: 'Tarjeta de crédito', recibido: 37, referencia: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123', cambio: 0 }] });
    const txt = cuerpoTicketVenta(t, ahora, { ancho: 42, mostrador: true });
    const r = txt.split('\n').find((x) => x.includes(' ref. '))!;
    expect(r).toBe('Tarjeta de crédito ref. ABCDEFGHIJ… $37.00');
    expect(r.length).toBe(42);
    expect(aPc437(r).length).toBe(44);
  });
  it('el granel de 4 decimales: dice 1.885 KG y cobra $120.59 (1.885 × 63.99 = 120.62)', () => {
    const t = tk({ lineas: [l({ codigo: '17083', nombre: 'CACAHUATE', unidad: 'KG', granel: true, lista: 63.99, cantidad: 1.8845 })] });
    const txt = cuerpoTicketVenta(t, ahora, { ancho: 42, mostrador: true });
    expect(txt).toContain('1.885 KG x $63.99');
    expect(txt).toContain('$120.59');
  });
  it('la venta después del corte: el turno nuevo arranca con efectivo 0 y los $800 no están en ningún lado', () => {
    let s = 0;
    const e = (kind: string, payload: Record<string, unknown>) => ({ v: 1, event_id: 'x' + ++s, device_id: 'd', seq: s, kind, occurred_at: '2026-12-17T10:00:00-06:00', warehouse_code: '04', actor: 'ANA', authorized_by: null, payload, prev_hash: null, hash: 'h' } as unknown as EventoCaja);
    const libro = [e('turno_abierto', { fondo: 500 }), e('corte', { contado: 500, esperado: 500 }), e('ticket_cerrado', { pagos: [{ forma: 'efectivo', aplicado: 800 }] })];
    expect(turnoDelLibro(libro)).toBeNull();
    expect(turnoDelLibro([...libro, e('turno_abierto', { fondo: 500 })])!.efectivo_cobrado).toBe(0);
  });
  // [PDV.SEG] Cerrado el 2026-12-19: antes afirmaba IEPS 7.41 (lo que la caja hacía mal); el valor esperado es el de la ley.
  it('el desglose con IVA e IEPS juntos: IEPS 6.39 e IVA 13.79, y base + impuestos = el importe', () => {
    const t = totalesCaja([l({ lista: 100, ivaPct: 16, iepsPct: 8 })]);
    expect(t).toMatchObject({ iva: 13.79, ieps: 6.39 });
    expect(Math.round((100 - t.iva - t.ieps) * 100) / 100).toBe(79.82); // 100 / 1.16 / 1.08
  });
});
