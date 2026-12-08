import { TOLERANCIA_COMISION, esSuDeposito, llaveDeTerminal } from '../comisiones-kepler/comisiones-kepler.armador';
import {
  CANDADO_SUMADO, TOLERANCIA_CANDADO, combinacionesQueCuadran, depositosConDiaProbado, depositosYaCobrados, diceTarjeta, referenciaDeCorte,
  sumaQueLoCobra, vecinosDelDeposito,
  type CorteKepler, type DepositoTerminal, type EntradaDepositosTerminal, type TurnoArqueo,
} from './detector';

/**
 * `[CB.102]` El detector de depósitos de terminal con día probado. Puro: sin base.
 *
 * ⭐ El primer caso es el CONTROL POSITIVO: un día cuya tarjeta del arqueo iguala, al centavo, una sola combinación de
 * depósitos sale con sus cobros y su reparto. Sin él, un detector que no detectara nada pasaría todos los rechazos.
 * ⛔ Cuentas, terminales e importes: de MENTIRA (el repo es público). La regla es la medida en noviembre (`[CB.101.6]`).
 */
const terminales = new Map([
  [llaveDeTerminal('9001', '1111111'), { sucursal: '01' }],
  [llaveDeTerminal('9002', '22222222C'), { sucursal: '01' }],
  [llaveDeTerminal('9003', '3333333'), { sucursal: '02' }],
]);
let n = 0;
const dep = (fecha: string, importe: number, clase = 'CREDITO', cuenta = '9001', terminal = '1111111'): DepositoTerminal =>
  ({ id: `d${String(++n).padStart(3, '0')}`, cuenta, terminal, clase, fecha, importe });
const turno = (dia: string, caja: number, folio: number, tarjeta: number, sucursal = '01', cerrado = true): TurnoArqueo =>
  ({ sucursal, dia, caja: String(caja), folio: String(folio), tarjeta, cerrado });
const corte = (caja: number, folio: number, saldo: number, sucursal = '01', conTarjeta = false): CorteKepler =>
  ({ sucursal, folio: `F${caja}-${folio}`, referencia: referenciaDeCorte(caja, folio), saldo, conTarjeta });
const entrada = (p: Partial<EntradaDepositosTerminal>): EntradaDepositosTerminal => ({
  depositos: [], terminales, turnos: [], cortes: [], cobrados: new Set(),
  descargaHasta: new Map([['9001', '2026-11-30'], ['9002', '2026-11-30'], ['9003', '2026-11-30']]),
  ...p,
});
const suma = (xs: readonly { importe: number }[]): number => Math.round(xs.reduce((s, x) => s + x.importe, 0) * 100) / 100;

/** El día de control: dos cajas con tarjeta, crédito y débito que juntos la igualan, y un INTER de otro día. */
function diaDeControl() {
  const credito = dep('2026-11-11', 900.25, 'CREDITO');
  const debito = dep('2026-11-11', 600.25, 'DEBITO');
  const inter = dep('2026-11-12', 77, 'INTER');
  const turnos = [turno('2026-11-10', 1, 50, 1000), turno('2026-11-10', 2, 51, 500.5)];
  const cortes = [corte(1, 50, 1000), corte(2, 51, 500.5)];
  return { credito, debito, inter, turnos, cortes };
}

