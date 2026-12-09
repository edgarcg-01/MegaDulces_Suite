// Sin `import ... from 'vitest'`: la config usa `globals: true`.
import { avisoVigencia, cambioDelMonto, CAMBIO_QUE_FRENA } from './requisicion-vigencia';
import type { RequisitionVigencia } from './compras.service';

/**
 * `[PQ.175]` El aviso de costos vigentes no dice «aprobar está frenado» donde no lo está.
 * La regla del servidor (`approve()`, `[PQ.26]` D2): arriba de 5 % del monto se frena; 5 % o menos se
 * pone al día sola y se aprueba.
 */
const money = (n: number) => `$${Math.round(n)}`;
const vig = (x: Partial<RequisitionVigencia> = {}): RequisitionVigencia => ({
  renglones: 10, medibles: 10, movidos: 3, sin_medir: 0, monto_capturado: 1000, monto_hoy: 1030, delta: 30, vigente: false, ...x,
});

describe('[PQ.175] costos vigentes: el aviso dice lo que de verdad pasa', () => {
  it('⭐ pendiente que se movió 5 % o menos: se pone al día sola al aprobar, sin pedir nada y sin color de alerta', () => {
    const a = avisoVigencia({ estado: 'pending_approval', vigencia: vig(), dias: 3 }, money)!;
    expect(a.texto).toContain('Al aprobarla se pone al día sola.');
    expect(a.texto).toContain('(3.0 %)');
    expect(a.texto).toContain('sin impuestos');
    expect(a.tono).toBe('gris');
    expect(a.texto).not.toMatch(/recalcula/i);
  });

  it('pendiente que se movió más de 5 %: recalcular antes de aprobar', () => {
    const a = avisoVigencia({ estado: 'pending_approval', vigencia: vig({ monto_hoy: 1100, delta: 100 }) }, money)!;
    expect(a.tono).toBe('mal');
    expect(a.texto).toContain('Recalcula antes de aprobar: arriba de 5 % no se aprueba sola.');
  });

  it('sin monto capturado el servidor frena igual (cambio = 100 %)', () => {
    expect(cambioDelMonto({ monto_capturado: 0, monto_hoy: 50 })).toBe(1);
    expect(avisoVigencia({ estado: 'pending_approval', vigencia: vig({ monto_capturado: 0, monto_hoy: 50 }) }, money)!.tono).toBe('mal');
  });

  it('la frontera es la del servidor: 5 % exacto no frena', () => {
    expect(CAMBIO_QUE_FRENA).toBe(0.05);
    expect(avisoVigencia({ estado: 'pending_approval', vigencia: vig({ monto_hoy: 1050 }) }, money)!.tono).toBe('gris');
    expect(avisoVigencia({ estado: 'pending_approval', vigencia: vig({ monto_hoy: 1051 }) }, money)!.tono).toBe('mal');
  });

  it('⭐ aprobada que espera Kepler: no habla de aprobar, dice con qué costo sale', () => {
    const a = avisoVigencia({ estado: 'approved', vigencia: vig({ monto_hoy: 1200 }), kepler_folio: null, oc_folio: null }, money)!;
    expect(a.texto).toContain('Sale a Kepler con el costo capturado');
    expect(a.texto).not.toMatch(/aprobar/i);
  });

  it('NEGATIVA: ningún caso dice «aprobar está frenado»', () => {
    for (const estado of ['pending_approval', 'approved']) {
      for (const v of [vig(), vig({ monto_hoy: 2000 }), vig({ vigente: true }), vig({ vigente: null })]) {
        expect(avisoVigencia({ estado, vigencia: v }, money)?.texto ?? '').not.toContain('aprobar está frenado');
      }
    }
  });

  it('aprobada ya en Kepler, ligada a una OC o frenada por duplicada: no hay aviso (recalcular no cambia ninguna OC)', () => {
    expect(avisoVigencia({ estado: 'approved', vigencia: vig(), kepler_folio: '0003143' }, money)).toBeNull();
    expect(avisoVigencia({ estado: 'approved', vigencia: vig(), oc_folio: '0007580' }, money)).toBeNull();
    expect(avisoVigencia({ estado: 'approved', vigencia: vig(), ya_en_kepler: [{}] }, money)).toBeNull();
    expect(avisoVigencia({ estado: 'ordered', vigencia: vig() }, money)).toBeNull();
  });

  it('sin costo de hoy para comparar se dice con un estado, sin explicar el sistema', () => {
    const a = avisoVigencia({ estado: 'pending_approval', vigencia: vig({ vigente: null }), dias: 40 }, money)!;
    expect(a.texto).toBe('Sin costo de hoy para comparar en sus 10 renglones · 40 día(s) parada.');
    expect(a.tono).toBe('gris');
  });

  it('el componente y la bandeja delegan aquí (una sola regla)', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const ficha = readFileSync(join(__dirname, 'pages', 'compras-requisicion-detalle.component.ts'), 'utf8');
    expect(ficha).toContain('return avisoVigencia(r, (n) => this.money(n));');
    expect(ficha).not.toContain('aprobar está frenado hasta entonces');
    const bandeja = readFileSync(join(__dirname, 'pages', 'compras-requisiciones.component.ts'), 'utf8');
    expect(bandeja).toContain('avisoVigencia({ ...r, dias: null }');
    expect(bandeja).not.toContain('Abrí la requisición');
  });
});
