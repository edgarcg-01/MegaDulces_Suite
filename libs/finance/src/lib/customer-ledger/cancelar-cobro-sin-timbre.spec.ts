
import { planCancelacionSinTimbre, referenciaSinTimbre, type CobroSinTimbreVivo } from './cancelar-cobro-sin-timbre';

/** El testigo: `08/U-A-7/0000667` tal como quedó en Kepler el 2026-12-10 (medido con el administrador, sólo lectura). */
const vivo = (): CobroSinTimbreVivo => ({
  estatus: 'N', capturista: 'SUITE', referencia: 'SUITE-R0-C2023-1049', total: 5594.63, kdue: 1,
  aplicaciones: [{ c8: 'D', c9: 8, c10: 1, c11: '0001049', c12: 5594.63 }],
  poliza: [
    { tabla: 'kdc22612', poliza: 126, cuenta: '102', ca: 'C', importe: 5594.63 },
    { tabla: 'kdc22612', poliza: 126, cuenta: '115', ca: 'A', importe: 5594.63 },
  ],
  fichas: [{ uuid: '', sello: '' }],
});
const pedido = { folio: '0000667', referencia: 'SUITE-R0-C2023-1049', hoy: '2026-12-10' };

describe('planCancelacionSinTimbre [CC.38]', () => {
  it('el cobro de R0 se cancela: la factura recupera lo aplicado y kdc126 resta la póliza', () => {
    const r = planCancelacionSinTimbre(vivo(), pedido);
    expect(r).toEqual({
      ok: true,
      plan: {
        tabla: 'kdc22612', poliza: 126, mes: 12, total: 5594.63, renglonesPoliza: 2, aplicaciones: 1,
        documentos: [{ tipo: 8, serie: 1, folio: '0001049', aplicado: 5594.63 }],
        kdc126: [{ cuenta: '102', cargo: 5594.63, abono: 0 }, { cuenta: '115', cargo: 0, abono: 5594.63 }],
      },
    });
  });

  it('⛔ una ficha con folio fiscal NO se cancela aquí: es un CFDI vivo', () => {
    const v = { ...vivo(), fichas: [{ uuid: 'b2d7b1fa-f752-433d-aebc-af3bd50a8ce8', sello: 'x' }] };
    const r = planCancelacionSinTimbre(v, pedido);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toMatch(/CFDI vivo/);
  });

  it('⛔ con sello y sin UUID tampoco', () => {
    const r = planCancelacionSinTimbre({ ...vivo(), fichas: [{ uuid: '', sello: 'abc' }] }, pedido);
    expect(r.ok).toBe(false);
  });

  it('⛔ lo que capturó una persona no se toca', () => {
    const r = planCancelacionSinTimbre({ ...vivo(), capturista: '0CYC' }, pedido);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toMatch(/no la Suite/);
  });

  it('⛔ otra referencia no se toca (no basta con que sea de la Suite)', () => {
    expect(planCancelacionSinTimbre({ ...vivo(), referencia: 'SUITE-OTRO' }, pedido).ok).toBe(false);
    expect(planCancelacionSinTimbre(vivo(), { ...pedido, referencia: '' }).ok).toBe(false);
  });

  it('ya cancelado se dice, no se repite', () => {
    expect(planCancelacionSinTimbre({ ...vivo(), estatus: 'C' }, pedido)).toEqual({
      ok: false, yaCancelado: true, motivo: 'El U-A-7 0000667 ya está cancelado en Kepler.',
    });
  });

  it('⛔ si lo aplicado no es su total, o la póliza no cuadra, no se cancela', () => {
    const v1 = vivo(); v1.aplicaciones[0].c12 = 5000;
    expect(planCancelacionSinTimbre(v1, pedido).ok).toBe(false);
    const v2 = vivo(); v2.poliza[1].importe = 5594.62;
    expect(planCancelacionSinTimbre(v2, pedido).ok).toBe(false);
    const v3 = vivo(); v3.poliza[1].cuenta = '120';
    expect(planCancelacionSinTimbre(v3, pedido).ok).toBe(false);
  });

  it('⛔ una póliza de otro año no se resta de kdc126', () => {
    const v = vivo(); v.poliza = v.poliza.map((p) => ({ ...p, tabla: 'kdc22512' }));
    expect(planCancelacionSinTimbre(v, pedido).ok).toBe(false);
  });

  it('⛔ dos fichas, o dos renglones de cartera, no son lo que deja el escritor', () => {
    expect(planCancelacionSinTimbre({ ...vivo(), fichas: [{ uuid: '', sello: '' }, { uuid: '', sello: '' }] }, pedido).ok).toBe(false);
    expect(planCancelacionSinTimbre({ ...vivo(), kdue: 2 }, pedido).ok).toBe(false);
  });

  it('la referencia de cancelación cabe en kdm1.c11', () => {
    expect(referenciaSinTimbre('0000667')).toBe('SIN TIMBRE 0000667');
    expect(referenciaSinTimbre('0000667').length).toBeLessThanOrEqual(20);
  });
});
