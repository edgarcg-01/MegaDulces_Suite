/**
 * `[ECA.10.1]` **Las notas de crédito del SAT que Kepler no descontó** — la lógica pura, sin base de datos.
 * Anexo NS de ECA (`docs/IMPLEMENTACION/FASES/FASE_ECA_ANEXO_NOTAS_SAT_SIN_KEPLER_2026-12-04.md`).
 *
 * ── Lo que se midió antes de escribir esto (prod, sólo lectura, 2026-12-04) ─────────────────────────────────────
 * · 2,316 notas recibidas vigentes de 2026 ($26.7 M); el 98 % relaciona su factura por SAT (`CfdiRelacionados`
 *   01/03). La relación es la llave: casar la nota contra un `X-D-55` por importe sólo encontró 365, porque Kepler
 *   aplica las notas por entrada, registra notas internas sin CFDI ($70.8 M de `X-D-55` contra $26.7 M del SAT) y a
 *   ciertos proveedores les captura la factura por el neto.
 * · Por eso la nota se sigue hasta SU factura, la factura hasta Kepler, y se compara lo que el SAT rebajó contra lo
 *   que Kepler rebajó a esa misma factura. Controles negativos de cada pasada en el anexo (§3).
 * · Resultado: $1.41 M de notas que Kepler no tiene (C*), $7.78 M que no se puede decir (D*), el resto en Kepler o
 *   sin efecto.
 *
 * ⛔ Una nota que relaciona varias facturas, o varias notas sobre la misma factura, se juzgan JUNTAS (un grupo): la
 * relación no dice cuánto de la nota va a cada factura, y juzgar nota por nota duplicaba el faltante.
 */
import type {
  NotaSat, NotaSatClase, NotaSatClaseTotal, NotaSatFacturaCfdi, NotaSatFacturaKepler, NotaSatForma, NotaSatGrupo,
  NotaSatProveedor, NotaSatRevision, NotasSatDeAcreedorResponse, NotasSatResponse,
} from '@megadulces/contracts';
import { relacionadosDeXml } from '../goods-receipt-proofs/expediente-verdict';

// ── Lo que el servicio lee ──────────────────────────────────────────────────────────────────────────────────────

export interface NotaSatCruda {
  uuid: string;
  rfc: string;
  emisor: string;
  serie: string | null;
  folio: string | null;
  /** AAAA-MM-DD, México. */
  fecha: string;
  /** En pesos (USD ya convertido con su tipo de cambio). */
  total: number;
  en_contpaqi: boolean;
  /** El trozo `CfdiRelacionados` del XML (`NOTAS_TROZO_RELACIONES_SQL`), o null. */
  relaciones_xml: string | null;
}

export interface FacturaCfdiCruda {
  uuid: string;
  rfc: string;
  serie: string | null;
  folio: string | null;
  /** AAAA-MM-DD, México; null si el CFDI no trae fecha. */
  fecha: string | null;
  total: number;
  /** `I` ingreso, `E` egreso, … */
  tipo: string;
}

/** Un par (acreedor de Kepler, RFC) de `analytics.v_supplier_rfc`: el RFC resuelto y el crudo de Kepler. */
export interface RfcAcreedorCrudo { acreedor: string; rfc: string; nombre: string | null }

export interface FacturaKeplerCruda {
  sucursal: string;
  acreedor: string;
  tipo: number;
  /** `kdxe.c5`: con sucursal, tipo y folio, la llave del documento en el estado de cuenta (`[ECA.10.5]`). */
  sub: number;
  folio: string;
  fecha: string;
  referencia: string | null;
  importe: number;
  /** Aplicado sin cancelados, por tipo de cargo. */
  notas: number;
  dinero: number;
  otros: number;
}

export interface NotaKeplerCruda {
  sucursal: string;
  acreedor: string;
  tipo: number;
  folio: string;
  fecha: string;
  importe: number;
}

