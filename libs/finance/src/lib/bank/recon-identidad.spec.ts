import { cargosEnDisputa, indexarDocumentos, llaveDocumento, pareosPorIdentidad,
         type DocumentoDelMotor, type IdentidadConocida, type MovimientoDelMotor } from './recon-identidad';

/**
 * `[CB.62.7]` Cada candado con su prueba NEGATIVA (regla 12): se rompe a propósito y se verifica el rojo. Un
 * candado que nunca se vio fallar es una intención.
 */

const mov = (id: string, amount: number, dir: 'in' | 'out' = 'out'): [string, MovimientoDelMotor] => [id, { id, amount, dir }];
const doc = (sucursal: string, folio: string, importe: number, used = false): DocumentoDelMotor =>
  ({ sucursal, doc_tipo: 'X-D-26', folio, importe, used });
const conocida = (movimiento: string, folio: string, importe: number, sucursal = '01'): IdentidadConocida =>
  ({ movimiento, sucursal, doc_tipo: 'X-D-26', folio, importe });

describe('[CB.62.7] pareosPorIdentidad — lo que la Suite escribió no se vuelve a adivinar', () => {
  it('fija el par cuando el cargo, el pago y el importe coinciden', () => {
    const r = pareosPorIdentidad([conocida('mv-1', '0000250', 18.36)], new Map([mov('mv-1', 18.36)]), [doc('01', '0000250', 18.36)]);
    expect(r.no_fijadas).toEqual([]);
    expect(r.fijar).toHaveLength(1);
    expect(r.fijar[0].movimiento).toBe('mv-1');
    expect(r.fijar[0].documento.folio).toBe('0000250');
  });

  it('fija varios y no se estorban entre sí', () => {
    const r = pareosPorIdentidad(
      [conocida('mv-1', '0000250', 18.36), conocida('mv-2', '0000251', 2.94)],
      new Map([mov('mv-1', 18.36), mov('mv-2', 2.94)]),
      [doc('01', '0000250', 18.36), doc('01', '0000251', 2.94)],
    );
    expect(r.fijar.map((f) => f.movimiento)).toEqual(['mv-1', 'mv-2']);
    expect(r.no_fijadas).toEqual([]);
  });

  it('devuelve el objeto VIVO del pool: quien llama le pone `used` y así el greedy ya no lo ve', () => {
    const vivo = doc('01', '0000250', 18.36);
    const r = pareosPorIdentidad([conocida('mv-1', '0000250', 18.36)], new Map([mov('mv-1', 18.36)]), [vivo]);
    expect(r.fijar[0].documento).toBe(vivo);
  });

  // ── Las negativas: cada candado roto a propósito ──────────────────────────────────────────

  it('NO fija si el cargo del banco no está en la corrida, y dice por qué', () => {
    const r = pareosPorIdentidad([conocida('mv-ausente', '0000250', 18.36)], new Map(), [doc('01', '0000250', 18.36)]);
    expect(r.fijar).toEqual([]);
    expect(r.no_fijadas[0].motivo).toMatch(/no está entre los renglones/);
  });

  it('NO fija si el pago todavía no llega al feed de tesorería', () => {
    const r = pareosPorIdentidad([conocida('mv-1', '0000250', 18.36)], new Map([mov('mv-1', 18.36)]), []);
    expect(r.fijar).toEqual([]);
    expect(r.no_fijadas[0].motivo).toMatch(/feed de tesorería/);
  });

  it('⛔ NO fija si alguien cambió el importe del pago en Kepler: afirmarlo sería mentir', () => {
    const r = pareosPorIdentidad([conocida('mv-1', '0000250', 18.36)], new Map([mov('mv-1', 18.36)]), [doc('01', '0000250', 18.35)]);
    expect(r.fijar).toEqual([]);
    expect(r.no_fijadas[0].motivo).toMatch(/vale 18\.35 en Kepler y la Suite escribió 18\.36/);
  });

  it('⛔ NO fija si el cargo del banco ya no vale lo que se pagó', () => {
    const r = pareosPorIdentidad([conocida('mv-1', '0000250', 18.36)], new Map([mov('mv-1', 20)]), [doc('01', '0000250', 18.36)]);
    expect(r.fijar).toEqual([]);
    expect(r.no_fijadas[0].motivo).toMatch(/cargo del banco vale 20\.00/);
  });

  it('NO fija un pago que otra corrida ya apartó (candado entre periodos)', () => {
    const r = pareosPorIdentidad([conocida('mv-1', '0000250', 18.36)], new Map([mov('mv-1', 18.36)]), [doc('01', '0000250', 18.36, true)]);
    expect(r.fijar).toEqual([]);
    expect(r.no_fijadas[0].motivo).toMatch(/apartado por otra corrida/);
  });

  it('⛔ dos pagos que dicen venir del mismo cargo: no se fija NINGUNO, gane quien gane el orden', () => {
    const conocidas = [conocida('mv-1', '0000250', 18.36), conocida('mv-1', '0000251', 18.36)];
    const movimientos = new Map([mov('mv-1', 18.36)]);
    const documentos = [doc('01', '0000250', 18.36), doc('01', '0000251', 18.36)];
    expect(pareosPorIdentidad(conocidas, movimientos, documentos).fijar).toEqual([]);
    // Y al revés da lo mismo: el orden de la lista no decide una identidad.
    expect(pareosPorIdentidad([...conocidas].reverse(), movimientos, documentos).fijar).toEqual([]);
  });

  it('⛔ un folio repetido en el feed NO elige al último: no se fija y lo dice', () => {
    const r = pareosPorIdentidad(
      [conocida('mv-1', '0000250', 18.36)],
      new Map([mov('mv-1', 18.36)]),
      [doc('01', '0000250', 18.36), doc('01', '0000250', 99)],
    );
    expect(r.fijar).toEqual([]);
    expect(r.no_fijadas[0].motivo).toMatch(/más de una vez en el feed/);
  });

  it('la MISMA pareja repetida (reintento de la bitácora) fija una sola vez, sin disputa', () => {
    const r = pareosPorIdentidad(
      [conocida('mv-1', '0000250', 18.36), conocida('mv-1', '0000250', 18.36)],
      new Map([mov('mv-1', 18.36)]),
      [doc('01', '0000250', 18.36)],
    );
    expect(r.fijar).toHaveLength(1);
    expect(r.no_fijadas[0].motivo).toMatch(/ya quedó fijado en esta corrida/);
  });

  it('la sucursal es parte de la identidad: el mismo folio en otra plaza no casa', () => {
    const r = pareosPorIdentidad([conocida('mv-1', '0000250', 18.36, '08')], new Map([mov('mv-1', 18.36)]), [doc('01', '0000250', 18.36)]);
    expect(r.fijar).toEqual([]);
    expect(r.no_fijadas[0].motivo).toMatch(/feed de tesorería/);
  });

  it('sin identidades conocidas no fija nada y no inventa motivos', () => {
    expect(pareosPorIdentidad([], new Map([mov('mv-1', 1)]), [doc('01', '0000250', 1)])).toEqual({ fijar: [], no_fijadas: [] });
  });
});

