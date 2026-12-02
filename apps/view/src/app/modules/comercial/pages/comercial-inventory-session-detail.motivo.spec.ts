import { readFileSync } from 'fs';
import { join } from 'path';
import {
  MOTIVO_MINIMO_PANTALLA,
  faltanAlMotivo,
  faseCambioConElPanelAbierto,
} from './comercial-inventory-session-detail.component';

/**
 * `[ICR.T0]` — **«Avanzar igual» y «Cancelar folio» piden el motivo y lo MANDAN.**
 *
 * El detalle del folio mandaba `{ forzar: true }` sin porqué y llamaba
 * `inventoryCancelCount(countId)` sin `reason`, aunque el flujo documentado dice «con el motivo
 * registrado». Ahora las dos decisiones abren un solo diálogo: foco en el campo, Enter confirma,
 * el botón se apaga hasta que el motivo alcanza. El servidor exige y guarda el motivo
 * (`inventory-motivo-y-reparto.it.spec.ts`); acá se fija la parte de la pantalla.
 */
describe('ICR.T0 · cuánto le falta al motivo', () => {
  it('el mínimo de la pantalla es 10 (el mismo que exige el servidor para avanzar)', () => {
    expect(MOTIVO_MINIMO_PANTALLA).toBe(10);
  });

  it('⛔ NEGATIVA: vacío, nulo o sólo espacios no alcanzan', () => {
    expect(faltanAlMotivo('')).toBe(10);
    expect(faltanAlMotivo(null)).toBe(10);
    expect(faltanAlMotivo(undefined)).toBe(10);
    expect(faltanAlMotivo('          ')).toBe(10);
  });

  it('cuenta como el servidor y el Andén: trim().length, SIN juntar los espacios de en medio', () => {
    expect(faltanAlMotivo('   corto   ')).toBe(5);
    expect(faltanAlMotivo('a      b')).toBe(2); // 8 caracteres entre las orillas
  });

  it('un motivo de verdad alcanza', () => {
    expect(faltanAlMotivo('se fue la luz en bodega')).toBe(0);
    expect(faltanAlMotivo('1234567890')).toBe(0);
  });
});

describe('ICR.T0 · la fase del panel de faltantes', () => {
  it('⛔ con el panel abierto y la fase movida (recarga por socket), el panel se cierra', () => {
    expect(faseCambioConElPanelAbierto(1, 2, true)).toBe(true);
  });

  it('CONTROL: misma fase, panel cerrado o fase desconocida → no se toca nada', () => {
    expect(faseCambioConElPanelAbierto(1, 1, true)).toBe(false);
    expect(faseCambioConElPanelAbierto(1, 2, false)).toBe(false);
    expect(faseCambioConElPanelAbierto(null, 2, true)).toBe(false);
    expect(faseCambioConElPanelAbierto(1, undefined, true)).toBe(false);
  });
});

describe('ICR.T0 · la pantalla manda el motivo (candado sobre la fuente)', () => {
  const fuente = readFileSync(join(__dirname, 'comercial-inventory-session-detail.component.ts'), 'utf8');

  it('cancelar manda el motivo al servidor (antes: sin reason)', () => {
    expect(fuente).toContain('inventoryCancelCount(this.countId, motivo)');
    expect(fuente).not.toMatch(/inventoryCancelCount\(this\.countId\)/);
  });

  it('avanzar igual manda forzar CON el motivo (antes: sólo forzar)', () => {
    expect(fuente).toContain('this.advancePass(true, motivo)');
    expect(fuente).toContain('inventoryAdvancePass(this.countId, forzar, motivo,');
  });

  it('avanzar manda la fase que la persona está viendo (dos supervisores no avanzan dos fases)', () => {
    expect(fuente).toContain('inventoryAdvancePass(this.countId, forzar, motivo, desdeFase)');
    expect(fuente).toContain("e?.error?.code === 'FASE_YA_AVANZO'");
  });

  it('⛔ «avanzar igual» manda la fase GUARDADA al armar el panel, no la que haya al hacer clic', () => {
    expect(fuente).toContain('const desdeFase = forzar ? (this.faseDelPanel() ?? undefined)');
    expect(fuente).toContain('this.faseDelPanel.set(Number(e.error.fase)');
    expect(fuente).toContain("this.avisoFase.set('La fase cambió; revisa de nuevo.')");
  });

  it('⛔ reabrir el diálogo de la MISMA decisión no borra lo escrito (Esc tras un rechazo)', () => {
    const abrir = fuente.slice(fuente.indexOf('  private abrirMotivo('), fuente.indexOf('  cerrarMotivo() {'));
    expect(abrir).toContain('if (this.ultimoModo !== modo) this.motivoTexto.set(');
    // y el error de cancelar NO limpia el texto: sólo el éxito lo hace
    const cancelar = fuente.slice(fuente.indexOf('  private cancelar('), fuente.indexOf('  openResolve('));
    const error = cancelar.slice(cancelar.indexOf('error: (e) =>'));
    expect(error).not.toContain('motivoTexto.set');
  });

  it('un solo diálogo: foco en el campo al abrir y Enter confirma', () => {
    expect(fuente).toContain('(onShow)="motivoInput.focus()"');
    expect(fuente).toContain('(keydown.enter)="confirmarMotivo()"');
  });

  it('⛔ la destructiva (cancelar) va en rojo y no se confirma con un sí/no sin porqué', () => {
    expect(fuente).toContain(`[severity]="motivoModo() === 'cancelar' ? 'danger' : 'primary'"`);
    const confirmCancel = fuente.slice(fuente.indexOf('  confirmCancel() {'), fuente.indexOf('  private cancelar('));
    expect(confirmCancel.length).toBeGreaterThan(10);
    expect(confirmCancel).not.toContain('this.confirm.confirm');
  });
});