describe('[CB.102] depósitos de terminal con día probado por el banco y el POS', () => {
  it('CONTROL: la única combinación que iguala la tarjeta del día da sus cobros, y cada uno se aplica completo', () => {
    const { credito, debito, inter, turnos, cortes } = diaDeControl();
    const r = depositosConDiaProbado(entrada({ depositos: [inter, debito, credito], turnos, cortes }));
    expect(r.detenidos).toEqual([]);
    expect(r.cobros.map((c) => [c.deposito.id, c.sucursal, c.diaVenta])).toEqual([
      [credito.id, '01', '2026-11-10'],
      [debito.id, '01', '2026-11-10'],
    ]);
    expect(r.cobros[0].aplicaciones).toEqual([{ corte: 'F1-50', referencia: 'Caja 1-50', importe: 900.25 }]);
    expect(r.cobros[1].aplicaciones).toEqual([
      { corte: 'F1-50', referencia: 'Caja 1-50', importe: 99.75 },
      { corte: 'F2-51', referencia: 'Caja 2-51', importe: 500.5 },
    ]);
    // conservación: cada depósito completo, y cada corte recibe la tarjeta de su caja
    for (const c of r.cobros) expect(suma(c.aplicaciones)).toBe(c.deposito.importe);
    // el INTER no es de este día: no se aplica a nada
    expect(r.cobros.some((c) => c.deposito.id === inter.id)).toBe(false);
  });

  it('el saldo de un corte suelto no manda: lo que no le cabe va a los otros cortes del MISMO día', () => {
    const { credito, debito, turnos } = diaDeControl();
    const cortes = [corte(1, 50, 400), corte(2, 51, 500.5), corte(3, 52, 700)];
    const r = depositosConDiaProbado(entrada({ depositos: [credito, debito], turnos: [...turnos, turno('2026-11-10', 3, 52, 0)], cortes }));
    const porCorte = new Map<string, number>();
    for (const c of r.cobros) for (const a of c.aplicaciones) porCorte.set(a.referencia, Math.round(((porCorte.get(a.referencia) ?? 0) + a.importe) * 100) / 100);
    expect(Object.fromEntries(porCorte)).toEqual({ 'Caja 1-50': 400, 'Caja 2-51': 500.5, 'Caja 3-52': 600 });
    for (const c of r.cobros) expect(suma(c.aplicaciones)).toBe(c.deposito.importe);
  });

  it('si los cortes del día, juntos, deben menos que los depósitos: detenido, nunca contra otro día', () => {
    const { credito, debito, turnos } = diaDeControl();
    const r = depositosConDiaProbado(entrada({ depositos: [credito, debito], turnos, cortes: [corte(1, 50, 1000), corte(2, 51, 500)] }));
    expect(r.cobros).toEqual([]);
    expect(r.detenidos.map((d) => d.motivo)).toEqual(['corte_debe_menos']);
    expect(r.detenidos[0].detalle).toContain('1500.00');
  });

  it('dos combinaciones que igualan la tarjeta: no se elige ninguna', () => {
    const r = depositosConDiaProbado(entrada({
      depositos: [dep('2026-11-11', 60, 'CREDITO'), dep('2026-11-11', 40, 'DEBITO'), dep('2026-11-11', 100, 'INTER')],
      turnos: [turno('2026-11-10', 1, 50, 100)], cortes: [corte(1, 50, 100)],
    }));
    expect(r.cobros).toEqual([]);
    expect(r.detenidos.map((d) => d.motivo)).toEqual(['varias_combinaciones']);
  });

  it('ninguna combinación iguala la tarjeta: el día espera (7 de cada 10 en noviembre)', () => {
    const r = depositosConDiaProbado(entrada({
      depositos: [dep('2026-11-11', 60, 'CREDITO'), dep('2026-11-11', 41, 'DEBITO')],
      turnos: [turno('2026-11-10', 1, 50, 100)], cortes: [corte(1, 50, 100)],
    }));
    expect(r.cobros).toEqual([]);
    expect(r.detenidos.map((d) => d.motivo)).toEqual(['sin_combinacion']);
  });

  it('a lo más un depósito por (cuenta, terminal, clase): dos créditos de la misma terminal no se suman', () => {
    const r = depositosConDiaProbado(entrada({
      depositos: [dep('2026-11-11', 50, 'CREDITO'), dep('2026-11-12', 50, 'CREDITO')],
      turnos: [turno('2026-11-10', 1, 50, 100)], cortes: [corte(1, 50, 100)],
    }));
    expect(r.detenidos.map((d) => d.motivo)).toEqual(['sin_combinacion']);
  });

  it('la otra terminal de la misma sucursal sí entra (Banorte junto a BBVA)', () => {
    const r = depositosConDiaProbado(entrada({
      depositos: [dep('2026-11-11', 50, 'CREDITO'), dep('2026-11-11', 50, 'BTE', '9002', '22222222C')],
      turnos: [turno('2026-11-10', 1, 50, 100)], cortes: [corte(1, 50, 100)],
    }));
    expect(r.cobros).toHaveLength(2);
  });

  it('la ventana es D+1 a D+5: ni el mismo día ni el sexto', () => {
    const fuera = depositosConDiaProbado(entrada({
      depositos: [dep('2026-11-10', 100, 'CREDITO'), dep('2026-11-16', 100, 'DEBITO')],
      turnos: [turno('2026-11-10', 1, 50, 100)], cortes: [corte(1, 50, 100)],
    }));
    expect(fuera.cobros).toEqual([]);
    const dentro = depositosConDiaProbado(entrada({
      depositos: [dep('2026-11-15', 100, 'CREDITO')], turnos: [turno('2026-11-10', 1, 50, 100)], cortes: [corte(1, 50, 100)],
    }));
    expect(dentro.cobros.map((c) => c.diaVenta)).toEqual(['2026-11-10']);
  });

  it('al centavo: un centavo de diferencia cuadra y el depósito se aplica completo; dos, no', () => {
    const uno = depositosConDiaProbado(entrada({
      depositos: [dep('2026-11-11', 100.01, 'CREDITO')], turnos: [turno('2026-11-10', 1, 50, 100)], cortes: [corte(1, 50, 200)],
    }));
    expect(uno.cobros).toHaveLength(1);
    expect(suma(uno.cobros[0].aplicaciones)).toBe(100.01);
    const dos = depositosConDiaProbado(entrada({
      depositos: [dep('2026-11-11', 100.02, 'CREDITO')], turnos: [turno('2026-11-10', 1, 50, 100)], cortes: [corte(1, 50, 200)],
    }));
    expect(dos.detenidos.map((d) => d.motivo)).toEqual(['sin_combinacion']);
  });

  it('un turno sin cerrar detiene el día: su tarjeta todavía puede cambiar', () => {
    const { credito, debito, cortes } = diaDeControl();
    const r = depositosConDiaProbado(entrada({
      depositos: [credito, debito], cortes, turnos: [turno('2026-11-10', 1, 50, 1000), turno('2026-11-10', 2, 51, 500.5, '01', false)],
    }));
    expect(r.cobros).toEqual([]);
    expect(r.detenidos.map((d) => d.motivo)).toEqual(['cajas_abiertas']);
  });

  it('la descarga de TODAS las cuentas de la sucursal tiene que llegar a D+5', () => {
    const { credito, debito, turnos, cortes } = diaDeControl();
    const r = depositosConDiaProbado(entrada({
      depositos: [credito, debito], turnos, cortes,
      descargaHasta: new Map([['9001', '2026-11-30'], ['9002', '2026-11-14']]),
    }));
    expect(r.cobros).toEqual([]);
    expect(r.detenidos.map((d) => [d.motivo, d.detalle])).toEqual([['descarga_incompleta', 'la descarga de 9002 no llega al 2026-11-15']]);
  });

  it('⛔ la tienda ya tecleó un depósito del día: la Suite no escribe NADA de ese día', () => {
    const { credito, debito, turnos, cortes } = diaDeControl();
    const r = depositosConDiaProbado(entrada({ depositos: [credito, debito], turnos, cortes, cobrados: new Set([credito.id]) }));
    expect(r.cobros).toEqual([]);
    expect(r.detenidos.map((d) => d.motivo)).toEqual(['la_tienda_ya_lo_tecleo']);
  });

  it('⛔ un corte del día ya recibió un cobro de tarjeta: tampoco', () => {
    const { credito, debito, turnos } = diaDeControl();
    const r = depositosConDiaProbado(entrada({ depositos: [credito, debito], turnos, cortes: [corte(1, 50, 1000), corte(2, 51, 500.5, '01', true)] }));
    expect(r.cobros).toEqual([]);
    expect(r.detenidos.map((d) => d.motivo)).toEqual(['la_tienda_ya_lo_tecleo']);
  });

  it('el corte de un turno con tarjeta no está en Kepler: detenido', () => {
    const { credito, debito, turnos } = diaDeControl();
    const r = depositosConDiaProbado(entrada({ depositos: [credito, debito], turnos, cortes: [corte(1, 50, 5000)] }));
    expect(r.cobros).toEqual([]);
    expect(r.detenidos.map((d) => [d.motivo, d.detalle])).toEqual([['corte_no_existe', 'el corte de la Caja 2-51 no está en Kepler']]);
  });

  it('un depósito que cuadra con dos días no es de ninguno', () => {
    const r = depositosConDiaProbado(entrada({
      depositos: [dep('2026-11-12', 100, 'CREDITO')],
      turnos: [turno('2026-11-10', 1, 50, 100), turno('2026-11-11', 1, 51, 100)],
      cortes: [corte(1, 50, 100), corte(1, 51, 100)],
    }));
    expect(r.cobros).toEqual([]);
    expect(r.detenidos.map((d) => [d.dia, d.motivo])).toEqual([['2026-11-10', 'deposito_en_dos_dias'], ['2026-11-11', 'deposito_en_dos_dias']]);
  });

  it('PLACEBO: la tarjeta de una sucursal no casa con los depósitos de otra', () => {
    const r = depositosConDiaProbado(entrada({
      depositos: [dep('2026-11-11', 100, 'CREDITO')], // terminal de la 01
      turnos: [turno('2026-11-10', 1, 50, 100, '02')], cortes: [corte(1, 50, 100, '02')],
    }));
    expect(r.cobros).toEqual([]);
    expect(r.detenidos.map((d) => [d.sucursal, d.motivo])).toEqual([['02', 'sin_combinacion']]);
  });

  it('una terminal sin sucursal conocida no entra a ninguna búsqueda', () => {
    const ajeno = dep('2026-11-11', 100, 'CREDITO', '9999', '0000000');
    const r = depositosConDiaProbado(entrada({ depositos: [ajeno], turnos: [turno('2026-11-10', 1, 50, 100)], cortes: [corte(1, 50, 100)] }));
    expect(r.sinSucursal).toEqual([ajeno]);
    expect(r.cobros).toEqual([]);
  });

  it('no haber terminado de buscar se declara: «demasiadas combinaciones», nunca «no cuadra»', () => {
    const { credito, debito, inter, turnos, cortes } = diaDeControl();
    const r = depositosConDiaProbado(entrada({ depositos: [credito, debito, inter], turnos, cortes }), { topeRamas: 3 });
    expect(r.cobros).toEqual([]);
    expect(r.detenidos.map((d) => d.motivo)).toEqual(['demasiadas_combinaciones']);
  });

  it('la búsqueda se detiene en la segunda solución: basta para saber que no es única', () => {
    const ds = [dep('2026-11-11', 50, 'A'), dep('2026-11-11', 50, 'B'), dep('2026-11-11', 50, 'C'), dep('2026-11-11', 50, 'D')];
    const b = combinacionesQueCuadran(ds, 10000);
    expect(b.soluciones).toHaveLength(2);
    expect(b.agotada).toBe(false);
  });

  it('la referencia del corte es la que Kepler escribe en kdm1.c11: sin ceros a la izquierda', () => {
    expect(referenciaDeCorte('02', '0314')).toBe('Caja 2-314');
    expect(referenciaDeCorte(4, 86)).toBe('Caja 4-86');
  });
});

