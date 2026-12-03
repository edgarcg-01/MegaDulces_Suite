import { correrPasada, SegundaLecturaFacturasService, type LlamadaSegundaLectura, type PiezasPasada } from './segunda-lectura.service';
import { leerConfigSegundaLectura, lecturaDesdeModelo, type FilaParaReleer, type ParcheSegundaLectura, type SegundaLecturaGuardada } from './segunda-lectura';

/**
 * `[RE.95]` La pasada de la segunda lectura, sin base, sin bucket y sin modelo: lo que se guarda, lo que se
 * reintenta, el tope y el latido. Importes SINTÉTICOS (el repo es público).
 */

const PDF = 'data:application/pdf;base64,JVBERi0xLjQK';
const fila = (id: string, over: Partial<FilaParaReleer> = {}): FilaParaReleer => ({
  id, receipt_monto: '100000.50', ocr_monto: '839700.25', ocr_subtotal: null, proveedor_nombre: 'PROVEEDOR DE PRUEBA SA DE CV',
  proveedor_rfc: null, ocr_raw: { total: 839700.25, lines: [] },
  files: [{ role: 'factura', public_id: `docs/${id}.pdf`, name: `${id}.pdf` }], ...over,
});
const leida = (total: string, origen = 'factura'): LlamadaSegundaLectura => ({
  estado: 'leida', modelo: 'claude-opus-5-5', tokens: { entrada: 9000, salida: 800 },
  campos: lecturaDesdeModelo({
    legible: 'si', origen_del_total: origen, total, renglon_del_total: `Total ${total}`, subtotal: '', iva: '', uuid: '',
    serie: '', folio: '', rfc_emisor: '', nombre_emisor: '', fecha: '',
  })!,
});

function piezas(over: Partial<PiezasPasada> = {}) {
  const guardados: { id: string; parche: ParcheSegundaLectura }[] = [];
  const p: PiezasPasada = {
    cfg: { ...leerConfigSegundaLectura({}), lote: 5, topeDiario: 60 },
    conSenalesDeProveedor: true,
    ahora: () => '2026-12-02T18:00:00.000Z',
    tomadasHoy: async () => 0,
    candidatas: async () => [fila('a')],
    bajar: async () => PDF,
    leer: async () => leida('$100,000.50'),
    guardar: async (f, parche) => { guardados.push({ id: f.id, parche }); return true; },
    ...over,
  };
  return { p, guardados };
}
const seg = (x: { parche: ParcheSegundaLectura }) => x.parche.ocr_raw['segunda_lectura'] as SegundaLecturaGuardada;

