import {
  comprobacionDelVale, montoDelAviso, montoLeidoDelVale, nombreDelDocumentoKepler, QUIEN_RESUELVE_TEXTO, totalParaComprobar,
  type SolicitudAComprobar, type ValeAComprobar,
} from './comprobacion-gasto.contract';
import type { MotivoNorma } from './norma-fiscal-cfdi.contract';

/**
 * `[PGP.123]` G.5 — Candado de «cuándo se comprueba» (anexo G §5.1). Cada condición tiene su caso con su motivo y a
 * quién le toca, y el caso feliz trae la fecha del gasto (DG1). Datos sintéticos (repo público).
 */
const HOY = '2026-11-15';
const vale = (over: Partial<ValeAComprobar> = {}): ValeAComprobar => ({
  status: 'validada', sucursal: '05', folio_solicitud: '0000420', total: 116, cfdi: null, ...over,
});
const sol = (over: Partial<SolicitudAComprobar> = {}): SolicitudAComprobar => ({
  estado: 'A', total: 116, saldo: 116, retencion: 0, fecha: '2026-11-10', acreedor_rfc: 'QZA991231AA1', gasto_vivo: false, ...over,
});
const motivo = (v: Partial<ValeAComprobar>, s: Partial<SolicitudAComprobar> | null = {}) => {
  const r = comprobacionDelVale(vale(v), s === null ? null : sol(s), HOY);
  return r.listo ? 'listo' : `${r.motivo}/${r.quien}`;
};