/**
 * `[CB.102.2]` El candado del lado del detector: un depósito que la tienda ya cobró en Kepler no se vuelve a cobrar. El
 * predicado es el de la comisión (`esSuDeposito`), con la tolerancia del candado ($1, ±7 días) medida en noviembre: con
 * la de la comisión no veía 22 de 695 cobros de la tienda y escribía 2 cobros dobles.
 */
describe('[CB.102.2] los depósitos que la tienda ya cobró', () => {
  const ua5 = (fecha: string, importe: number, cuenta = '9001') => ({ cuenta, importe, fecha });

  it('CONTROL: los casos medidos que la regla de la comisión no veía (94 centavos menos, 5 días después) se marcan', () => {
    const d = dep('2026-11-11', 900.25);
    expect([...depositosYaCobrados([d], [ua5('2026-11-11', 899.31)])]).toEqual([d.id]);
    expect([...depositosYaCobrados([d], [ua5('2026-11-16', 900.25)])]).toEqual([d.id]);
  });

  it('los bordes: $1.00 y 7 días sí; $1.01 y 8 días no; otra cuenta nunca', () => {
    const d = dep('2026-11-11', 900.25);
    expect(depositosYaCobrados([d], [ua5('2026-11-11', 901.25)]).size).toBe(1);
    expect(depositosYaCobrados([d], [ua5('2026-11-18', 900.25)]).size).toBe(1);
    expect(depositosYaCobrados([d], [ua5('2026-11-04', 900.25)]).size).toBe(1);
    expect(depositosYaCobrados([d], [ua5('2026-11-11', 901.26)]).size).toBe(0);
    expect(depositosYaCobrados([d], [ua5('2026-11-19', 900.25)]).size).toBe(0);
    expect(depositosYaCobrados([d], [ua5('2026-11-11', 900.25, '9002')]).size).toBe(0);
  });

  it('⛔ conservador: un U-A-5 que casa con dos depósitos marca a los dos', () => {
    const a = dep('2026-11-11', 500);
    const b = dep('2026-11-12', 500.05);
    expect([...depositosYaCobrados([a, b], [ua5('2026-11-12', 500)])].sort()).toEqual([a.id, b.id].sort());
  });

  it('⭐ la frontera: es el predicado de la comisión con la tolerancia del candado, no una copia', () => {
    const d = dep('2026-11-11', 900.25);
    for (const u of [ua5('2026-11-14', 900.35), ua5('2026-11-11', 901.26), ua5('2026-11-19', 900.25), ua5('2026-11-11', 900.25, '9002'), ua5('2026-11-16', 899.31)]) {
      expect(depositosYaCobrados([d], [u]).has(d.id)).toBe(esSuDeposito(u, d, TOLERANCIA_CANDADO));
    }
  });

  it('⭐ dos calibraciones: a 50 centavos el U-A-5 es «su depósito» para el candado y NO para la comisión', () => {
    const d = dep('2026-11-11', 900.25);
    const u = ua5('2026-11-11', 899.75);
    expect(esSuDeposito(u, d, TOLERANCIA_CANDADO)).toBe(true);
    expect(esSuDeposito(u, d)).toBe(false);                      // la comisión se queda en 10 ¢ ([CB.62.45])
    expect(esSuDeposito(u, d, TOLERANCIA_COMISION)).toBe(false);
  });

  it('de punta a punta: el día con un depósito ya cobrado cede entero', () => {
    const { credito, debito, turnos, cortes } = diaDeControl();
    const cobrados = depositosYaCobrados([credito, debito], [ua5('2026-11-12', debito.importe)]);
    const r = depositosConDiaProbado(entrada({ depositos: [credito, debito], turnos, cortes, cobrados }));
    expect(r.cobros).toEqual([]);
    expect(r.detenidos.map((x) => x.motivo)).toEqual(['la_tienda_ya_lo_tecleo']);
    // el control: sin el U-A-5, el mismo día se cobra
    const sin = depositosConDiaProbado(entrada({ depositos: [credito, debito], turnos, cortes, cobrados: depositosYaCobrados([credito, debito], []) }));
    expect(sin.cobros).toHaveLength(2);
  });
});

