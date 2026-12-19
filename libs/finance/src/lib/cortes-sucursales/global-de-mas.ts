import type { EstadoGlobalDeMas, GlobalDeMasDto, GrupoDeNotasDto, MesDeMasDto, NotaQueCitaDto, TasaDeMasDto, TicketDeMasDto } from '@megadulces/contracts';
import { normaFiscalDelCfdi } from '@megadulces/contracts/finance/norma-fiscal-cfdi';

import { NOTAS_DIAS_ANTES, NOTAS_DIAS_DESPUES } from './global-de-mas.sql';

/**
 * `[NCC.R1]` C1 — **Cuánto de cada global es de más, ticket por ticket.** Pura: recibe lo que trae `global-de-mas.sql.ts`.
 *
 * La cuenta es la de `[CSU.GL.1]` (`exceso` en `factura-global.sql.ts`), por renglón del ticket: lo que tomaron sus globales
 * más lo que cubren sus facturas (hasta lo vendido), arriba de lo vendido. Con la devolución, la factura sigue cubriendo el
 * renglón entero y la global toma las piezas devueltas: lo de más son esas piezas (FASE_NCC §1).
 *
 * El dinero también es el de `[CSU.GL.1]`: la parte del total del ticket (`kdm1.c16`, con impuestos) que pesa el renglón
 * (`kdm2.c13`) por la fracción de piezas de más, redondeada por ticket. Es lo que lleva el XML timbrado: el renglón de la global
 * en Kepler (`kdm2.c13`, sin impuestos) difiere del XML hasta en 47 centavos por renglón (medido el 2026-12-17), así que no se usa.
 *
 * Las piezas de más se cargan a la global más reciente que tomó el renglón: con dos globales, la segunda es la que repitió.
 *
 * ⛔ **Sólo lo devuelto** (FASE_NCC §3, R1 v1): lo de más de un renglón no pasa de lo que devolvió la caja (`devuelto`). Lo que
 * sobra es repetición (una global que llevó el renglón dos veces, como `[NCC.0.6]`): se compensa aparte y aquí sólo se informa
 * (`importe_repetido`), para que no entre dos veces en una nota.
 */

export interface TomaCruda {
  tipo: number;
  folio: string;
  documento: string;
  fecha: string;
  cantidad: number | string | null;
  importe: number | string | null;
}

export interface RenglonCrudo {
  renglon: number;
  cantidad: number | string | null;
  /** Con impuestos (el del ticket). */
  importe: number | string | null;
  /** `kdm2.c17`, texto: `-16` o `0`. */
  iva: number | string | null;
  /** `kdm2.c18`: `-8` o `0`. */
  ieps: number | string | null;
  /** Lo que devolvieron de este renglón las notas de caja vivas, en su unidad. */
  devuelto: number | string | null;
  tomas: TomaCruda[];
}

export interface TicketDevueltoCrudo {
  sucursal: string;
  caja: number;
  folio: string;
  fecha: string;
  total: number | string;
  notas: string[];
  renglones: RenglonCrudo[];
}

/** Un renglón por CFDI de la global y nota que lo cita (también los cancelados: aquí se decide con la norma fiscal). */
export interface NotaDeGlobalCruda {
  documento: string;
  uuid: string;
  /** `fiscal.cfdis.estatus_sat` de este CFDI de la global. */
  estatus_sat?: string | null;
  nota_serie: string | null;
  nota_folio: string | null;
  nota_uuid: string | null;
  nota_fecha: string | null;
  nota_total: number | string | null;
  /** Cuántos comprobantes cita la nota en `CfdiRelacionados`. */
  nota_relacionados?: number | string | null;
  /** `fiscal.cfdis.estatus_sat` de la nota. */
  nota_estatus_sat?: string | null;
}

/**
 * Si el SAT lo tiene cancelado lo decide la norma fiscal (anexo NF, regla N0), no una comparación escrita aquí: es la misma
 * pregunta que se hace `notas-sat.service.ts`. La global y la nota son emitidas, de venta.
 */
