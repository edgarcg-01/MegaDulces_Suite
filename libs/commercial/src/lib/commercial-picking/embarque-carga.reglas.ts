import {
  codigoDeBulto,
  folioDeEtiqueta,
  type EmbarqueAcomodoResultado,
  type EmbarqueBultoTipo,
  type EmbarqueEscaneoResultado,
  type EmbarqueLectura,
} from '@megadulces/contracts';

/**
 * `[GP.14.2]` `[GP.15.2]` `[GP.15.3]` `[GP.ST.6]` Las reglas de la carga por escaneo, puras (sin base): el servicio lee
 * los hechos, llama aquí y escribe lo que se decidió. Cada una tiene su prueba en `embarque-carga.reglas.spec.ts`.
 */

/** Un bulto esperado de un pedido, como lo numera el checado (GP.ST.14: cerradas primero, cajas P al final). */
export interface BultoEsperado {
  tipo: EmbarqueBultoTipo;
  numero: number;
  n: number;
  total: number;
  codigo: string;
  etiqueta: string;
}

/** Lo que dice la etiqueta en grande: «3/12»; una caja P dice además cuál es: «11/12 · P1». */
export function etiquetaDeBulto(tipo: EmbarqueBultoTipo, numero: number, n: number, total: number): string {
  return tipo === 'P' ? `${n}/${total} · P${numero}` : `${n}/${total}`;
}

/**
 * Los bultos de un pedido checado. `cerradas` = cuántas etiquetas de unidad cerrada salieron (las cuenta
 * `etiquetasCJ` del checado); `cajasP` = los números de sus cajas P cerradas. Un bulto = una etiqueta: la caja P
 * se imprime por triplicado pero es UN bulto.
 */
export function bultosDelPedido(orderCode: string, cerradas: number, cajasP: readonly number[]): BultoEsperado[] {
  const c = Math.max(0, Math.trunc(cerradas));
  const ps = [...new Set(cajasP.map((x) => Math.trunc(x)).filter((x) => x > 0))].sort((a, b) => a - b);
  const total = c + ps.length;
  const out: BultoEsperado[] = [];
  for (let i = 1; i <= c; i++) out.push({ tipo: 'C', numero: i, n: i, total, codigo: codigoDeBulto(orderCode, 'C', i), etiqueta: etiquetaDeBulto('C', i, i, total) });
  ps.forEach((p, i) => out.push({ tipo: 'P', numero: p, n: c + i + 1, total, codigo: codigoDeBulto(orderCode, 'P', p), etiqueta: etiquetaDeBulto('P', p, c + i + 1, total) }));
  return out;
}

/** Los pedidos cuyo folio coincide con el de la etiqueta (la etiqueta no trae serie ni sucursal). */
export function coincidenConEtiqueta<T extends { order_code: string }>(folio: string, pedidos: readonly T[]): T[] {
  return pedidos.filter((p) => folioDeEtiqueta(p.order_code) === folio);
}

// ─── Escanear un bulto para subirlo ───────────────────────────────────────────────────────────

/** Un pedido de ESTA carga cuyo folio coincide con la etiqueta. */
export interface PedidoEnCarga {
  check_id: string;
  order_code: string;
  bultos: readonly BultoEsperado[];
  /** Los bultos ya arriba: `C:3`, `P:1` → la estiba donde quedaron. */
  arriba: ReadonlyMap<string, number>;
}

/** Un pedido checado del almacén que NO está en esta carga, con folio coincidente. */
export interface PedidoFuera {
  order_code: string;
  /** El checado terminó (sólo sube lo checado). */
  checado: boolean;
  /** La unidad de la carga viva en la que está, si está en otra. */
  otra_unidad: string | null;
}

export interface HechosEscaneo {
  lectura: EmbarqueLectura;
  estiba: unknown;
  estibasUnidad: number | null;
  enEstaCarga: readonly PedidoEnCarga[];
  fuera: readonly PedidoFuera[];
}

export type DecisionEscaneo =
  | { resultado: 'cargado'; mensaje: string; check_id: string; bulto: BultoEsperado; estiba: number }
  | { resultado: Exclude<EmbarqueEscaneoResultado, 'cargado'>; mensaje: string };

export const llaveBulto = (tipo: EmbarqueBultoTipo, numero: number): string => `${tipo}:${numero}`;

/**
 * GP.ST.6: sólo sube lo checado y asignado a ESTA unidad; el bulto de otra unidad o ya escaneado se avisa y no se
 * cuenta; la estiba es una de las de la unidad (D18). Lo que no se puede decidir (dos pedidos de la unidad con el
 * mismo folio) se dice, no se adivina.
 */