/**
 * `[CB.103.2]` Sólo la TARJETA de la tienda detiene un día. Dos piezas nuevas, medidas en noviembre:
 *  - el candado sumado (`sumaQueLoCobra`): un `U-A-5` por la suma de 2 o 3 depósitos, al centavo, de la misma sucursal;
 *  - el rótulo (`diceTarjeta`): lo que la tienda escribió en la referencia, contra el importe como testigo (95 %).
 */
describe('[CB.103.2] la tarjeta de la tienda: el rótulo', () => {
  it('CONTROL: «tarjeta» y sus erratas medidas, en mayúsculas o no', () => {
    for (const r of ['TARJETA', 'TARJETAS', 'tarjeta', 'Tarjetas}', 'TARJETA-', 'YTARJETA', 'TRJETA', 'TAJETA', 'TARJTA', 'TARJJETA', 'TARJETAA', ' TARJETA 5-203 ']) {
      expect(diceTarjeta(r)).toBe(true);
    }
  });
  it('lo que NO es tarjeta: Practicaja, transferencia, efectivo, rutas, números, vacío', () => {
    for (const r of ['PRACTICAJA', 'PRAXTICAJA', 'TRANSFERENCIA', 'EFECTIVO', 'CONTADO', 'MONEDA', 'RV MORELIA', 'RD CANINDO', 'R321', '12345', '', null, undefined]) {
      expect(diceTarjeta(r)).toBe(false);
    }
  });
});