export function cfdiCancelado(uuid: string, estatus_sat: string | null | undefined): boolean {
  return normaFiscalDelCfdi({
    cfdi: {
      uuid, rol: 'emitidas', fecha: null, estatus_sat: estatus_sat ?? null, metodo_pago: null, forma_pago: null, receptor_uso_cfdi: null,
      receptor_regimen: null, emisor_regimen: null, emisor_rfc: null,
    },
    uso: 'venta', fecha_operacion: '', hoy: '',
  }).motivos.some((m) => m.regla === 'cancelada');
}

const GLOBAL = 6;
const FACTURAS = [5, 12];
/** Las tasas de la casa, en valor absoluto: el ticket las trae en negativo (incluidas en el precio). */
const TASAS_IVA = [0, 16];
const TASAS_IEPS = [0, 8];
const EPS = 1e-9;

const numero = (x: unknown): number => {
  const n = typeof x === 'number' ? x : Number(String(x ?? '').trim());
  return Number.isFinite(n) ? n : 0;
};

/** Una tasa conocida, o `null`: vacía o fuera de las de la casa no se toma por cero. */
const tasa = (x: unknown, validas: readonly number[]): number | null => {
  const s = String(x ?? '').trim();
  if (s === '') return null;
  const n = Math.abs(Number(s));
  return validas.includes(n) ? n : null;
};

const suma = (tomas: readonly TomaCruda[]): number => tomas.reduce((s, t) => s + numero(t.cantidad), 0);
const masReciente = (a: TomaCruda, b: TomaCruda): number => b.fecha.localeCompare(a.fecha) || b.documento.localeCompare(a.documento);
const redondear = (x: number): number => Math.round((x + Math.sign(x) * Number.EPSILON) * 100) / 100;

export function parametrosGlobalDeMas(sucursales: readonly string[], desde: string, hasta: string): unknown[] {
  return [[...sucursales], desde, hasta, NOTAS_DIAS_ANTES, NOTAS_DIAS_DESPUES];
}

export function parametrosNotasDeGlobales(documentos: readonly string[], desde: string, hasta: string): unknown[] {
  return [[...documentos], desde, hasta, desde];
}

export interface DeMasEnGlobal {
  toma: TomaCruda;
  piezas: number;
  /** De esas piezas, las que vienen de la devolución; el resto es repetición. */
  devolucion: number;
}

export interface DeMasDelRenglon {
  /** Piezas de más, en la unidad del renglón; sobre lo vendido es la fracción de `[CSU.GL.1]`. */
  piezas: number;
  /** De ellas, las que la caja devolvió (hasta `devuelto`): lo que lleva la nota. */
  porDevolucion: number;
  /** Lo de más sobre lo vendido (1 = el renglón entero). */
  fraccion: number;
  enGlobales: DeMasEnGlobal[];
  /** Las globales tomaron más de lo vendido. */
  repetido: boolean;
}

/** Las piezas de un renglón del ticket que una global facturó de más, y a cuál se cargan. */
export function deMasDelRenglon(r: RenglonCrudo): DeMasDelRenglon {
  const vendido = numero(r.cantidad);
  const globales = r.tomas.filter((t) => t.tipo === GLOBAL);
  const tomado = suma(globales);
  const cubierto = suma(r.tomas.filter((t) => FACTURAS.includes(t.tipo)));
  const piezas = Math.max(tomado + Math.min(cubierto, vendido) - vendido, 0);
  const porDevolucion = Math.min(piezas, Math.max(numero(r.devuelto), 0));
  const enGlobales: DeMasEnGlobal[] = [];
  let resta = piezas;
  for (const g of [...globales].sort(masReciente)) {
    if (resta <= EPS) break;
    const q = numero(g.cantidad);
    if (q <= EPS) continue;
    const p = Math.min(resta, q);
    enGlobales.push({ toma: g, piezas: p, devolucion: 0 });
    resta -= p;
  }
  // La devolución la tomó la global de esa noche, la más vieja de las que llevan algo de más; lo que otra repitió después no
  // es devolución.
  let restaDevolucion = porDevolucion;
  for (const e of [...enGlobales].reverse()) {
    e.devolucion = Math.min(e.piezas, restaDevolucion);
    restaDevolucion -= e.devolucion;
  }
  const hay = piezas > EPS;
  return {
    piezas: hay ? piezas : 0,
    porDevolucion: hay && porDevolucion > EPS ? porDevolucion : 0,
    // `[CSU.GL.1]`: un renglón vendido en cero que alguien tomó cuenta entero.
    fraccion: !hay ? 0 : vendido > EPS ? piezas / vendido : 1,
    enGlobales,
    repetido: tomado > vendido + EPS,
  };
}

