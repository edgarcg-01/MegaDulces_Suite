import {
  ESQUEMA_SEGUNDA_LECTURA, SYSTEM_SEGUNDA_LECTURA, fechaImpresa, hojaParaReleer, importeImpreso, lecturaDesdeModelo,
  leerConfigSegundaLectura, parcheSegundaLectura, resultadoSegundaLectura, resumenSegundaLectura, uuidUsable,
  type FilaParaReleer, type SegundaLecturaGuardada,
} from './segunda-lectura';
import { extraerUuid, uuidDeRelleno } from './expediente-verdict';

/** `[RE.95]` Las reglas puras de la segunda lectura. Importes SINTÉTICOS (el repo es público). */

describe('[RE.95] UUID de relleno', () => {
  it('reconoce las dos escaleras que la primera lectura inventó en prod', () => {
    expect(uuidDeRelleno('3C123456-7890-ABCD-EF01-234567890ABC')).toBe(true);
    expect(uuidDeRelleno('45678901-2345-6789-0123-456789012345')).toBe(true);
  });
  // UUID SINTÉTICOS con la forma de uno real (el repo es público). Medido en prod el 2026-12-02 sobre 673 UUID leídos
  // en 60 días: la racha más larga es 1 en 95, 2 en 517, 3 en 53 y 4 en 6; sólo los dos inventados llegan a 11 y 32.
  // El de 5 prueba el borde: no se marca.
  it('no toca UUID sin escalera, ni uno con una racha de 5 (el borde: se marca desde 6)', () => {
    expect(uuidDeRelleno('C3E8A15F-7B20-4D96-8E41-0A9F2B6D73C5')).toBe(false);
    expect(uuidDeRelleno('5D07A3E1-9C2B-4F86-A1D4-7E3B90C25F18')).toBe(false);
    expect(uuidDeRelleno('A7F31C0E-2D4B-4E81-9123-45B0C6D8E2F7')).toBe(false); // «12345»: 5
    expect(uuidDeRelleno('A7F31C0E-2D4B-4E81-9123-456B0C6D8E2F')).toBe(true);  // «123456»: 6
  });
  it('extraerUuid ya no devuelve uno de relleno (deja de ser llave del expediente)', () => {
    expect(extraerUuid('{"uuid":"3C123456-7890-ABCD-EF01-234567890ABC"}')).toBeNull();
    expect(extraerUuid('{"uuid":"c3e8a15f-7b20-4d96-8e41-0a9f2b6d73c5"}')).toBe('C3E8A15F-7B20-4D96-8E41-0A9F2B6D73C5');
  });
  it('uuidUsable exige la forma completa y descarta el de ejemplo', () => {
    expect(uuidUsable(' c3e8a15f-7b20-4d96-8e41-0a9f2b6d73c5 ')).toBe('C3E8A15F-7B20-4D96-8E41-0A9F2B6D73C5');
    expect(uuidUsable('C3E8A15F-7B20-4D96-8E41')).toBeNull();
    expect(uuidUsable('F32A11C2-0AE3-4DFF-9993-55E3690649E9')).toBeNull();
  });
});

describe('[RE.95] importes y fechas impresos (los copia el modelo, los convierte el código)', () => {
  it.each([
    ['$721,735.83', 721735.83], ['721735.83', 721735.83], ['MXN 9,812.00', 9812], ['$ 1,234,567.8', 1234567.8],
    ['1.234,50', 1234.5], ['735,83', 735.83], ['721,735', 721735], ['1.234.567', 1234567], ['0.00', 0],
  ])('%s → %s', (t, n) => expect(importeImpreso(t)).toBe(n));
  it.each([[''], ['—'], ['-500.00'], ['(500.00)'], ['SEISCIENTOS'], [null]])('%s → null', (t) => {
    expect(importeImpreso(t)).toBeNull();
  });
  it.each([
    ['2026-11-23T15:29:00', '2026-11-23'], ['23/11/2026', '2026-11-23'], ['3-11-2026', '2026-11-03'],
    ['23/NOV/2026', '2026-11-23'], ['23 de noviembre de 2026', '2026-11-23'], ['24 NOV 2026', '2026-11-24'],
  ])('%s → %s', (t, f) => expect(fechaImpresa(t)).toBe(f));
  it('una fecha que no existe o no se reconoce es null', () => {
    expect(fechaImpresa('31/02/2026')).toBeNull();
    expect(fechaImpresa('NON 2026')).toBeNull();
    expect(fechaImpresa('')).toBeNull();
  });
});

