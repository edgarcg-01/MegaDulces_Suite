// Sin `import ... from 'vitest'`: la config usa `globals: true`.
import { MOTIVO_NO_SE_SABE, MOTIVO_PEDIDO_REPETIDO, MOTIVO_TOPE_DIARIO } from '@megadulces/contracts';
import { bannerKepler, porQueNoSalio, surteDe, venceTraspaso } from './requisicion-en-kepler';
import type { RequisitionDetail } from './compras.service';

/**
 * `[PQ.198]` El aviso de la ficha de un traspaso aprobado que no ha salido: por qué, con el nombre de quien
 * surte, cuándo se cierra solo y, si lo frenó lo ya pedido, «Mandar de todos modos» en lugar de «Reintentar».
 */
const base = {
  estado: 'approved', source_type: 'branch', kepler_folio: null, kepler_error: null,
  source_warehouse_code: '04', source_warehouse_name: 'Morelia Abastos',
  approved_at: '2026-12-17T18:00:00Z', created_at: '2026-12-17T17:00:00Z', ya_en_kepler: null,
} as unknown as RequisitionDetail;
const tr = (x: Partial<RequisitionDetail> = {}) => ({ ...base, ...x } as RequisitionDetail);
const bk = (x: Partial<RequisitionDetail> = {}) => bannerKepler(tr(x), 'Aprobada')!;
const REPETIDO = `${MOTIVO_PEDIDO_REPETIDO}: después de aprobarse, Morelia Abastos tiene el pedido 0001234 (2026-12-17 10:05) para esta sucursal con 2 de sus 9 producto(s) (70056, 70057). No se manda para no pedirlo dos veces; si de verdad falta, «Mandar de todos modos».`;

describe('[PQ.198] ficha — el traspaso aprobado que no ha salido', () => {
  it('frenado por lo ya pedido: se puede mandar de todos modos, no reintentar', () => {
    const b = bk({ kepler_error: REPETIDO });
    expect(b.forzable).toBe(true);
    expect(b.reintentable).toBe(false);
    expect(b.texto).toContain('pedido 0001234');
    expect(b.texto).toContain('Si no sale antes de que termine el vie 18 de dic, se cierra solo.');
  });

  it('NEGATIVA: un error de escritura se reintenta y NO ofrece mandar de todos modos', () => {
    const b = bk({ kepler_error: 'Kepler (sucursal 04) no conoce el producto 70056' });
    expect(b.forzable).toBeFalsy();
    expect(b.reintentable).toBe(true);
    expect(b.texto).toMatch(/^No se pudo escribir en Kepler: Kepler \(sucursal 04\) no conoce el producto 70056/);
  });

  it('⭐ el motivo sin punto final se cierra antes del día del cierre (prueba visual del 17-dic, RQ-2026-04904)', () => {
    const b = bk({ kepler_error: 'El factor de caja de la Suite no coincide con la ficha de Kepler: no se escribe: la cantidad en unidad base saldría distinta' });
    expect(b.texto).toContain('saldría distinta. Si no sale antes de que termine el vie 18 de dic');
    // NEGATIVA: el que ya trae punto no queda con dos
    expect(bk({ kepler_error: 'Kepler no conoce el producto 70056.' }).texto).not.toContain('..');
  });

  it('el tope dice el nombre de quien surte, no su número', () => {
    const b = bk({ kepler_error: `${MOTIVO_TOPE_DIARIO} 04 alcanzado: 5 de 5 pedidos de traspaso hoy` });
    expect(b.texto).toContain('Morelia Abastos ya recibió hoy los traspasos que permite su tope diario');
    expect(b.texto).not.toMatch(/servidor 04|\b04\b/);
    expect(b.forzable).toBeFalsy();
  });

  it('sin motivo todavía: se está mandando (no «Se aprobó en lote, o la integración está apagada»)', () => {
    const b = bk();
    expect(b.texto).toMatch(/^Todavía no sale a Kepler: se está mandando\./);
    expect(b.texto).not.toContain('Se aprobó en lote');
  });

  it('«no se sabe» dice que se le pregunta a Kepler antes de volver a mandarlo', () => {
    expect(bk({ kepler_error: `${MOTIVO_NO_SE_SABE} (falló al confirmar: se cortó)` }).texto).toContain('se le pregunta a Kepler');
  });

  it('NEGATIVA: una compra aprobada sin folio sigue con el aviso de siempre (no entra al de traspasos)', () => {
    const b = bannerKepler(tr({ source_type: 'supplier', kepler_error: REPETIDO }), 'Aprobada')!;
    expect(b.forzable).toBeFalsy();
    expect(b.texto).not.toContain('se cierra solo');
  });

  it('NEGATIVA: un traspaso con folio ya no dice cuándo se cierra', () => {
    expect(venceTraspaso(tr({ kepler_folio: '0000077' }))).toBe('');
    expect(venceTraspaso(tr({ estado: 'cancelled' }))).toBe('');
    // sin fecha de aprobación, cuenta desde que se creó
    expect(venceTraspaso(tr({ approved_at: null }))).toContain('vie 18 de dic');
  });
});

describe('[PQ.198] «Lo pedido» — por qué no salió, en una frase', () => {
  it('cada causa nombra a quien surte donde importa', () => {
    expect(porQueNoSalio('repetido', 'Canindo', REPETIDO)).toBe('Canindo ya tiene un pedido con estos productos: decide en su ficha');
    expect(porQueNoSalio('tope', 'Canindo', null)).toContain('Canindo ya recibió hoy');
    expect(porQueNoSalio('sin_conexion', 'Canindo', null)).toBe('El Kepler de Canindo no contestó');
    expect(porQueNoSalio('por_enviar', 'Canindo', null)).toBe('Se está mandando');
  });
  it('un error se dice completo: es lo que hay que arreglar', () => {
    expect(porQueNoSalio('error', 'Canindo', 'Kepler no conoce el producto 70056')).toBe('Kepler no conoce el producto 70056');
  });
  it('quien surte, por nombre; sin nombre, por el código traducido; sin nada, no inventa', () => {
    expect(surteDe({ source_warehouse_name: 'Canindo', source_warehouse_code: '08' })).toBe('Canindo');
    expect(surteDe({ source_warehouse_name: null, source_warehouse_code: '00' })).not.toBe('00');
    expect(surteDe({ source_warehouse_name: null, source_warehouse_code: null })).toBe('quien surte');
  });
});
