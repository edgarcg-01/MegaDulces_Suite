/**
 * `[NE.3.4]` R1 — el costo de nómina por sucursal y área. Cifras, claves y departamentos
 * inventados: este repositorio es público.
 */
import {
  CostoInvalido,
  costoDeNomina,
  llaveDeCelda,
  personasDeCelda,
  vigenteEn,
  type AsignacionDeDepartamento,
  type MovimientoConRecibo,
  type ConceptoClasificado,
  type MovimientoDeCosto,
} from './costo-de-nomina';

const mov = (over: Partial<MovimientoDeCosto> = {}): MovimientoDeCosto => ({
  employeeCode: 'E1',
  fecha: '2026-03-06',
  department: 'Depto Uno',
  departmentSource: 'recibo',
  conceptNumber: 1,
  conceptKind: 'P',
  concept: 'Sueldo',
  amount: '1000.00',
  ...over,
});

const asig = (over: Partial<AsignacionDeDepartamento> = {}): AsignacionDeDepartamento => ({
  departmentName: 'Depto Uno',
  branchCode: '01',
  areaCode: 'telemarketing',
  source: 'confirmado',
  validFrom: '2026-01-01',
  validTo: null,
  ...over,
});

const conc = (n: number, costClass: ConceptoClasificado['costClass'], over: Partial<ConceptoClasificado> = {}): ConceptoClasificado => ({
  conceptNumber: n,
  costClass,
  source: 'confirmado',
  validFrom: '2026-01-01',
  validTo: null,
  ...over,
});

const CONCEPTOS = [conc(7, 'cuota_patronal'), conc(90, 'cuota_patronal'), conc(96, 'subtotal')];

/** La invariante de la ley 4: la suma de las celdas es el total, al centavo. */
function cuadra(r: ReturnType<typeof costoDeNomina>): void {
  expect(r.celdas.reduce((s, c) => s + c.total, 0n)).toBe(r.total);
  expect(r.percepciones + r.cuotas).toBe(r.total);
  for (const c of r.celdas) expect(c.percepciones + c.cuotas).toBe(c.total);
}

