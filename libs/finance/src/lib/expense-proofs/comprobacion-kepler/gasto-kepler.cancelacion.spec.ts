import { columnaCargoSinIvaKdxg } from '@megadulces/platform-core';

import {
  decidirCancelacionGasto, sentenciasCancelacionGasto, textoBajaPoliza,
  type EntradaCancelacionGasto, type PlanCancelacionGasto, type RenglonPolizaLeido,
} from './gasto-kepler.cancelacion';

/**
 * `[PGP.265]` R1 C1. Los valores esperados salen de R0 (Edgar, `X-A-10` `0010428` de la 00, 2026-12-22) y del ODS
 * (anexo de cancelación de gasto §3, puntos 9 y 10), no del código: diciembre mueve `c38`/`c62` (cargo) y `c74`/`c86`
 * (abono) en `kdc126`, `c58` y `c22` en `kdxg`, y 8 celdas de `kdcn26` para un gasto de un renglón. Los importes son
 * de ejemplo.
 */

const MARCA = 'SUITE SG-1A2B3C4D';
const POLIZA: RenglonPolizaLeido[] = [
  { c2: '2026-12-22', c3: '203', c4: 'A', c5: '1160.0000', c13: '', c20: '', c21: '' },
  { c2: '2026-12-22', c3: '122-001', c4: 'C', c5: '160.0000', c13: '', c20: '', c21: '' },
  { c2: '2026-12-22', c3: '611-003', c4: 'C', c5: '1000.0000', c13: '1-02-32', c20: 'GV005', c21: 'PRY1' },
];

const buena = (): EntradaCancelacionGasto => ({
  sucursal: '00',
  hoy: '2026-12-23',
  vale: { folio: '0010428', solicitud: '0011537', tablaPoliza: 'kdc22612', poliza: 33478, marca: MARCA, dueno: 'u-dueno' },
  autoriza: 'u-tesoreria',
  coincidencias: 1,
  gasto: {
    folio: '0010428', estado: 'N', capturista: 'SUITE', origen: 'A-15-1', solicitud: '0011537', acreedor: 'ACR01',
    total: '1160.0000', saldo: '1160.0000', fecha: '2026-12-22', renglones: 1,
  },
  cargos: [{ c11: '1160.00', c13: '160.00', c17: '1160.00', c20: '1160.00' }],
  aplicaciones: 0,
  pagosEnLaSuite: [],
  poliza: POLIZA,
  solicitud: { folio: '0011537', estado: 'F', total: '1160.0000', saldo: '0.0000', marca: MARCA },
  otrosGastosVivos: [],
  filasAcreedor: 1,
});
const con = (cambio: (e: EntradaCancelacionGasto) => void): EntradaCancelacionGasto => {
  const e = buena();
  cambio(e);
  return e;
};
const motivo = (e: EntradaCancelacionGasto): string => {
  const d = decidirCancelacionGasto(e);
  return d.ok ? '(se cancela)' : d.motivo;
};

