import { createHash } from 'node:crypto';
import { CSS_ETIQUETA_CAJA_RECEPCION, cssEtiquetaCajaRecepcionSuelta, etiquetaCajaRecepcionHtml, etiquetasCajaRecepcionSueltasHtml } from './etiqueta-caja-recepcion';

// `[PQ.199]` La etiqueta de caja en el rollo amarillo de UNA a lo ancho (Padre Hidalgo, 2026-12-18).
const e = {
  numero: '4000000123', clave: 'C06001', consecutivo: '3', caducidad: 'AGO 27', origen: 'OC 0001234',
  contenido: '12 PAQ', recepcion: 'DIC 26', fecha: '18/12', nombre: 'GALLETA MARIAS',
} as never;

describe('[PQ.199] la etiqueta de caja en un rollo de una a lo ancho', () => {
  it('una por hoja, del tamaño del rollo y sin girar', () => {
    const css = cssEtiquetaCajaRecepcionSuelta({ anchoMm: 60, etiquetaAltoMm: 28.6, margenMm: 1.5 });
    expect(css).toContain('.ecr{position:relative;box-sizing:border-box;width:60mm;height:28.6mm;');
    expect(css).toContain('break-after:page');
    expect(css).not.toContain('rotate');
    expect(css).not.toContain('.et-fila');
  });

  it('en el de 55 × 25 todo baja un escalón; en el de 60 × 29, no', () => {
    expect(cssEtiquetaCajaRecepcionSuelta({ anchoMm: 55, etiquetaAltoMm: 24.6, margenMm: 1.5 })).toContain('.ecr-bar{height:5.5mm');
    expect(cssEtiquetaCajaRecepcionSuelta({ anchoMm: 60, etiquetaAltoMm: 28.6, margenMm: 1.5 })).toContain('.ecr-bar{height:6.5mm}');
  });

  it('las etiquetas van sueltas, no en filas de 3', () => {
    const html = etiquetasCajaRecepcionSueltasHtml([e, e]);
    expect(html).toBe(etiquetaCajaRecepcionHtml(e) + etiquetaCajaRecepcionHtml(e));
    expect(html).not.toContain('et-fila');
  });

  // La huella del CSS de 3 al paso antes de separar su contenido (2026-12-18): CEDIS imprime exactamente igual. Lo único
  // que se agregó después (2026-12-24) es la letra de «UXC 15 PAQ», que a 3.4 mm se partía en dos renglones.
  it('⛔ la de 3 al paso (CEDIS) no cambió ni un carácter, salvo la letra de UXC', () => {
    const UXC = '.ecr-u-m,.ecr-u-s{white-space:nowrap}.ecr-u-m{font-size:3mm}.ecr-u-s{font-size:2.4mm}';
    expect(CSS_ETIQUETA_CAJA_RECEPCION.endsWith(UXC)).toBe(true);
    expect(createHash('sha256').update(CSS_ETIQUETA_CAJA_RECEPCION.slice(0, -UXC.length)).digest('hex')).toBe('a99c20f215a7f7821509f92dfaeec3a5a6583b58b98db3bf8bc8831a4430d43d');
  });
});
