import {
  diasEntreFechas,
} from '@megadulces/platform-core';
import {
  diasHabiles, sumarDias,
  type CobroLlegada, type CorteMedioCobro, type DepositoPosible, type Freshness, type DepositoCifra, type DepositoClase, type DepositoCobro, type DepositoCuentaSinDescarga,
  type DepositoMotivoNoSeSabe, type DepositoSucursal, type DepositosRespuesta,
} from '@megadulces/contracts';
import { clasificarLlegada, llaveDeposito, type EvidenciaCruda } from '../../cortes-sucursales/llegada-al-banco';
import {
  CONCILIACION_DE_COBROS_DESDE, DIAS_HABILES_SIN_DESCARGA, DIAS_POSIBLE, DIAS_VIEJO, MARGEN_FECHA_DOCUMENTO, VENTANA_DIAS,
} from './depositos.reglas';

/**
 * `[CAU.8.3]` El armado de «Depósitos», sin base: recibe lo que leyeron las consultas y la clase que dio `clasificarLlegada`
 * (la pieza de Cortes), y lo agrupa como lo ve Crédito. Aquí no se decide si un cobro llegó: eso lo decide la conciliación.
 */

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** `2026-08-01` → «1 de agosto de 2026», para un mensaje que lee una persona. */
export function fechaLarga(iso: string): string {
  const [a, m, d] = iso.split('-').map(Number);
  return `${d} de ${MESES[m - 1]} de ${a}`;
}

/** Error de entrada que el servicio traduce a 400 (el armado no conoce a Nest). */
export class RangoInvalido extends Error {}

export interface Rango {
  hoy: string;
  desde: string;
  hasta: string;
  /** Desde dónde se leen los cobros: el día que Bancos empezó a conciliar los cobros de crédito. */
  piso: string;
  /** Las fechas de DOCUMENTO para el prefiltro de llaves (con margen). */
  desde_documento: string;
  piso_documento: string;
}

/**
 * El rango pedido. Sin fechas: los últimos `VENTANA_DIAS` días (D22). Nunca antes del día en que Bancos empezó a conciliar los
 * cobros, porque antes no se puede decir si llegaron (se recorta y la respuesta lo dice).
 */
export function rangoDe(q: { desde?: string | null; hasta?: string | null }, hoy: string): Rango {
  const d = q.desde?.trim() || null, h = q.hasta?.trim() || null;
  if ((d && !ISO.test(d)) || (h && !ISO.test(h)) || (d && sumarDias(d, 0) !== d) || (h && sumarDias(h, 0) !== h)) {
    throw new RangoInvalido('Las fechas van como AAAA-MM-DD.');
  }
  const hasta = h && h < hoy ? h : hoy;
  let desde = d ?? sumarDias(hasta, -VENTANA_DIAS);
  if (desde > hasta) throw new RangoInvalido('La fecha de inicio no puede ser posterior a la final.');
  const piso = CONCILIACION_DE_COBROS_DESDE;
  // Un rango entero antes del piso no tiene cobros que se puedan juzgar: decir «no hay cobros» sería falso (auditoría del
  // 2026-12-21, hallazgo 7). Se rechaza con el porqué, en vez de subir el inicio por encima del final.
  if (hasta < piso) {
    throw new RangoInvalido(`La conciliación de bancos revisa los cobros desde el ${fechaLarga(piso)}: antes no se puede saber si llegaron al banco. Elige fechas desde ese día.`);
  }
  if (desde < piso) desde = piso;
  return {
    hoy, desde, hasta, piso,
    desde_documento: sumarDias(desde, -MARGEN_FECHA_DOCUMENTO),
    piso_documento: sumarDias(piso, -MARGEN_FECHA_DOCUMENTO),
  };
}

/** Una fila de `SQL_LLAVES`. */
export interface LlaveCruda {
  sucursal: string;
  folio: string;
  doc_en_rango: boolean;
  ligado: boolean;
}

