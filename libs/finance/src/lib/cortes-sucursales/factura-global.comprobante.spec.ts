import { randomUUID } from 'node:crypto';
import type { KHijo, KNodo } from '@megadulces/platform-core';
import { cfdiDePrueba, escribirXml, type NodoXml } from '@megadulces/platform-core/testing/cfdi-de-prueba';

import { leerResultadoDocNew } from '../customer-ledger/cobro-docnew.escritor';
import { CAMINO_DEL_COMPROBANTE, comprobanteDeLaRespuesta, revisarComprobante, type GlobalConfirmada } from './factura-global.comprobante';
import { concluirFacturaGlobal, llaveDeTicket, type GlobalEnKepler, type RespuestaFacturaGlobal } from './factura-global.escritor';
import { camposDeLaConclusion, guardarConclusion, type CamposPedidoGlobal } from './factura-global.pedido';

/**
 * `[CSU.GL.5.2]` R5b — El XML de la global, tomado de la respuesta de Kepler al timbrarla (D9 a, Edgar, 2026-12-17).
 *
 * La respuesta es de mentira pero con la forma medida en la de R0 (sólo los nombres): el CFDI en
 * `resLib › KDMX › CFDI › resLibFE › XMLsat`, y al lado, otras ramas con configuración de la sucursal (aquí con nombres
 * neutros). Sus valores son «secretos» aleatorios por corrida, y la prueba más importante es que no salgan.
 *
 * ⭐ El testigo del XML no es el código que lo arma: es `escribirXml` de la pieza de pruebas, escrito aparte, y el sello, que no
 * valida si un solo carácter cambia.
 */
const SECRETO = `secreto-${randomUUID()}`;

const el = (nombre: string, hijos: KHijo[] = [], valor = ''): KNodo => ({ nombre, valor, hijos });
const elm = (n: KNodo): KHijo => ({ tipo: 'elm', nodo: n });
const att = (nombre: string, valor: string): KHijo => ({ tipo: 'att', nombre, valor });
/** Un nodo de XML como lo trae Kepler: atributos e hijos en `hijos`. */
const aKepler = (n: NodoXml): KNodo => el(n.nombre, [...n.atributos.map(([k, v]) => att(k, v)), ...n.hijos.map((h) => elm(aKepler(h)))]);

interface FormaDeLaRespuesta { sinKdmx?: boolean; dosXmlSat?: boolean; soloEnLaRamaDeLosSecretos?: boolean }

/** La respuesta de `DocNew`, con la forma de la de R0. */
function respuesta(comprobante: KNodo, o: FormaDeLaRespuesta = {}): KNodo {
  const xmlSat = el('XMLsat', [elm(comprobante), elm(el('CadenaOrig', [att('Info', '||la cadena de Kepler, que no se usa||')])), elm(el('ok', [], '1'))]);
  const secretos = el('configuracion', [
    elm(el('Emisor', [att('Rfc', 'EKU9003173C9'), elm(el('dato', [att('a', SECRETO), att('b', `${SECRETO}.x`), att('c', `${SECRETO}.y`)]))])),
    elm(el('otroDato', [att('ok', '1'), att('p1', SECRETO), att('p3', SECRETO)])),
    ...(o.soloEnLaRamaDeLosSecretos ? [elm(el('XMLsat', [elm(comprobante)]))] : []),
  ]);
  const fe = el('resLibFE', [
    elm(el('ok', [], '1')), elm(el('stamped', [], '1')),
    ...(o.soloEnLaRamaDeLosSecretos ? [] : [elm(xmlSat)]), ...(o.dosXmlSat ? [elm(xmlSat)] : []),
  ]);
  const kdmx = el('KDMX', [elm(el('CFDI', [elm(secretos), elm(fe)])), elm(el('xmlIn', [att('x', SECRETO)]))]);
  const resLib = el('resLib', [
    ...(o.sinKdmx ? [] : [elm(kdmx)]),
    elm(el('resDoc', [elm(el('ok', [], '1')), elm(el('folio', [], '0000314')), elm(el('npoliza', [], '197'))])),
    elm(el('ok', [], '1')),
  ]);
  return { nombre: '', valor: '', hijos: [elm(el('ok', [], '1')), elm(resLib)] };
}