describe('indexarDocumentos', () => {
  it('una llave repetida se marca ambigua y SALE del índice (no gana el último)', () => {
    const { porLlave, ambiguas } = indexarDocumentos([doc('01', 'F1', 10), doc('01', 'F1', 20), doc('01', 'F2', 30)]);
    expect(Array.from(ambiguas)).toEqual([llaveDocumento({ sucursal: '01', doc_tipo: 'X-D-26', folio: 'F1' })]);
    expect(porLlave.has(llaveDocumento({ sucursal: '01', doc_tipo: 'X-D-26', folio: 'F1' }))).toBe(false);
    expect(porLlave.get(llaveDocumento({ sucursal: '01', doc_tipo: 'X-D-26', folio: 'F2' }))?.importe).toBe(30);
  });
});

describe('cargosEnDisputa', () => {
  it('nombra el cargo que dos documentos distintos reclaman', () => {
    const d = cargosEnDisputa([conocida('mv-1', '0000250', 1), conocida('mv-1', '0000251', 1), conocida('mv-2', '0000252', 1)]);
    expect(Array.from(d)).toEqual(['mv-1']);
  });

  it('la misma pareja repetida NO es disputa', () => {
    expect(cargosEnDisputa([conocida('mv-1', '0000250', 1), conocida('mv-1', '0000250', 1)]).size).toBe(0);
  });
});