export interface EntradaNotasSat {
  hoy: string;
  desde: string;
  al: string;
  notas: NotaSatCruda[];
  facturas: FacturaCfdiCruda[];
  rfcs: RfcAcreedorCrudo[];
  facturasKepler: FacturaKeplerCruda[];
  notasKepler: NotaKeplerCruda[];
  /** Por UUID de nota en minúsculas. */
  revisiones: Map<string, NotaSatRevision>;
}

// ── Reglas (cada número con su porqué en el anexo §3) ───────────────────────────────────────────────────────────

/** La factura de Kepler se busca de 15 días antes a 75 días después de timbrada la factura del CFDI. */
export const VENTANA_FACTURA = { antes: 15, despues: 75 } as const;
/** La nota suelta de Kepler (clase B): de 15 días antes a 90 después de timbrada la nota. */
export const VENTANA_NOTA = { antes: 15, despues: 90 } as const;
/** Casar factura por importe: ±$1 (redondeos de Kepler). ⚠️ Una tolerancia relativa aquí deja pasar el +$100 del control. */
export const TOLERANCIA_FACTURA = 1;
/** Por folio, el importe de Kepler entre 60 % y 105 % del CFDI (captura por el neto o por factor). */
export const FOLIO_RANGO = { min: 0.6, max: 1.05 } as const;
/** Un factor de captura se aprende con al menos 5 facturas casadas por folio con la misma razón. */
export const FACTOR_MIN_PARES = 5;
/** Comparar notas: $1 o 0.1 % de lo que se compara. */
export const tolerancia = (x: number): number => Math.max(1, Math.abs(x) * 0.001);

export const r2 = (n: number): number => Math.round(n * 100) / 100;
/** El día como número; sin fecha (`fiscal.cfdis.fecha` admite NULL) es NaN y ninguna ventana lo acepta: no casa, no truena. */
const dia = (s: string | null | undefined): number => (s ? Math.floor(Date.parse(`${s.slice(0, 10)}T00:00:00Z`) / 86_400_000) : NaN);
const digitos = (s: string | null | undefined): string => String(s ?? '').replace(/\D/g, '').replace(/^0+/, '');
/** Los dígitos al final de la referencia de Kepler («50-3826» → «3826»). */
const colaReferencia = (s: string | null | undefined): string => (/(\d+)\s*$/.exec(String(s ?? ''))?.[1] ?? '').replace(/^0+/, '');

/** Clases que piden revisión (viajan con detalle). */
export const CLASES_A_REVISAR: readonly NotaSatClase[] = ['C1', 'C2', 'C3', 'C4', 'B', 'D0', 'D1', 'D2', 'D3', 'D4'];
export const CLASES: readonly NotaSatClase[] = ['A1', 'A2', 'A3', 'B', 'N', 'E', 'C1', 'C2', 'C3', 'C4', 'D0', 'D1', 'D2', 'D3', 'D4'];
export const esFaltante = (c: NotaSatClase): boolean => c === 'C1' || c === 'C2' || c === 'C3' || c === 'C4';

interface Par { cfdi: string; kid: number; forma: NotaSatForma; costo: number }

/**
 * Uno a uno por la mejor pareja mutua, en rondas: cada CFDI se queda con la factura de Kepler de menor costo y
 * viceversa; lo que se elige en las dos direcciones se casa y sale. Desempates fijos (índice, luego UUID) para que
 * la misma entrada dé siempre lo mismo.
 *
 * Sin tope de rondas: el par de menor (costo, índice, UUID) siempre es mutuo, así que cada ronda casa al menos uno y
 * el ciclo termina. Un tope (había 12) dejaba sin casar, sin decirlo, una cadena de empates más larga.
 */