const UUID = '1C170000-0000-4000-8000-000000000314';
const global = (total: string, x: Partial<GlobalConfirmada> = {}): GlobalConfirmada => ({ sucursal: '04', folio: '0000314', total: Number(total), tickets: 3, uuid: UUID, ...x });

describe('[CSU.GL.5.2] el comprobante sale de la respuesta por su camino, y nada más', () => {
  it('es el CFDI timbrado, letra por letra, y valida', () => {
    const c = cfdiDePrueba();
    const r = comprobanteDeLaRespuesta(respuesta(aKepler(c.arbol)));
    expect(r).toEqual({ ok: true, xml: c.xml });
    expect(revisarComprobante(r, global(c.total))).toEqual(r);
  });

  it('⛔ no trae nada de la configuración de timbrado de la sucursal', () => {
    const r = comprobanteDeLaRespuesta(respuesta(aKepler(cfdiDePrueba().arbol)));
    expect(r.ok && r.xml).toBeTruthy();
    expect(JSON.stringify(r)).not.toContain(SECRETO);
    expect(JSON.stringify(r)).not.toMatch(/configuracion|otroDato|<dato|CadenaOrig/);
  });

  it('⛔ no lo busca en profundidad: en la rama de los secretos no lo encuentra', () => {
    const r = comprobanteDeLaRespuesta(respuesta(aKepler(cfdiDePrueba().arbol), { soloEnLaRamaDeLosSecretos: true }));
    expect(r).toEqual({ ok: false, falla: 'la respuesta no trae XMLsat' });
    expect(JSON.stringify(r)).not.toContain(SECRETO);
  });

  it('el camino es el medido en la respuesta de R0', () => {
    expect(CAMINO_DEL_COMPROBANTE).toEqual(['resLib', 'KDMX', 'CFDI', 'resLibFE', 'XMLsat', 'cfdi:Comprobante']);
  });

  it('sin el camino, o con dos donde va uno, dice qué falta y no adivina', () => {
    const k = aKepler(cfdiDePrueba().arbol);
    expect(comprobanteDeLaRespuesta(respuesta(k, { sinKdmx: true }))).toEqual({ ok: false, falla: 'la respuesta no trae KDMX' });
    expect(comprobanteDeLaRespuesta(respuesta(k, { dosXmlSat: true }))).toEqual({ ok: false, falla: 'la respuesta trae XMLsat más de una vez' });
    expect(comprobanteDeLaRespuesta(undefined)).toEqual({ ok: false, falla: 'la respuesta no trae resLib' });
    expect(comprobanteDeLaRespuesta(respuesta(el('cfdi:Otro')))).toEqual({ ok: false, falla: 'la respuesta no trae cfdi:Comprobante' });
  });

  it('la respuesta sigue diciendo el mismo folio fiscal que su comprobante', () => {
    const c = cfdiDePrueba({ uuid: UUID });
    expect(leerResultadoDocNew(respuesta(aKepler(c.arbol)))).toMatchObject({ estado: 'alta', folio: '0000314', uuid: UUID });
  });

  it('escapa lo que XML no deja escribir tal cual, y el sello lo confirma', () => {
    const c = cfdiDePrueba({ nombreEmisor: 'DULCES & BOTANAS <EL "SOL"> S.A.' });
    const r = comprobanteDeLaRespuesta(respuesta(aKepler(c.arbol)));
    expect(r).toEqual({ ok: true, xml: c.xml });
    expect(c.xml).toContain('Nombre="DULCES &amp; BOTANAS &lt;EL &quot;SOL&quot;&gt; S.A."');
    expect(revisarComprobante(r, global(c.total)).ok).toBe(true);
  });

  it('los atributos van antes que los hijos aunque Kepler los mezcle', () => {
    const c = cfdiDePrueba();
    const k = aKepler(c.arbol);
    const [hijo] = k.hijos.splice(k.hijos.findIndex((h) => h.tipo === 'elm'), 1);
    k.hijos.unshift(hijo);
    expect(k.hijos[0].tipo).toBe('elm');
    const r = comprobanteDeLaRespuesta(respuesta(k));
    expect(r).toEqual({ ok: true, xml: c.xml });
    expect(revisarComprobante(r, global(c.total)).ok).toBe(true);
  });

  it('⛔ texto dentro de un elemento, caracteres de control o un nombre que no es de XML → no se arma', () => {
    const conTexto = aKepler(cfdiDePrueba().arbol);
    conTexto.hijos.push(elm(el('cfdi:Addenda', [], 'texto')));
    expect(comprobanteDeLaRespuesta(respuesta(conTexto))).toMatchObject({ ok: false, falla: expect.stringMatching(/texto/) });
    const conSalto = aKepler(cfdiDePrueba({ nombreEmisor: 'DOS\nRENGLONES' }).arbol);
    expect(comprobanteDeLaRespuesta(respuesta(conSalto))).toMatchObject({ ok: false, falla: expect.stringMatching(/control/) });
    const malNombre = aKepler(cfdiDePrueba().arbol);
    malNombre.hijos.unshift(att('a"b', 'x'));
    expect(comprobanteDeLaRespuesta(respuesta(malNombre))).toMatchObject({ ok: false, falla: expect.stringMatching(/nombre/) });
  });

  it('un día con descuento y el día más grande (1,061 tickets), también', () => {
    const conDescuento = cfdiDePrueba({ descuento: 2.5 });
    expect(revisarComprobante(comprobanteDeLaRespuesta(respuesta(aKepler(conDescuento.arbol))), global(conDescuento.total)).ok).toBe(true);
    const importes = Array.from({ length: 1061 }, (_x, i) => 5 + (i % 97) / 10);
    const grande = cfdiDePrueba({ importes });
    const r = revisarComprobante(comprobanteDeLaRespuesta(respuesta(aKepler(grande.arbol))), global(grande.total, { tickets: 1061 }));
    expect(r).toEqual({ ok: true, xml: grande.xml });
  });
});

