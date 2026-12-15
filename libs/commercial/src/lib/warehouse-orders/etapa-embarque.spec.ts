/**
 * `[GP.14.2]` «En posición» y «Cargado» en la consola: la etapa de piso del checado al camión sale de la MISMA
 * función (`etapaDePedido`), y los conteos por etapa las ponen en su lugar del flujo sólo si hay.
 * Casos sintéticos (sin datos de prod): la regla, sus bordes y sus negativas.
 */
import type { WarehouseOrderRow } from '@megadulces/contracts';
import { etapaDePedido, etapaDelPiso, type HechosPedido } from './etapa-pedido';
import { armarRespuesta } from './warehouse-orders.engine';

const kepler = (estatus: string | null, extra: Partial<HechosPedido> = {}): HechosPedido => ({
  origen: 'kepler', kepler: estatus, ola: null, checado: null, ...extra,
});
const acomodado = (codigos: string[], cargado = false) => ({ embarque: { posiciones: codigos, cargado } });

describe('[GP.14.2] etapa de piso: del checado al camión', () => {
  it('checado con bultos en posición → «en_posicion», del piso, sin desfase contra Kepler CHECADO', () => {
    expect(etapaDePedido(kepler('CHECADO', { checado: 'checado', ...acomodado(['E03']) })))
      .toEqual({ etapa: 'en_posicion', fuente: 'piso', desfase: null });
  });

  it('subió completo a la unidad → «cargado», aunque le quede una fila de posición', () => {
    expect(etapaDePedido(kepler('CHECADO', { checado: 'checado', ...acomodado(['E03'], true) })))
      .toEqual({ etapa: 'cargado', fuente: 'piso', desfase: null });
  });

  it('cargado y Kepler ya EMBARCADO: embarcado, de Kepler, y NO es desfase (la pasada escribe al terminar la carga)', () => {
    expect(etapaDePedido(kepler('EMBARCADO', { checado: 'checado', ...acomodado([], true) })))
      .toEqual({ etapa: 'embarcado', fuente: 'kepler', desfase: null });
  });

  it('⭐ Kepler EMBARCADO con bultos todavía en posición: embarcado, y SE MARCA (la unidad salió sin ellos según Kepler)', () => {
    expect(etapaDePedido(kepler('EMBARCADO', { checado: 'checado', ...acomodado(['E01']) })))
      .toEqual({ etapa: 'embarcado', fuente: 'kepler', desfase: 'kepler_adelante' });
  });

  it('⭐ en posición o cargado con Kepler todavía SURTIDO: el CHECADO no llegó a Kepler → piso adelante, se marca', () => {
    expect(etapaDePedido(kepler('SURTIDO', { checado: 'checado', ...acomodado(['E02']) })))
      .toEqual({ etapa: 'en_posicion', fuente: 'piso', desfase: 'piso_adelante' });
    expect(etapaDePedido(kepler('SURTIDO', { checado: 'checado', ...acomodado([], true) })))
      .toEqual({ etapa: 'cargado', fuente: 'piso', desfase: 'piso_adelante' });
  });

  it('NEGATIVA: checado sin posición ni carga sigue «checado» (no se inventa «en posición»)', () => {
    expect(etapaDelPiso(kepler('CHECADO', { checado: 'checado', ...acomodado([]) }))).toBe('checado');
    expect(etapaDelPiso(kepler('CHECADO', { checado: 'checado', embarque: null }))).toBe('checado');
  });

  it('NEGATIVA: un checado ABIERTO no está en posición aunque traiga una fila (sólo lo terminado se acomoda)', () => {
    expect(etapaDelPiso(kepler('SURTIDO', { checado: 'en_checado', ...acomodado(['E03'], true) }))).toBe('checando');
  });

  it('NEGATIVA: cancelado en Kepler manda sobre el camión', () => {
    expect(etapaDePedido(kepler('CANCELADO', { checado: 'checado', ...acomodado(['E03'], true) })).etapa).toBe('cancelado');
  });

  it('las etapas de antes no cambian sin embarque (regresión del rango de hitos)', () => {
    expect(etapaDePedido(kepler('SURTIDO', { checado: 'checado' }))).toEqual({ etapa: 'checado', fuente: 'piso', desfase: 'piso_adelante' });
    expect(etapaDePedido(kepler('EMBARCADO', { checado: 'checado' }))).toEqual({ etapa: 'embarcado', fuente: 'kepler', desfase: 'kepler_adelante' });
    expect(etapaDePedido(kepler('CHECADO', { checado: 'en_checado' }))).toEqual({ etapa: 'checado', fuente: 'kepler', desfase: 'kepler_adelante' });
  });
});

