import type { ReceiptExpediente, SegundaLecturaResumen } from '@megadulces/contracts';
import type { EntradaDetail } from './entradas.service';
import { cfdiQueCuadra, receiptVerdict } from './receipt-verdict';

/**
 * `[RE.94]` + `[RE.95]` — El banner del panel cuando la lectura del papel está mal (Francisco, 2026-12-02).
 *
 * La forma del caso que lo pidió (importes SINTÉTICOS: el repo es público): una factura escaneada de lado, la primera
 * lectura inventa un total ~8 veces mayor, el CFDI timbrado del mismo emisor iguala a Kepler al centavo, y la liga
 * quedó SUGERIDA (nombre + importe) porque el RFC de Kepler no es el del emisor y el OCR no leyó el UUID.
 */
const KEPLER = 100000.5;
const OCR_INVENTADO = 839700.25;

const detalle = (ocr: number | null, segunda: SegundaLecturaResumen | null = null): EntradaDetail => ({
  entrada: { sucursal: '00', folio: 'RE94001', monto: KEPLER },
  lineas: [{ importe: 86207.33 }],
  deposits: [{ id: 'p1', status: 'recibido', ocr_monto: ocr, files: [{ name: 'factura.pdf' }], segunda_lectura: segunda }],
  cedis_twins: [],
} as unknown as EntradaDetail);

const expediente = (exacta: boolean): ReceiptExpediente => ({
  sucursal: '00', folio: 'RE94001', doc_tipo: 'factura', cubo: 'revisar', motivos: ['Liga sugerida por llaves débiles: confírmala.'],
  checks: [{ clave: 'E1_cuadre', grupo: 'entrada', etiqueta: 'Total contra la entrada', valor: null, estado: 'ok', bloquea: true, nota: null }],
  cfdi: { uuid: 'CE15A2DD-0000-4000-8000-00000000A094', total: KEPLER },
  liga: { metodo: 'nombre_importe', exacta, candidatos: 1 },
  lectura: null, monto_entrada: KEPLER, diferencia: 0, via: 'factura', hallazgos: [],
  nota_credito: null, regla: 'R-v1', tolerancia: { pct: 0.0025, abs: 200 },
} as unknown as ReceiptExpediente);

const segunda = (resultado: SegundaLecturaResumen['resultado'], total: number | null, primera: number | null): SegundaLecturaResumen => ({
  estado: 'leida', resultado, total, primera_total: primera, uuid: null, evidencia: 'Total $100,000.50',
  modelo: 'claude-opus-5-5', at: '2026-12-02T18:00:00.000Z', motivo: null,
});

describe('[RE.94] el CFDI timbrado manda sobre el OCR aunque la liga sea sugerida', () => {
  it('ANTES (sin el CFDI): el OCR inventado decía «cobra de MÁS»', () => {
    const v = receiptVerdict(detalle(OCR_INVENTADO));
    expect(v.tone).toBe('bad');
    expect(v.titulo).toMatch(/^El documento cobra de MÁS/);
  });

  it('con la liga sugerida: ámbar, el total cuadra con el CFDI y el OCR queda en duda, sin «cobra de más»', () => {
    const v = receiptVerdict(detalle(OCR_INVENTADO), false, cfdiQueCuadra(expediente(false)));
    expect(v.tone).toBe('warn');
    expect(v.titulo).toBe('El total cuadra con el CFDI sugerido de ContPAQi');
    expect(v.titulo).not.toMatch(/cobra/);
    expect(v.ocrDesmentido).toBe(true);
    expect(v.ocrMeta).toBe('lectura del OCR en duda: manda el CFDI timbrado');
    expect(v.lectura).toMatch(/Confirma abajo que ese CFDI es el de esta entrada/);
  });

  it('con la liga exacta: verde, como desde RE.35.6', () => {
    const v = receiptVerdict(detalle(OCR_INVENTADO), false, cfdiQueCuadra(expediente(true)));
    expect(v.tone).toBe('ok');
    expect(v.ocrMeta).toBe('lectura del OCR descartada: manda el CFDI de ContPAQi');
  });
});

describe('[RE.95] lo que dijo la segunda lectura con IA, en el panel', () => {
  it('corrige: la lectura guardada ya es la segunda; cuadra y dice cuánto había leído la primera', () => {
    const v = receiptVerdict(detalle(KEPLER, segunda('corrige', KEPLER, OCR_INVENTADO)));
    expect(v.tone).toBe('ok');
    expect(v.titulo).toBe('El documento cuadra con Kepler');
    expect(v.lectura).toMatch(/segunda lectura con IA; la primera había leído \$839,700\.25/);
    expect(v.ocrMeta).toBe('corregido por una segunda lectura con IA (la primera leyó $839,700.25)');
  });

  it('confirma: sigue en rojo, y dice que dos lecturas vieron la misma cifra', () => {
    const v = receiptVerdict(detalle(OCR_INVENTADO, segunda('confirma', OCR_INVENTADO, OCR_INVENTADO)));
    expect(v.tone).toBe('bad');
    expect(v.titulo).toMatch(/^El documento cobra de MÁS/);
    expect(v.lectura).toMatch(/leyó lo mismo: la diferencia está en el papel/);
    expect(v.ocrMeta).toBe('confirmado por una segunda lectura con IA');
  });

  it('difiere: ya no dice «cobra de más»; ámbar y a verificar a ojo', () => {
    const v = receiptVerdict(detalle(OCR_INVENTADO, segunda('difiere', 512000, OCR_INVENTADO)));
    expect(v.tone).toBe('warn');
    expect(v.titulo).toBe('Las dos lecturas del total no coinciden');
    expect(v.lectura).toMatch(/\$839,700\.25.*\$512,000\.00.*\$100,000\.50/);
    expect(v.ocrMeta).toBe('una segunda lectura con IA leyó $512,000.00');
  });

  it('sin_total: ámbar, el total leído no está confirmado', () => {
    const v = receiptVerdict(detalle(OCR_INVENTADO, segunda('sin_total', null, OCR_INVENTADO)));
    expect(v.tone).toBe('warn');
    expect(v.titulo).toBe('El total leído no se pudo confirmar');
  });

  it('una segunda lectura que no se pudo hacer no cambia nada (no se finge una confirmación)', () => {
    const fallida: SegundaLecturaResumen = { ...segunda(null, null, OCR_INVENTADO), estado: 'fallida', motivo: 'La IA no respondió' };
    const v = receiptVerdict(detalle(OCR_INVENTADO, fallida));
    expect(v.tone).toBe('bad');
    expect(v.lectura).not.toMatch(/segunda lectura/);
    expect(v.ocrMeta).toBe('leído de factura.pdf');
  });

  it('con el CFDI que cuadra, el CFDI sigue mandando aunque la segunda lectura difiera', () => {
    const v = receiptVerdict(detalle(OCR_INVENTADO, segunda('difiere', 512000, OCR_INVENTADO)), false, cfdiQueCuadra(expediente(true)));
    expect(v.tone).toBe('ok');
    expect(v.titulo).toBe('El total cuadra con el CFDI de ContPAQi');
  });
});