describe('[CSU.GL.5.2] antes de guardarlo: que sea el de la global que Kepler confirmó', () => {
  const c = cfdiDePrueba();
  const r = comprobanteDeLaRespuesta(respuesta(aKepler(c.arbol)));

  it.each<[string, Partial<GlobalConfirmada>, RegExp]>([
    ['otro folio fiscal', { uuid: '1C170000-0000-4000-8000-000000000999' }, /folio fiscal del timbre/],
    ['Kepler no dijo el folio fiscal', { uuid: null }, /no dijo el folio fiscal/],
    ['otra sucursal', { sucursal: '05' }, /serie/],
    ['otro folio', { folio: '0000315' }, /el folio no es/],
  ])('⛔ %s → no se guarda', (_n, x, falla) => {
    expect(revisarComprobante(r, global(c.total, x))).toEqual({ ok: false, falla: expect.stringMatching(falla) });
  });

  it('el folio fiscal en minúsculas es el mismo', () => {
    expect(revisarComprobante(r, global(c.total, { uuid: UUID.toLowerCase() })).ok).toBe(true);
  });

  it('el total: dentro del redondeo con que la pestaña dice «cuadra» sí; un centavo más allá, no', () => {
    // 3 tickets: el margen es un peso.
    expect(revisarComprobante(r, global((Number(c.total) + 1).toFixed(2))).ok).toBe(true);
    expect(revisarComprobante(r, global((Number(c.total) - 1).toFixed(2))).ok).toBe(true);
    expect(revisarComprobante(r, global((Number(c.total) + 1.01).toFixed(2)))).toEqual({ ok: false, falla: expect.stringMatching(/total/) });
    // 1,000 tickets: 50 pesos.
    expect(revisarComprobante(r, global((Number(c.total) + 50).toFixed(2), { tickets: 1000 })).ok).toBe(true);
    expect(revisarComprobante(r, global((Number(c.total) + 50.01).toFixed(2), { tickets: 1000 })).ok).toBe(false);
  });

  it('⛔ un centavo cambiado en lo que trajo Kepler → el sello no valida', () => {
    const k = aKepler(c.arbol);
    const total = k.hijos.find((h): h is Extract<KHijo, { tipo: 'att' }> => h.tipo === 'att' && h.nombre === 'Total');
    if (!total) throw new Error('sin Total');
    total.valor = (Number(total.valor) + 0.01).toFixed(2);
    expect(revisarComprobante(comprobanteDeLaRespuesta(respuesta(k)), global(c.total))).toEqual({ ok: false, falla: expect.stringMatching(/sello_no_valida/) });
  });

  it('lo que falla lo dice sin ningún valor del comprobante', () => {
    const fallas = [
      revisarComprobante(r, global(c.total, { uuid: '1C170000-0000-4000-8000-000000000999' })),
      revisarComprobante(r, global('1.00')),
      revisarComprobante({ ok: true, xml: c.xml.replace(c.total, '9.99') }, global(c.total)),
      revisarComprobante(undefined, global(c.total)),
    ];
    for (const f of fallas) {
      expect(f.ok).toBe(false);
      expect(JSON.stringify(f)).not.toMatch(new RegExp([UUID, c.total, 'EKU9003173C9', '0000314'].map((x) => x.replace(/\./g, '\\.')).join('|')));
    }
  });
});