describe('[RE.95] lo que vuelve del modelo', () => {
  const crudo = {
    legible: 'parcial', origen_del_total: 'factura', total: '$100,000.50', renglon_del_total: 'Total  $100,000.50',
    subtotal: '86,207.33', iva: '13,793.17', uuid: 'ce15a2dd-0000-4000-8000-00000000a095', serie: 'AA', folio: '4200095',
    rfc_emisor: 'PRB 930120 AB1', nombre_emisor: 'PROVEEDOR DE PRUEBA SA DE CV', fecha: '23/11/2026',
  };
  it('convierte y valida cada campo', () => {
    expect(lecturaDesdeModelo(crudo)).toEqual({
      legible: 'parcial', origen: 'factura', total: 100000.5, subtotal: 86207.33, iva: 13793.17,
      evidencia: 'Total $100,000.50', uuid: 'CE15A2DD-0000-4000-8000-00000000A095', folio: 'AA-4200095',
      rfc: 'PRB930120AB1', proveedor: 'PROVEEDOR DE PRUEBA SA DE CV', fecha: '2026-11-23',
    });
  });
  it('«no se ve» ("") es null, nunca un relleno', () => {
    const l = lecturaDesdeModelo({ ...crudo, total: '', uuid: '', rfc_emisor: 'MMX', folio: '', serie: '' });
    expect(l).toMatchObject({ total: null, uuid: null, rfc: null, folio: null });
  });
  it('sin la forma del esquema no hay lectura', () => {
    expect(lecturaDesdeModelo(null)).toBeNull();
    expect(lecturaDesdeModelo({ ...crudo, legible: 'tal vez' })).toBeNull();
    expect(lecturaDesdeModelo({ ...crudo, origen_del_total: 'kepler' })).toBeNull();
  });
  it('el esquema es cerrado: todo requerido, nada extra, sin uniones con null (límite de structured outputs)', () => {
    const e = ESQUEMA_SEGUNDA_LECTURA as { properties: Record<string, unknown>; required: string[]; additionalProperties: boolean };
    expect(e.additionalProperties).toBe(false);
    expect(e.required.sort()).toEqual(Object.keys(e.properties).sort());
    expect(JSON.stringify(e)).not.toMatch(/anyOf|"null"/);
  });
  it('⛔ la instrucción no lleva NINGÚN valor de ejemplo (el modelo los copia: RE.58) ni montos ni fechas', () => {
    expect(SYSTEM_SEGUNDA_LECTURA).not.toMatch(/\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2}/); // fechas
    expect(SYSTEM_SEGUNDA_LECTURA).not.toMatch(/\$\s?\d|\d[\d,]*\.\d\d\b/);              // importes
    expect(SYSTEM_SEGUNDA_LECTURA).not.toMatch(/[0-9A-F]{8}-[0-9A-F]{4}/i);              // UUID
    expect(SYSTEM_SEGUNDA_LECTURA).not.toMatch(/[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}/);          // RFC
  });
});

describe('[RE.95] el desenlace', () => {
  const base = { primeraTotal: 839700.25, kepler: 100000.5 };
  it('corrige: el total del proveedor cuadra con Kepler (también por subtotal)', () => {
    expect(resultadoSegundaLectura(base, { origen: 'factura', total: 100000.5, subtotal: null })).toBe('corrige');
    expect(resultadoSegundaLectura(base, { origen: 'remision', total: 100100, subtotal: null })).toBe('corrige'); // $99.50 < $200 y < 0.25 %
    expect(resultadoSegundaLectura(base, { origen: 'factura', total: 116000.58, subtotal: 100000.5 })).toBe('corrige');
  });
  it('⛔ un total leído de NUESTRA hoja no corrige aunque iguale a Kepler (repite lo capturado)', () => {
    expect(resultadoSegundaLectura(base, { origen: 'hoja_interna', total: 100000.5, subtotal: null })).toBe('sin_total');
  });
  it('confirma: repite a la primera', () => {
    expect(resultadoSegundaLectura(base, { origen: 'factura', total: 839700.25, subtotal: null })).toBe('confirma');
  });
  it('difiere: ni con la primera ni con Kepler', () => {
    expect(resultadoSegundaLectura(base, { origen: 'factura', total: 512000, subtotal: null })).toBe('difiere');
    expect(resultadoSegundaLectura(base, { origen: 'factura', total: 100400, subtotal: null })).toBe('difiere'); // $399.50: fuera de $200
  });
  it('sin_total: no lo encontró', () => {
    expect(resultadoSegundaLectura(base, { origen: 'no_se_ve', total: null, subtotal: null })).toBe('sin_total');
    expect(resultadoSegundaLectura(base, { origen: 'factura', total: null, subtotal: 100000.5 })).toBe('sin_total');
  });
});

