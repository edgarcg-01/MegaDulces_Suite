import { asignarPorCercania, referenciaIdentifica, TOLERANCIA_TOTAL, VENTANA_REFERENCIA, VENTANA_VALE, type ParPorCercania } from '@megadulces/contracts';

import type { CompraTarjeta, FacturaRecibida } from './compras-tarjeta.armador';

/**
 * `[CB.114]` — **Qué factura es de cada compra con tarjeta, y si esa factura ya tiene su gasto.** Puro.
 *
 * Plan: `FASE_CB_ANEXO_COMPRAS_CON_TARJETA.md` §6b (R1), firmado por Edgar el 2026-12-31.
 *
 * Son dos preguntas, y la segunda manda sobre la primera:
 *  1. `facturasDeLasCompras`: reconoce la factura de la compra. Antes sólo veía «mismo RFC, mismo importe, una sola», y
 *     la pantalla decía «no ha llegado» de casetas que sí habían llegado (las factura la concesionaria, con varios
 *     cruces en una factura y otro RFC que el que imprime el banco) y «varias» de las cargas de importe repetido.
 *  2. `gastoPrevioDe`: si esa factura YA tiene un gasto vivo. ⛔⛔ *Cifra (prod, sólo lectura, 2026-12-31): de 285 compras
 *     que escribió la Suite, 221 tienen OTRO gasto vivo en Kepler por la misma factura (84 por el UUID, 137 por el folio en
 *     la referencia), y en 82 los dos están pagados. Placebo con folios inventados: 0 de 285.* El motor sólo miraba PAGOS;
 *     un gasto capturado y sin pagar no lo frenaba. ⚠️ Este candado mira ANTES de escribir: 159 de los 221 llegaron
 *     DESPUÉS, como vale, y ésos sólo los frena el candado del otro lado (el del vale).
 *
 * ⛔ Sin RFC, comercio ni folio escritos aquí (ley 5): la caseta se reconoce por su nombre, el día y el importe del cruce
 * que trae el propio XML, y el peaje por su clave del catálogo del SAT.
 */

