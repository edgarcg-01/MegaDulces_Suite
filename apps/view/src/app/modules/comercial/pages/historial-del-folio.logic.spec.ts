import { readFileSync } from 'fs';
import { join } from 'path';
import { cancelacionDelHistorial, cuandoCorto, nombreDelEstado, renglonesDelHistorial, type CambioDelFolio } from './historial-del-folio.logic';

/**
 * ⭐ `[ICR.R3d]` El detalle del folio dice lo que le pasó: cada cambio de estado con cuándo, quién y por qué.
 * El texto sale de aquí; la pantalla sólo lo pinta. ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const DET = readFileSync(join(__dirname, 'comercial-inventory-session-detail.component.ts'), 'utf8')
  .split(String.fromCharCode(13)).join('');

// 16:32 UTC = 10:32 en México (UTC−6 en diciembre).
const H: CambioDelFolio[] = [
  { en: '2026-12-15T16:32:00Z', de: null, a: 'counting', quien: 'Ana López', motivo: null },
  { en: '2026-12-15T18:05:00Z', de: 'counting', a: 'review', quien: null, motivo: '  ' },
  { en: '2026-12-15T19:40:00Z', de: 'review', a: 'cancelled', quien: 'Luis', motivo: ' se abrió sobre el almacén equivocado ' },
];

describe('ICR.R3d · el historial del folio en palabras', () => {
  it('cada cambio: hora de México, de qué estado a cuál en palabras, quién y el motivo', () => {
    expect(renglonesDelHistorial(H)).toEqual([
      { cuando: '15/12 10:32', que: 'Se abrió · Contando', quien: 'Ana López', motivo: null },
      { cuando: '15/12 12:05', que: 'Contando → Revisión', quien: 'Sin nombre', motivo: null },
      { cuando: '15/12 13:40', que: 'Revisión → Cancelado', quien: 'Luis', motivo: 'se abrió sobre el almacén equivocado' },
    ]);
  });

  it('⛔ ningún estado sale como código: los seis tienen su nombre', () => {
    for (const s of ['open', 'counting', 'review', 'ready_to_reconcile', 'reconciled', 'cancelled']) {
      expect(nombreDelEstado(s)).not.toBe(s);
    }
  });

  it('quién canceló sale del último cambio a «Cancelado»; sin él, null (la pantalla usa la nota vieja)', () => {
    expect(cancelacionDelHistorial(H)).toEqual({ quien: 'Luis', cuando: '15/12 13:40', motivo: 'se abrió sobre el almacén equivocado' });
    expect(cancelacionDelHistorial(H.slice(0, 2))).toBeNull();
    expect(cancelacionDelHistorial(undefined)).toBeNull();
    expect(cancelacionDelHistorial([{ ...H[2], quien: null }])?.quien).toBeNull();
  });

  it('CONTROL: una fecha que no se lee no inventa hora', () => {
    expect(cuandoCorto('no-es-fecha')).toBe('');
    expect(cuandoCorto(null)).toBe('');
  });

  it('la pantalla: el historial manda y la nota es el respaldo; quién sólo si se sabe; incompleto sólo si el servidor lo dice', () => {
    expect(DET).toContain('cancelacionDelHistorial(p.historial) ?? cancelacionDelFolio(p.notes)');
    expect(DET).toContain('@if (c.quien) { por {{ c.quien }} }');
    expect(DET).toContain("this.progress()?.historial_completo !== false");
    expect(DET).toContain('Historial del folio: {{ resumenDelHistorial() }}');
    // ⛔ Las notas viven DENTRO del historial: un solo plegable, no dos.
    expect(DET).not.toContain('Notas del folio:');
  });
});