describe('[RE.95] qué hoja se relee', () => {
  it('la factura del proveedor en NUESTRO bucket; si no, la remisión; nunca las internas', () => {
    const files = [
      { role: 'orden_entrada', public_id: 'docs/x/oe.pdf', name: 'oe.pdf' },
      { role: 'remision', public_id: 'docs/x/rem.pdf', name: 'rem.pdf' },
      { role: 'factura', public_id: 'docs/x/fac.pdf', name: 'fac.pdf' },
    ];
    expect(hojaParaReleer(files)).toEqual({ key: 'docs/x/fac.pdf', name: 'fac.pdf', role: 'factura' });
    expect(hojaParaReleer(files.slice(0, 2))?.role).toBe('remision');
    expect(hojaParaReleer(files.slice(0, 1))).toBeNull();
  });
  it('una hoja de Cloudinary (sin extensión) o una URL no se baja del bucket', () => {
    expect(hojaParaReleer([{ role: 'factura', public_id: 'finance/t/receipts/uyil38hglpnz7zarmv8g' }])).toBeNull();
    expect(hojaParaReleer([{ role: 'factura', public_id: 'https://res.cloudinary.com/x.pdf' }])).toBeNull();
  });
  it('acepta files como texto JSON (filas viejas)', () => {
    expect(hojaParaReleer(JSON.stringify([{ role: 'factura', public_id: 'docs/a.pdf' }]))?.key).toBe('docs/a.pdf');
  });
});