describe('[RE.95] la pasada', () => {
  it('corrige: guarda la segunda lectura como la lectura de la fila', async () => {
    const { p, guardados } = piezas();
    const r = await correrPasada(p);
    expect(r).toMatchObject({ revisadas: 1, releidas: 1, cobradas: 1, por_resultado: { corrige: 1 }, errores: [] });
    expect(guardados[0].parche.columnas).toMatchObject({ ocr_monto: 100000.5, monto_match: true });
    expect(seg(guardados[0])).toMatchObject({ estado: 'leida', resultado: 'corrige', primera_total: 839700.25, cobrada: true, hoja: 'a.pdf' });
  });

  it('confirma / difiere: sólo anota, la fila no cambia', async () => {
    let n = 0;
    const { p, guardados } = piezas({
      candidatas: async () => [fila('a'), fila('b')],
      leer: async () => (n++ === 0 ? leida('$839,700.25') : leida('$512,000.00')),
    });
    const r = await correrPasada(p);
    expect(r.por_resultado).toMatchObject({ confirma: 1, difiere: 1 });
    expect(guardados.map((g) => g.parche.columnas)).toEqual([{}, {}]);
  });

  it('⛔ un total leído de NUESTRA hoja no corrige aunque iguale a Kepler', async () => {
    const { p, guardados } = piezas({ leer: async () => leida('$100,000.50', 'hoja_interna') });
    await correrPasada(p);
    expect(seg(guardados[0]).resultado).toBe('sin_total');
    expect(guardados[0].parche.columnas).toEqual({});
  });

  it('respeta el tope del día: con 58 de 60 tomadas, pide sólo 2', async () => {
    let pedidas = -1;
    const { p } = piezas({ tomadasHoy: async () => 58, candidatas: async (n) => { pedidas = n; return []; } });
    const r = await correrPasada(p);
    expect(pedidas).toBe(2);
    expect(r).toMatchObject({ hoy: 58, tope: 60, revisadas: 0 });
  });

  it('con el tope alcanzado no pide nada ni llama al modelo', async () => {
    const candidatas = vi.fn(async () => [fila('a')]);
    const leer = vi.fn(async () => leida('$100,000.50'));
    const { p } = piezas({ tomadasHoy: async () => 60, candidatas, leer });
    await correrPasada(p);
    expect(candidatas).not.toHaveBeenCalled();
    expect(leer).not.toHaveBeenCalled();
  });

  it('un archivo que no baja NO se anota (puede ser una caída del almacén): se reintenta', async () => {
    const { p, guardados } = piezas({ bajar: async () => null });
    const r = await correrPasada(p);
    expect(r.sin_releer.reintentar).toBe(1);
    expect(guardados).toHaveLength(0);
  });

  it('sin hoja del proveedor en el bucket: se anota sin llamar al modelo (no vuelve a tocar la cola)', async () => {
    const leer = vi.fn();
    const { p, guardados } = piezas({ candidatas: async () => [fila('a', { files: [{ role: 'orden_entrada', public_id: 'docs/oe.pdf' }] })], leer });
    const r = await correrPasada(p);
    expect(leer).not.toHaveBeenCalled();
    expect(r.sin_releer.sin_hoja).toBe(1);
    expect(seg(guardados[0])).toMatchObject({ estado: 'sin_archivo', cobrada: false });
  });

  it('una falla pasajera del modelo (429, 5xx, tiempo) se reintenta; una definitiva (400) se anota', async () => {
    const pasajera = piezas({ leer: async () => ({ estado: 'fallida', motivo: 'HTTP 529', definitiva: false, tokens: null }) });
    expect((await correrPasada(pasajera.p)).sin_releer.reintentar).toBe(1);
    expect(pasajera.guardados).toHaveLength(0);
    const definitiva = piezas({ leer: async () => ({ estado: 'fallida', motivo: 'HTTP 400', definitiva: true, tokens: null }) });
    expect((await correrPasada(definitiva.p)).sin_releer.fallida).toBe(1);
    expect(seg(definitiva.guardados[0])).toMatchObject({ estado: 'fallida', cobrada: false });
  });

  it('ilegible / rechazada se anotan como cobradas (cuentan contra el tope)', async () => {
    const { p, guardados } = piezas({ leer: async () => ({ estado: 'ilegible', motivo: 'no', modelo: 'm', tokens: { entrada: 1, salida: 1 } }) });
    const r = await correrPasada(p);
    expect(r).toMatchObject({ cobradas: 1, sin_releer: { ilegible: 1 } });
    expect(seg(guardados[0])).toMatchObject({ estado: 'ilegible', cobrada: true });
  });

  it('una fila que truena no tumba la pasada: queda en errores y sigue con la siguiente', async () => {
    const { p } = piezas({
      candidatas: async () => [fila('a'), fila('b')],
      guardar: async (f) => { if (f.id === 'a') throw new Error('se cayó la base'); return true; },
    });
    const r = await correrPasada(p);
    expect(r.errores).toEqual(['a: se cayó la base']);
    expect(r.releidas).toBe(1);
  });

  it('si otra pasada ya la anotó (guardar = false), no se cuenta dos veces', async () => {
    const { p } = piezas({ guardar: async () => false });
    expect((await correrPasada(p)).releidas).toBe(0);
  });
});