describe('[PGP.265] decidirCancelacionGasto — niega por defecto', () => {
  it('el gasto vivo que escribió la Suite, del mes, sin pagos, con su póliza y su solicitud como las dejó G.7 → se cancela', () => {
    expect(decidirCancelacionGasto(buena())).toEqual({ ok: true });
  });

  it('ya cancelado en Kepler → no se escribe, y se avisa para cerrar el vale igual', () => {
    expect(decidirCancelacionGasto(con((e) => { e.gasto!.estado = 'C'; }))).toMatchObject({ ok: false, yaCancelado: true });
  });

  it('⛔ inexistente o con el folio repetido → no', () => {
    expect(motivo(con((e) => { e.gasto = null; e.coincidencias = 0; }))).toMatch(/no tiene el gasto/);
    expect(motivo(con((e) => { e.coincidencias = 2; }))).toMatch(/2 gastos/);
  });

  describe('⛔ D2: quien tiene el permiso, nunca sobre su propio gasto', () => {
    it('el dueño del vale no autoriza su propia cancelación', () => {
      expect(motivo(con((e) => { e.autoriza = 'u-dueno'; }))).toMatch(/propio gasto.*D2/);
    });
    it('sin saber quién autoriza o de quién es el vale, no', () => {
      expect(motivo(con((e) => { e.autoriza = ''; }))).toMatch(/quién autoriza/);
      expect(motivo(con((e) => { e.vale.dueno = null; }))).toMatch(/quién autoriza/);
    });
  });

  describe('⛔ D3: sólo el que escribió la Suite, el de este vale y del mes en curso', () => {
    it('sin folio en el vale (lo capturó una persona) → se cancela en Kepler', () => {
      expect(motivo(con((e) => { e.vale.folio = null; }))).toMatch(/se cancela en Kepler/);
    });
    it('capturado por otra persona (c67 no es SUITE)', () => {
      expect(motivo(con((e) => { e.gasto!.capturista = '61'; }))).toMatch(/no lo capturó la Suite/);
    });
    it('Kepler devuelve otro folio que el del vale', () => {
      expect(motivo(con((e) => { e.gasto!.folio = '0010429'; }))).toMatch(/guarda el 0010428/);
    });
    it('de otra solicitud, o de otro origen', () => {
      expect(motivo(con((e) => { e.gasto!.solicitud = '0011538'; }))).toMatch(/documento ajeno/);
      expect(motivo(con((e) => { e.gasto!.origen = 'A-20-1'; }))).toMatch(/documento ajeno/);
    });
    it('no vivo (N)', () => {
      expect(motivo(con((e) => { e.gasto!.estado = 'F'; }))).toMatch(/aplicado: sólo se cancela uno vivo/);
    });
    it('de un mes anterior, aunque sea del mismo año', () => {
      expect(motivo(con((e) => { e.gasto!.fecha = '2026-11-30'; }))).toMatch(/2026-11.*mes en curso/);
      expect(motivo(con((e) => { e.hoy = '2027-01-02'; }))).toMatch(/mes en curso/);
    });
    it('una póliza del vale que no es la del mes del gasto', () => {
      expect(motivo(con((e) => { e.vale.tablaPoliza = 'kdc22611'; }))).toMatch(/no es la del mes/);
    });
  });

  describe('⛔ D4: ningún pago, de ninguna clase', () => {
    it('lo que la Suite encontró pagado (Caja General, transferencia, Calendario, anticipo) lo dice y no escribe', () => {
      expect(motivo(con((e) => { e.pagosEnLaSuite = ['Caja General lo pagó el 22-dic']; }))).toMatch(/Caja General lo pagó/);
    });
    it('saldo del gasto menor que su total', () => {
      expect(motivo(con((e) => { e.gasto!.saldo = '160.00'; }))).toMatch(/saldo 160\.00 de 1160\.00/);
    });
    it('la cuenta por pagar con abono (c20 < c11), o con c17 distinto', () => {
      expect(motivo(con((e) => { e.cargos = [{ ...e.cargos[0], c20: '100.00' }]; }))).toMatch(/no está entera/);
      expect(motivo(con((e) => { e.cargos = [{ ...e.cargos[0], c17: '0' }]; }))).toMatch(/no está entera/);
    });
    it('sin cuenta por pagar, o con dos', () => {
      expect(motivo(con((e) => { e.cargos = []; }))).toMatch(/0 cuentas por pagar/);
      expect(motivo(con((e) => { e.cargos = [e.cargos[0], e.cargos[0]]; }))).toMatch(/2 cuentas por pagar/);
    });
    it('una aplicación en kdxf', () => {
      expect(motivo(con((e) => { e.aplicaciones = 1; }))).toMatch(/1 pago\(s\) aplicado/);
    });
  });

  describe('⛔ la póliza: la del vale, entera y cuadrada', () => {
    it('sin número en el vale, o sin renglones en Kepler', () => {
      expect(motivo(con((e) => { e.vale.poliza = null; }))).toMatch(/número de la póliza/);
      expect(motivo(con((e) => { e.poliza = []; }))).toMatch(/no tiene la póliza/);
    });
    it('ya en BAJA (en ceros) o tocada: no cuadra', () => {
      expect(motivo(con((e) => { e.poliza = POLIZA.map((r) => ({ ...r, c5: 0 })); }))).toMatch(/no cuadra/);
      expect(motivo(con((e) => { e.poliza = POLIZA.slice(0, 2); }))).toMatch(/no cuadra/);
    });
    it('con otra fecha', () => {
      expect(motivo(con((e) => { e.poliza = POLIZA.map((r) => ({ ...r, c2: '2026-12-21' })); }))).toMatch(/fecha del gasto/);
    });
  });

  describe('⛔ la solicitud: como la dejó G.7', () => {
    it('inexistente o con otro folio', () => {
      expect(motivo(con((e) => { e.solicitud = null; }))).toMatch(/no tiene la solicitud/);
      expect(motivo(con((e) => { e.solicitud!.folio = '0011538'; }))).toMatch(/no tiene la solicitud/);
    });
    it('no aplicada (F) o con saldo', () => {
      expect(motivo(con((e) => { e.solicitud!.estado = 'A'; }))).toMatch(/no está aplicada/);
      expect(motivo(con((e) => { e.solicitud!.saldo = '1.00'; }))).toMatch(/no está aplicada/);
    });
    it('con otro total', () => {
      expect(motivo(con((e) => { e.solicitud!.total = '1200.00'; }))).toMatch(/1200\.00 y el gasto de 1160\.00/);
    });
    it('con la marca de otro vale; capturada en Kepler (sin marca de la Suite) sí pasa', () => {
      expect(motivo(con((e) => { e.solicitud!.marca = 'SUITE SG-FFFFFFFF'; }))).toMatch(/marca de otro vale/);
      expect(decidirCancelacionGasto(con((e) => { e.solicitud!.marca = ''; e.vale.marca = null; }))).toEqual({ ok: true });
    });
    it('con otro gasto vivo', () => {
      expect(motivo(con((e) => { e.otrosGastosVivos = ['0010500']; }))).toMatch(/otro gasto vivo \(0010500\)/);
    });
  });

  it('⛔ el acreedor sin su fila de acumulado, o con dos; el gasto sin renglones', () => {
    expect(motivo(con((e) => { e.filasAcreedor = 0; }))).toMatch(/0 filas de acumulado/);
    expect(motivo(con((e) => { e.filasAcreedor = 2; }))).toMatch(/2 filas de acumulado/);
    expect(motivo(con((e) => { e.gasto!.renglones = 0; }))).toMatch(/no trae renglones/);
  });
});