describe('[NE.3.4] costoDeNomina', () => {
  it('suma percepciones y cuotas patronales en la celda de su sucursal y área', () => {
    const r = costoDeNomina(
      [
        mov({ amount: '1000.10' }),
        mov({ conceptNumber: 7, conceptKind: 'O', concept: 'Enf. y Mat.', amount: '200.05' }),
        mov({ conceptNumber: 90, conceptKind: 'O', concept: '2% estatal', amount: '20.00' }),
      ],
      [asig()],
      CONCEPTOS,
    );
    expect(r.celdas).toHaveLength(1);
    expect(r.celdas[0]).toMatchObject({
      mes: '2026-03', branchCode: '01', areaCode: 'telemarketing', asignacion: 'confirmado',
      percepciones: 100010n, cuotas: 22005n, total: 122015n, personas: 1,
    });
    expect(r.usaPropuestas).toBe(false);
    expect(r.hayConceptosSinClasificar).toBe(false);
    cuadra(r);
  });

  it('un subtotal NO suma: se reporta aparte (sumarlo duplicaría el IMSS)', () => {
    const r = costoDeNomina(
      [
        mov({ conceptNumber: 7, conceptKind: 'O', concept: 'Enf. y Mat.', amount: '300.00' }),
        mov({ conceptNumber: 96, conceptKind: 'O', concept: 'IMSS empresa', amount: '300.00' }),
      ],
      [asig()],
      CONCEPTOS,
    );
    expect(r.cuotas).toBe(30000n);
    expect(r.total).toBe(30000n);
    expect(r.aparte).toEqual([{ conceptNumber: 96, concept: 'IMSS empresa', costClass: 'subtotal', importe: 30000n }]);
    expect(r.hayConceptosSinClasificar).toBe(false);
    cuadra(r);
  });

  it('una obligación sin clasificar no se adivina: no suma y se declara', () => {
    const r = costoDeNomina(
      [mov(), mov({ conceptNumber: 55, conceptKind: 'O', concept: 'Nueva', amount: '50.00' })],
      [asig()],
      CONCEPTOS,
    );
    expect(r.total).toBe(100000n);
    expect(r.aparte).toEqual([{ conceptNumber: 55, concept: 'Nueva', costClass: null, importe: 5000n }]);
    expect(r.hayConceptosSinClasificar).toBe(true);
  });

  it('un departamento sin asignación cae en «sin asignar», no se pierde ni se reparte', () => {
    const r = costoDeNomina(
      [mov(), mov({ employeeCode: 'E2', department: 'Depto Nuevo', amount: '500.00' })],
      [asig()],
      CONCEPTOS,
    );
    expect(r.celdas).toHaveLength(2);
    const sin = r.celdas.find((c) => c.asignacion === 'sin_asignar');
    expect(sin).toMatchObject({ branchCode: null, areaCode: null, total: 50000n, personas: 1, departamentos: ['Depto Nuevo'] });
    expect(r.total).toBe(150000n);
    // «sin asignar» va al final del mes: lo asignado se lee primero y el pendiente queda a la vista.
    expect(r.celdas[r.celdas.length - 1].asignacion).toBe('sin_asignar');
    cuadra(r);
  });

  it('un departamento con asignación SIN sucursal ni área no se confunde con «sin asignar»', () => {
    const r = costoDeNomina(
      [mov({ department: 'Depto Raro' }), mov({ employeeCode: 'E2', department: 'Depto Nuevo' })],
      [asig({ departmentName: 'Depto Raro', branchCode: null, areaCode: null, source: 'propuesto' })],
      CONCEPTOS,
    );
    expect(r.celdas.map((c) => c.asignacion).sort()).toEqual(['propuesto', 'sin_asignar']);
  });

  it('sin departamento conocido, la celda lo dice', () => {
    const r = costoDeNomina([mov({ department: null, departmentSource: 'actual' })], [asig()], CONCEPTOS);
    expect(r.celdas[0]).toMatchObject({ asignacion: 'sin_asignar', departamentos: ['(sin departamento)'], personasSinRecibo: 1 });
  });

  it('la vigencia manda: el cambio de sucursal parte el año, con las dos puntas incluidas', () => {
    const asignaciones = [
      asig({ branchCode: '01', validTo: '2026-03-31' }),
      asig({ branchCode: '06', validFrom: '2026-04-01' }),
    ];
    const r = costoDeNomina(
      [mov({ fecha: '2026-03-31', amount: '10.00' }), mov({ fecha: '2026-04-01', amount: '20.00' })],
      asignaciones,
      CONCEPTOS,
    );
    expect(r.celdas.map((c) => [c.mes, c.branchCode, c.total])).toEqual([
      ['2026-03', '01', 1000n],
      ['2026-04', '06', 2000n],
    ]);
  });

  it('antes de que empiece la vigencia, el departamento no está asignado', () => {
    const r = costoDeNomina([mov({ fecha: '2025-12-26' })], [asig()], CONCEPTOS);
    expect(r.celdas[0].asignacion).toBe('sin_asignar');
  });

  it('la clase del concepto también tiene vigencia', () => {
    const conceptos = [conc(7, 'cuota_patronal', { validTo: '2026-06-30' }), conc(7, 'no_es_costo', { validFrom: '2026-07-01' })];
    const o = { conceptNumber: 7, conceptKind: 'O' as const, concept: 'Enf. y Mat.', amount: '100.00' };
    const r = costoDeNomina([mov({ ...o, fecha: '2026-06-30' }), mov({ ...o, fecha: '2026-07-03' })], [asig()], conceptos);
    expect(r.cuotas).toBe(10000n);
    expect(r.aparte).toEqual([{ conceptNumber: 7, concept: 'Enf. y Mat.', costClass: 'no_es_costo', importe: 10000n }]);
  });

  it('una propuesta se marca; una celda con una sola fila propuesta ya no es confirmada', () => {
    const r = costoDeNomina(
      [mov(), mov({ employeeCode: 'E2', department: 'Depto Dos' })],
      [asig(), asig({ departmentName: 'Depto Dos', source: 'propuesto' })],
      CONCEPTOS,
    );
    expect(r.celdas).toHaveLength(1);
    expect(r.celdas[0]).toMatchObject({ asignacion: 'propuesto', personas: 2, departamentos: ['Depto Dos', 'Depto Uno'] });
    expect(r.usaPropuestas).toBe(true);
  });

  it('una persona con varios conceptos cuenta una vez; la que no tuvo recibo se cuenta aparte', () => {
    const r = costoDeNomina(
      [
        mov(),
        mov({ conceptNumber: 7, conceptKind: 'O', concept: 'Enf. y Mat.', amount: '1.00' }),
        mov({ employeeCode: 'E2', departmentSource: 'actual' }),
      ],
      [asig()],
      CONCEPTOS,
    );
    expect(r.celdas[0]).toMatchObject({ personas: 2, personasSinRecibo: 1 });
  });

  it('un mes por la fecha del movimiento', () => {
    const r = costoDeNomina([mov({ fecha: '2026-01-30' }), mov({ fecha: '2026-02-06' })], [asig()], CONCEPTOS);
    expect(r.celdas.map((c) => c.mes)).toEqual(['2026-01', '2026-02']);
    cuadra(r);
  });

  it('dos vigencias que se tocan son un dato roto: revienta, no elige por RH', () => {
    expect(() => costoDeNomina([mov()], [asig(), asig({ branchCode: '06' })], CONCEPTOS)).toThrow(CostoInvalido);
  });

  it('un importe con más de dos decimales o una fecha mal escrita revientan', () => {
    expect(() => costoDeNomina([mov({ amount: '1.005' })], [asig()], CONCEPTOS)).toThrow(CostoInvalido);
    expect(() => costoDeNomina([mov({ fecha: '2026-3-6' })], [asig()], CONCEPTOS)).toThrow(CostoInvalido);
  });

  it('sin movimientos, todo en cero y sin celdas', () => {
    const r = costoDeNomina([], [asig()], CONCEPTOS);
    expect(r).toMatchObject({ celdas: [], total: 0n, aparte: [], usaPropuestas: false, hayConceptosSinClasificar: false });
  });

  it('vigenteEn incluye las dos puntas', () => {
    const v = { validFrom: '2026-01-01', validTo: '2026-01-31' };
    expect([vigenteEn(v, '2025-12-31'), vigenteEn(v, '2026-01-01'), vigenteEn(v, '2026-01-31'), vigenteEn(v, '2026-02-01')])
      .toEqual([false, true, true, false]);
  });
});