describe('[RE.95] la llamada al modelo', () => {
  const cfg = leerConfigSegundaLectura({});
  const svc = (resp: unknown, falla?: Error) => {
    const anthropic = { hasApiKey: true, messages: vi.fn(async () => { if (falla) throw falla; return resp; }) };
    return { s: new SegundaLecturaFacturasService(null as never, null as never, null as never, anthropic as never), anthropic };
  };
  const json = (o: unknown) => ({ model: 'claude-opus-5-5', stop_reason: 'end_turn', usage: { input_tokens: 9000, output_tokens: 700 }, content: [{ type: 'text', text: JSON.stringify(o) }] });
  const buena = { legible: 'si', origen_del_total: 'factura', total: '$100,000.50', renglon_del_total: 'Total', subtotal: '', iva: '', uuid: '', serie: '', folio: '', rfc_emisor: '', nombre_emisor: '', fecha: '' };

  it('manda el PDF como documento, con structured outputs y effort, y SIN el monto de Kepler', async () => {
    const { s, anthropic } = svc(json(buena));
    const r = await s.leer('JVBERi0x', 'application/pdf', cfg);
    expect(r).toMatchObject({ estado: 'leida', campos: { total: 100000.5 }, tokens: { entrada: 9000, salida: 700 } });
    const [params, opts] = anthropic.messages.mock.calls[0] as unknown as [Record<string, any>, Record<string, unknown>];
    expect(params).toMatchObject({ model: 'claude-opus-5-5', effort: 'medium', outputFormat: { type: 'json_schema' } });
    expect(params['toolChoice']).toBeUndefined(); // Opus 5.5 responde 400 al tool_choice forzado
    expect(params['thinking']).toBeUndefined();   // Opus 5.5 piensa siempre; {type:'disabled'} es 400
    expect(params['messages'][0].content[0]).toMatchObject({ type: 'document', source: { media_type: 'application/pdf' } });
    expect(JSON.stringify(params['messages'])).not.toMatch(/100000|100,000/);
    expect(opts).toMatchObject({ timeoutMs: 120000 });
  });

  it('refusal y max_tokens son lectura fallida, nunca datos', async () => {
    expect((await svc({ ...json(buena), stop_reason: 'refusal', stop_details: { category: 'cyber' } }).s.leer('x', 'application/pdf', cfg)).estado).toBe('rechazada');
    expect((await svc({ ...json(buena), stop_reason: 'max_tokens' }).s.leer('x', 'application/pdf', cfg)).estado).toBe('incompleta');
  });

  it('legible = no es ilegible; una respuesta sin la forma del esquema es fallida definitiva', async () => {
    expect((await svc(json({ ...buena, legible: 'no' })).s.leer('x', 'application/pdf', cfg)).estado).toBe('ilegible');
    expect(await svc(json({ hola: 1 })).s.leer('x', 'application/pdf', cfg)).toMatchObject({ estado: 'fallida', definitiva: true });
  });

  it('400 es definitiva; 529 y la red se reintentan; el error nunca lleva el archivo', async () => {
    const e400 = Object.assign(new Error('Anthropic HTTP 400: bad'), { status: 400 });
    const e529 = Object.assign(new Error(`Anthropic HTTP 529: ${'A'.repeat(150)}`), { status: 529 });
    expect(await svc(null, e400).s.leer('x', 'application/pdf', cfg)).toMatchObject({ estado: 'fallida', definitiva: true });
    const r = await svc(null, e529).s.leer('x', 'application/pdf', cfg);
    expect(r).toMatchObject({ estado: 'fallida', definitiva: false });
    expect((r as { motivo: string }).motivo).toMatch(/\[base64 omitido\]/);
    expect(await svc(null, new Error('fetch failed')).s.leer('x', 'application/pdf', cfg)).toMatchObject({ definitiva: false });
  });
});