export function decidirEscaneo(h: HechosEscaneo): DecisionEscaneo {
  if (!h.lectura.ok) return { resultado: 'invalido', mensaje: h.lectura.motivo };
  if (h.estibasUnidad == null) {
    return { resultado: 'estiba_invalida', mensaje: 'Esta unidad no tiene sus estibas dadas de alta: di cuántas tiene antes de cargar.' };
  }
  const estiba = Number(h.estiba);
  if (!Number.isInteger(estiba) || estiba < 1 || estiba > h.estibasUnidad) {
    return { resultado: 'estiba_invalida', mensaje: `Elige la estiba (de la 1 a la ${h.estibasUnidad}) antes de escanear.` };
  }
  const { folio, tipo, numero } = h.lectura;
  const aqui = coincidenConEtiqueta(folio, h.enEstaCarga);
  if (aqui.length > 1) {
    return { resultado: 'ambiguo', mensaje: `Dos pedidos de esta unidad terminan en el mismo folio (${aqui.map((p) => p.order_code).join(', ')}): avisa al coordinador.` };
  }
  if (aqui.length === 1) {
    const p = aqui[0];
    const bulto = p.bultos.find((b) => b.tipo === tipo && b.numero === numero);
    if (!bulto) {
      return { resultado: 'no_es_del_pedido', mensaje: `${p.order_code} no tiene ese bulto: lleva ${p.bultos.length}. No se cuenta.` };
    }
    const ya = p.arriba.get(llaveBulto(tipo, numero));
    if (ya != null) return { resultado: 'ya_cargado', mensaje: `${bulto.etiqueta} de ${p.order_code} ya estaba arriba, en la estiba ${ya}. No se cuenta otra vez.` };
    return { resultado: 'cargado', mensaje: `${bulto.etiqueta} de ${p.order_code} → estiba ${estiba}.`, check_id: p.check_id, bulto, estiba };
  }
  const otro = h.fuera.find((f) => f.otra_unidad);
  if (otro) return { resultado: 'otra_unidad', mensaje: `Este bulto es de ${otro.order_code}, que va en la unidad ${otro.otra_unidad}. No se sube aquí.` };
  const libre = h.fuera.find((f) => f.checado);
  if (libre) return { resultado: 'sin_unidad', mensaje: `${libre.order_code} no está asignado a esta unidad: asígnalo antes de subirlo.` };
  const sinChecar = h.fuera.find((f) => !f.checado);
  if (sinChecar) return { resultado: 'sin_checar', mensaje: `${sinChecar.order_code} todavía no termina de checarse: no sube.` };
  return { resultado: 'no_encontrado', mensaje: 'No hay un pedido checado con esa etiqueta en esta sucursal.' };
}

// ─── El resumen de la carga y «Terminar carga» ─────────────────────────────────────────────────

export interface PedidoParaResumen {
  order_code: string;
  bultos: readonly { etiqueta: string; cargado: boolean }[];
}

export interface ResumenCarga {
  total: number;
  cargados: number;
  puede_terminar: boolean;
  faltan: string[];
}

/** GP.ST.6: «Terminar carga» sólo con al menos un pedido y todos sus bultos arriba; si no, dice cuáles faltan. */
export function resumenCarga(pedidos: readonly PedidoParaResumen[]): ResumenCarga {
  let total = 0;
  let cargados = 0;
  const faltan: string[] = [];
  for (const p of pedidos) {
    total += p.bultos.length;
    const pendientes = p.bultos.filter((b) => !b.cargado);
    cargados += p.bultos.length - pendientes.length;
    if (pendientes.length) faltan.push(`${p.order_code}: ${pendientes.map((b) => b.etiqueta).join(', ')}`);
    else if (!p.bultos.length) faltan.push(`${p.order_code}: no tiene bultos del checado`);
  }
  return { total, cargados, puede_terminar: pedidos.length > 0 && faltan.length === 0, faltan };
}

// ─── Asignar y quitar pedidos (D19: el transporte se asigna antes de cargar) ──────────────────

export type Decision = { ok: true } | { ok: false; status: 400 | 404 | 409; motivo: string };

export interface HechosAsignar {
  cargaAbierta: boolean;
  checado: { status: string; order_code: string; mismo_almacen: boolean } | null;
  /** La unidad de la carga viva donde ya está el pedido (null = en ninguna). */
  enCarga: { load_id: string; unidad: string } | null;
  loadId: string;
}

