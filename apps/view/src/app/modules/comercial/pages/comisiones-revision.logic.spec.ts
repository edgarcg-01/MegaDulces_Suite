import type { RevisionDeCorridaRD, RevisionRD } from '../comercial.service';
import { estadoRevision, motivoValido, revisionDe, revisionesAnteriores, revisoYo } from './comisiones-revision.logic';

const fila = (p: Partial<RevisionRD>): RevisionRD => ({
  id: 'a', run_id: 'r1', verdict: 'visto_bueno', note: null, total_a_pagar: 89626.18, total_neto: null,
  created_at: '2026-12-21T10:00:00.000000', created_by: 'ale', created_by_name: 'Alejandra Oblea', ...p,
});
const rev = (vigente: RevisionRD | null, historial: RevisionRD[] = vigente ? [vigente] : []): RevisionDeCorridaRD =>
  ({ run_id: 'r1', run_status: 'borrador', vigente, historial });

describe('[RD.C3.14] la revisión de Prevención en la quincena', () => {
  it('sin leer todavía, no se afirma nada (ni «sin revisar»)', () => {
    expect(estadoRevision(null, 'r1')).toBe('sin_leer');
  });

  it('⛔ la respuesta de OTRA corrida (llegó tarde) no se usa para ésta', () => {
    expect(estadoRevision({ ...rev(fila({})), run_id: 'r0' }, 'r1')).toBe('sin_leer');
    expect(revisionDe({ ...rev(fila({})), run_id: 'r0' }, 'r1')).toBeNull();
  });

  it('sin revisión, con visto bueno y devuelta', () => {
    expect(estadoRevision(rev(null), 'r1')).toBe('sin_revisar');
    expect(estadoRevision(rev(fila({})), 'r1')).toBe('visto_bueno');
    expect(estadoRevision(rev(fila({ verdict: 'devuelta', note: 'la 505 sin chofer' })), 'r1')).toBe('devuelta');
  });

  it('cuenta las revisiones que quedaron de una corrida anterior', () => {
    const r = rev(null, [fila({ run_id: 'vieja' }), fila({ id: 'b', run_id: 'vieja' })]);
    expect(revisionesAnteriores(r, 'r1')).toBe(2);
    expect(revisionesAnteriores(rev(fila({})), 'r1')).toBe(0);
  });

  it('quien dio el visto bueno no aprueba; otra persona sí', () => {
    expect(revisoYo(rev(fila({})), 'r1', 'ale')).toBe(true);
    expect(revisoYo(rev(fila({})), 'r1', 'guillermo')).toBe(false);
    // Una devuelta no es «revisó yo» para efectos de aprobar: no hay nada que aprobar.
    expect(revisoYo(rev(fila({ verdict: 'devuelta', note: 'xxxxx' })), 'r1', 'ale')).toBe(false);
    expect(revisoYo(rev(fila({})), 'r1', null)).toBe(false);
  });

  it('el motivo de devolver pide lo mismo que el servidor', () => {
    expect(motivoValido('  mal ')).toBe(false);
    expect(motivoValido('la 505 sin chofer')).toBe(true);
    expect(motivoValido('x'.repeat(1001))).toBe(false);
  });
});