export function emparejar(pares: Par[], casado: Map<string, Par>, usado: Set<number>): void {
  let p = pares.filter((x) => !casado.has(x.cfdi) && !usado.has(x.kid));
  while (p.length) {
    const porCfdi = new Map<string, Par>();
    const porKid = new Map<number, Par>();
    for (const x of p) {
      const a = porCfdi.get(x.cfdi);
      if (!a || x.costo < a.costo || (x.costo === a.costo && x.kid < a.kid)) porCfdi.set(x.cfdi, x);
      const b = porKid.get(x.kid);
      if (!b || x.costo < b.costo || (x.costo === b.costo && x.cfdi < b.cfdi)) porKid.set(x.kid, x);
    }
    const mutuos = [...porCfdi.values()].filter((x) => porKid.get(x.kid) === x);
    if (!mutuos.length) break;
    for (const x of mutuos) { casado.set(x.cfdi, x); usado.add(x.kid); }
    p = p.filter((x) => !casado.has(x.cfdi) && !usado.has(x.kid));
  }
}

/** El factor fijo con que Kepler captura a un acreedor: la razón CFDI/Kepler más repetida entre lo casado por folio. */
export function aprenderFactores(pares: { acreedor: string; cfdi: number; kepler: number }[]): Map<string, { factor: number; pares: number }> {
  const cuenta = new Map<string, Map<number, number>>();
  for (const x of pares) {
    if (!(x.kepler > 0)) continue;
    const r = Math.round((x.cfdi / x.kepler) * 1000) / 1000;
    if (Math.abs(r - 1) < 0.002) continue;
    const m = cuenta.get(x.acreedor) ?? new Map<number, number>();
    m.set(r, (m.get(r) ?? 0) + 1);
    cuenta.set(x.acreedor, m);
  }
  const out = new Map<string, { factor: number; pares: number }>();
  for (const [acr, m] of cuenta) {
    const [factor, n] = [...m].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    if (n >= FACTOR_MIN_PARES) out.set(acr, { factor, pares: n });
  }
  return out;
}

function totalesVacios(): Record<NotaSatClase, NotaSatClaseTotal> {
  return Object.fromEntries(CLASES.map((c) => [c, { grupos: 0, notas: 0, monto: 0, falta: 0 }])) as Record<NotaSatClase, NotaSatClaseTotal>;
}

