import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import type { TaxPaymentFormFields } from '@megadulces/platform-core';
import { SolicitudGastoService } from './solicitud-gasto.service';

/**
 * `[PGP.122.19]` (DS65) El lector del documento de la autoridad: el modelo COPIA lo impreso y el servidor lo convierte
 * (periodo, línea de captura, CLABE), busca al acreedor de la autoridad en el catálogo y dice qué hay que revisar. Sólo
 * con `FINANCE_EXPENSES_IMPUESTOS` (DS60). El modelo va simulado: aquí se prueba lo que hace el servidor con lo leído.
 */
const CATALOGO_00 = [
  { clave: 'GS007', nombre: 'SERVICIO DE ADMINISTRACION TRIBUTARIA', rfc: null, usos: 0 },
  { clave: 'GS008', nombre: 'SISTEMA UNICO DE AUTODETERMINACION (SUA)', rfc: null, usos: 0 },
  { clave: 'GS010', nombre: 'SECRETARIA DE FINANZAS DE MICHOACAN', rfc: null, usos: 0 },
];
/** Lo que devolvería el modelo con un formato SIPARE del SUA (cifras de prueba, no de un documento real). */
const sipare = (o: Partial<TaxPaymentFormFields> = {}): TaxPaymentFormFields => ({
  autoridad: 'Instituto Mexicano del Seguro Social', tipo: 'imss', entidad: null, periodo_impreso: '10-2026', importe_total: 1234.5,
  desglose: [{ concepto: 'IMSS', importe: 1000 }, { concepto: 'RCV', importe: 234.5 }],
  fecha_limite: '2099-11-17', fecha_limite_impresa: '17/11/2099', referencia: '0426 ABCD 1234-5678', clabe: null,
  folio: '123456', registro: 'D0899999999', varios_formatos: false, es_recibo_de_pago: false, legible: true, ...o,
});

function lector(f: TaxPaymentFormFields) {
  const sql: Array<{ q: string; b: unknown[] }> = [];
  const trx = { raw: async (q: string, b: unknown[] = []) => { sql.push({ q, b }); return { rows: CATALOGO_00 }; } };
  const tk = { run: async <T>(fn: (t: unknown) => Promise<T>) => fn(trx) };
  const ocr = { extractTaxPaymentForm: async () => f };
  const storage = { getDataUri: async () => 'data:application/pdf;base64,AAAA' };
  const svc = new SolicitudGastoService(tk as never, {} as never, {} as never, {} as never, undefined, undefined, ocr as never, storage as never);
  (svc as unknown as { base: () => Promise<string> }).base = async () => '00';
  return { leer: (puede = true) => svc.leerFormatoDePago('00', { public_id: 'sua.pdf', kind: 'pdf' }, puede), sql };
}

describe('[PGP.122.19] el lector del documento de la autoridad (servidor)', () => {
  it('⭐ sin la clave de Contabilidad no se lee (cada lectura cuesta y el documento es de Contabilidad)', async () => {
    await expect(lector(sipare()).leer(false)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('⭐ un SIPARE: periodo YYYY-MM, línea sin espacios (con sus guiones), el acreedor del SUA y nada que revisar', async () => {
    const { leer, sql } = lector(sipare());
    const r = await leer();
    expect(r.legible).toBe(true);
    expect(r.leido).toMatchObject({ tipo: 'imss', periodo: '2026-10', importe: 1234.5, fecha_limite: '2099-11-17', referencia: '0426ABCD1234-5678', clabe: null });
    expect(r.acreedor?.clave).toBe('GS008');
    expect(r.avisos).toEqual([]);
    expect(sql[0].q).toContain('kepler_ods.kdxd');
    expect(sql[0].b).toEqual(['00']);
  });

  it('la CLABE se propone sólo si cuadra su dígito de control; si no, se avisa', async () => {
    // CLABE de prueba (la misma del spec de la pantalla): dígito de control bien, y la misma con el último mal.
    expect((await lector(sipare({ clabe: '012180001234567899' })).leer()).leido?.clabe).toBe('012180001234567899');
    const mala = await lector(sipare({ clabe: '012180001234567890' })).leer();
    expect(mala.leido?.clabe).toBeNull();
    expect(mala.avisos.join(' ')).toContain('dígito de control');
  });

  it('un impuesto estatal busca al acreedor por el estado', async () => {
    const r = await lector(sipare({ tipo: 'estatal', entidad: 'Michoacán', desglose: [] })).leer();
    expect(r.acreedor?.clave).toBe('GS010');
  });

  it('un tipo que no existe no se propaga ni propone acreedor', async () => {
    const r = await lector(sipare({ tipo: 'predial-raro' })).leer();
    expect(r.leido?.tipo).toBeNull();
    expect(r.acreedor).toBeNull();
  });

  it('el recibo del banco no se toma como formato: se dice por qué y no se propone nada', async () => {
    const r = await lector(sipare({ legible: false, es_recibo_de_pago: true })).leer();
    expect(r.legible).toBe(false);
    expect(r.motivo).toContain('recibo del banco');
    expect(r.leido).toBeNull();
  });

  it('una línea vencida se avisa (y al pedir la frena faltaDelImpuesto)', async () => {
    const r = await lector(sipare({ fecha_limite: '2020-01-17' })).leer();
    expect(r.avisos.join(' ')).toContain('ya pasó');
  });

  it('⭐ prueba visual: si el lector no contestó (sin llave, caído, tardó de más) no se culpa al documento', async () => {
    const r = await lector(sipare({ legible: false, sin_respuesta: true, autoridad: null, importe_total: null, referencia: null })).leer();
    expect(r.legible).toBe(false);
    expect(r.motivo).toBe('El lector no contestó: captura los datos viendo el documento');
    expect(r.leido).toBeNull();
    // Y lo que sí se leyó y no es de la autoridad sigue diciendo eso.
    const k = await lector(sipare({ legible: false, sin_respuesta: false })).leer();
    expect(k.motivo).toBe('No se pudo leer como documento de pago de la autoridad: captura los datos a mano');
  });
});