/** Dinero con impuestos sin redondear, por tasas (`iva|ieps`, o `?` si una no es de la casa). */
type PorTasa = Map<string, number>;

const claveTasa = (iva: number | null, ieps: number | null): string => (iva === null || ieps === null ? '?' : `${iva}|${ieps}`);

function acumular(a: PorTasa, b: PorTasa): void {
  for (const [k, v] of b) a.set(k, (a.get(k) ?? 0) + v);
}

/** El desglose de un dinero con impuestos, como Kepler lo calcularía desde la base. */
export function desglosar(porTasa: PorTasa): TasaDeMasDto[] {
  const out: TasaDeMasDto[] = [];
  for (const [k, total] of [...porTasa.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (k === '?') {
      out.push({ iva: null, ieps: null, base: null, impuesto_ieps: null, impuesto_iva: null, total: redondear(total) });
      continue;
    }
    const [iva, ieps] = k.split('|').map(Number);
    const base = redondear(total / ((1 + ieps / 100) * (1 + iva / 100)));
    const impuestoIeps = redondear((base * ieps) / 100);
    const impuestoIva = redondear(((base + impuestoIeps) * iva) / 100);
    out.push({ iva, ieps, base, impuesto_ieps: impuestoIeps, impuesto_iva: impuestoIva, total: redondear(base + impuestoIeps + impuestoIva) });
  }
  return out;
}

/** Lo de más de un ticket en UNA global. */
export interface ParteDeMas {
  ticket: TicketDevueltoCrudo;
  global: TomaCruda;
  /** Piezas devueltas que la global facturó (en la unidad de cada renglón; sumadas, sólo sirven de control). */
  piezas: number;
  /** Lo de la devolución, con impuestos, redondeado por ticket como `[CSU.GL.1]`: lo que lleva la nota. */
  importe: number;
  /** Lo que la global repitió además (no es devolución, va aparte), con impuestos. `importe + importe_repetido` = `[CSU.GL.1]`. */
  importeRepetido: number;
  porTasa: PorTasa;
  repetido: boolean;
}

/** De cada ticket devuelto, lo que cada global fechada entre `desde` y `hasta` facturó de más. */
export function partesDeMas(tickets: readonly TicketDevueltoCrudo[], desde: string, hasta: string): ParteDeMas[] {
  const partes: ParteDeMas[] = [];
  for (const t of tickets) {
    const pesos = t.renglones.reduce((s, r) => s + numero(r.importe), 0);
    // La parte del total del ticket que le toca a cada peso de sus renglones (`e` en `[CSU.GL.1]`).
    const escala = pesos > EPS ? numero(t.total) / pesos : 0;
    const porGlobal = new Map<string, Omit<ParteDeMas, 'importe' | 'importeRepetido'> & { dinero: number; repetidoDinero: number }>();
    for (const r of t.renglones) {
      const d = deMasDelRenglon(r);
      if (!d.piezas) continue;
      const dineroDelRenglon = escala * numero(r.importe) * d.fraccion;
      const clave = claveTasa(tasa(r.iva, TASAS_IVA), tasa(r.ieps, TASAS_IEPS));
      for (const e of d.enGlobales) {
        if (e.toma.fecha < desde || e.toma.fecha > hasta) continue;
        const dinero = (dineroDelRenglon * e.devolucion) / d.piezas;
        const repetidoDinero = (dineroDelRenglon * (e.piezas - e.devolucion)) / d.piezas;
        const p = porGlobal.get(e.toma.documento)
          ?? { ticket: t, global: e.toma, piezas: 0, dinero: 0, repetidoDinero: 0, porTasa: new Map(), repetido: false };
        p.piezas += e.devolucion;
        p.dinero += dinero;
        p.repetidoDinero += repetidoDinero;
        if (e.devolucion > EPS) p.porTasa.set(clave, (p.porTasa.get(clave) ?? 0) + dinero);
        p.repetido ||= d.repetido;
        porGlobal.set(e.toma.documento, p);
      }
    }
    for (const { dinero, repetidoDinero, ...p } of porGlobal.values()) partes.push({ ...p, importe: redondear(dinero), importeRepetido: redondear(repetidoDinero) });
  }
  return partes;
}

/** El documento con que `fiscal.cfdis` nombra una global: serie `{sucursal}UD06{caja}` y folio. */
export const documentoFiscal = (sucursal: string, global: TomaCruda): string => `${sucursal}${global.documento}`;

/**
 * Cuánto puede faltarle a una nota contra lo de más de sus globales y todavía compensarlas: Kepler calcula los impuestos desde
 * la base, renglón por renglón, y la suma puede moverse unos centavos por global.
 */
const HOLGURA_BASE = 0.05;
const HOLGURA_POR_GLOBAL = 0.01;
const ORDEN_ESTADO: readonly EstadoGlobalDeMas[] = ['falta', 'no_alcanza', 'cfdi_cancelado', 'compensada'];

export interface ListaDeMas {
  meses: MesDeMasDto[];
  globales: GlobalDeMasDto[];
  tickets: TicketDeMasDto[];
}

export type NotaSinCobertura = Omit<NotaQueCitaDto, 'cita_fuera'> & { relacionados: number };

/** El folio fiscal de una global y las notas vivas que lo citan; `cancelado` si sólo tiene CFDI cancelados. */
export interface FiscalDeGlobal {
  uuid: string | null;
  cancelado: boolean;
  notas: NotaSinCobertura[];
}

/**
 * Por documento de global, su CFDI y las notas vivas que lo citan, una vez cada una. Qué está cancelado lo decide la norma
 * (`cfdiCancelado`). De una global con un CFDI vigente y otro cancelado gana el vigente (el de UUID menor, si hubiera dos); si
 * sólo los hay cancelados se dice, sin folio que copiar ni notas que buscar.
 */
export function fiscalDeLasGlobales(notas: readonly NotaDeGlobalCruda[]): Map<string, FiscalDeGlobal> {
  // `fiscal.cfdis` es único por (tenant, uuid): todos los renglones de un CFDI traen el mismo estatus.
  const cfdisDe = new Map<string, Map<string, { cancelado: boolean; notas: NotaSinCobertura[] }>>();
  for (const n of notas) {
    const cfdis = cfdisDe.get(n.documento) ?? new Map<string, { cancelado: boolean; notas: NotaSinCobertura[] }>();
    const c = cfdis.get(n.uuid) ?? { cancelado: cfdiCancelado(n.uuid, n.estatus_sat), notas: [] };
    if (n.nota_uuid && !cfdiCancelado(n.nota_uuid, n.nota_estatus_sat) && !c.notas.some((x) => x.uuid === n.nota_uuid)) {
      c.notas.push({
        serie: n.nota_serie ?? '', folio: n.nota_folio ?? '', uuid: n.nota_uuid, fecha: n.nota_fecha ?? '', total: numero(n.nota_total),
        relacionados: numero(n.nota_relacionados),
      });
    }
    cfdis.set(n.uuid, c);
    cfdisDe.set(n.documento, cfdis);
  }
  const fiscal = new Map<string, FiscalDeGlobal>();
  for (const [documento, cfdis] of cfdisDe) {
    const vigente = [...cfdis].filter(([, c]) => !c.cancelado).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))[0];
    fiscal.set(documento, vigente ? { uuid: vigente[0], cancelado: false, notas: vigente[1].notas } : { uuid: null, cancelado: true, notas: [] });
  }
  return fiscal;
}