describe('[RE.95] el parche a la fila', () => {
  const fila: FilaParaReleer = {
    id: 'p1', files: [], receipt_monto: '100000.50', ocr_monto: '839700.25', ocr_subtotal: '723879.53',
    proveedor_nombre: 'PROVEEDOR DE PRUEBA SA DE CV', proveedor_rfc: 'XAXX010101000',
    ocr_raw: { total: 839700.25, subtotal: 723879.53, iva: null, uuid: '3C123456-7890-ABCD-EF01-234567890ABC', folio: 'NON 2026',
      rfc: 'MMX010101AB2', proveedor: 'Proveedor', fecha: null, lines: [{ descripcion: 'X', cantidad: 1 }], sello_recibido: true },
  };
  const guardada = (resultado: SegundaLecturaGuardada['resultado']): SegundaLecturaGuardada => ({
    v: 1, at: '2026-12-02T18:00:00.000Z', modelo: 'claude-opus-5-5', effort: 'medium', cobrada: true, estado: 'leida', resultado,
    total: 100000.5, subtotal: 86207.33, primera_total: 839700.25, uuid: 'CE15A2DD-0000-4000-8000-00000000A095', evidencia: 'Total $100,000.50',
    origen: 'factura', hoja: 'fac.pdf', tokens: { entrada: 9000, salida: 900 }, motivo: null,
  });
  const campos = lecturaDesdeModelo({
    legible: 'si', origen_del_total: 'factura', total: '$100,000.50', renglon_del_total: 'Total $100,000.50', subtotal: '86,207.33',
    iva: '13,793.17', uuid: 'CE15A2DD-0000-4000-8000-00000000A095', serie: 'AA', folio: '4200095', rfc_emisor: 'PRB930120AB1',
    nombre_emisor: 'PROVEEDOR DE PRUEBA SA DE CV', fecha: '23/11/2026',
  });

  it('corrige: la lectura guardada pasa a ser la segunda, con sus llaves y las señales recalculadas', () => {
    const p = parcheSegundaLectura(fila, guardada('corrige'), campos);
    expect(p.columnas).toMatchObject({
      ocr_monto: 100000.5, ocr_subtotal: 86207.33, ocr_iva: 13793.17, ocr_folio: 'AA-4200095', ocr_rfc: 'PRB930120AB1',
      ocr_proveedor: 'PROVEEDOR DE PRUEBA SA DE CV', ocr_fecha: '2026-11-23', monto_match: true, discrepancy_kind: 'cuadra', discrepancy_amount: 0,
      prov_rfc_match: false,
    });
    expect(p.columnas['prov_score']).toBeGreaterThanOrEqual(0.5);
    expect(p.ocr_raw).toMatchObject({ total: 100000.5, uuid: 'CE15A2DD-0000-4000-8000-00000000A095', folio: 'AA-4200095' });
    // La primera queda como procedencia, y lo que no relee la segunda (renglones, sello) se conserva.
    expect(p.ocr_raw['primera_lectura']).toMatchObject({ total: 839700.25, uuid: '3C123456-7890-ABCD-EF01-234567890ABC', folio: 'NON 2026' });
    expect(p.ocr_raw['lines']).toEqual([{ descripcion: 'X', cantidad: 1 }]);
    expect(p.ocr_raw['sello_recibido']).toBe(true);
    expect((p.ocr_raw['segunda_lectura'] as SegundaLecturaGuardada).resultado).toBe('corrige');
  });
  it('sin las columnas de RE.25 no se escriben (un ambiente sin la migración no truena)', () => {
    const p = parcheSegundaLectura(fila, guardada('corrige'), campos, { conSenalesDeProveedor: false });
    expect(p.columnas).not.toHaveProperty('prov_score');
    expect(p.columnas).not.toHaveProperty('prov_rfc_match');
  });
  it.each(['confirma', 'difiere', 'sin_total'] as const)('%s: la fila no cambia, sólo se agrega segunda_lectura', (r) => {
    const p = parcheSegundaLectura(fila, guardada(r), campos);
    expect(p.columnas).toEqual({});
    expect(p.ocr_raw['total']).toBe(839700.25);
    expect(p.ocr_raw['primera_lectura']).toBeUndefined();
    expect((p.ocr_raw['segunda_lectura'] as SegundaLecturaGuardada).resultado).toBe(r);
  });
  it('el resumen que lee la pantalla sale de lo guardado', () => {
    const p = parcheSegundaLectura(fila, guardada('corrige'), campos);
    expect(resumenSegundaLectura(p.ocr_raw)).toEqual({
      estado: 'leida', resultado: 'corrige', total: 100000.5, primera_total: 839700.25,
      uuid: 'CE15A2DD-0000-4000-8000-00000000A095', evidencia: 'Total $100,000.50',
      modelo: 'claude-opus-5-5', at: '2026-12-02T18:00:00.000Z', motivo: null,
    });
    expect(resumenSegundaLectura(fila.ocr_raw)).toBeNull();
    expect(resumenSegundaLectura(JSON.stringify(p.ocr_raw))?.resultado).toBe('corrige');
  });
});

describe('[RE.95] el interruptor y el tope', () => {
  it('encendida por defecto, con Opus 5.5, effort medio y tope', () => {
    expect(leerConfigSegundaLectura({})).toMatchObject({ habilitada: true, modelo: 'claude-opus-5-5', effort: 'medium', topeDiario: 60, lote: 5, advertencias: [] });
  });
  it('se apaga con RE_SEGUNDA_LECTURA=apagada (cualquier mayúscula)', () => {
    expect(leerConfigSegundaLectura({ RE_SEGUNDA_LECTURA: 'Apagada' }).habilitada).toBe(false);
  });
  it('⛔ un tope o lote mal escrito se lee como 0 (ninguna lectura), nunca como uno más caro', () => {
    const c = leerConfigSegundaLectura({ RE_SEGUNDA_LECTURA_TOPE_DIARIO: 'mil', RE_SEGUNDA_LECTURA_LOTE: '5.5' });
    expect(c.topeDiario).toBe(0);
    expect(c.lote).toBe(0);
    expect(c.advertencias).toHaveLength(2);
  });
  it('el lote tiene techo y Haiku 4.5 no recibe effort (responde 400)', () => {
    expect(leerConfigSegundaLectura({ RE_SEGUNDA_LECTURA_LOTE: '500' }).lote).toBe(20);
    expect(leerConfigSegundaLectura({ RE_SEGUNDA_LECTURA_MODELO: 'claude-haiku-4-5-20251001' }).effort).toBeNull();
  });
});
