import { guardarAnotadoDelTelefono, leerAnotadoDelTelefono, TOPE_ANOTADO } from './conteo-anotado-del-telefono';
import type { CapturaPropia } from './conteo-anaquel';

/** `[ICR.Z1.25]` Lo anotado sobrevive al cierre de la app, por folio y por persona. */
const cap = (n: number, folio = 'F1'): CapturaPropia => ({
  scan_uuid: `s${n}`, count_id: folio, product_id: 'p', barcode: null, sku: '1', nombre: 'Ferrero', aisle_id: 'a',
  capture_pass: 1, cantidad: 2, unit: 'PAQ', tipo: 'add' as CapturaPropia['tipo'], deshecha: false, ts: n,
});

describe('[ICR.Z1.25] lo anotado del teléfono', () => {
  beforeEach(() => localStorage.clear());

  it('se guarda y se vuelve a leer igual (la app se cerró y se abrió)', () => {
    guardarAnotadoDelTelefono('F1', 'u1', [cap(1), cap(2)]);
    expect(leerAnotadoDelTelefono('F1', 'u1').map((c) => c.scan_uuid)).toEqual(['s1', 's2']);
  });

  it('⛔ otra persona u otro folio no ven lo ajeno', () => {
    guardarAnotadoDelTelefono('F1', 'u1', [cap(1)]);
    expect(leerAnotadoDelTelefono('F1', 'u2')).toEqual([]);
    expect(leerAnotadoDelTelefono('F2', 'u1')).toEqual([]);
  });

  it('⛔ sólo guarda capturas de ESE folio y descarta basura', () => {
    guardarAnotadoDelTelefono('F1', 'u1', [cap(1), cap(2, 'F9')]);
    expect(leerAnotadoDelTelefono('F1', 'u1').map((c) => c.scan_uuid)).toEqual(['s1']);
    localStorage.setItem('ic-anotado:u1:F1', '{roto');
    expect(leerAnotadoDelTelefono('F1', 'u1')).toEqual([]);
  });

  it('respeta el tope de la pantalla', () => {
    guardarAnotadoDelTelefono('F1', 'u1', Array.from({ length: TOPE_ANOTADO + 5 }, (_, i) => cap(i)));
    expect(leerAnotadoDelTelefono('F1', 'u1')).toHaveLength(TOPE_ANOTADO);
  });
});