/**
 * La lista: por ticket, por global (con su folio fiscal, las notas vivas que ya la citan y su grupo) y por sucursal, mes de la
 * global y estado. Las globales y las notas que se citan entre sí forman un grupo y se compensan juntas: alcanza si la suma de
 * sus notas, cada una una vez, cubre lo de más de sus globales de ESTA lista (las de fuera del periodo no se ven aquí, y se
 * cuentan en `cita_fuera`). Así una nota por $1 no compensa, y una nota que se completa con otra sí.
 */
export function armarListaDeMas(partes: readonly ParteDeMas[], notas: readonly NotaDeGlobalCruda[]): ListaDeMas {
  const fiscal = fiscalDeLasGlobales(notas);

  const tickets: TicketDeMasDto[] = [];
  const porGlobal = new Map<string, { sucursal: string; global: TomaCruda; tickets: Set<string>; centavos: number; porTasa: PorTasa }>();
  for (const p of partes) {
    // Sólo lo devuelto: una parte que es pura repetición no va en esta lista (`[NCC.0.6]`).
    if (p.piezas <= EPS) continue;
    const t = p.ticket;
    const facturas = [...new Set(t.renglones.flatMap((r) => r.tomas.filter((o) => FACTURAS.includes(o.tipo)).map((o) => o.documento)))].sort();
    tickets.push({
      sucursal: t.sucursal, caja: t.caja, folio: t.folio, fecha: t.fecha, notas: [...t.notas], facturas, global: p.global.folio,
      importe: p.importe, importe_repetido: p.importeRepetido, repetido: p.repetido,
    });
    const k = documentoFiscal(t.sucursal, p.global);
    const g = porGlobal.get(k) ?? { sucursal: t.sucursal, global: p.global, tickets: new Set<string>(), centavos: 0, porTasa: new Map() };
    g.tickets.add(`${t.caja}|${t.folio}`);
    g.centavos += Math.round(p.importe * 100);
    acumular(g.porTasa, p.porTasa);
    porGlobal.set(k, g);
  }

  // Los grupos: globales de la lista y notas que se citan entre sí, unidos por cada cita.
  const padre = new Map<string, string>();
  const raiz = (x: string): string => {
    let r = x;
    while (padre.get(r) !== r) r = padre.get(r) as string;
    for (let y = x; y !== r;) { const p = padre.get(y) as string; padre.set(y, r); y = p; }
    return r;
  };
  const unir = (a: string, b: string): void => {
    for (const x of [a, b]) if (!padre.has(x)) padre.set(x, x);
    const [ra, rb] = [raiz(a), raiz(b)];
    if (ra !== rb) padre.set(ra, rb);
  };
  const citasDe = new Map<string, number>();
  for (const k of porGlobal.keys()) {
    for (const n of fiscal.get(k)?.notas ?? []) { unir(`g:${k}`, `n:${n.uuid}`); citasDe.set(n.uuid, (citasDe.get(n.uuid) ?? 0) + 1); }
  }
  const porRaiz = new Map<string, { globales: number; centavos: number; notas: Map<string, number> }>();
  for (const [k, g] of porGlobal) {
    const notasDe = fiscal.get(k)?.notas ?? [];
    if (!notasDe.length) continue;
    const r = raiz(`g:${k}`);
    const x = porRaiz.get(r) ?? { globales: 0, centavos: 0, notas: new Map<string, number>() };
    x.globales += 1;
    x.centavos += g.centavos;
    for (const n of notasDe) x.notas.set(n.uuid, Math.round(n.total * 100));
    porRaiz.set(r, x);
  }
  const grupos = new Map<string, GrupoDeNotasDto>();
  for (const [r, x] of porRaiz) {
    const total = [...x.notas.values()].reduce((a, c) => a + c, 0);
    const holgura = Math.round((HOLGURA_BASE + HOLGURA_POR_GLOBAL * x.globales) * 100);
    grupos.set(r, {
      id: [...x.notas.keys()].sort().join(','), globales: x.globales, importe: x.centavos / 100, notas: x.notas.size, total: total / 100,
      falta: total + holgura >= x.centavos ? 0 : (x.centavos - total) / 100,
    });
  }
  const conCitas = ({ relacionados, ...n }: NotaSinCobertura): NotaQueCitaDto => ({ ...n, cita_fuera: Math.max(relacionados - (citasDe.get(n.uuid) ?? 0), 0) });

  const globales: GlobalDeMasDto[] = [...porGlobal.entries()].map(([k, g]) => {
    const f = fiscal.get(k);
    const citan = (f?.notas ?? []).map(conCitas);
    const grupo = citan.length ? grupos.get(raiz(`g:${k}`)) ?? null : null;
    const estado: EstadoGlobalDeMas = f?.cancelado ? 'cfdi_cancelado' : !grupo ? 'falta' : grupo.falta > 0 ? 'no_alcanza' : 'compensada';
    return {
      sucursal: g.sucursal, folio: g.global.folio, fecha: g.global.fecha, uuid: f?.uuid ?? null, cfdi_cancelado: f?.cancelado ?? false,
      tickets: g.tickets.size, importe: g.centavos / 100, por_tasa: desglosar(g.porTasa), estado, notas: citan, grupo,
    };
  });
  globales.sort((a, b) => a.sucursal.localeCompare(b.sucursal) || a.fecha.localeCompare(b.fecha) || a.folio.localeCompare(b.folio));

  // Cada sucursal y mes va en un renglón por estado: lo que falta compensar es lo que lleva una nota por mes (D3); lo que citan
  // notas que no alcanzan no va en ella (se compensaría dos veces), ni lo de CFDI cancelado (ninguna nota puede citarlo). Un
  // ticket repartido entre dos globales del mismo renglón cuenta una vez.
  const estadoDe = new Map(globales.map((g) => [`${g.sucursal}|${g.folio}`, g.estado]));
  const porMes = new Map<string, { globales: GlobalDeMasDto[]; tickets: Set<string>; porTasa: PorTasa }>();
  const claveMes = (sucursal: string, fecha: string, estado: EstadoGlobalDeMas): string => `${sucursal}|${fecha.slice(0, 7)}|${estado}`;
  for (const g of porGlobal.values()) {
    const k = claveMes(g.sucursal, g.global.fecha, estadoDe.get(`${g.sucursal}|${g.global.folio}`) ?? 'falta');
    const m = porMes.get(k) ?? { globales: [], tickets: new Set<string>(), porTasa: new Map() };
    g.tickets.forEach((t) => m.tickets.add(t));
    acumular(m.porTasa, g.porTasa);
    porMes.set(k, m);
  }
  for (const g of globales) porMes.get(claveMes(g.sucursal, g.fecha, g.estado))?.globales.push(g);
  const meses: MesDeMasDto[] = [...porMes.entries()].map(([k, m]) => {
    const [sucursal, mes, estado] = k.split('|') as [string, string, EstadoGlobalDeMas];
    return {
      sucursal, mes, estado, globales: m.globales.length, tickets: m.tickets.size,
      importe: m.globales.reduce((n, g) => n + Math.round(g.importe * 100), 0) / 100, por_tasa: desglosar(m.porTasa),
    };
  });
  meses.sort((a, b) => a.sucursal.localeCompare(b.sucursal) || a.mes.localeCompare(b.mes) || ORDEN_ESTADO.indexOf(a.estado) - ORDEN_ESTADO.indexOf(b.estado));

  const fechaGlobal = new Map(globales.map((g) => [`${g.sucursal}|${g.folio}`, g.fecha]));
  tickets.sort((a, b) => a.sucursal.localeCompare(b.sucursal)
    || (fechaGlobal.get(`${a.sucursal}|${a.global}`) ?? '').localeCompare(fechaGlobal.get(`${b.sucursal}|${b.global}`) ?? '')
    || a.global.localeCompare(b.global) || a.caja - b.caja || a.folio.localeCompare(b.folio));
  return { meses, globales, tickets };
}
