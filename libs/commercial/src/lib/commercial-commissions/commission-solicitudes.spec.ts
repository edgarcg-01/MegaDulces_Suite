import { agruparTecleadas, type FilaTecleada } from './commission-solicitudes.service';

const fila = (p: Partial<FilaTecleada>): FilaTecleada => ({
  proof_id: 'a', folio_solicitud: '0000010', sucursal: '06', status: 'validada',
  created_at: '2026-01-03T10:00:00', comentarios: null, importe: '300.00',
  kepler_expense_folio: null, kepler_expense_status: null,
  line_no: 1, amount: '100.00', project_code: 'P', department_code: 'D', ...p,
});

describe('[RD.C2.4] agruparTecleadas', () => {
  it('junta los renglones de cada solicitud en el orden en que se capturaron, no en el que llegan', () => {
    const out = agruparTecleadas([
      fila({ line_no: 3, amount: '30.00' }),
      fila({ line_no: 1, amount: '10.00' }),
      fila({ line_no: 2, amount: '20.00' }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].renglones.map((r) => r.line_no)).toEqual([1, 2, 3]);
    expect(out[0].renglones.map((r) => r.amount)).toEqual([10, 20, 30]);
  });

  it('convierte los numeric que llegan como texto: sumar texto concatena', () => {
    const [s] = agruparTecleadas([fila({ importe: '1234.50', amount: '1234.50' })]);
    expect(s.importe).toBe(1234.5);
    expect(s.renglones[0].amount + 0.5).toBe(1235);
  });

  it('no inventa importe cuando la cabecera no lo trae', () => {
    const [s] = agruparTecleadas([fila({ importe: null })]);
    expect(s.importe).toBeNull();
  });

  it('separa solicitudes por proof_id y las ordena por sucursal y folio; sin folio al final', () => {
    const out = agruparTecleadas([
      fila({ proof_id: 'x', sucursal: '06', folio_solicitud: '0000020' }),
      fila({ proof_id: 'y', sucursal: '01', folio_solicitud: null, status: 'rechazada' }),
      fila({ proof_id: 'z', sucursal: '01', folio_solicitud: '0000005' }),
    ]);
    expect(out.map((s) => s.proof_id)).toEqual(['z', 'y', 'x']);
  });

  it('sin filas, sin solicitudes', () => {
    expect(agruparTecleadas([])).toEqual([]);
  });
});