describe('[PGP.123] comprobacionDelVale', () => {
  it('⭐ validado, con su X-A-15 autorizada y su saldo completo, del mes en curso: listo, con la fecha de la solicitud', () => {
    expect(comprobacionDelVale(vale(), sol(), HOY)).toEqual({ listo: true, fecha: '2026-11-10' });
  });

  it('con un CFDI que casa (total al centavo y RFC con un dedazo de Kepler): listo', () => {
    expect(motivo({ cfdi: { uuid: 'u', total: 116, emisor_rfc: 'QZA991231AA1', retenciones: 0 } })).toBe('listo');
    expect(motivo({ cfdi: { uuid: 'u', total: 116, emisor_rfc: 'QZA991231AA1', retenciones: 0 } }, { acreedor_rfc: 'QZA-991231-AA1' })).toBe('listo');
  });

  it('⛔ el vale trae factura y no se pudo leer (o no está en la Suite): sin_medir, nunca «sin factura»', () => {
    expect(motivo({ cfdi: null, cfdi_declarado: true })).toBe('sin_medir/nadie');
    expect(motivo({ cfdi_declarado: true, cfdi: { uuid: 'u', total: 116, emisor_rfc: 'QZA991231AA1', retenciones: 0 } })).toBe('listo');
    expect(motivo({ cfdi: null, cfdi_declarado: false })).toBe('listo');
    // El orden se respeta: lo que una persona arreglaría antes (la solicitud cancelada) sigue ganando.
    expect(motivo({ cfdi: null, cfdi_declarado: true }, { estado: 'C' })).toBe('cancelada/finanzas');
  });

  it('⛔ GX.9: el vale casado se compara con lo que DECLARÓ quien lo capturó, no con el total que le puso Kepler', () => {
    expect(totalParaComprobar(1000, { importe_declarado: 900, casado_por: 'x' })).toBe(900);
    expect(totalParaComprobar('1000.00', JSON.stringify({ importe_declarado: 1000 }))).toBe(1000);
    expect(totalParaComprobar(116, null)).toBe(116);
    expect(totalParaComprobar(116, '{roto')).toBe(116);
    expect(totalParaComprobar(null, {})).toBeNull();
    // Y con eso, G.5 lo deja en Kepler: un gasto distinto de su solicitud no se escribe solo.
    expect(motivo({ total: totalParaComprobar(116, { importe_declarado: 90 }) })).toBe('total_distinto/sucursal');
  });

  it('el trámite de la Suite: rechazado no se comprueba; sin validar todavía, le toca a la Suite', () => {
    expect(motivo({ status: 'rechazada' })).toBe('rechazado/nadie');
    expect(motivo({ status: 'aprobada' })).toBe('sin_cerrar/suite');
    expect(motivo({ status: 'revision' })).toBe('sin_cerrar/suite');
    expect(motivo({ folio_solicitud: null })).toBe('sin_solicitud/suite');
    expect(motivo({ sucursal: ' ' })).toBe('sin_solicitud/suite');
  });

  it('⭐ [PGP.122.24] la solicitud nacida en la Suite que Kepler rechazó le toca a quien autoriza, con la causa', () => {
    const nota = 'Renglón 3: el proyecto 1-44-25-12 es de 2025 y la solicitud de 2026';
    for (const status of ['rejected_by_kepler', 'stuck']) {
      const r = comprobacionDelVale(vale({ folio_solicitud: null, solicitud_suite: { status, nota } }), null, HOY);
      expect(r.listo ? 'listo' : `${r.motivo}/${r.quien}`, status).toBe('sin_solicitud/aprobacion');
      expect(r.listo ? '' : r.texto, status).toBe(`La Suite no escribió la solicitud en Kepler: ${nota}. Se corrige con «Corregir proyecto» en Aprobación › Esperan a Kepler`);
    }
    // ⛔ Otro motivo: en la Suite no hay qué corregir; se corrige fuera y se reintenta (no se promete un botón que no hay).
    const otro = comprobacionDelVale(vale({ folio_solicitud: null, solicitud_suite: { status: 'rejected_by_kepler', nota: 'Kepler no aceptó el acreedor GP001.' } }), null, HOY);
    expect(otro.listo ? '' : otro.texto).toBe('La solicitud no llegó a Kepler: Kepler no aceptó el acreedor GP001. Cuando se corrija, se reintenta en Aprobación › Esperan a Kepler');
    // El interruptor apagado se dice en llano, con la sucursal por nombre, y no como «todavía se está escribiendo».
    const apagada = comprobacionDelVale(vale({ sucursal: '00', folio_solicitud: null, solicitud_suite: { status: 'pending', nota: 'El interruptor solicitud_gasto de la sucursal 00 está apagado' } }), null, HOY);
    expect(apagada.listo ? '' : `${apagada.quien}: ${apagada.texto}`).toMatch(/^suite: La escritura de solicitudes en Kepler está apagada en (?!00\b)\S.*: se escribe sola cuando la enciendan$/);
    // La que todavía se está escribiendo es de la Suite, y lo dice; sin estado, el texto de siempre.
    for (const status of ['pending', 'retry', 'writing', 'in_doubt']) {
      expect(motivo({ folio_solicitud: null, solicitud_suite: { status, nota: null } }), status).toBe('sin_solicitud/suite');
    }
    const r = comprobacionDelVale(vale({ folio_solicitud: null, solicitud_suite: null }), null, HOY);
    expect(r.listo ? '' : r.texto).toBe('El vale no está ligado a una solicitud de Kepler (sucursal y folio)');
  });

  it('⛔ si no se pudo leer la solicitud se DICE (sin_medir), no se adivina', () => {
    expect(motivo({}, null)).toBe('sin_medir/nadie');
    expect(motivo({}, { fecha: '10/11/2026' })).toBe('sin_medir/nadie');
  });

  it('el estado en Kepler: con gasto, aplicada, cancelada o sin autorizar', () => {
    expect(motivo({}, { gasto_vivo: true })).toBe('ya_comprobado/nadie');
    expect(motivo({}, { estado: 'F' })).toBe('ya_comprobado/nadie');
    expect(motivo({}, { estado: 'C' })).toBe('cancelada/finanzas');
    expect(motivo({}, { estado: 'N' })).toBe('sin_autorizar/finanzas');
  });

  it('⛔ lo que Kepler deja pasar y la Suite no: saldo usado, retención, total distinto', () => {
    expect(motivo({}, { saldo: 16 })).toBe('saldo_parcial/sucursal');
    expect(motivo({}, { retencion: 1.25 })).toBe('retencion/contabilidad');
    expect(motivo({ total: 116.01 })).toBe('total_distinto/sucursal');
    expect(motivo({ total: null })).toBe('total_distinto/sucursal');
  });

  it('⛔ una factura que no casa: por total, por RFC de otro, o con retenciones', () => {
    expect(motivo({ cfdi: { uuid: 'u', total: 100, emisor_rfc: 'QZA991231AA1', retenciones: 0 } })).toBe('factura_distinta/sucursal');
    expect(motivo({ cfdi: { uuid: 'u', total: 116, emisor_rfc: 'QZB881231BB2', retenciones: 0 } })).toBe('factura_distinta/sucursal');
    expect(motivo({ cfdi: { uuid: 'u', total: 116, emisor_rfc: 'QZA991231AA1', retenciones: 1.25 } })).toBe('retencion/contabilidad');
  });

  it('⭐ DG1-b: una solicitud de otro mes SIN factura PUE se comprueba sola, con la fecha de HOY', () => {
    // Edgar, 2026-12-01: la regla del mes anterior es de la PUE. Sin factura ligada no hay desfase que cuidar, y la
    // póliza se asienta en el mes en curso (nunca en uno ya revisado, que era lo que DG1 cuidaba).
    expect(comprobacionDelVale(vale(), sol({ fecha: '2026-10-30' }), HOY)).toEqual({ listo: true, fecha: HOY });
    const ppd = { uuid: 'u', total: 116, emisor_rfc: 'QZA991231AA1', retenciones: 0, metodo_pago: 'PPD' };
    expect(comprobacionDelVale(vale({ cfdi: ppd }), sol({ fecha: '2026-10-30' }), HOY)).toEqual({ listo: true, fecha: HOY });
    expect(motivo({}, { fecha: '2026-11-16' })).toBe('fecha_futura/sucursal');
    expect(motivo({}, { fecha: '2026-11-01' })).toBe('listo');
  });

  it('⛔ NEGATIVA de DG1-b — con factura PUE de un mes que ya cerró, sigue frenado y es de Contabilidad', () => {
    const pue = { uuid: 'u', total: 116, emisor_rfc: 'QZA991231AA1', retenciones: 0, metodo_pago: 'PUE' };
    const r = comprobacionDelVale(vale({ cfdi: pue }), sol({ fecha: '2026-10-30' }), HOY);
    expect(r).toMatchObject({ listo: false, motivo: 'fecha_otro_mes', quien: 'contabilidad' });
    expect(r.listo ? '' : r.texto).toContain('octubre');
    // El método se lee sin espacios ni mayúsculas, como en la norma fiscal.
    expect(motivo({ cfdi: { ...pue, metodo_pago: ' pue ' } }, { fecha: '2026-10-30' })).toBe('fecha_otro_mes/contabilidad');
    // Y dentro de su propio mes la PUE no frena nada: la fecha sigue siendo la de la solicitud.
    expect(comprobacionDelVale(vale({ cfdi: pue }), sol(), HOY)).toEqual({ listo: true, fecha: '2026-11-10' });
  });

  it('⭐ DG1-c: hasta $1 entre la factura y la solicitud no detiene; más, sí', () => {
    const f = (total: number) => ({ uuid: 'u', total, emisor_rfc: 'QZA991231AA1', retenciones: 0, metodo_pago: 'PPD' });
    // El caso que lo motivó: el vale 0000529 de la 08 y su CFDI difieren dos centavos.
    expect(motivo({ cfdi: f(115.98) })).toBe('listo');
    expect(motivo({ cfdi: f(117) })).toBe('listo');
    expect(motivo({ cfdi: f(115) })).toBe('listo');
    expect(motivo({ cfdi: f(114.99) })).toBe('factura_distinta/sucursal');
    expect(motivo({ cfdi: f(117.01) })).toBe('factura_distinta/sucursal');
  });

  it('⭐ quién: la comprobación en Kepler es de la sucursal; Finanzas sólo autoriza (Francisco, 2026-11-17)', () => {
    // Todo lo que «se comprueba en Kepler» a mano lo hace la sucursal: el «Alta gasto CFDI» es suyo.
    for (const m of [motivo({}, { saldo: 16 }), motivo({ total: 116.01 }), motivo({}, { fecha: '2026-11-16' }),
      motivo({ cfdi: { uuid: 'u', total: 100, emisor_rfc: 'QZA991231AA1', retenciones: 0 } })]) {
      expect(m.endsWith('/sucursal')).toBe(true);
    }
    // Finanzas autoriza la solicitud (y revisa la cancelada); no comprueba.
    expect(motivo({}, { estado: 'N' })).toBe('sin_autorizar/finanzas');
    expect(QUIEN_RESUELVE_TEXTO).toEqual({
      nadie: 'nadie', suite: 'la Suite', aprobacion: 'quien autoriza gastos, en Aprobación', sucursal: 'la sucursal, en Kepler', finanzas: 'Finanzas, en Kepler', contabilidad: 'Contabilidad',
    });
  });

  it('el primer motivo gana, en el orden en que se arreglaría', () => {
    // Rechazado manda sobre todo; con gasto vivo no importa que el total difiera.
    expect(motivo({ status: 'rechazada', total: 1 }, { estado: 'C' })).toBe('rechazado/nadie');
    expect(motivo({ total: 1 }, { gasto_vivo: true })).toBe('ya_comprobado/nadie');
  });

  it('⭐ DG12 (Edgar, 2026-11-20): si la lectura del comprobante dijo otro monto, no se comprueba sola: la sucursal compara', () => {
    const r = comprobacionDelVale(vale({ monto_leido: 6032.48 }), sol(), HOY);
    expect(r).toMatchObject({ listo: false, motivo: 'lectura_distinta', quien: 'sucursal' });
    expect(r.listo ? '' : r.texto).toContain('$6,032.48');
    // Misma tolerancia que el lector: $1 o el 1 % (redondeo e IVA) se da por bueno.
    expect(motivo({ monto_leido: 116.99 })).toBe('listo');
    expect(motivo({ monto_leido: 115.01 })).toBe('listo');
    expect(motivo({ monto_leido: 117.16 })).toBe('listo');               // $116 × 1 % = $1.16
    expect(motivo({ monto_leido: 117.2 })).toBe('lectura_distinta/sucursal');
    expect(motivo({ total: 2000, monto_leido: 2019 }, { total: 2000, saldo: 2000 })).toBe('listo');
    expect(motivo({ total: 2000, monto_leido: 2021 }, { total: 2000, saldo: 2000 })).toBe('lectura_distinta/sucursal');
    // ⛔ NEGATIVA: sin lectura (o cuadró) no frena nada.
    expect(motivo({ monto_leido: null })).toBe('listo');
    expect(motivo({ monto_leido: undefined })).toBe('listo');
    expect(motivo({ monto_leido: Number.NaN })).toBe('listo');
    // El orden: lo de la solicitud y la factura gana; la fecha de otro mes va después (Contabilidad no la ve sin comparar).
    expect(motivo({ monto_leido: 5000 }, { estado: 'N' })).toBe('sin_autorizar/finanzas');
    expect(motivo({ monto_leido: 5000 }, { fecha: '2026-10-30' })).toBe('lectura_distinta/sucursal');
  });

  it('DG12: el monto leído sale de monto_ocr y, si falta, del aviso del lector', () => {
    expect(montoLeidoDelVale('6032.48', null)).toBe(6032.48);
    expect(montoLeidoDelVale(0, 'El comprobante dice $9.00')).toBe(0);
    expect(montoLeidoDelVale(null, '⚠ El comprobante dice $140,007.59 y la solicitud $126.59 (difieren $139,881.00). Revísalo antes de autorizar.')).toBe(140007.59);
    expect(montoLeidoDelVale(null, 'Evidencia subida por quien capturó — falta que alguien la revise · ⚠ El comprobante dice $24.27 y la solicitud $21.00')).toBe(24.27);
    expect(montoDelAviso('⚠ El comprobante dice $1,100 y la solicitud $1,000.00')).toBe(1100);
    // ⛔ NEGATIVA: el aviso de ilegible, una nota cualquiera o nada no inventan un monto.
    expect(montoLeidoDelVale(null, 'No se pudo leer el comprobante automáticamente — revísalo a mano.')).toBeNull();
    expect(montoLeidoDelVale('', 'Evidencia subida por quien capturó — falta que alguien la revise')).toBeNull();
    expect(montoLeidoDelVale(undefined, undefined)).toBeNull();
    expect(montoDelAviso('El comprobante dice $— y la solicitud $5.00')).toBeNull();
  });
});