describe('[NE.3.4] personasDeCelda — la celda se recorre hasta la persona, la semana y el recibo', () => {
  const conR = (over: Partial<MovimientoConRecibo> = {}): MovimientoConRecibo => ({ ...mov(over), recibos: [], ...over });
  const movs: MovimientoConRecibo[] = [
    conR({ fecha: '2026-03-06', amount: '100.00', recibos: ['doc-a'] }),
    conR({ fecha: '2026-03-06', conceptNumber: 7, conceptKind: 'O', concept: 'Enf. y Mat.', amount: '10.00', recibos: ['doc-a'] }),
    conR({ fecha: '2026-03-06', conceptNumber: 96, conceptKind: 'O', concept: 'IMSS empresa', amount: '10.00', recibos: ['doc-a'] }),
    conR({ fecha: '2026-03-13', amount: '200.00', recibos: ['doc-c', 'doc-b'] }),
    conR({ employeeCode: 'E2', fecha: '2026-03-13', amount: '500.00', departmentSource: 'actual' }),
    conR({ employeeCode: 'E3', fecha: '2026-03-13', department: 'Depto Nuevo', amount: '70.00' }),
    conR({ employeeCode: 'E1', fecha: '2026-04-03', amount: '999.00' }),
  ];

  it('las personas de cada celda suman exactamente la celda', () => {
    const tablero = costoDeNomina(movs, [asig()], CONCEPTOS);
    for (const c of tablero.celdas) {
      const ps = personasDeCelda(movs, [asig()], CONCEPTOS, llaveDeCelda(c.mes, c.branchCode, c.areaCode, c.asignacion === 'sin_asignar'));
      expect(ps.reduce((t, p) => t + p.total, 0n)).toBe(c.total);
      expect(ps).toHaveLength(c.personas);
    }
  });

  it('agrupa por persona y semana, sin el subtotal, con sus recibos y del mayor al menor', () => {
    const ps = personasDeCelda(movs, [asig()], CONCEPTOS, llaveDeCelda('2026-03', '01', 'telemarketing', false));
    expect(ps.map((p) => [p.employeeCode, p.total])).toEqual([['E2', 50000n], ['E1', 31000n]]);
    const e1 = ps[1];
    expect(e1.semanas).toEqual([
      { fecha: '2026-03-06', department: 'Depto Uno', departmentSource: 'recibo', percepciones: 10000n, cuotas: 1000n, total: 11000n, recibos: ['doc-a'] },
      { fecha: '2026-03-13', department: 'Depto Uno', departmentSource: 'recibo', percepciones: 20000n, cuotas: 0n, total: 20000n, recibos: ['doc-b', 'doc-c'] },
    ]);
    expect(ps[0].semanas[0]).toMatchObject({ departmentSource: 'actual', recibos: [] });
  });

  it('la celda «sin asignar» es otra llave, aunque coincidan mes, sucursal y área vacías', () => {
    const sin = personasDeCelda(movs, [asig()], CONCEPTOS, llaveDeCelda('2026-03', null, null, true));
    expect(sin.map((p) => p.employeeCode)).toEqual(['E3']);
    expect(personasDeCelda(movs, [asig()], CONCEPTOS, llaveDeCelda('2026-03', null, null, false))).toEqual([]);
  });
});