export function decidirAsignar(h: HechosAsignar): Decision & { accion?: 'asignar' | 'ya_estaba' } {
  if (!h.cargaAbierta) return { ok: false, status: 409, motivo: 'Esta carga ya se terminó: abre otra para la unidad.' };
  if (!h.checado || !h.checado.mismo_almacen) return { ok: false, status: 404, motivo: 'Ese pedido no está checado en esta sucursal.' };
  if (h.checado.status !== 'checado') return { ok: false, status: 409, motivo: `${h.checado.order_code} todavía no termina de checarse: sólo sube lo checado.` };
  if (h.enCarga) {
    if (h.enCarga.load_id === h.loadId) return { ok: true, accion: 'ya_estaba' };
    return { ok: false, status: 409, motivo: `${h.checado.order_code} ya va en la unidad ${h.enCarga.unidad}. Quítalo de ahí primero.` };
  }
  return { ok: true, accion: 'asignar' };
}

export function decidirQuitar(cargaAbierta: boolean, bultosArriba: number, orderCode: string): Decision {
  if (!cargaAbierta) return { ok: false, status: 409, motivo: 'Esta carga ya se terminó.' };
  if (bultosArriba > 0) {
    return { ok: false, status: 409, motivo: `${orderCode} ya tiene ${bultosArriba} ${bultosArriba === 1 ? 'bulto' : 'bultos'} arriba: bájalos (deshacer) antes de quitarlo.` };
  }
  return { ok: true };
}

export function decidirTerminar(cargaAbierta: boolean, r: ResumenCarga): Decision {
  if (!cargaAbierta) return { ok: false, status: 409, motivo: 'Esta carga ya se terminó.' };
  if (!r.puede_terminar) {
    return { ok: false, status: 409, motivo: r.faltan.length ? `Faltan bultos — ${r.faltan.join(' · ')}` : 'La unidad no tiene pedidos asignados.' };
  }
  return { ok: true };
}

/** El orden en que se carga (GP.ST.12): la última parada primero (al fondo); sin parada, al final (junto a la puerta). */
export function ordenDeCarga<T extends { parada: number | null; order_code: string }>(pedidos: readonly T[]): T[] {
  return [...pedidos].sort((a, b) => {
    if (a.parada == null && b.parada == null) return a.order_code.localeCompare(b.order_code);
    if (a.parada == null) return 1;
    if (b.parada == null) return -1;
    return b.parada - a.parada || a.order_code.localeCompare(b.order_code);
  });
}

// ─── Acomodar en una posición de embarque (GP.14.2) ───────────────────────────────────────────

export interface CandidatoAcomodo {
  check_id: string;
  order_code: string;
  checado: boolean;
  bultos: readonly BultoEsperado[];
  /** Dónde espera hoy ese bulto (código de posición) o null. */
  posicionActual: string | null;
  /** La unidad a la que ya subió ese bulto, o null. */
  subidoA: string | null;
}

export type DecisionAcomodo =
  | { resultado: 'acomodado' | 'movido'; mensaje: string; check_id: string; bulto: BultoEsperado; order_code: string }
  | { resultado: Exclude<EmbarqueAcomodoResultado, 'acomodado' | 'movido'>; mensaje: string };

export function decidirAcomodo(lectura: EmbarqueLectura, posicion: string, candidatos: readonly CandidatoAcomodo[]): DecisionAcomodo {
  if (!lectura.ok) return { resultado: 'invalido', mensaje: lectura.motivo };
  const coinciden = coincidenConEtiqueta(lectura.folio, candidatos);
  const checados = coinciden.filter((c) => c.checado);
  if (!coinciden.length) return { resultado: 'no_encontrado', mensaje: 'No hay un pedido checado con esa etiqueta en esta sucursal.' };
  if (!checados.length) return { resultado: 'sin_checar', mensaje: `${coinciden[0].order_code} todavía no termina de checarse.` };
  if (checados.length > 1) {
    return { resultado: 'ambiguo', mensaje: `Dos pedidos checados terminan en el mismo folio (${checados.map((c) => c.order_code).join(', ')}): avisa al coordinador.` };
  }
  const c = checados[0];
  const bulto = c.bultos.find((b) => b.tipo === lectura.tipo && b.numero === lectura.numero);
  if (!bulto) return { resultado: 'no_encontrado', mensaje: `${c.order_code} no tiene ese bulto: lleva ${c.bultos.length}.` };
  if (c.subidoA) return { resultado: 'ya_cargado', mensaje: `${bulto.etiqueta} de ${c.order_code} ya subió a la unidad ${c.subidoA}.` };
  if (c.posicionActual === posicion) return { resultado: 'ya_estaba', mensaje: `${bulto.etiqueta} de ${c.order_code} ya estaba en ${posicion}.` };
  if (c.posicionActual) {
    return { resultado: 'movido', mensaje: `${bulto.etiqueta} de ${c.order_code}: de ${c.posicionActual} a ${posicion}.`, check_id: c.check_id, bulto, order_code: c.order_code };
  }
  return { resultado: 'acomodado', mensaje: `${bulto.etiqueta} de ${c.order_code} → ${posicion}.`, check_id: c.check_id, bulto, order_code: c.order_code };
}