/**
 * `[PGP.123]` G-PAG.1 — Cómo se nombra el pago del gasto para ir a buscarlo en Kepler. Formas medidas en prod el
 * 2026-11-30: `kdxf` devuelve `tipo-subtipo-folio` (`26-1-0000113`) y los tipos vistos en los pagos de gastos son
 * 26, 25, 55 y 60, todos del género X y naturaleza D.
 */
describe('[PGP.123] G-PAG.1 el nombre del documento que pagó', () => {
  it('arma el nombre con el que Kepler lo encuentra, con el tipo y el subtipo a dos dígitos', () => {
    expect(nombreDelDocumentoKepler('26-1-0000113')).toBe('XD2601-0000113');
    expect(nombreDelDocumentoKepler('25-1-0000007')).toBe('XD2501-0000007');
    expect(nombreDelDocumentoKepler('55-10-0000022')).toBe('XD5510-0000022');
    expect(nombreDelDocumentoKepler(' 26-1-0000200 ')).toBe('XD2601-0000200');
  });

  // ⛔ NEGATIVA: un documento a medias no se nombra — un nombre inventado manda a buscar algo que no existe.
  it('sin tipo, subtipo o folio no inventa un documento', () => {
    expect(nombreDelDocumentoKepler(null)).toBeNull();
    expect(nombreDelDocumentoKepler(undefined)).toBeNull();
    expect(nombreDelDocumentoKepler('')).toBeNull();
    expect(nombreDelDocumentoKepler('26-0000113')).toBeNull();
    expect(nombreDelDocumentoKepler('26-1-')).toBeNull();
    expect(nombreDelDocumentoKepler('XD2601-0000113')).toBeNull();
  });
});