describe('[CSU.GL.5.2] concluir: el XML va con la global escrita, o se dice por qué no', () => {
  const c = cfdiDePrueba();
  const a = { peticion: { sucursal: '04', dia: '2026-12-16', fuera: [], tickets: [1, 2, 3].map((n) => ({ caja: '1', folio: String(n).padStart(7, '0'), importe: 1 })) }, totales: { subtotal: 0, descuento: 0, neto: 0, ieps: 0, iva: 0, total: Number(c.total) } };
  const enKepler: GlobalEnKepler[] = [{ folio: '0000314', total: c.total, tickets: 3, llaves: a.peticion.tickets.map(llaveDeTicket) }];
  const alta = (comprobante = comprobanteDeLaRespuesta(respuesta(aKepler(c.arbol)))): Extract<RespuestaFacturaGlobal, { estado: 'alta' }> => ({ estado: 'alta', folio: '0000314', uuid: UUID, poliza: '197', comprobante });
  const ahora = '2026-12-17T07:06:00.000Z';

  it('Kepler la timbró y su comprobante es el de ella → la escrita lleva su XML, y el pedido lo guarda al pasar a escrito', () => {
    const k = concluirFacturaGlobal(a, alta(), enKepler);
    expect(k).toEqual({ estado: 'escrita', folio: '0000314', uuid: UUID, poliza: '197', total: Number(c.total), avisos: [], xml: c.xml });
    expect(camposDeLaConclusion(k, ahora)).toMatchObject({ status: 'escrito', kepler_uuid: UUID, kepler_cfdi_xml: c.xml });
    expect(camposDeLaConclusion(k, ahora)).not.toHaveProperty('detalle');
  });

  it('⛔ no pasa una comprobación → escrita igual, sin XML, y la historia dice cuál', () => {
    const k = concluirFacturaGlobal(a, { ...alta(), uuid: '1C170000-0000-4000-8000-000000000999' }, enKepler);
    expect(k).toMatchObject({ estado: 'escrita', folio: '0000314', sin_xml: expect.stringMatching(/folio fiscal del timbre/) });
    expect(k).not.toHaveProperty('xml');
    const campos = camposDeLaConclusion(k, ahora);
    expect(campos).toMatchObject({ status: 'escrito', kepler_folio: '0000314', detalle: expect.stringMatching(/^Su XML no se tomó de la respuesta de Kepler: .*Llega después por ContPAQi$/) });
    expect(campos).not.toHaveProperty('kepler_cfdi_xml');
    // Lo que lee la pantalla no cambia.
    expect(campos.note).toBe('Quedó en Kepler con el folio 0000314');
  });

  it('la respuesta no trae el comprobante → escrita igual, y se dice', () => {
    const k = concluirFacturaGlobal(a, alta({ ok: false, falla: 'la respuesta no trae XMLsat' }), enKepler);
    expect(k).toMatchObject({ estado: 'escrita', sin_xml: 'la respuesta no trae XMLsat' });
  });

  it('sin respuesta (se confirmó en la base de Kepler) no hay comprobante que revisar: ni XML ni falla', () => {
    const k = concluirFacturaGlobal(a, { estado: 'incierta', motivo: 'se cortó' }, enKepler);
    expect(k).toMatchObject({ estado: 'escrita', uuid: null });
    expect(k).not.toHaveProperty('xml');
    expect(k).not.toHaveProperty('sin_xml');
  });

  it('Kepler dijo que sí y su base no la tiene → en duda, y el comprobante no va a ningún lado', () => {
    const k = concluirFacturaGlobal(a, alta(), []);
    expect(k).toMatchObject({ estado: 'en_duda' });
    expect(JSON.stringify(k)).not.toContain('Comprobante');
  });
});