/** Las llaves que vale la pena leer: las del rango, y las de antes que no están ligadas (D22 sólo sube lo que falta). */
export function llavesParaLeer(llaves: ReadonlyArray<LlaveCruda>): Array<{ sucursal: string; folio: string }> {
  return llaves.filter((k) => k.doc_en_rango || !k.ligado).map((k) => ({ sucursal: k.sucursal, folio: k.folio }));
}

/** Una fila de `SQL_COBROS` (los `numeric` llegan como texto). */
export interface CobroCrudo {
  sucursal: string;
  folio: string;
  fecha: string;
  cliente_code: string | null;
  cliente_nombre: string | null;
  monto: number | string;
  medio_cobro: string | null;
  cuenta_tesoreria: string | null;
}

/**
 * Los cobros cuya llegada al banco hay que medir: los del rango, y los de antes que no están ligados. Uno de antes ya ligado
 * está en el banco y D22 no lo sube; medirlo era trabajo tirado (en prod, el 2026-12-21: 1,177 de 3,092 cobros leídos).
 */
export function cobrosParaMedir(cobros: ReadonlyArray<CobroCrudo>, llaves: ReadonlyArray<LlaveCruda>, desde: string): CobroCrudo[] {
  const ligado = new Set(llaves.filter((k) => k.ligado).map((k) => llaveCobro(k.sucursal, k.folio)));
  return cobros.filter((c) => c.fecha >= desde || !ligado.has(llaveCobro(c.sucursal, c.folio)));
}

const MEDIOS: ReadonlySet<string> = new Set(['banco', 'caja', 'puente', 'sin_declarar', 'no_resuelve']);

/**
 * La clase de cada cobro con `clasificarLlegada` (la pieza de Cortes), por `sucursal|folio`. ⛔ Un cobro SIN evidencia (la
 * conciliación no lo encontró en `kdm1`) no entra al mapa: el armado lo dice «todavía no se sabe · no se encuentra el documento».
 * Antes entraba como `sin_cuenta` y salía «Sin cuenta de banco», una afirmación falsa (auditoría del 2026-12-21, hallazgo 3).
 */
export function clasificarCobros(
  cobros: ReadonlyArray<CobroCrudo>, evidencias: ReadonlyArray<EvidenciaCruda>,
): Map<string, CobroLlegada & { fecha_documento: string | null }> {
  const porLlave = new Map(evidencias.map((e) => [llaveDeposito(e.sucursal, Number(e.c4), Number(e.c5), e.folio), e]));
  const out = new Map<string, CobroLlegada & { fecha_documento: string | null }>();
  for (const c of cobros) {
    const e = porLlave.get(llaveDeposito(c.sucursal, 7, 1, c.folio)) ?? null;
    if (!e) continue;
    const medio = c.medio_cobro && MEDIOS.has(c.medio_cobro) ? (c.medio_cobro as CorteMedioCobro) : null;
    out.set(llaveCobro(c.sucursal, c.folio), { ...clasificarLlegada(medio, e), fecha_documento: e?.fecha ?? null });
  }
  return out;
}

export interface Vendedor {
  code: string | null;
  nombre: string | null;
}

export const llaveCliente = (sucursal: string, cliente: string | null): string => `${sucursal}|${cliente ?? ''}`;

/**
 * De la clase de la conciliación a la de Crédito. ⛔ Lo que no se puede saber nunca se cuenta como «falta», y sólo un renglón del
 * banco cuenta como «en el banco»: un cobro en Caja General llegó a la caja, no al banco (Cortes lo da por llegado porque ahí el
 * efectivo sí termina en Caja General; aquí la pregunta es el banco). Cae en `otro`, con su estado para explicarlo.
 */