const plan = (cambio: Partial<PlanCancelacionGasto> = {}): PlanCancelacionGasto => ({
  sucursal: '00', folio: '0010428', solicitud: '0011537', acreedor: 'ACR01', total: '1160.0000', saldo: '1160.0000',
  renglones: 1, tablaPoliza: 'kdc22612', poliza: 33478, polizaLeida: POLIZA, departamentos: new Set<string>(),
  sinIva: null, solicitudCancelacion: { marca: MARCA, renglones: 1 }, capturista: 'SUITE', fecha: '2026-12-23', hora: '10:15',
  ...cambio,
});
const de = (ss: ReturnType<typeof sentenciasCancelacionGasto>, que: RegExp) => ss.filter((s) => que.test(s.que));
/** Las celdas que se mueven, sin importar el orden en que salen (el orden no es parte de lo medido). */
const celdas = (xs: unknown[][]): string[] => xs.map((x) => JSON.stringify(x)).sort();

describe('[PGP.265] sentenciasCancelacionGasto — lo mismo que deshace Kepler (R0), con candado', () => {
  it('las 9 escrituras, en el orden del plan: el gasto antes que la solicitud, y la solicitud revive ANTES de la F3', () => {
    const q = sentenciasCancelacionGasto(plan()).map((s) => s.que);
    const i = (re: RegExp) => q.findIndex((x) => re.test(x));
    expect(i(/^cabecera del gasto$/)).toBe(0);
    expect(i(/^renglones del gasto$/)).toBe(1);
    expect(i(/^cuenta por pagar/)).toBe(2);
    expect(i(/^póliza/)).toBe(3);
    expect(i(/kdc126/)).toBe(4);
    expect(i(/kdcn26/)).toBeGreaterThan(i(/kdc126/));
    expect(i(/kdxg/)).toBeGreaterThan(i(/kdcn26/));
    expect(i(/revive/)).toBe(i(/kdxg/) + 1);
    expect(q.slice(-2)).toEqual(['cabecera de la solicitud', 'renglones de la solicitud']);
    expect(i(/revive/)).toBeLessThan(i(/^cabecera de la solicitud$/));
  });

  it('1 · el gasto: C, c16 y c42 en 0, quién y cuándo — y nada más (R0 no tocó c14)', () => {
    const [g] = sentenciasCancelacionGasto(plan());
    expect(g.sql).toMatch(/SET c43 = 'C', c16 = 0, c42 = 0, c67 = \$6, c68 = \$7, c69 = \$8\s+WHERE/);
    expect(g.sql).not.toMatch(/c14/);
    expect(g.sql).toMatch(/btrim\(c43\) = 'N' AND btrim\(c67\) = \$9/);
    expect(g.sql).toMatch(/btrim\(c36\) = 'A' AND c37 = 15 AND c38 = 1 AND btrim\(c39\) = \$3/);
    expect(g.sql).toMatch(/c16 = \$4::numeric AND c42 = \$5::numeric/);
    expect(g.params).toEqual(['00', '0010428', '0011537', '1160.0000', '1160.0000', 'SUITE', '2026-12-23', '10:15', 'SUITE']);
    expect(g.esperadas).toBe(1);
  });

  it('2 · borra exactamente los renglones leídos del gasto', () => {
    const r = sentenciasCancelacionGasto(plan({ renglones: 3 }))[1];
    expect(r.sql).toBe(`DELETE FROM md.kdm6 WHERE c1 = $1 AND c2 = 'X' AND c3 = 'A' AND c4 = 10 AND c5 = 1 AND btrim(c6) = $2`);
    expect(r.esperadas).toBe(3);
  });

  it('3 · ⛔ D4 en la CxP: c11, c17 y c20 en 0 sólo si los tres son el total y no hay aplicación en kdxf', () => {
    const k = sentenciasCancelacionGasto(plan())[2];
    expect(k.sql).toMatch(/SET c11 = 0, c17 = 0, c20 = 0/);
    expect(k.sql).toMatch(/c11 = \$4::numeric AND c17 = \$4::numeric AND c20 = \$4::numeric/);
    expect(k.sql).toMatch(/NOT EXISTS \(SELECT 1 FROM md\.kdxf f[\s\S]*f\.c7 = 10 AND f\.c8 = 1[\s\S]*ltrim\(btrim\(f\.c9\), '0'\) = ltrim\(\$2, '0'\)/);
    expect(k.params).toEqual(['00', '0010428', 'ACR01', '1160.0000']);
  });

  it('4 · la póliza no se borra: BAJA, en ceros y sin c19, exactamente sus renglones', () => {
    const p = sentenciasCancelacionGasto(plan())[3];
    expect(textoBajaPoliza('0010428')).toBe('BAJA - XA10001-0010428');
    expect(p.sql).toMatch(/^UPDATE md\.kdc22612 SET c5 = 0, c9 = 0, c6 = \$3, c19 = ''/);
    expect(p.sql).not.toMatch(/DELETE/);
    expect(p.params).toEqual([33478, '0010428', 'BAJA - XA10001-0010428']);
    expect(p.esperadas).toBe(3);
  });

  it('5 · kdc126 de diciembre: cargo en c38/c62, abono en c74/c86; la subcuenta y su mayor; con «>=» en las cuatro', () => {
    const ss = de(sentenciasCancelacionGasto(plan()), /kdc126/);
    expect(celdas(ss.map((s) => s.params))).toEqual(celdas([
      [0, 1160, '203'], [160, 0, '122'], [160, 0, '122-001'], [1000, 0, '611'], [1000, 0, '611-003'],
    ]));
    for (const s of ss) {
      expect(s.sql).toMatch(/SET c38 = c38 - \$1, c62 = c62 - \$1,\s+c74 = c74 - \$2, c86 = c86 - \$2/);
      expect(s.sql).toMatch(/c38 >= \$1 AND c62 >= \$1 AND c74 >= \$2 AND c86 >= \$2/);
      expect(s.esperadas).toBe(1);
    }
  });

  it('6 · kdcn26: 8 celdas para un gasto de un renglón (4 del concepto, 4 del concepto vacío con el signo contrario)', () => {
    const ss = de(sentenciasCancelacionGasto(plan()), /kdcn26/);
    expect(celdas(ss.map((s) => s.params))).toEqual(celdas([
      [-1000, '', '', '', '2612'], [-1000, '', '', '*', '2612'], [-1000, '', '*', '', '2612'], [-1000, '', '*', '*', '2612'],
      [1000, 'GV005', '*', 'PRY1', '2612'], [1000, 'GV005', '*', '*', '2612'],
      [1000, 'GV005', '1-02-32', 'PRY1', '2612'], [1000, 'GV005', '1-02-32', '*', '2612'],
    ]));
    expect(ss[0].sql).toBe('UPDATE md.kdcn26 SET c7 = c7 - $1 WHERE btrim(c1) = $2 AND btrim(c2) = $3 AND btrim(c3) = $4 AND btrim(c4) = $5');
    // Con el departamento padre en kdc3, también sus celdas (las mismas que suma G.7).
    expect(de(sentenciasCancelacionGasto(plan({ departamentos: new Set(['1-02']) })), /kdcn26/)).toHaveLength(10);
  });

  it('7 · kdxg: el cargo del mes (c58) con «>=»; sin D8 NO toca c22', () => {
    const [x] = de(sentenciasCancelacionGasto(plan()), /kdxg/);
    expect(x.sql).toMatch(/SET c58 = c58 - \$1\s+WHERE btrim\(c1\) = 'PESOS' AND btrim\(c2\) = \$2 AND btrim\(c3\) = \$3 AND c58 >= \$1$/);
    expect(x.sql).not.toMatch(/c22/);
    expect(x.params).toEqual([1160, '00', 'ACR01']);
  });

  it('7 · ⭐ D8: si este gasto sumó los cargos sin IVA, resta también c22, con «>=»', () => {
    expect(columnaCargoSinIvaKdxg(12)).toBe('c22');
    expect(columnaCargoSinIvaKdxg(1)).toBe('c11');
    expect(() => columnaCargoSinIvaKdxg(0)).toThrow();
    const [x] = de(sentenciasCancelacionGasto(plan({ sinIva: 1000 })), /kdxg/);
    expect(x.sql).toMatch(/SET c58 = c58 - \$1, c22 = c22 - \$4/);
    expect(x.sql).toMatch(/c58 >= \$1 AND c22 >= \$4$/);
    expect(x.params).toEqual([1160, '00', 'ACR01', 1000]);
  });

  it('8 · la solicitud revive de F a A con su saldo, sólo si está como la dejó G.7', () => {
    const [r] = de(sentenciasCancelacionGasto(plan()), /revive/);
    expect(r.sql).toMatch(/SET c42 = \$3::numeric, c43 = 'A'/);
    expect(r.sql).toMatch(/c4 = 15[\s\S]*btrim\(c43\) = 'F' AND c42 = 0 AND c16 = \$3::numeric/);
    expect(r.params).toEqual(['00', '0011537', '1160.0000']);
  });

  it('9 · la F3 tal cual: con la marca del vale; capturada en Kepler, con el total como candado', () => {
    const ss = sentenciasCancelacionGasto(plan());
    const f3 = ss[ss.length - 2];
    expect(f3.params).toEqual(['00', '0011537', 'A', MARCA, 'SUITE', '2026-12-23', '10:15']);
    const sinMarca = sentenciasCancelacionGasto(plan({ solicitudCancelacion: { marca: null, renglones: 1 } }));
    expect(sinMarca[sinMarca.length - 2].params[3]).toBe('1160.0000');
    expect(sinMarca[sinMarca.length - 2].sql).toMatch(/c16 = \$4::numeric/);
  });

  it('⛔ un plan mal armado no llega a SQL', () => {
    expect(() => sentenciasCancelacionGasto(plan({ saldo: '160.00' }))).toThrow(/saldo/);
    expect(() => sentenciasCancelacionGasto(plan({ polizaLeida: POLIZA.slice(1) }))).toThrow(/no cuadra/);
    expect(() => sentenciasCancelacionGasto(plan({ tablaPoliza: 'kdc22613' }))).toThrow(/mes/);
    expect(() => sentenciasCancelacionGasto(plan({ tablaPoliza: 'kdc2; DROP' }))).toThrow(/tabla/);
    expect(() => sentenciasCancelacionGasto(plan({ renglones: 0 }))).toThrow(/renglones/);
    expect(() => sentenciasCancelacionGasto(plan({ sinIva: 2000 }))).toThrow(/sin IVA/);
    expect(() => sentenciasCancelacionGasto(plan({ folio: '10428' }))).toThrow(/folio/);
    expect(() => sentenciasCancelacionGasto(plan({ hora: '' }))).toThrow(/quién y cuándo/);
    expect(() => sentenciasCancelacionGasto(plan({ solicitudCancelacion: { marca: MARCA, renglones: -1 } }))).toThrow(/renglones/);
  });
});