describe('[CSU.GL.5.2] guardar lo que concluyó: si el XML no se puede guardar, la global queda escrita igual', () => {
  const conXml: CamposPedidoGlobal = { status: 'escrito', note: 'Quedó en Kepler con el folio 0000314', kepler_folio: '0000314', kepler_uuid: UUID, kepler_cfdi_xml: '<x/>' };

  it('se guarda con su XML, en una sola escritura', async () => {
    const mover = vi.fn<(c: CamposPedidoGlobal) => Promise<boolean>>(async () => true);
    expect(await guardarConclusion(mover, conXml)).toBe(conXml);
    expect(mover.mock.calls).toEqual([[conXml]]);
  });

  it('⛔ falla al guardar con el XML → se guarda sin él, y la historia dice el código del error, no su mensaje', async () => {
    const error = Object.assign(new Error(`column "kepler_cfdi_xml" does not exist; Failing row contains (${SECRETO})`), { code: '42703' });
    const mover = vi.fn(async (c: CamposPedidoGlobal) => { if (c.kepler_cfdi_xml) throw error; return true; });
    const r = await guardarConclusion(mover, conXml);
    expect(r).toEqual({ status: 'escrito', note: conXml.note, kepler_folio: '0000314', kepler_uuid: UUID, detalle: 'Su XML no se pudo guardar (42703): llega después por ContPAQi' });
    expect(mover).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(mover.mock.calls[1])).not.toContain(SECRETO);
  });

  it('otro proceso ya lo movió → no se insiste (guarda el que ganó)', async () => {
    const mover = vi.fn<(c: CamposPedidoGlobal) => Promise<boolean>>(async () => false);
    expect(await guardarConclusion(mover, conXml)).toBe(conXml);
    expect(mover).toHaveBeenCalledTimes(1);
  });

  it('sin XML, un error sigue siendo un error: no se esconde', async () => {
    const { kepler_cfdi_xml: _x, ...sin } = conXml;
    void _x;
    await expect(guardarConclusion(async () => { throw new Error('la base no contesta'); }, sin)).rejects.toThrow('la base no contesta');
  });
});

describe('[CSU.GL.5.2] la pieza de pruebas escribe el mismo XML que la respuesta', () => {
  it('escribirXml de un nodo sin hijos cierra solo', () => {
    expect(escribirXml({ nombre: 'a', atributos: [['b', '1']], hijos: [] })).toBe('<a b="1"/>');
  });
});