export function claseDe(l: CobroLlegada): { clase: DepositoClase; motivo: DepositoMotivoNoSeSabe | null } {
  if (l.estado === 'en_banco') return { clase: 'en_banco', motivo: null };
  if (l.estado === 'banco_sin_libro') return { clase: 'no_se_sabe', motivo: 'banco_sin_cargar' };
  // `clasificarLlegada` también da `sin_conciliar` cuando Bancos no tiene una cuenta que concilie esa cuenta de Kepler: eso no
  // es «falta depositar», es que no hay con qué compararlo.
  if (l.estado === 'sin_conciliar') {
    return l.cuenta_bancos ? { clase: 'falta_depositar', motivo: null } : { clase: 'no_se_sabe', motivo: 'cuenta_sin_bancos' };
  }
  return { clase: 'otro', motivo: null };
}

const centavos = (x: number | string | null | undefined): number => Math.round(Number(x ?? 0) * 100);
const cero = (): { cobros: number; c: number } => ({ cobros: 0, c: 0 });
const cifra = (a: { cobros: number; c: number }): DepositoCifra => ({ cobros: a.cobros, monto: a.c / 100 });
const CLASES: readonly DepositoClase[] = ['en_banco', 'falta_depositar', 'falta_ligar', 'no_se_sabe', 'otro'];

/**
 * Los depósitos sin ligar que podrían ser este cobro: el mismo importe al centavo y a `DIAS_POSIBLE` días o menos de la fecha del
 * pago. Sólo para lo que Bancos no ligó: un posible nunca convierte un cobro en «en el banco».
 */
export function posiblesDe(cobro: { fecha: string; monto: number | string }, posibles: ReadonlyArray<DepositoPosible>): DepositoPosible[] {
  const c = centavos(cobro.monto);
  const desde = sumarDias(cobro.fecha, -DIAS_POSIBLE);
  const hasta = sumarDias(cobro.fecha, DIAS_POSIBLE);
  return posibles.filter((p) => centavos(p.monto) === c && p.fecha >= desde && p.fecha <= hasta)
    .map((p) => ({ ...p, monto: centavos(p.monto) / 100 }));
}

/** El rango de fechas y los importes a buscar para `SQL_POSIBLES`, de los cobros que Bancos no ligó. `null` si no hay ninguno. */
export function busquedaDePosibles(cobros: ReadonlyArray<{ fecha: string; monto: number | string }>): { importes: string[]; desde: string; hasta: string } | null {
  if (!cobros.length) return null;
  const fechas = cobros.map((c) => c.fecha).sort();
  return {
    importes: [...new Set(cobros.map((c) => (centavos(c.monto) / 100).toFixed(2)))],
    desde: sumarDias(fechas[0], -DIAS_POSIBLE), hasta: sumarDias(fechas[fechas.length - 1], DIAS_POSIBLE),
  };
}

export interface EntradaDelArmado {
  rango: Rango;
  calculado_en: string;
  freshness: Freshness;
  cobros: ReadonlyArray<CobroCrudo>;
  /** La llegada de cada cobro por `sucursal|folio`; sin entrada = la conciliación no lo encontró en `kdm1`. */
  llegadas: ReadonlyMap<string, CobroLlegada & { fecha_documento?: string | null }>;
  vendedores: ReadonlyMap<string, Vendedor>;
  /** Los depósitos sin ligar que leyó `SQL_POSIBLES` (todos los de los importes buscados; aquí se casan por importe y fecha). */
  posibles: ReadonlyArray<DepositoPosible>;
  /** Las lecturas secundarias que fallaron (la pantalla lo dice en vez de pintar «sin vendedor» o «falta depositar»). */
  no_medido?: ReadonlyArray<'vendedores' | 'posibles' | 'escritos'>;
  /**
   * `[CAU.8.6]` Los cobros que la Suite escribió en Kepler, por `sucursal|folio`, con los folios de sus posibles duplicados.
   * `null` o ausente: la bitácora no se leyó y ningún cobro dice quién lo escribió (nunca «a mano» por omisión).
   */
  escritos?: ReadonlyMap<string, ReadonlyArray<string>> | null;
}