describe('[GP.14.2] conteos por etapa: En posición y Cargado sólo si hay', () => {
  const per = { from: '2026-12-01', to: '2026-12-31' };
  const ALCANCE = { todas: true, sucursales: [] };
  const SIN_FILTRO = { estatus: [], etapa: [], origen: null, sucursal: null, q: null, preventa: false };
  const fila = (folio: string, etapa: WarehouseOrderRow['etapa'], posiciones?: string[]): WarehouseOrderRow => ({
    clave: `01-1-${folio}`, sucursal: '01', sucursal_nombre: 'Sucursal 01', serie: 1, folio, documento: `UD4001-${folio}`,
    fecha: '2026-12-14', hora: '09:00', origen: 'TELEMARK', estatus: 'CHECADO', estatus_kepler: 'CHECADO',
    cliente_code: null, destino_nombre: null, destino_ciudad: null, vendedor_code: null, vendedor_nombre: null,
    renglones: 1, volumen: [], importe: 1, guia: null, transporte: null, chofer: null, resp_surtido: null,
    resp_checado: null, resp_embarque: null, horas_abierto: null, etapa, etapa_fuente: 'piso', desfase: null,
    order_id: null, carretas: [], ...(posiciones ? { posiciones } : {}),
  });
  const ahora = new Date('2026-12-14T18:00:00Z');

  it('con pedidos acomodados y cargados: van entre Checado y Embarcado, con su número', () => {
    const r = armarRespuesta([fila('0990001', 'checado'), fila('0990002', 'en_posicion', ['E03']), fila('0990003', 'cargado', [])], SIN_FILTRO, per, ALCANCE, ahora);
    expect(r.conteos_etapa.map((c) => c.etapa)).toEqual(['creado', 'autorizado', 'en_cola', 'surtiendo', 'surtido', 'checando', 'checado', 'en_posicion', 'cargado', 'embarcado']);
    expect(r.conteos_etapa.find((c) => c.etapa === 'en_posicion')?.pedidos).toBe(1);
    expect(r.conteos_etapa.find((c) => c.etapa === 'cargado')?.pedidos).toBe(1);
  });

  it('NEGATIVA: sin nadie en posición ni cargado, no aparecen (no es un cero perpetuo donde no se acomoda)', () => {
    const r = armarRespuesta([fila('0990001', 'checado')], SIN_FILTRO, per, ALCANCE, ahora);
    expect(r.conteos_etapa.some((c) => c.etapa === 'en_posicion' || c.etapa === 'cargado')).toBe(false);
    expect(r.conteos_etapa.find((c) => c.etapa === 'checado')?.pedidos).toBe(1);
  });

  it('filtrar por «en_posicion» lista sólo ésos, con sus posiciones', () => {
    const r = armarRespuesta([fila('0990001', 'checado'), fila('0990002', 'en_posicion', ['E03', 'E07'])], { ...SIN_FILTRO, etapa: ['en_posicion'] }, per, ALCANCE, ahora);
    expect(r.items.map((i) => [i.folio, i.posiciones])).toEqual([['0990002', ['E03', 'E07']]]);
  });
});