const DIA = 86_400_000;
const cent = (n: unknown): number => Math.round(Number(n) * 100);
const t = (v: unknown): string => String(v ?? '').trim();
const dia10 = (v: unknown): string => t(v).slice(0, 10);
const diasEntre = (a: string, b: string): number => (Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DIA;
const rfcDe = (v: unknown): string => t(v).toUpperCase();
const uuidDe = (v: unknown): string => t(v).toLowerCase();

/**
 * Cuánto pueden diferir la compra y su factura. Medido sobre las 400 compras con RFC de noviembre: al centavo y ±3
 * días, **298 tienen una sola candidata**, 32 dos o más y 70 ninguna; abrir a ±$1 y ±10 días no gana unívocas
 * (268) y dobla las ambiguas (65), porque muchas cargas son de importe redondo.
 */
export const TOLERANCIA_FACTURA = { centavos: 1, dias: 3 } as const;
/** El cruce de la caseta es del día de la compra (124 de 129) o de uno al lado (los de madrugada). */
export const DIAS_DEL_CRUCE = 1;

// ── Las casetas: una factura, varios cruces ────────────────────────────────────────────────────────────────────

/** La clave del SAT de «peaje» (catálogo c_ClaveProdServ). */
export const CLAVE_SAT_PEAJE = '95111603';
/**
 * `[CB.116]` Quién «confirma» la compra cuyo gasto ya estaba en Kepler: la Suite registra sólo su pago. Va a la bitácora,
 * como `QUIEN_AUTOMATICO`, y es lo que distingue un renglón cuyo gasto NO escribió la Suite.
 */
export const QUIEN_SOLO_PAGO = 'SUITE (sólo el pago)';

/** Un cruce, leído de un concepto del CFDI de la concesionaria. */
export interface CruceDeCaseta {
  /** El nombre de la caseta, sin carril («PANINDICUARO»). */
  caseta: string;
  /** `YYYY-MM-DD` del cruce. */
  dia: string;
  /** Con IVA: lo que cobró la tarjeta. */
  importe: number;
}

const CONCEPTO = /<(?:cfdi:)?Concepto\b[\s\S]*?<\/(?:cfdi:)?Concepto>/g;
const CABEZA = /<(?:cfdi:)?Concepto\b[^>]*>/;
const TRASLADO = /<(?:cfdi:)?Traslado\b[^>]*>/g;
const atributo = (tag: string, nombre: string): string | null => new RegExp(`\\s${nombre}="([^"]*)"`).exec(tag)?.[1] ?? null;
const CRUCE = /\bFECHA:\s*(\d{4}-\d{2}-\d{2})T[\d:.]+Z?\s+CASETA\s+(.+?)(?:\s+[A-Z]\d{0,2})?\s*$/i;

/** Los cruces de una factura de peaje. `[]` si no es de peaje o si su texto no dice caseta y día: no se adivina. */
export function crucesDelXml(xml: string | null | undefined): CruceDeCaseta[] {
  const out: CruceDeCaseta[] = [];
  for (const m of String(xml ?? '').matchAll(CONCEPTO)) {
    const cabeza = CABEZA.exec(m[0])?.[0] ?? '';
    if (atributo(cabeza, 'ClaveProdServ') !== CLAVE_SAT_PEAJE) continue;
    const c = CRUCE.exec(t(atributo(cabeza, 'Descripcion')));
    const base = Number(atributo(cabeza, 'Importe'));
    if (!c || !Number.isFinite(base)) continue;
    const iva = [...m[0].matchAll(TRASLADO)].reduce((s, x) => s + (Number(atributo(x[0], 'Importe')) || 0), 0);
    out.push({ caseta: nombreDeCaseta(c[2]), dia: c[1], importe: cent(base + iva) / 100 });
  }
  return out;
}

/**
 * El nombre de la caseta para comparar. El banco imprime «PZA COBRO PANINDICUARO» y la factura, «PANINDICUARO»; una
 * misma plaza sale también como «… MOVIL» o «… AUXILIAR» según el carril.
 */
export function nombreDeCaseta(s: string | null | undefined): string {
  return t(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ')
    .replace(/^(PZA|PLAZA|PC)\.?( DE)?( COBRO)?\s+/, '').replace(/\s+(MOVIL|AUXILIAR)$/, '').trim();
}

const esSuCruce = (c: Pick<CompraTarjeta, 'comercio' | 'importe' | 'fechaCompra'>, x: CruceDeCaseta): boolean =>
  !!x.caseta && nombreDeCaseta(c.comercio) === x.caseta && Math.abs(cent(x.importe) - cent(c.importe)) <= TOLERANCIA_FACTURA.centavos
  && Math.abs(diasEntre(x.dia, c.fechaCompra)) <= DIAS_DEL_CRUCE;

/** El cruce de esa factura que es ESTA compra (el del día más cercano), o `null`. */
export function cruceDeLaCompra(c: Pick<CompraTarjeta, 'comercio' | 'importe' | 'fechaCompra'>, f: Pick<FacturaRecibida, 'cruces'>): CruceDeCaseta | null {
  return (f.cruces ?? []).filter((x) => esSuCruce(c, x))
    .sort((a, b) => Math.abs(diasEntre(a.dia, c.fechaCompra)) - Math.abs(diasEntre(b.dia, c.fechaCompra)))[0] ?? null;
}

// ── La factura de cada compra ──────────────────────────────────────────────────────────────────────────────────

export type FacturaDeLaCompra =
  | { estado: 'una'; factura: FacturaRecibida }
  | { estado: 'ninguna' }
  | { estado: 'varias'; candidatas: FacturaRecibida[] };

export interface ContextoDeFacturas {
  /** La factura con la que la Suite YA escribió cada compra (`compra → uuid`): ese par no se vuelve a discutir. */
  fijas?: ReadonlyMap<string, string>;
  /** La forma de pago SAT que corresponde a la tarjeta («28»): separa la carga pagada con tarjeta de la pagada en efectivo. */
  formaPago?: string | null;
}

/** ¿La forma de pago de la factura contradice a la tarjeta? «99» (por definir) y la que no se leyó no contradicen. */
const contradice = (f: FacturaRecibida, forma: string | null | undefined): boolean =>
  !!forma && !!t(f.forma_pago) && t(f.forma_pago) !== '99' && t(f.forma_pago) !== forma;

/**
 * La factura de cada compra, **uno a uno**:
 *
 *  1. las que la Suite ya escribió conservan la suya, y esa factura (o ese cruce) deja de estar disponible;
 *  2. por comercio: mismo RFC, importe al centavo, ±3 días. Las compras y facturas que se tocan forman un grupo. ⭐ Si el
 *     grupo tiene **tantas facturas como compras** y todas caben, cada una recibe la más cercana: son del mismo comercio
 *     y del mismo importe, y no sobra ni falta ninguna. Si sobra o falta una, **no se elige**: todas quedan «varias»;
 *  3. por cruce de caseta, sólo lo que no casó por comercio: nombre, día (±1) e importe del cruce.
 *
 * ⚠️ Una factura que YA tiene gasto (`gastoPrevioDe`) no se quita de los candidatos: quitarla haría que su compra tomara
 * la factura de otra. Primero se sabe de quién es; después se dice que ya está usada.
 */
export function facturasDeLasCompras(
  compras: readonly CompraTarjeta[], facturas: readonly FacturaRecibida[], ctx: ContextoDeFacturas = {},
): Map<string, FacturaDeLaCompra> {
  const out = new Map<string, FacturaDeLaCompra>();
  const porUuid = new Map(facturas.map((f) => [uuidDe(f.uuid), f]));
  const tomadas = new Set<string>();
  const cruceTomado = new Set<string>();
  const cruces = facturas.flatMap((f) => (f.cruces ?? []).map((x, i) => ({ llave: `${uuidDe(f.uuid)}#${i}`, f, x })));

  for (const c of compras) {
    const u = uuidDe(ctx.fijas?.get(c.id));
    const f = u ? porUuid.get(u) : undefined;
    if (!f) continue;
    out.set(c.id, { estado: 'una', factura: conCruce(f, cruceDeLaCompra(c, f)) });
    if (!f.cruces?.length) { tomadas.add(u); continue; }
    const suyo = cruces.filter((k) => k.f === f && !cruceTomado.has(k.llave) && esSuCruce(c, k.x))
      .sort((a, b) => Math.abs(diasEntre(a.x.dia, c.fechaCompra)) - Math.abs(diasEntre(b.x.dia, c.fechaCompra)))[0];
    if (suyo) cruceTomado.add(suyo.llave);
  }

  const libres = compras.filter((c) => !out.has(c.id));
  porComercio(libres, facturas.filter((f) => !tomadas.has(uuidDe(f.uuid))), ctx.formaPago, out);
  porCruce(libres.filter((c) => !out.has(c.id)), cruces.filter((k) => !cruceTomado.has(k.llave)), out);
  for (const c of compras) if (!out.has(c.id)) out.set(c.id, { estado: 'ninguna' });
  return out;
}

/** La factura con el cruce que le toca a la compra, sin arrastrar los demás a la pantalla. */
const conCruce = (f: FacturaRecibida, cruce: CruceDeCaseta | null): FacturaRecibida => {
  if (!f.cruces?.length) return f;
  const { cruces: _todos, ...resto } = f;
  void _todos;
  return cruce ? { ...resto, cruce } : resto;
};

function porComercio(compras: readonly CompraTarjeta[], facturas: readonly FacturaRecibida[], forma: string | null | undefined, out: Map<string, FacturaDeLaCompra>): void {
  const porRfc = new Map<string, FacturaRecibida[]>();
  for (const f of facturas) porRfc.set(rfcDe(f.rfc), [...(porRfc.get(rfcDe(f.rfc)) ?? []), f]);
  const cand = new Map<string, FacturaRecibida[]>();
  const quien = new Map<string, CompraTarjeta[]>();
  for (const c of compras) {
    const xs = (porRfc.get(c.rfc) ?? []).filter((f) => Math.abs(cent(f.total) - cent(c.importe)) <= TOLERANCIA_FACTURA.centavos
      && Math.abs(diasEntre(dia10(f.fecha), c.fechaCompra)) <= TOLERANCIA_FACTURA.dias);
    if (!xs.length) continue;
    cand.set(c.id, xs);
    for (const f of xs) quien.set(f.uuid, [...(quien.get(f.uuid) ?? []), c]);
  }
  const vistas = new Set<string>();
  for (const c0 of compras) {
    if (!cand.has(c0.id) || vistas.has(c0.id)) continue;
    // El grupo: todo lo que se toca, directa o indirectamente.
    const grupo: CompraTarjeta[] = [];
    const suyas = new Map<string, FacturaRecibida>();
    const cola = [c0];
    vistas.add(c0.id);
    while (cola.length) {
      const c = cola.pop() as CompraTarjeta;
      grupo.push(c);
      for (const f of cand.get(c.id) ?? []) {
        suyas.set(f.uuid, f);
        for (const o of quien.get(f.uuid) ?? []) if (!vistas.has(o.id)) { vistas.add(o.id); cola.push(o); }
      }
    }
    const todas = [...suyas.values()];
    // Una compra y una factura: es la suya, diga lo que diga su forma de pago (eso lo juzga la póliza, no este cruce).
    const utiles = grupo.length === 1 && todas.length === 1 ? todas : todas.filter((f) => !contradice(f, forma));
    const par = utiles.length === grupo.length ? emparejar(grupo, cand, new Set(utiles.map((f) => f.uuid))) : null;
    for (const c of grupo) {
      const u = par?.get(c.id);
      out.set(c.id, u ? { estado: 'una', factura: suyas.get(u) as FacturaRecibida } : { estado: 'varias', candidatas: cand.get(c.id) ?? [] });
    }
  }
}

/** Empareja el grupo entero por cercanía (`asignarPorCercania`, la misma regla de la bandeja del SAT), o `null`. */
function emparejar(grupo: readonly CompraTarjeta[], cand: ReadonlyMap<string, FacturaRecibida[]>, utiles: ReadonlySet<string>): Map<string, string> | null {
  const pares: ParPorCercania[] = grupo.flatMap((c) => (cand.get(c.id) ?? []).filter((f) => utiles.has(f.uuid))
    .map((f) => ({ a: c.id, b: f.uuid, dias: diasEntre(dia10(f.fecha), c.fechaCompra) })));
  const r = asignarPorCercania(pares);
  return r.size === grupo.length ? new Map([...r].map(([a, x]) => [a, x.b])) : null;
}

function porCruce(compras: readonly CompraTarjeta[], cruces: readonly { llave: string; f: FacturaRecibida; x: CruceDeCaseta }[], out: Map<string, FacturaDeLaCompra>): void {
  const de = new Map(cruces.map((k) => [k.llave, k]));
  const pares: ParPorCercania[] = compras.flatMap((c) => cruces.filter((k) => esSuCruce(c, k.x)).map((k) => ({ a: c.id, b: k.llave, dias: diasEntre(k.x.dia, c.fechaCompra) })));
  const asignado = asignarPorCercania(pares);
  const usado = new Set([...asignado.values()].map((x) => x.b));
  const dudosa = new Map<string, Set<string>>();
  const anotar = (compra: string, uuids: readonly string[]): void => { const s = dudosa.get(compra) ?? new Set<string>(); uuids.forEach((u) => s.add(u)); dudosa.set(compra, s); };
  for (const [compra, { b, dias }] of asignado) {
    const suya = uuidDe((de.get(b) as { f: FacturaRecibida }).f.uuid);
    // Un cruce libre igual de cerca, en OTRA factura: no se puede decir cuál de las dos es.
    for (const p of pares) {
      const otra = uuidDe((de.get(p.b) as { f: FacturaRecibida }).f.uuid);
      if (p.a === compra && !usado.has(p.b) && otra !== suya && Math.abs(p.dias) <= Math.abs(dias)) anotar(compra, [suya, otra]);
      // Una compra que se quedó sin cruce, igual de cerca de éste: puede ser de cualquiera de las dos.
      if (p.b === b && p.a !== compra && !asignado.has(p.a) && Math.abs(p.dias) <= Math.abs(dias)) { anotar(compra, [suya]); anotar(p.a, [suya]); }
    }
  }
  const factura = (u: string): FacturaRecibida => conCruce((cruces.find((k) => uuidDe(k.f.uuid) === u) as { f: FacturaRecibida }).f, null);
  for (const c of compras) {
    const d = dudosa.get(c.id);
    const a = asignado.get(c.id);
    if (d) out.set(c.id, { estado: 'varias', candidatas: [...d].map(factura) });
    else if (a) { const k = de.get(a.b) as { f: FacturaRecibida; x: CruceDeCaseta }; out.set(c.id, { estado: 'una', factura: conCruce(k.f, k.x) }); }
  }
}

// ── ¿Esa factura ya tiene su gasto? ────────────────────────────────────────────────────────────────────────────

/** Un gasto (o un vale, o una solicitud) vivo que ya usa una factura. Lo lee `leerUsosDeFacturas`. */
export interface UsoDeFactura {
  /** `suite`: un vale o una compra de la Suite con ese UUID exacto. `referencia`: un documento de Kepler que la nombra. */
  via: 'suite' | 'referencia';
  sucursal: string | null;
  /** El X-A-10, si ya nació. */
  gasto: string | null;
  /** El X-A-15. */
  solicitud: string | null;
  /** Lo que ese documento toma de la factura. */
  importe: number;
  /** El acreedor del documento de Kepler (`null` si sólo se sabe por el UUID). */
  acreedor: string | null;
  /** `c26`: la marca de la Suite. Con ella una compra reconoce lo que escribió ella misma. */
  marca: string | null;
  /** El pago X-D-26 que ya lo saldó, si hay. Con abonos que no lo cubren sigue en `null`: todavía se debe. */
  pago: string | null;
  /** `[CB.116]` Los abonos que ya tiene, uno por pago (uno por cruce en un gasto de casetas), y si lo registró la Suite. */
  abonos?: { importe: number; suite: boolean }[];
  /** `[CB.116]` Lo escribió la Suite para una compra con tarjeta: su pago es de esa compra, no de otra. */
  de_tarjeta?: boolean;
}

/** Un documento vivo de gasto de Kepler (X-A-15 o X-A-10), como lo necesita este archivo. */
export interface DocumentoDeKepler {
  sucursal: string;
  tipo: 10 | 15;
  folio: string;
  solicitud: string;
  acreedor: string;
  total: number;
  /** `YYYY-MM-DD`. */
  fecha: string;
  /** `c11`. */
  referencia: string;
  /** `c24`. */
  comentario: string;
  /** `c26`. */
  marca: string;
}

const soloClave = (s: unknown): string => t(s).toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * ¿Este documento de Kepler nombra ESTA factura? Por la cola de su UUID, o por su folio: escrito tal cual en la
 * referencia (con o sin serie), o entre otras cosas si además el importe cuadra. ⛔ El folio suelto con otro importe no
 * basta: un comercio con una serie por estación repite folios.
 */
export function nombraLaFactura(d: DocumentoDeKepler, f: Pick<FacturaRecibida, 'uuid' | 'serie' | 'folio' | 'total' | 'fecha'>, importe: number): boolean {
  const dias = diasEntre(d.fecha, dia10(f.fecha));
  if (dias < VENTANA_REFERENCIA.desde || dias > VENTANA_REFERENCIA.hasta) return false;
  const via = referenciaIdentifica(`${d.referencia} ${d.comentario}`, { uuid: f.uuid, folio: t(f.folio), total: f.total }, d.total);
  if (via === 'uuid') return true;
  const ref = soloClave(d.referencia);
  const folio = soloClave(f.folio);
  if (folio.length >= 3 && (ref === folio || ref === soloClave(`${t(f.serie)}${t(f.folio)}`))) return true;
  return via === 'folio' && [f.total, importe].some((x) => Math.abs(Number(d.total) - Number(x)) <= TOLERANCIA_TOTAL);
}

/**
 * ⛔⛔ **¿Escribir esta compra duplicaría un gasto?** Suma lo que la factura ya tiene tomado y le agrega la compra: si pasa
 * del total de la factura, ese gasto ya existe. Con una factura de un solo cargo basta un gasto previo; con una de
 * casetas, los otros cruces caben y el que repite no.
 *
 * No cuenta lo que escribió esta misma compra (`marca`), ni un documento de otro acreedor que sólo coincide en el folio.
 * `null` = se puede escribir. Si no, los documentos que ya la usan.
 */
export function gastoPrevioDe(
  compra: Pick<CompraTarjeta, 'importe'>, acreedor: string | null, factura: Pick<FacturaRecibida, 'total' | 'usos'>, marca: string,
): UsoDeFactura[] | null {
  const usos = (factura.usos ?? []).filter((u) => t(u.marca) !== marca && (u.via === 'suite' || (!!acreedor && u.acreedor === acreedor)));
  if (!usos.length) return null;
  const tomado = usos.reduce((s, u) => s + (cent(u.importe) > 0 ? cent(u.importe) : cent(factura.total)), 0);
  return tomado + cent(compra.importe) > cent(factura.total) + TOLERANCIA_FACTURA.centavos ? usos : null;
}

/** `[CB.116]` El gasto que ya está en Kepler y al que sólo le falta su pago. */
export interface GastoPorPagar { sucursal: string; solicitud: string; gasto: string }

/**
 * `[CB.116]` **¿A esta compra sólo le falta el pago?** El gasto que ya existe por su factura, si es seguro que es el suyo: uno
 * solo, vivo, del mismo acreedor, que todavía deba lo de esta compra y que no lo haya escrito la tarjeta para otra. Y además:
 *  - el gasto es **por el importe de la compra**, al centavo, y nadie le ha abonado; o
 *  - es **la factura completa de casetas** y esta compra es uno de sus cruces: se le abona ese cruce. Así los paga Finanzas:
 *    *medido el 2026-12-31, los 4 gastos de casetas ya pagados tienen un pago por cruce*. ⛔ Si una persona ya abonó ese importe
 *    puede ser el de este mismo cruce, y otro igual se comería el saldo de los demás: no se paga solo.
 * `null` = no se registra solo; lo resuelve una persona.
 *
 * Edgar, 2026-12-31: el gasto que ya está en Kepler se queda y la Suite no escribe otro.
 * ⛔ Con el importe distinto NO se paga: *8 de los 221 dobles difieren, y al menos 4 traen el IVA sumado dos veces*. Pagarlo
 * dejaría un saldo que nadie debe. ⛔ Sin solicitud ligada tampoco: la bitácora la exige para dar la compra por escrita.
 */
export function gastoPorPagar(
  compra: Pick<CompraTarjeta, 'comercio' | 'importe' | 'fechaCompra'>, acreedor: string | null, factura: Pick<FacturaRecibida, 'total' | 'usos' | 'cruces'>, marca: string,
): GastoPorPagar | null {
  const usos = gastoPrevioDe(compra, acreedor, factura, marca);
  if (usos?.length !== 1) return null;
  const [u] = usos;
  if (!u.gasto || !u.solicitud || !u.sucursal || u.pago || u.de_tarjeta) return null;
  if (!acreedor || u.acreedor !== acreedor) return null;
  const abonos = (u.abonos ?? []).map((x) => ({ importe: cent(x.importe), suite: x.suite }));
  const importe = cent(compra.importe);
  const igual = (a: number, b: number): boolean => Math.abs(a - b) <= TOLERANCIA_FACTURA.centavos;
  if (cent(u.importe) - abonos.reduce((s, x) => s + x.importe, 0) < importe - TOLERANCIA_FACTURA.centavos) return null;
  const suyo = igual(cent(u.importe), importe) && !abonos.length;
  const cruce = !!factura.cruces?.length && igual(cent(u.importe), cent(factura.total)) && !!cruceDeLaCompra(compra, factura)
    && !abonos.some((x) => !x.suite && igual(x.importe, importe))
    && abonos.filter((x) => igual(x.importe, importe)).length < factura.cruces.filter((x) => igual(cent(x.importe), importe)).length;
  if (!suyo && !cruce) return null;
  return { sucursal: u.sucursal, solicitud: u.solicitud, gasto: u.gasto };
}

const folioCorto = (f: Pick<FacturaRecibida, 'uuid' | 'serie' | 'folio'>): string => `${t(f.serie)}${t(f.folio)}`.replace(/\s+/g, '') || `…${uuidDe(f.uuid).slice(-8)}`;

/** Los documentos que ya usan la factura, dichos para quien los va a buscar en Kepler, y lo que hay que hacer. */
export function textoDelGastoPrevio(f: Pick<FacturaRecibida, 'uuid' | 'serie' | 'folio'>, usos: readonly UsoDeFactura[]): string {
  const doc = (u: UsoDeFactura): string => {
    const suc = u.sucursal ? `${u.sucursal}-` : '';
    if (u.gasto) return `el gasto ${suc}${u.gasto}`;
    if (u.solicitud) return `la solicitud ${suc}${u.solicitud}, todavía sin gasto`;
    return 'un vale de la Suite, todavía sin folio de Kepler';
  };
  const pagados = usos.filter((u) => u.pago);
  const cual = usos.slice(0, 3).map(doc).join(', ') + (usos.length > 3 ? ` y ${usos.length - 3} más` : '');
  const base = `la factura ${folioCorto(f)} ya está en Kepler con ${cual}`;
  if (pagados.length === usos.length) return `${base}, y ya aparece pagada (pago ${pagados.map((u) => u.pago).join(', ')}): revisar si ese pago es el de esta compra`;
  return usos.some((u) => u.gasto && !u.pago) ? `${base}: falta registrar su pago, no otro gasto` : `${base}: no se captura otro gasto`;
}

/**
 * Un gasto SIN PAGAR del mismo acreedor que parece ser el de esta compra, aunque no nombre su factura (la referencia se
 * teclea a mano y se teclea mal): mismo importe que la compra o que la factura entera, de −5 a +15 días. No prueba nada,
 * así que no prohíbe: **la compra deja de escribirse sola y la decide una persona**.
 *
 * No cuenta el que nombra OTRA factura de ese comercio (`otras`): ése es de otra compra.
 */
export function gastosParecidos(
  compra: Pick<CompraTarjeta, 'importe' | 'fechaCompra'>, acreedor: string | null, factura: FacturaRecibida | null,
  sinPagar: readonly DocumentoDeKepler[], otras: readonly FacturaRecibida[],
): DocumentoDeKepler[] {
  if (!acreedor) return [];
  const importes = [cent(compra.importe), ...(factura ? [cent(factura.total)] : [])];
  return sinPagar.filter((d) => {
    if (d.acreedor !== acreedor || !importes.some((x) => Math.abs(cent(d.total) - x) <= TOLERANCIA_FACTURA.centavos)) return false;
    const dias = diasEntre(d.fecha, compra.fechaCompra);
    if (dias < VENTANA_VALE.desde || dias > VENTANA_VALE.hasta) return false;
    return !otras.some((o) => uuidDe(o.uuid) !== uuidDe(factura?.uuid) && nombraLaFactura(d, o, o.total));
  });
}
