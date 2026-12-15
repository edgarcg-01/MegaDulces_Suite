import {
  esFecha, esRfcPropio, folioNucleo, folioQuemado, masGrave, mensajeDuplicado, mismoEmisor,
  veredictoDuplicado, type PapelProveedor,
} from './documento-duplicado';

const PROPIO = 'LOGL851014AQ5';
const opts = { rfcPropio: PROPIO, tolerancia: 1 };

// Los dos papeles reales del caso de prod (2026-10-20), tal como están guardados / se leyeron.
const dulcelicias: PapelProveedor = {
  sha256: 'ef3a5846d7d4', folio: '0666', rfc: 'MEAM8008293J4', nombre: 'DULCELICIAS', total: 1150,
  proveedorCode: 'CD43', proveedorNombre: 'DULCELICIAS',
};
const farolito: PapelProveedor = {
  sha256: 'otro-hash', folio: '0666', rfc: 'CUMG660606M75', nombre: 'GEORGINA CUELLAR MARTINEZ', total: 22500,
};

describe('[RE.42] identidad de un papel del proveedor = emisor + folio', () => {
  describe('el caso de prod: nota 0666 de EL FAROLITO contra la 0666 de DULCELICIAS', () => {
    it('sin entrada destino (vista previa): RFC distinto en el papel → no es duplicado', () => {
      expect(veredictoDuplicado(farolito, dulcelicias, opts)).toEqual({ nivel: 'distinto', motivo: 'otro_emisor', emisor: 'rfc_papel' });
    });
    it('con entrada destino: proveedor de Kepler distinto (CE011 vs CD43) → no es duplicado', () => {
      const v = veredictoDuplicado({ ...farolito, rfc: null, proveedorCode: 'CE011' }, dulcelicias, opts);
      expect(v).toEqual({ nivel: 'distinto', motivo: 'otro_emisor', emisor: 'proveedor_kepler' });
    });
    it('sin RFC ni proveedor (nota a mano): el importe distinto basta para saber que es otro papel', () => {
      const v = veredictoDuplicado({ folio: '0666', total: 22500 }, { folio: '0666', total: 1150 }, opts);
      expect(v).toEqual({ nivel: 'distinto', motivo: 'otro_importe', emisor: null });
    });
  });

  describe('lo que SÍ tiene que seguir bloqueando (prueba negativa del arreglo)', () => {
    it('el mismo PDF (mismo hash) bloquea aunque todo lo demás falte', () => {
      expect(veredictoDuplicado({ sha256: 'ef3a5846d7d4' }, dulcelicias, opts).nivel).toBe('bloquea');
    });
    it('mismo proveedor de Kepler + mismo folio, aunque el otro escaneo lea "666" sin ceros', () => {
      const v = veredictoDuplicado({ folio: '666', proveedorCode: 'cd43', total: 1150 }, dulcelicias, opts);
      expect(v).toEqual({ nivel: 'bloquea', motivo: 'mismo_emisor_mismo_folio', emisor: 'proveedor_kepler' });
    });
    it('mismo RFC de emisor + mismo folio, sin proveedor de Kepler', () => {
      const v = veredictoDuplicado({ folio: 'No. 0666', rfc: 'MEAM-800829-3J4' }, { folio: '0666', rfc: 'MEAM8008293J4' }, opts);
      expect(v.nivel).toBe('bloquea');
      expect(v.emisor).toBe('rfc_papel');
    });
    it('proveedor dado de alta con dos códigos (MY FEST CM038/CM043) pero mismo RFC: bloquea', () => {
      const a = { folio: '1234', rfc: 'MFE010101AB1', proveedorCode: 'CM038' };
      const b = { folio: '1234', rfc: 'MFE010101AB1', proveedorCode: 'CM043' };
      expect(veredictoDuplicado(a, b, opts).nivel).toBe('bloquea');
    });
  });

  describe('lo que no se puede probar se AVISA, nunca se bloquea ni se calla', () => {
    it('mismo folio, sin emisor de ningún lado y sin importes: avisa', () => {
      expect(veredictoDuplicado({ folio: '0666' }, { folio: '0666' }, opts))
        .toEqual({ nivel: 'avisa', motivo: 'emisor_sin_confirmar', emisor: null });
    });
    it('nuestro RFC leído en los dos papeles NO cuenta como emisor (es el receptor)', () => {
      const v = veredictoDuplicado({ folio: '0666', rfc: PROPIO }, { folio: '0666', rfc: 'LOGL851014AG5' }, opts);
      expect(v.nivel).toBe('avisa');
      expect(v.emisor).toBeNull();
    });
    it('sólo parecido de nombre: avisa, no bloquea (el nombre falla 1 de cada 4)', () => {
      const v = veredictoDuplicado({ folio: '5501', nombre: 'AZTECA CONFITERIA' }, { folio: '5501', proveedorNombre: 'AZTECA CONFITERIA SA DE CV' }, opts);
      expect(v).toEqual({ nivel: 'avisa', motivo: 'emisor_sin_confirmar', emisor: 'nombre' });
    });
    it('mismo proveedor y folio pero otro importe: avisa (puede ser el OCR del total)', () => {
      const v = veredictoDuplicado({ folio: '0666', proveedorCode: 'CD43', total: 1500 }, dulcelicias, opts);
      expect(v).toEqual({ nivel: 'avisa', motivo: 'mismo_folio_otro_importe', emisor: 'proveedor_kepler' });
    });
  });

  it('folios distintos o triviales no comparan', () => {
    expect(veredictoDuplicado({ folio: '0667' }, { folio: '0666' }, opts).nivel).toBe('distinto');
    expect(veredictoDuplicado({ folio: '07' }, { folio: '7' }, opts).nivel).toBe('distinto');
  });

  it('folioNucleo: los casos que el SQL (ltrim(regexp_replace(x, \'\\D\', \'\', \'g\'), \'0\')) replica', () => {
    expect(folioNucleo('0666')).toBe('666');
    expect(folioNucleo('A-0666')).toBe('666');
    expect(folioNucleo('No. 0006668')).toBe('6668');
    expect(folioNucleo('000')).toBeNull();
    expect(folioNucleo('12')).toBeNull();
    expect(folioNucleo(null)).toBeNull();
  });

  it('esRfcPropio tolera UN carácter mal leído y no dos', () => {
    expect(esRfcPropio('LOGL-851014-AQ5', PROPIO)).toBe(true);
    expect(esRfcPropio('LOGL851014AG5', PROPIO)).toBe(true);
    expect(esRfcPropio('LOGL851014XG5', PROPIO)).toBe(false);
    expect(esRfcPropio('CUMG660606M75', PROPIO)).toBe(false);
  });

  it('mismoEmisor devuelve null (no false) cuando no hay con qué comparar', () => {
    expect(mismoEmisor({}, {}, PROPIO)).toEqual({ igual: null, fuente: null });
  });

  it('masGrave: bloquea gana sobre avisa; distinto no cuenta', () => {
    const r = masGrave([{ nivel: 'distinto' as const, i: 1 }, { nivel: 'avisa' as const, i: 2 }, { nivel: 'bloquea' as const, i: 3 }]);
    expect(r?.i).toBe(3);
    expect(masGrave([{ nivel: 'distinto' as const }])).toBeNull();
  });

  it('el mensaje dice dónde vive el otro papel', () => {
    const m = mensajeDuplicado({ motivo: 'emisor_sin_confirmar', sucursal: '01', folio: '0000589', proveedor: 'DULCELICIAS', folioPapel: '0666', monto: 1150 });
    expect(m).toContain('01/0000589');
    expect(m).toContain('DULCELICIAS');
    expect(m).toContain('No se pudo confirmar');
  });
});