/** Las notas del SAT contra Kepler: grupos, clases, totales y lo que falta por proveedor. */
export function clasificarNotasSat(e: EntradaNotasSat): NotasSatResponse {
  const U = (s: string) => s.toUpperCase();
  const notas = e.notas.map((n) => ({ ...n, uuid: U(n.uuid), rfc: U(n.rfc), rels: relacionadosDeXml(n.relaciones_xml), d: dia(n.fecha) }));
  const facturaDe = new Map(e.facturas.map((f) => [U(f.uuid), { ...f, uuid: U(f.uuid), rfc: U(f.rfc) }]));
  const notaDe = new Map(notas.map((n) => [n.uuid, n]));

  const acreedoresDe = new Map<string, Set<string>>();
  const nombreDe = new Map<string, string>();
  for (const r of e.rfcs) {
    const rfc = U(r.rfc);
    const s = acreedoresDe.get(rfc) ?? new Set<string>();
    s.add(r.acreedor);
    acreedoresDe.set(rfc, s);
    if (r.nombre && !nombreDe.has(r.acreedor)) nombreDe.set(r.acreedor, r.nombre);
  }
  const acreedores = (rfc: string): string[] => [...(acreedoresDe.get(rfc) ?? [])].sort();

  // ── Grupos: componentes conexos nota ↔ factura ──
  const padre = new Map<string, string>();
  const raiz = (x: string): string => {
    let r = x;
    while (padre.get(r) !== r) r = padre.get(r) as string;
    let y = x;
    while (padre.get(y) !== r) { const s = padre.get(y) as string; padre.set(y, r); y = s; }
    return r;
  };
  const alta = (x: string) => { if (!padre.has(x)) padre.set(x, x); };
  for (const n of notas) {
    alta(`N${n.uuid}`);
    for (const f of n.rels) { alta(`F${f}`); padre.set(raiz(`N${n.uuid}`), raiz(`F${f}`)); }
  }
  const grupos = new Map<string, { notas: string[]; facturas: string[] }>();
  for (const k of [...padre.keys()].sort()) {
    const r = raiz(k);
    const g = grupos.get(r) ?? { notas: [], facturas: [] };
    (k[0] === 'N' ? g.notas : g.facturas).push(k.slice(1));
    grupos.set(r, g);
  }

  // ── La factura del CFDI en Kepler ──
  const kf = e.facturasKepler.map((k, kid) => ({ ...k, kid, d: dia(k.fecha), cola: colaReferencia(k.referencia) }));
  const kfDe = new Map<string, typeof kf>();
  for (const k of kf) { const l = kfDe.get(k.acreedor) ?? []; l.push(k); kfDe.set(k.acreedor, l); }
  const ingresoDe = (g: { facturas: string[] }) => g.facturas.map((u) => facturaDe.get(u)).filter((f): f is NonNullable<typeof f> => !!f && f.tipo === 'I');
  const enVentana = (dd: number) => dd >= -VENTANA_FACTURA.antes && dd <= VENTANA_FACTURA.despues;

  const porImporte: Par[] = [];
  const porFolio: Par[] = [];
  for (const g of grupos.values()) {
    const notasSat = g.notas.reduce((s, u) => s + (notaDe.get(u)?.total ?? 0), 0);
    const unaFactura = g.facturas.length === 1;
    for (const f of ingresoDe(g)) {
      const df = dia(f.fecha);
      const folio = digitos(f.folio);
      for (const acr of acreedores(f.rfc)) for (const k of kfDe.get(acr) ?? []) {
        const dd = k.d - df;
        if (!enVentana(dd)) continue;
        const total = Math.abs(k.importe - f.total) <= TOLERANCIA_FACTURA;
        const neto = unaFactura && notasSat > 0 && Math.abs(k.importe - (f.total - notasSat)) <= TOLERANCIA_FACTURA;
        if (total || neto) porImporte.push({ cfdi: f.uuid, kid: k.kid, forma: total ? 'total' : 'neto', costo: Math.abs(dd) });
        else if (folio.length >= 3 && k.cola.length >= 3 && folio.endsWith(k.cola)
          && k.importe >= f.total * FOLIO_RANGO.min && k.importe <= f.total * FOLIO_RANGO.max) {
          porFolio.push({ cfdi: f.uuid, kid: k.kid, forma: 'folio', costo: Math.abs(dd) });
        }
      }
    }
  }
  const casado = new Map<string, Par>();
  const usado = new Set<number>();
  emparejar(porImporte, casado, usado);
  emparejar(porFolio, casado, usado);

  const factores = aprenderFactores([...casado.values()].filter((x) => x.forma === 'folio')
    .map((x) => ({ acreedor: kf[x.kid].acreedor, cfdi: (facturaDe.get(x.cfdi) as FacturaCfdiCruda).total, kepler: kf[x.kid].importe })));
  const porFactor: Par[] = [];
  for (const g of grupos.values()) for (const f of ingresoDe(g)) {
    if (casado.has(f.uuid)) continue;
    for (const acr of acreedores(f.rfc)) {
      const fa = factores.get(acr);
      if (!fa) continue;
      for (const k of kfDe.get(acr) ?? []) {
        const dd = k.d - dia(f.fecha);
        if (enVentana(dd) && Math.abs(f.total / fa.factor - k.importe) <= Math.max(1, k.importe * 0.0005)) {
          porFactor.push({ cfdi: f.uuid, kid: k.kid, forma: 'factor', costo: Math.abs(dd) });
        }
      }
    }
  }
  emparejar(porFactor, casado, usado);

  // ── Notas sueltas de Kepler (para la clase B) ──
  const kn = e.notasKepler.map((k, i) => ({ ...k, i, d: dia(k.fecha) }));
  const knDe = new Map<string, typeof kn>();
  for (const k of kn) { const l = knDe.get(k.acreedor) ?? []; l.push(k); knDe.set(k.acreedor, l); }
  const knUsada = new Set<number>();

  // ── Clasificar cada grupo ──
  type G = NotaSatGrupo & { resid: number; notasK: number };
  const out: G[] = [];
  // Orden estable: por la fecha de su primera nota y su UUID.
  const ordenados = [...grupos.values()].filter((g) => g.notas.length)
    .map((g) => ({ ...g, ns: g.notas.map((u) => notaDe.get(u) as (typeof notas)[number]).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.uuid.localeCompare(b.uuid)) }))
    .sort((a, b) => a.ns[0].fecha.localeCompare(b.ns[0].fecha) || a.ns[0].uuid.localeCompare(b.ns[0].uuid));

  for (const g of ordenados) {
    const ns = g.ns;
    const notasSat = ns.reduce((s, n) => s + n.total, 0);
    const rfc = ns[0].rfc;
    const acrs = [...new Set(ns.flatMap((n) => acreedores(n.rfc)))].sort();
    const facturasCfdi = g.facturas.map((u) => facturaDe.get(u));
    const r: G = {
      id: ns[0].uuid.toLowerCase(), clase: 'D4', rfc, emisor: ns[0].emisor, acreedores: acrs,
      nombre: (acrs.length && nombreDe.get(acrs[0])) || ns[0].emisor,
      notas: ns.map((n): NotaSat => ({
        uuid: n.uuid.toLowerCase(), serie: n.serie, folio: n.folio, fecha: n.fecha, total: r2(n.total), en_contpaqi: n.en_contpaqi,
        revision: e.revisiones.get(n.uuid.toLowerCase()) ?? null,
      })),
      facturas_cfdi: facturasCfdi.filter((f): f is NonNullable<typeof f> => !!f)
        .map((f): NotaSatFacturaCfdi => ({ uuid: f.uuid.toLowerCase(), serie: f.serie, folio: f.folio, fecha: f.fecha, total: r2(f.total) })),
      facturas_kepler: [], notas_sat: r2(notasSat), notas_kepler: 0, capturado_de_menos: 0, falta: null, en_saldo_abierto: null,
      nota_kepler: null, resid: 0, notasK: 0,
    };

    if (!acrs.length) r.clase = 'D0';
    else if (!g.facturas.length) r.clase = 'D1';
    else if (facturasCfdi.some((f) => !f)) r.clase = 'D3';
    else if (facturasCfdi.some((f) => (f as FacturaCfdiCruda).tipo !== 'I')) r.clase = 'D2';
    else {
      const fs = (facturasCfdi as FacturaCfdiCruda[]).map((f) => ({ f, m: casado.get(f.uuid) }));
      const cfdiTodas = fs.reduce((s, x) => s + x.f.total, 0);
      const anula = Math.abs(notasSat - cfdiTodas) <= tolerancia(cfdiTodas);
      const casadas = fs.filter((x) => x.m);
      if (!casadas.length) r.clase = anula ? 'N' : 'D4';
      else {
        const parcial = casadas.length < fs.length;
        const kk = casadas.map((x) => kf[(x.m as Par).kid]);
        // El acreedor que TIENE la factura va primero: con un RFC de dos claves, el nombre, el neto y la liga al estado
        // de cuenta son los de quien la debe, no los de la primera clave en orden alfabético.
        const tienen = [...new Set(kk.map((k) => k.acreedor))];
        r.acreedores = [...tienen, ...acrs.filter((a) => !tienen.includes(a))];
        r.nombre = nombreDe.get(r.acreedores[0]) || ns[0].emisor;
        r.facturas_kepler = kk.map((k, j): NotaSatFacturaKepler => ({
          acreedor: k.acreedor,
          sucursal: k.sucursal, tipo: k.tipo, sub: k.sub, folio: k.folio, fecha: k.fecha, referencia: k.referencia, importe: r2(k.importe),
          saldo: r2(k.importe - k.notas - k.dinero - k.otros), notas_aplicadas: r2(k.notas), pagado_con_dinero: r2(k.dinero),
          cfdi_uuid: casadas[j].f.uuid.toLowerCase(), forma: (casadas[j].m as Par).forma,
        }));
        const cfdiCasadas = casadas.reduce((s, x) => s + x.f.total, 0);
        const notasK = kk.reduce((s, k) => s + k.notas, 0);
        const deMenos = Math.max(0, cfdiCasadas - kk.reduce((s, k) => s + k.importe, 0));
        const resid = notasSat - notasK - deMenos;
        const saldo = kk.reduce((s, k) => s + Math.max(0, k.importe - k.notas - k.dinero - k.otros), 0);
        const dinero = kk.reduce((s, k) => s + k.dinero, 0);
        r.notas_kepler = r2(notasK);
        r.capturado_de_menos = r2(deMenos);
        r.resid = resid;
        r.notasK = notasK;
        const t = tolerancia(notasSat);
        if (Math.abs(resid) <= t) r.clase = deMenos > tolerancia(cfdiCasadas) ? (notasK > t ? 'A3' : 'A2') : 'A1';
        else if (parcial) r.clase = 'D4';
        else if (resid < 0) r.clase = 'E';
        else {
          const tr = tolerancia(resid);
          r.clase = anula && dinero > tr ? 'C4' : saldo >= resid - tr ? 'C1' : saldo > tr ? 'C3' : 'C2';
          r.falta = r2(resid);
          r.en_saldo_abierto = r2(Math.min(saldo, resid));
        }
      }
    }

    // ¿Kepler tiene una nota suelta del mismo importe de lo que falta? (otra factura o sin aplicar)
    if (esFaltante(r.clase) || r.clase === 'D1' || r.clase === 'D4') {
      const buscado = esFaltante(r.clase) ? (r.falta as number) : notasSat;
      const d0 = ns[0].d;
      let mejor: (typeof kn)[number] | null = null;
      for (const a of acrs) for (const k of knDe.get(a) ?? []) {
        if (knUsada.has(k.i)) continue;
        const dd = k.d - d0;
        if (dd < -VENTANA_NOTA.antes || dd > VENTANA_NOTA.despues || Math.abs(k.importe - buscado) > tolerancia(buscado)) continue;
        if (!mejor || Math.abs(dd) < Math.abs(mejor.d - d0) || (Math.abs(dd) === Math.abs(mejor.d - d0) && k.i < mejor.i)) mejor = k;
      }
      if (mejor) {
        knUsada.add(mejor.i);
        r.clase = 'B';
        r.nota_kepler = `${mejor.sucursal}:${mejor.tipo}-${mejor.folio}`;
        r.falta = null;
        r.en_saldo_abierto = null;
      }
    }
    out.push(r);
  }

  // ── Totales ──
  const clases = totalesVacios();
  for (const g of out) {
    const t = clases[g.clase];
    t.grupos++; t.notas += g.notas.length; t.monto += g.notas_sat; t.falta += g.falta ?? 0;
  }
  for (const c of CLASES) { clases[c].monto = r2(clases[c].monto); clases[c].falta = r2(clases[c].falta); }

  // ── Por proveedor: lo que falta, neto de lo que Kepler rebajó de más en sus otras facturas ──
  const prov = new Map<string, NotaSatProveedor>();
  const deMas = new Map<string, number>();
  for (const g of out) {
    const codigo = g.acreedores[0] ?? g.rfc;
    if (g.clase === 'E') deMas.set(codigo, (deMas.get(codigo) ?? 0) + Math.min(-g.resid, Math.max(0, g.notasK)));
    if (!esFaltante(g.clase)) continue;
    const p = prov.get(codigo) ?? { codigo, nombre: g.nombre, grupos: 0, falta: 0, rebajado_de_mas: 0, neto: 0, en_saldo_abierto: 0, notas: 0, revisadas: 0 };
    p.grupos++; p.falta += g.falta ?? 0; p.en_saldo_abierto += g.en_saldo_abierto ?? 0;
    p.notas += g.notas.length; p.revisadas += g.notas.filter((n) => n.revision).length;
    prov.set(codigo, p);
  }
  const proveedores = [...prov.values()].map((p) => {
    const rebajado = Math.min(deMas.get(p.codigo) ?? 0, p.falta);
    return { ...p, falta: r2(p.falta), rebajado_de_mas: r2(rebajado), neto: r2(Math.max(0, p.falta - rebajado)), en_saldo_abierto: r2(p.en_saldo_abierto) };
  }).sort((a, b) => b.neto - a.neto || b.falta - a.falta || a.codigo.localeCompare(b.codigo));

  const orden = (c: NotaSatClase) => CLASES_A_REVISAR.indexOf(c);
  const grupos_ = out.filter((g) => CLASES_A_REVISAR.includes(g.clase))
    .sort((a, b) => orden(a.clase) - orden(b.clase) || (b.falta ?? b.notas_sat) - (a.falta ?? a.notas_sat) || a.id.localeCompare(b.id))
    .map(({ resid: _r, notasK: _k, ...g }) => g);

  return {
    al: e.al, desde: e.desde,
    universo: { notas: notas.length, monto: r2(notas.reduce((s, n) => s + n.total, 0)), con_relacion: notas.filter((n) => n.rels.length).length },
    clases,
    factores: [...factores].map(([acreedor, f]) => ({ acreedor, factor: f.factor, pares: f.pares })).sort((a, b) => a.acreedor.localeCompare(b.acreedor)),
    proveedores,
    grupos: grupos_,
  };
}

