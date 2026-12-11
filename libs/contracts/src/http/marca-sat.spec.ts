import { ETIQUETA_MARCA_SAT, marcaSat, marcaSatDelPapel, type ExpedienteLiga, type ExpedienteLigaMetodo, type MarcaSat } from './receipt-expediente.contract';

/**
 * `[RE.101]` La marca del SAT de una factura recibida. El valor esperado sale de las decisiones validadas el
 * 2026-12-11, no del código: D1 «ligada = liga segura o confirmada; la sugerida se muestra por confirmar» y D2 «si
 * todavía no llega, se guarda y queda marcada».
 */
const liga = (metodo: ExpedienteLigaMetodo, exacta: boolean): ExpedienteLiga => ({ metodo, exacta, candidatos: 1 });

describe('[RE.101] marcaSat — D1: sólo lo seguro o confirmado cuenta como ligada', () => {
  it.each<ExpedienteLigaMetodo>(['asignado', 'uuid', 'uuid_corregido', 'rfc_folio', 'folio_total'])(
    'la liga segura por %s es «ligada»',
    (m) => {
      expect(marcaSat({ cfdi: true, liga: liga(m, true), ambiguos: 0, enEspera: false })).toBe('ligada');
    },
  );

  it.each<ExpedienteLigaMetodo>(['rfc_importe', 'nombre_importe', 'total_fecha'])(
    'NEGATIVA: la sugerida por %s es «por confirmar», nunca «ligada»',
    (m) => {
      expect(marcaSat({ cfdi: true, liga: liga(m, false), ambiguos: 0, enEspera: false })).toBe('por_confirmar');
      // Aunque esté en la espera: hay CFDI, sólo falta confirmarlo.
      expect(marcaSat({ cfdi: true, liga: liga(m, false), ambiguos: 0, enEspera: true })).toBe('por_confirmar');
    },
  );

  it('RFC + importe que el motor promovió a exacta (sin gemelos, RE.35.2) cuenta como ligada', () => {
    expect(marcaSat({ cfdi: true, liga: liga('rfc_importe', true), ambiguos: 0, enEspera: false })).toBe('ligada');
  });

  it('NEGATIVA: una liga exacta sin CFDI encontrado no es «ligada»', () => {
    expect(marcaSat({ cfdi: false, liga: liga('uuid', true), ambiguos: 0, enEspera: false })).not.toBe('ligada');
  });

  it('varias facturas posibles para la misma llave: «por confirmar», no «no está»', () => {
    expect(marcaSat({ cfdi: false, liga: null, ambiguos: 2, enEspera: false })).toBe('por_confirmar');
    expect(marcaSat({ cfdi: false, liga: null, ambiguos: 3, enEspera: true })).toBe('por_confirmar');
  });
});

describe('[RE.101] marcaSat — D2: lo que todavía no llega se dice, no frena', () => {
  it('sin CFDI dentro de la espera: «esperando su CFDI»', () => {
    expect(marcaSat({ cfdi: false, liga: null, ambiguos: 0, enEspera: true })).toBe('no_llega');
  });

  it('sin CFDI y pasada la espera: «no está en el SAT»', () => {
    expect(marcaSat({ cfdi: false, liga: null, ambiguos: 0, enEspera: false })).toBe('no_esta');
  });
});

describe('[RE.101] los rótulos: una palabra por concepto', () => {
  it('las cuatro marcas tienen rótulo, y son distintos entre sí', () => {
    const marcas: MarcaSat[] = ['ligada', 'por_confirmar', 'no_llega', 'no_esta'];
    const rotulos = marcas.map((m) => ETIQUETA_MARCA_SAT[m]);
    for (const r of rotulos) expect(r.trim().length).toBeGreaterThan(0);
    expect(new Set(rotulos).size).toBe(marcas.length);
  });

  it('NEGATIVA: «Ligada al SAT» es sólo de la ligada', () => {
    for (const m of ['por_confirmar', 'no_llega', 'no_esta'] as MarcaSat[]) {
      expect(ETIQUETA_MARCA_SAT[m]).not.toMatch(/ligada/i);
    }
  });
});

describe('[RE.101] marcaSatDelPapel — D4: la marca es de la factura, no de la remisión guardada como factura', () => {
  const nada = { cfdi: false, liga: null, ambiguos: 0 } as const;

  it('lo que no es factura (o es interna) no lleva marca', () => {
    expect(marcaSatDelPapel({ ...nada, enEspera: false, esFactura: false, lecturaDice: 'factura' })).toBeNull();
  });

  it('NEGATIVA: guardada como factura, su lectura dice remisión y no aparece su CFDI → sin marca, nunca «No está en el SAT»', () => {
    expect(marcaSatDelPapel({ ...nada, enEspera: false, esFactura: true, lecturaDice: 'remision' })).toBeNull();
    expect(marcaSatDelPapel({ ...nada, enEspera: true, esFactura: true, lecturaDice: 'ticket' })).toBeNull();
  });

  it('si su CFDI aparece, se dice aunque la lectura diga remisión', () => {
    expect(marcaSatDelPapel({ cfdi: true, liga: liga('uuid', true), ambiguos: 0, enEspera: false, esFactura: true, lecturaDice: 'remision' })).toBe('ligada');
    expect(marcaSatDelPapel({ cfdi: true, liga: liga('rfc_importe', false), ambiguos: 0, enEspera: false, esFactura: true, lecturaDice: 'remision' })).toBe('por_confirmar');
  });

  it('una factura de verdad sin CFDI sí dice «No está en el SAT»', () => {
    expect(marcaSatDelPapel({ ...nada, enEspera: false, esFactura: true, lecturaDice: 'factura' })).toBe('no_esta');
  });
});
