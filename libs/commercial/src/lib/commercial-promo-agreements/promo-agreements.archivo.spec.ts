import { describe, it, expect } from 'vitest';
import { revisarArchivoMkt, MAX_ARCHIVO_MKT_BYTES } from './promo-agreements.archivo';

/** `[MKT.38]` D3: entra lo que manda un proveedor; ejecutables, HTML, SVG y scripts no. */
const b = (...xs: (number | string)[]): Uint8Array =>
  new Uint8Array(xs.flatMap((x) => (typeof x === 'string' ? Array.from(Buffer.from(x)) : [x])));

describe('[MKT.38] revisarArchivoMkt — se valida lo que el archivo ES', () => {
  it('PDF real entra, con su tipo detectado', () => {
    const r = revisarArchivoMkt('nota de credito.pdf', b('%PDF-1.7\n...'));
    expect(r).toMatchObject({ ok: true, contentType: 'application/pdf', nombre: 'nota de credito.pdf' });
  });

  it('captura PNG del mensaje del proveedor entra', () => {
    const r = revisarArchivoMkt('whatsapp.png', b(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0));
    expect(r).toMatchObject({ ok: true, contentType: 'image/png' });
  });

  it('Excel (.xlsx = ZIP con su extensión) y Excel viejo (.xls = OLE) entran', () => {
    expect(revisarArchivoMkt('cajas.xlsx', b(0x50, 0x4b, 0x03, 0x04, 1, 2, 3))).toMatchObject({ ok: true });
    expect(revisarArchivoMkt('cajas.xls', b(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0))).toMatchObject({ ok: true });
  });

  it('CSV de texto entra', () => {
    expect(revisarArchivoMkt('venta.csv', b('sucursal,cajas\n01,12\n'))).toMatchObject({ ok: true, contentType: 'text/csv' });
  });

  it('⛔ un .exe renombrado a .pdf se rechaza (empieza con MZ, no con %PDF)', () => {
    const r = revisarArchivoMkt('nota.pdf', b('MZ', 0x90, 0, 3, 0));
    expect(r).toMatchObject({ ok: false, error: 'tipo_no_permitido' });
  });

  it('⛔ un ZIP suelto no entra aunque sea ZIP (puede traer un ejecutable)', () => {
    expect(revisarArchivoMkt('pruebas.zip', b(0x50, 0x4b, 0x03, 0x04, 1))).toMatchObject({ ok: false });
  });

  it('⛔ HTML o SVG disfrazados de .txt no entran', () => {
    expect(revisarArchivoMkt('nota.txt', b('<html><script>alert(1)</script>'))).toMatchObject({ ok: false });
    expect(revisarArchivoMkt('logo.txt', b('<?xml version="1.0"?><svg/>'))).toMatchObject({ ok: false });
    expect(revisarArchivoMkt('logo.svg', b('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toMatchObject({ ok: false });
  });

  it('⛔ binario con extensión .txt no entra', () => {
    expect(revisarArchivoMkt('datos.txt', b(0x7f, 0x45, 0x4c, 0x46, 0, 0))).toMatchObject({ ok: false });
  });

  it('vacío y más de 15 MB se rechazan', () => {
    expect(revisarArchivoMkt('x.pdf', new Uint8Array(0))).toMatchObject({ ok: false, error: 'vacio' });
    const grande = new Uint8Array(MAX_ARCHIVO_MKT_BYTES + 1);
    grande.set(Buffer.from('%PDF'));
    expect(revisarArchivoMkt('x.pdf', grande)).toMatchObject({ ok: false, error: 'demasiado_grande' });
  });

  it('el nombre se limpia: sin ruta ni caracteres raros', () => {
    const r = revisarArchivoMkt('C:\\Users\\x\\..\\nota<1>.pdf', b('%PDF-1.4'));
    expect(r).toMatchObject({ ok: true, nombre: 'nota1.pdf' });
  });
});