/**
 * Pone la marca VIVA de cada nota sobre una clasificación ya hecha (la guardada en caché): la marca se lee siempre al
 * momento, para que quien marca lo vea sin esperar a que venza la lectura de Kepler. Recalcula `revisadas`.
 */
export function aplicarRevisiones(r: NotasSatResponse, revisiones: Map<string, NotaSatRevision>): NotasSatResponse {
  const grupos = r.grupos.map((g) => ({ ...g, notas: g.notas.map((n) => ({ ...n, revision: revisiones.get(n.uuid) ?? null })) }));
  const revisadas = new Map<string, number>();
  for (const g of grupos) {
    if (!esFaltante(g.clase)) continue;
    const codigo = g.acreedores[0] ?? g.rfc;
    revisadas.set(codigo, (revisadas.get(codigo) ?? 0) + g.notas.filter((n) => n.revision).length);
  }
  return { ...r, grupos, proveedores: r.proveedores.map((p) => ({ ...p, revisadas: revisadas.get(p.codigo) ?? 0 })) };
}

/**
 * `[ECA.10.5]` Las notas de UN acreedor, para su estado de cuenta: la MISMA clasificación, filtrada (no hay un segundo motor).
 *
 * Un grupo es de la clave `codigo` si alguna de sus facturas de Kepler es de esa clave. Si el grupo no casó ninguna
 * factura (D1–D4 sin pareja, B sin relación), es de las claves de su RFC: con un RFC de dos claves sale en las dos, porque
 * no se sabe a cuál toca (el anexo §7.2 punto 12 lo declara). Medido 2026-12-05: 0 grupos C con facturas de dos claves.
 */
export function notasDeAcreedor(r: NotasSatResponse, codigo: string, rfcs: string[]): NotasSatDeAcreedorResponse {
  const grupos = r.grupos.filter((g) => (g.facturas_kepler.length
    ? g.facturas_kepler.some((k) => k.acreedor === codigo)
    : g.acreedores.includes(codigo)));
  return { al: r.al, desde: r.desde, acreedor: codigo, rfcs, grupos, proveedor: r.proveedores.find((p) => p.codigo === codigo) ?? null };
}