/**
 * `[RE.42.3]` El caso de prod del 2026-12-14. El folio `002777` de GRUPO INDUSTRIAL SWEETS
 * (`GIS020419575`) está guardado en **11 entradas con 11 importes distintos**, de $3,450 a
 * $136,857.60: no es el folio de ninguna factura, es un número del membrete que el lector agarra
 * siempre. Con la regla anterior —emisor probado + mismo folio + mismo importe— frenaba capturas
 * legítimas, y la del 14-dic (entrada 08/0938 contra 08/0000622, las dos de $3,450) fue la que lo
 * destapó. El folio fiscal es la única llave que no se confunde.
 */
describe('[RE.42.3] el folio fiscal manda, y un folio que no identifica deja de bloquear', () => {
  const UNO = '23405ADB-39A3-4950-87F8-3A065087ABAF';
  const OTRO = '03216D07-5E37-4BED-9665-DA70B3372240';
  // Las dos entradas reales de Sweets: mismo proveedor, mismo "folio" leído, mismo importe.
  const sweets = { folio: '002777', rfc: 'GIS020419575', proveedorCode: 'CG001', total: 3450 };

  describe('el caso que lo motivó', () => {
    it('mismo proveedor, mismo folio leído y mismo importe, pero OTRO folio fiscal → NO es duplicado', () => {
      const v = veredictoDuplicado({ ...sweets, uuid: UNO }, { ...sweets, uuid: OTRO }, opts);
      expect(v).toEqual({ nivel: 'distinto', motivo: 'otro_cfdi', emisor: null });
    });
    it('sin folio fiscal, pero el folio ya se quemó (11 importes distintos) → avisa, no bloquea', () => {
      const v = veredictoDuplicado(sweets, sweets, { ...opts, folioQuemado: true });
      expect(v.nivel).toBe('avisa');
      expect(v.motivo).toBe('folio_no_identifica');
    });
    it('folioQuemado se mide con los importes: tres distintos lo queman, dos no', () => {
      expect(folioQuemado([3450, 67655, 136857.6])).toBe(true);
      expect(folioQuemado([3450, 67655])).toBe(false);
      // El mismo importe repetido NO quema: un folio real puede estar dos veces (el mismo papel releído).
      expect(folioQuemado([3450, 3450, 3450, 3450])).toBe(false);
      expect(folioQuemado([3450, null, undefined, 3450.5])).toBe(false); // dentro de la tolerancia
    });
  });

  describe('⛔ las pruebas negativas: lo que NO puede dejar de bloquear', () => {
    it('el MISMO folio fiscal bloquea, aunque el folio impreso y el importe difieran', () => {
      const v = veredictoDuplicado({ folio: '111', total: 10, uuid: UNO }, { folio: '999', total: 99999, uuid: UNO }, opts);
      expect(v).toEqual({ nivel: 'bloquea', motivo: 'mismo_cfdi', emisor: null });
    });
    it('el mismo folio fiscal mal leído por el OCR (hasta 3 caracteres) sigue bloqueando', () => {
      const casi = '23405ADB-39A3-4950-87F8-3A065087ABAE'; // 1 carácter distinto
      expect(veredictoDuplicado({ uuid: UNO, folio: '1' }, { uuid: casi, folio: '2' }, opts).motivo).toBe('mismo_cfdi');
    });
    it('un folio quemado NO levanta el bloqueo del mismo PDF (hash) ni del mismo folio fiscal', () => {
      const quemado = { ...opts, folioQuemado: true };
      expect(veredictoDuplicado({ sha256: 'x', ...sweets }, { sha256: 'x', ...sweets }, quemado).motivo).toBe('misma_hoja');
      expect(veredictoDuplicado({ ...sweets, uuid: UNO }, { ...sweets, uuid: UNO }, quemado).motivo).toBe('mismo_cfdi');
    });
    it('un UUID de RELLENO (el que inventa el modelo) no decide nada: se cae a la regla de siempre', () => {
      const relleno = '45678901-2345-6789-0123-456789012345';
      const v = veredictoDuplicado({ ...sweets, uuid: relleno }, { ...sweets, uuid: OTRO }, opts);
      expect(v).toEqual({ nivel: 'bloquea', motivo: 'mismo_emisor_mismo_folio', emisor: 'proveedor_kepler' });
    });
    it('si SÓLO uno trae folio fiscal, no decide: manda la regla de emisor + folio', () => {
      expect(veredictoDuplicado({ ...sweets, uuid: UNO }, sweets, opts).motivo).toBe('mismo_emisor_mismo_folio');
    });
    it('el caso de DULCELICIAS/FAROLITO sigue resolviéndose igual sin folios fiscales', () => {
      expect(veredictoDuplicado(farolito, dulcelicias, opts).motivo).toBe('otro_emisor');
    });
  });

  describe('una FECHA no es un folio', () => {
    it('los dos casos de prod (CIS-030827-AF): `04-12-26` y `27-NOV-26` no comparan', () => {
      expect(folioNucleo('04-12-26')).toBeNull();
      expect(folioNucleo('27-NOV-26')).toBeNull();
      expect(veredictoDuplicado({ folio: '04-12-26', proveedorCode: 'C1' }, { folio: '04-12-26', proveedorCode: 'C1' }, opts).nivel)
        .toBe('distinto');
    });
    it('esFecha reconoce los formatos que imprime una factura, y no se come un folio real', () => {
      for (const f of ['04-12-26', '4/12/2026', '2026-12-04', '27-NOV-26', '27 nov 2026']) expect(esFecha(f)).toBe(true);
      // ⛔ prueba negativa: un folio de verdad NO puede leerse como fecha
      for (const f of ['002777', 'A-0666', '1004103', '38110', 'AA-4277706']) expect(esFecha(f)).toBe(false);
      expect(folioNucleo('AA-4277706')).toBe('4277706');
    });
  });

  it('el mensaje del folio fiscal lo nombra, y el del folio quemado explica por qué no decide', () => {
    const m = mensajeDuplicado({ motivo: 'mismo_cfdi', sucursal: '08', folio: '0000622', proveedor: 'SWEETS', folioFiscal: UNO });
    expect(m).toContain('08/0000622');
    expect(m).toContain(UNO);
    const q = mensajeDuplicado({ motivo: 'folio_no_identifica', sucursal: '08', folio: '0000622', folioPapel: '002777' });
    expect(q).toContain('002777');
    expect(q).toContain('importes');
    expect(q).not.toContain('No se vuelve a guardar');
  });
});