describe('[CB.103.2] el candado sumado', () => {
  const d = dep('2026-11-11', 300.1);
  const v1 = dep('2026-11-12', 199.95);
  const v2 = dep('2026-11-09', 50.25);
  const u = (importe: number, fecha = '2026-11-12', cuenta = '9001') => ({ cuenta, importe, fecha });

  it('CONTROL: el depósito más uno o dos vecinos, al centavo', () => {
    expect(sumaQueLoCobra(d, [v1, v2], u(500.05))).toEqual([v1]);
    expect(sumaQueLoCobra(d, [v1, v2], u(550.3))).toEqual([v1, v2]);
    expect(sumaQueLoCobra(d, [v1, v2], u(500.06))).toEqual([v1]);           // 1 ¢ de redondeo
  });

  it('los bordes: 2 ¢ no; el cobro a 8 días no; otra cuenta no; tres vecinos no; él mismo no es su vecino', () => {
    expect(sumaQueLoCobra(d, [v1, v2], u(500.07))).toBeNull();
    expect(sumaQueLoCobra(d, [v1], u(500.05, '2026-11-19'))).toBeNull();
    expect(sumaQueLoCobra(d, [v1], u(500.05, '2026-11-18'))).toEqual([v1]); // 7 días, sí
    expect(sumaQueLoCobra(d, [v1], u(500.05, '2026-11-12', '9002'))).toBeNull();
    const v3 = dep('2026-11-10', 10);
    expect(sumaQueLoCobra(d, [v1, v2, v3], u(560.3))).toBeNull();          // d + v1 + v2 + v3: son 4
    expect(CANDADO_SUMADO.vecinosMax).toBe(2);
    expect(sumaQueLoCobra(d, [d], u(600.2))).toBeNull();
  });

  it('un vecino a 4 días no suma (los vecinos son de ±3)', () => {
    expect(sumaQueLoCobra(d, [dep('2026-11-15', 199.95)], u(500.05, '2026-11-14'))).toBeNull();
    expect(sumaQueLoCobra(d, [dep('2026-11-14', 199.95)], u(500.05, '2026-11-14'))).not.toBeNull();
  });

  it('vecinosDelDeposito: misma cuenta, misma sucursal, a ±3 días y no él mismo', () => {
    const otraCuenta = dep('2026-11-12', 1, 'CREDITO', '9002', '22222222C');   // misma sucursal 01, otra cuenta
    const otraSuc = dep('2026-11-12', 1, 'CREDITO', '9003', '3333333');         // sucursal 02
    const lejos = dep('2026-11-15', 1);
    const sucDe = (x: DepositoTerminal) => terminales.get(llaveDeTerminal(x.cuenta, x.terminal))?.sucursal;
    expect(vecinosDelDeposito(d, [d, v1, v2, otraCuenta, otraSuc, lejos], sucDe).map((x) => x.id)).toEqual([v1.id, v2.id]);
    const sinSuc = { ...d, terminal: '0000000' };
    expect(vecinosDelDeposito(sinSuc, [sinSuc, v1], sucDe)).toEqual([]);
  });

  it('⛔ la MISMA cuenta en otra sucursal no es vecina: una cuenta de terminal junta los depósitos de hasta 5 tiendas', () => {
    const otraTienda = dep('2026-11-12', 199.95, 'CREDITO', '9001', '4444444');   // misma cuenta 9001, terminal de la 02
    const sucDe = (x: DepositoTerminal) => (x.terminal === '4444444' ? '02' : terminales.get(llaveDeTerminal(x.cuenta, x.terminal))?.sucursal);
    expect(vecinosDelDeposito(d, [d, otraTienda], sucDe)).toEqual([]);
    expect(depositosYaCobrados([d, otraTienda], [{ ...u(500.05), sucursal: '01' }], TOLERANCIA_CANDADO, { sucursalDe: sucDe }).size).toBe(0);
    // CONTROL: la misma terminal en la misma tienda, sí
    const mismaTienda = dep('2026-11-12', 199.95);
    expect(vecinosDelDeposito(d, [d, mismaTienda], sucDe).map((x) => x.id)).toEqual([mismaTienda.id]);
  });

  it('depositosYaCobrados con sumado marca a los dos; CONTROL: sin sumado, o con el cobro de otra sucursal, a ninguno', () => {
    const sucDe = (x: DepositoTerminal) => terminales.get(llaveDeTerminal(x.cuenta, x.terminal))?.sucursal;
    const cobro = { ...u(500.05), sucursal: '01' };
    expect([...depositosYaCobrados([d, v1, v2], [cobro], TOLERANCIA_CANDADO, { sucursalDe: sucDe })].sort()).toEqual([d.id, v1.id].sort());
    expect(depositosYaCobrados([d, v1, v2], [cobro]).size).toBe(0);
    expect(depositosYaCobrados([d, v1, v2], [{ ...cobro, sucursal: '02' }], TOLERANCIA_CANDADO, { sucursalDe: sucDe }).size).toBe(0);
    expect(depositosYaCobrados([d, v1, v2], [{ ...u(500.05) }], TOLERANCIA_CANDADO, { sucursalDe: sucDe }).size).toBe(0);
  });

  it('de punta a punta: el día que la tienda cobró sumado cede entero', () => {
    const { credito, debito, turnos, cortes } = diaDeControl();
    const sucDe = (x: DepositoTerminal) => terminales.get(llaveDeTerminal(x.cuenta, x.terminal))?.sucursal;
    const cobrados = depositosYaCobrados([credito, debito], [{ cuenta: '9001', importe: 1500.5, fecha: '2026-11-11', sucursal: '01' }], TOLERANCIA_CANDADO, { sucursalDe: sucDe });
    const r = depositosConDiaProbado(entrada({ depositos: [credito, debito], turnos, cortes, cobrados }));
    expect(r.cobros).toEqual([]);
    expect(r.detenidos.map((x) => x.motivo)).toEqual(['la_tienda_ya_lo_tecleo']);
    expect(r.detenidos[0].detalle).toMatch(/solo o sumado/);
  });
});
