// Sin `import ... from 'vitest'`: la config usa `globals: true` (ver requisicion-oc.spec.ts).
import { MOTIVO_PEDIDO_REPETIDO, PEDIDO_REPETIDO_SQL, momentoMx, motivoPedidoRepetido } from './traspaso-repetido';

/**
 * `[PQ.198]` DT38 — el reintento de un traspaso no sale si alguien ya lo pidió en Kepler después de aprobarse.
 * Lo que se prueba aquí es lo puro: el momento como lo guarda Kepler, el motivo y los candados de la consulta.
 * La consulta contra un Kepler de verdad la cubre la prueba de base (`test-newdb-traspaso-no-ejecutado.js`).
 */
describe('[PQ.198] el momento de la aprobación, como lo guarda Kepler (fecha y hora de México)', () => {
  it('convierte de UTC a la hora de México (sin horario de verano desde 2022)', () => {
    expect(momentoMx('2026-12-17T21:05:00Z')).toEqual({ fecha: '2026-12-17', hora: '15:05' });
  });

  it('⛔ la medianoche es 00:00, nunca 24:00 (si no, la comparación de texto se va al día equivocado)', () => {
    expect(momentoMx('2026-12-18T06:00:00Z')).toEqual({ fecha: '2026-12-18', hora: '00:00' });
  });

  it('la madrugada UTC todavía es el día anterior en México', () => {
    expect(momentoMx('2026-12-18T03:30:00Z')).toEqual({ fecha: '2026-12-17', hora: '21:30' });
  });

  it('una fecha que no se entiende no inventa un momento', () => {
    expect(momentoMx('no-es-fecha')).toBeNull();
  });
});

describe('[PQ.198] el motivo nombra el pedido que frenó y qué repite', () => {
  const p = { folio: '0004321', dia: '17-12', hora: '16:20', skus: ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'] };

  it('empieza con el motivo fijo: con él la ficha ofrece «Mandar de todos modos»', () => {
    const m = motivoPedidoRepetido(p, 'Morelia Madero', 12);
    expect(m.startsWith(`${MOTIVO_PEDIDO_REPETIDO}: `)).toBe(true);
    expect(m).toContain('Morelia Madero tiene el pedido 0004321 (17-12 16:20)');
    expect(m).toContain('con 7 de sus 12 producto(s)');
    expect(m).toContain('«Mandar de todos modos»');
  });

  it('lista a lo más 5 productos y avisa que hay más', () => {
    expect(motivoPedidoRepetido(p, 'CEDIS', 7)).toContain('(A1, A2, A3, A4, A5, …)');
    expect(motivoPedidoRepetido({ ...p, skus: ['A1'] }, 'CEDIS', 7)).toContain('(A1)');
  });

  it('sin hora capturada no pinta una hora', () => {
    expect(motivoPedidoRepetido({ ...p, hora: '' }, 'CEDIS', 7)).toContain('(17-12)');
  });
});

describe('[PQ.198] los candados de la consulta del freno', () => {
  const sql = PEDIDO_REPETIDO_SQL.replace(/\s+/g, ' ');

  it('sólo pedidos de sucursal vivos al mismo destino', () => {
    expect(sql).toContain(`h.c2 = 'U' AND h.c3 = 'D' AND btrim(h.c4::text) = '40'`);
    expect(sql).toContain(`btrim(h.c10) = $2 AND btrim(coalesce(h.c43, '')) <> 'C'`);
  });

  it('⛔ el propio folio de la Suite no se cuenta como repetido (ése lo busca `yaEscrito`)', () => {
    expect(sql).toContain(`split_part(btrim(coalesce(h.c24, '')), ' ', 1) <> $5`);
  });

  it('⛔ capturado desde la aprobación; una hora vacía el mismo día cuenta como «después» (ante la duda, frena)', () => {
    expect(sql).toContain(`h.c68::date > $3::date OR (h.c68::date = $3::date AND (btrim(coalesce(h.c69, '')) = '' OR btrim(h.c69) >= $4))`);
  });

  it('con alguno de los productos, y acotada', () => {
    expect(sql).toContain('btrim(l.c8) = ANY($6::text[])');
    expect(sql).toMatch(/LIMIT 5\s*$/);
  });
});
