import {
  cambiosDelCatalogo, fnv1a, huellaDeProducto, huellaDelCatalogo, huellasDeTexto, huellasDelCatalogo, huellasEnTexto,
} from './huella-catalogo';
import type { VerificadorSnapshotItem } from './store.contract';

const paleta: VerificadorSnapshotItem = { c: '00610', b: ['7501000000001'], n: 'PALETA', u: [{ u: 'PZA', p: 7.5, s: 6.47, f: 1 }], t: [16, 0], pv: 0 };
const agua: VerificadorSnapshotItem = { c: '01234', b: [], n: 'AGUA', u: [{ u: 'PZA', p: 12, s: 10.34, f: 1 }], t: [16, 0], pv: 1 };

describe('[PDV.AUT.5] huellas de la copia de precios', () => {
  it('FNV-1a da los valores de referencia del algoritmo (no los de esta implementación)', () => {
    // Vectores publicados de FNV-1a 32: "" → 0x811c9dc5, "a" → 0xe40c292c, "foobar" → 0xbf9cf968.
    expect([fnv1a(''), fnv1a('a'), fnv1a('foobar')]).toEqual([0x811c9dc5, 0xe40c292c, 0xbf9cf968]);
  });

  it('el mismo producto da la misma huella aunque haya viajado como JSON (servidor → caja)', () => {
    const viajo = JSON.parse(JSON.stringify(paleta)) as VerificadorSnapshotItem;
    expect(huellaDeProducto(viajo, ['DULCES SA', 'AGUAS SA'])).toBe(huellaDeProducto(paleta, ['DULCES SA', 'AGUAS SA']));
  });

  it('cambiar el precio cambia la huella; cambiar sólo el ÍNDICE del proveedor (mismo nombre) no', () => {
    const base = huellaDeProducto(paleta, ['DULCES SA']);
    expect(huellaDeProducto({ ...paleta, u: [{ u: 'PZA', p: 8, s: 6.9, f: 1 }] }, ['DULCES SA'])).not.toBe(base);
    expect(huellaDeProducto({ ...paleta, pv: 3 }, ['X', 'Y', 'Z', 'DULCES SA'])).toBe(base);
    expect(huellaDeProducto(paleta, ['OTRO SA']), 'otro proveedor sí cambia').not.toBe(base);
  });

  it('la huella del catálogo no depende del orden y lleva el total', () => {
    const a = huellaDelCatalogo(huellasDelCatalogo([paleta, agua], ['DULCES SA', 'AGUAS SA']));
    const b = huellaDelCatalogo(huellasDelCatalogo([agua, paleta], ['DULCES SA', 'AGUAS SA']));
    expect(a).toBe(b);
    expect(a.endsWith('-2')).toBe(true);
  });

  it('las huellas viajan como texto y regresan iguales', () => {
    const h = huellasDelCatalogo([paleta, agua], ['DULCES SA', 'AGUAS SA']);
    expect(huellasDeTexto(huellasEnTexto(h))).toEqual(h);
  });

  it('cambios: pide los nuevos y los distintos; dice cuáles ya no están', () => {
    const local = new Map([['00610', 'a'], ['01234', 'b'], ['09999', 'z']]);
    const servidor = new Map([['00610', 'a'], ['01234', 'B'], ['05555', 'n']]);
    expect(cambiosDelCatalogo(local, servidor)).toEqual({ cambiados: ['01234', '05555'], quitados: ['09999'] });
  });

  it('sin cambios: nada que pedir ni quitar', () => {
    const h = new Map([['00610', 'a']]);
    expect(cambiosDelCatalogo(h, new Map(h))).toEqual({ cambiados: [], quitados: [] });
  });
});