/**
 * `[CAU.8.6]` Quién escribió el cobro en Kepler y, si lo capturó una persona, el cobro de la Suite que podría repetir. Sin
 * bitácora, `null` en los dos: no se sabe. Si un mismo cobro a mano parece repetir a dos de la Suite, gana el de folio menor.
 */
export function quienLoEscribio(
  escritos: ReadonlyMap<string, ReadonlyArray<string>> | null | undefined,
): (sucursal: string, folio: string) => { escrito_por: 'suite' | 'mano' | null; duplica_a: string | null } {
  if (!escritos) return () => ({ escrito_por: null, duplica_a: null });
  const repite = new Map<string, string>();
  for (const [k, dups] of [...escritos.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const [suc, folio] = k.split('|');
    for (const d of dups) { const kd = llaveCobro(suc, d); if (!repite.has(kd) && !escritos.has(kd)) repite.set(kd, folio); }
  }
  return (sucursal, folio) => {
    const k = llaveCobro(sucursal, folio);
    return escritos.has(k) ? { escrito_por: 'suite', duplica_a: null } : { escrito_por: 'mano', duplica_a: repite.get(k) ?? null };
  };
}

export const llaveCobro = (sucursal: string, folio: string): string => `${sucursal}|${folio}`;

/** La respuesta completa. Control (se prueba): en el rango, la suma de las cuatro clases da el total, en cobros y en centavos. */
export function armarDepositos(e: EntradaDelArmado): DepositosRespuesta {
  const { rango } = e;
  const total = Object.fromEntries(CLASES.map((c) => [c, cero()])) as Record<DepositoClase, { cobros: number; c: number }>;
  const tot = cero();
  const antes = { falta_depositar: cero(), falta_ligar: cero(), no_se_sabe: cero(), otro: cero() };
  const porSuc = new Map<string, Record<DepositoClase | 'total', { cobros: number; c: number }>>();
  const cuentas = new Map<string, { libro_hasta: string; sucursales: Set<string>; s: { cobros: number; c: number } }>();
  const cobros: DepositoCobro[] = [];
  const vistos = new Set<string>();
  const quien = quienLoEscribio(e.escritos);

  for (const x of e.cobros) {
    const k = llaveCobro(x.sucursal, x.folio);
    if (vistos.has(k) || x.fecha > rango.hasta || x.fecha < rango.piso) continue;
    vistos.add(k);
    const l = e.llegadas.get(k);
    // Sin llegada: la conciliación no encontró el documento. No se sabe, nunca «en el banco» ni «sin cuenta».
    const llegada: CobroLlegada = l ?? {
      estado: 'sin_cuenta', cuenta: null, renglones: [], caja_general: [], cuenta_bancos: null, libro_hasta: null, total_deposito: null,
    };
    const base = l ? claseDe(llegada) : { clase: 'no_se_sabe' as const, motivo: 'sin_documento' as const };
    const posibles = base.clase === 'falta_depositar' ? posiblesDe(x, e.posibles) : [];
    const clase: DepositoClase = posibles.length ? 'falta_ligar' : base.clase;
    const motivo = base.motivo;
    const antesDelRango = x.fecha < rango.desde;
    // D22 sube todo lo de antes que no está confirmado en el banco, también lo que entró a una cuenta que no es de banco.
    if (antesDelRango && clase === 'en_banco') continue;
    const c = centavos(x.monto);
    const v = e.vendedores.get(llaveCliente(x.sucursal, x.cliente_code)) ?? { code: null, nombre: null };

    if (antesDelRango) {
      const a = antes[clase as 'falta_depositar' | 'falta_ligar' | 'no_se_sabe' | 'otro'];
      a.cobros += 1; a.c += c;
    } else {
      total[clase].cobros += 1; total[clase].c += c;
      tot.cobros += 1; tot.c += c;
      const s = porSuc.get(x.sucursal) ?? { en_banco: cero(), falta_depositar: cero(), falta_ligar: cero(), no_se_sabe: cero(), otro: cero(), total: cero() };
      s[clase].cobros += 1; s[clase].c += c;
      s.total.cobros += 1; s.total.c += c;
      porSuc.set(x.sucursal, s);
    }
    if (motivo === 'banco_sin_cargar' && llegada.cuenta_bancos && llegada.libro_hasta) {
      const cu = cuentas.get(llegada.cuenta_bancos) ?? { libro_hasta: llegada.libro_hasta, sucursales: new Set<string>(), s: cero() };
      cu.sucursales.add(x.sucursal); cu.s.cobros += 1; cu.s.c += c;
      cuentas.set(llegada.cuenta_bancos, cu);
    }
    cobros.push({
      sucursal: x.sucursal, folio: x.folio, fecha: x.fecha, fecha_documento: l?.fecha_documento ?? null,
      dias: diasEntreFechas(x.fecha, rango.hoy),
      cliente_code: x.cliente_code, cliente_nombre: x.cliente_nombre, vendedor_code: v.code, vendedor_nombre: v.nombre,
      monto: c / 100, cuenta: llegada.cuenta, cuenta_nombre: x.cuenta_tesoreria, cuenta_bancos: llegada.cuenta_bancos,
      libro_hasta: llegada.libro_hasta, clase, estado: llegada.estado, motivo, renglones: llegada.renglones, posibles,
      antes_del_rango: antesDelRango, ...quien(x.sucursal, x.folio),
    });
  }

  const cuentas_sin_descarga: DepositoCuentaSinDescarga[] = [...cuentas.entries()]
    .map(([cuenta_bancos, cu]) => ({
      cuenta_bancos, libro_hasta: cu.libro_hasta, dias_habiles: diasHabiles(cu.libro_hasta, rango.hoy),
      sucursales: [...cu.sucursales].sort(), sin_revisar: cifra(cu.s),
    }))
    .filter((cu) => cu.dias_habiles > DIAS_HABILES_SIN_DESCARGA)
    .sort((a, b) => a.libro_hasta.localeCompare(b.libro_hasta) || a.cuenta_bancos.localeCompare(b.cuenta_bancos));

  // Lo que falta, lo más viejo primero; lo que falta ligar; después lo que no se sabe; al final lo que está en el banco.
  const orden: Record<DepositoClase, number> = { falta_depositar: 0, falta_ligar: 1, no_se_sabe: 2, otro: 3, en_banco: 4 };
  cobros.sort((a, b) => orden[a.clase] - orden[b.clase] || a.fecha.localeCompare(b.fecha) || a.sucursal.localeCompare(b.sucursal)
    || a.folio.localeCompare(b.folio));

  return {
    hoy: rango.hoy, desde: rango.desde, hasta: rango.hasta, conciliacion_desde: rango.piso, dias_viejo: DIAS_VIEJO,
    calculado_en: e.calculado_en, freshness: e.freshness,
    rango: {
      en_banco: cifra(total.en_banco), falta_depositar: cifra(total.falta_depositar), falta_ligar: cifra(total.falta_ligar),
      no_se_sabe: cifra(total.no_se_sabe), otro: cifra(total.otro), total: cifra(tot),
    },
    antes_del_rango: {
      falta_depositar: cifra(antes.falta_depositar), falta_ligar: cifra(antes.falta_ligar), no_se_sabe: cifra(antes.no_se_sabe), otro: cifra(antes.otro),
    },
    no_medido: [...(e.no_medido ?? [])],
    sucursales: [...porSuc.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([sucursal, s]): DepositoSucursal => ({
      sucursal, en_banco: cifra(s.en_banco), falta_depositar: cifra(s.falta_depositar), falta_ligar: cifra(s.falta_ligar), no_se_sabe: cifra(s.no_se_sabe),
      otro: cifra(s.otro), total: cifra(s.total),
    })),
    cuentas_sin_descarga,
    cobros,
  };
}