describe('[PGP.226] la norma fiscal del CFDI frena la comprobación (X-A-10)', () => {
  const CASA = { uuid: 'u', total: 116, emisor_rfc: 'QZA991231AA1', retenciones: 0 };
  const S01: MotivoNorma = { regla: 'sin_efectos_fiscales', veredicto: 'requiere_autorizacion', texto: 'Uso S01 (sin efectos fiscales): necesita la autorización de Administración o Contabilidad' };
  const CANCELADA: MotivoNorma = { regla: 'cancelada', veredicto: 'solo_informativa', texto: 'El SAT la tiene cancelada: sólo informativa. Pide la que la sustituye' };

  it('control: la factura en norma (norma null) se comprueba como antes', () => {
    expect(motivo({ cfdi: { ...CASA, norma: null } })).toBe('listo');
  });

  it('⛔ S01 o régimen sin decisión: no se escribe, y le toca a Contabilidad (decide en la bandeja)', () => {
    const r = comprobacionDelVale(vale({ cfdi: { ...CASA, norma: S01 } }), sol(), HOY);
    expect(r).toEqual({
      listo: false, motivo: 'fuera_de_norma', quien: 'contabilidad',
      texto: 'La factura no sirve para el gasto: Uso S01 (sin efectos fiscales): necesita la autorización de Administración o Contabilidad (se decide en Finanzas › Facturas fuera de norma)',
    });
  });

  it('⛔ cancelada (o «no se usa»): no se escribe, y le toca a la sucursal (otra factura)', () => {
    expect(motivo({ cfdi: { ...CASA, norma: CANCELADA } })).toBe('fuera_de_norma/sucursal');
  });

  it('la norma va antes que retenciones, total y RFC (con esa factura lo demás no importa); la solicitud sigue antes', () => {
    expect(motivo({ cfdi: { ...CASA, retenciones: 5, total: 999, emisor_rfc: 'OTRO010101AA1', norma: S01 } })).toBe('fuera_de_norma/contabilidad');
    expect(motivo({ cfdi: { ...CASA, norma: S01 } }, { estado: 'C' })).toBe('cancelada/finanzas');
  });
});
