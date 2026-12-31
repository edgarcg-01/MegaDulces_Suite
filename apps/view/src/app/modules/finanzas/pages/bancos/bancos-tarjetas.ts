import type { AsignarTarjetaBody, TarjetaDeEmpresaDto, TarjetasDeEmpresaDto, TramoDeTarjetaDto } from '@megadulces/contracts';
import { filtrarPorBusqueda } from '@megadulces/ui-web';

import { dmy, sucursal } from './bancos-tarjeta';

/**
 * `[CB.118]` Bancos › Contra Kepler › Compras con tarjeta › **Tarjetas**: la lógica de la vista, pura (se prueba sin Angular).
 * Diseño: FASE_CB_ANEXO_COMPRAS_CON_TARJETA.md §6b (R2).
 *
 * Tipo `catalogo`: «¿qué tarjeta es cada una y quién la trae?». Lo que dice Kepler llega propuesto y dicho como propuesta;
 * confirmarlo es de una persona (DTJ6).
 */

/** La misma tarjeta en las dos listas: cuenta y últimos 4 dígitos. */
export const claveDe = (t: { cuenta: string; tarjeta: string }): string => `${t.cuenta}|${t.tarjeta}`;

/** Lo que todavía pide a una persona: nadie la ha confirmado, se usó después de su baja o quien la traía ya no trabaja aquí. */
export const faltaConfirmar = (t: TarjetaDeEmpresaDto): boolean => t.estado === 'por_confirmar' || t.estado === 'usada_tras_baja' || t.estado === 'sin_persona';

export const sinConfirmar = (d: TarjetasDeEmpresaDto): number => d.tarjetas.filter(faltaConfirmar).length;

/** El tramo que se muestra: el vigente o, si está de baja, el último que tuvo. */
export const tramoVisible = (t: TarjetaDeEmpresaDto): TramoDeTarjetaDto | null => t.vigente ?? t.anteriores[0] ?? null;

export const SIN_IDENTIFICAR = 'Sin identificar';
export const EN_LA_SUCURSAL = 'Se queda en la sucursal';

/** El renglón de la tabla, con el valor de cada columna ya en palabras: por eso se puede ordenar y buscar por lo que se ve. */
export interface FilaTarjeta {
  t: TarjetaDeEmpresaDto;
  tarjeta: string;
  uso: string;
  /** De dónde sale, si nadie lo ha confirmado: «según Kepler», o lo que nombran sus gastos cuando no se puede afirmar cuál es. */
  notaUso: string;
  sucursal: string;
  /** Cuántos gastos sostienen la sucursal, si nadie la ha confirmado y no todos son de ella. */
  notaSucursal: string;
  quien: string;
  aviso: string;
  compras: number;
  importe: number;
}

export function filaDe(t: TarjetaDeEmpresaDto): FilaTarjeta {
  const x = tramoVisible(t);
  const suc = x?.sucursal ?? t.pista.sucursal ?? t.pista.sucursales[0]?.sucursal ?? null;
  return {
    t, tarjeta: t.tarjeta,
    uso: x?.uso ?? t.pista.uso ?? SIN_IDENTIFICAR,
    notaUso: x ? '' : t.pista.uso ? 'según Kepler' : loQueNombra(t),
    sucursal: sucursal(suc),
    notaSucursal: !x && t.pista.sucursales.length > 1 ? gastosDe(t, suc) : '',
    quien: x ? x.nombre ?? EN_LA_SUCURSAL : 'Sin confirmar',
    aviso: avisoDe(t),
    compras: t.compras, importe: Number(t.importe_con_iva),
  };
}

/** Lo que está mal o cambió, en una línea; vacío si nada. */
export function avisoDe(t: TarjetaDeEmpresaDto): string {
  if (t.estado === 'usada_tras_baja') return `Se usó el ${dmy(t.ultima)}, después de su baja`;
  if (t.estado === 'sin_persona') return 'Ya es baja en la nómina';
  if (t.estado === 'baja') return `De baja: su último día fue el ${dmy(t.anteriores[0]?.hasta)}`;
  return '';
}

/** «Kepler dice: Hino 500, Kodiak y 2 más». Vacío si no nombra nada. */
function loQueNombra(t: TarjetaDeEmpresaDto): string {
  const xs = t.pista.nombra.map((x) => x.uso);
  if (!xs.length) return '';
  return `Kepler dice: ${xs.length > 2 ? `${xs.slice(0, 2).join(', ')} y ${xs.length - 2} más` : xs.join(' y ')}`;
}

/** «44 de 52 gastos». */
function gastosDe(t: TarjetaDeEmpresaDto, suc: string | null): string {
  const total = t.pista.sucursales.reduce((s, x) => s + x.gastos, 0);
  const suyos = t.pista.sucursales.find((x) => x.sucursal === suc)?.gastos ?? 0;
  return `${suyos} de ${total} gastos`;
}

export const filtrarTarjetas = (d: TarjetasDeEmpresaDto, busqueda: string): FilaTarjeta[] =>
  filtrarPorBusqueda(d.tarjetas.map(filaDe), busqueda, (f) => [f.tarjeta, f.uso, f.sucursal, f.quien, f.aviso, f.t.cuenta]);

/** El total de lo que se ve, en centavos. */
export function totalDe(filas: readonly FilaTarjeta[]): { compras: number; importe: number } {
  return { compras: filas.reduce((s, f) => s + f.compras, 0), importe: filas.reduce((s, f) => s + Math.round(f.importe * 100), 0) / 100 };
}

// ── La ventana ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** Lo que dicen de la tarjeta sus gastos en Kepler, en una línea. */
export function pistaEnPalabras(t: TarjetaDeEmpresaDto): string {
  const xs = t.pista.nombra;
  if (!xs.length) return 'Sus gastos en Kepler no dicen qué unidad o ruta es.';
  const lista = xs.slice(0, 4).map((x) => `${x.uso} (${x.veces} ${x.veces === 1 ? 'vez' : 'veces'})`).join(', ');
  const resto = xs.length > 4 ? ` y ${xs.length - 4} más` : '';
  return `Sus gastos en Kepler nombran ${xs.length === 1 ? '' : 'varias: '}${lista}${resto}.`;
}

/** De dónde sale la sucursal, con su universo: «48 de 52 gastos son de CEDIS, 4 de Morelia Madero». */
export function sucursalEnPalabras(t: TarjetaDeEmpresaDto): string {
  const xs = t.pista.sucursales;
  if (!xs.length) return 'Kepler no tiene gastos de esta tarjeta.';
  const total = xs.reduce((s, x) => s + x.gastos, 0);
  if (xs.length === 1) return `${total === 1 ? 'Su único gasto en Kepler es' : `Sus ${total} gastos en Kepler son`} de ${sucursal(xs[0].sucursal)}.`;
  return `De sus ${total} gastos en Kepler, ${xs.map((x) => `${x.gastos} son de ${sucursal(x.sucursal)}`).join(' y ')}.`;
}

export type QuienLaTrae = 'nomina' | 'otra' | 'sucursal';
/** `cambio`: pasó a otra persona, unidad o sucursal desde un día. `correccion`: lo confirmado estaba mal escrito. */
export type ModoTarjeta = 'cambio' | 'correccion';

export interface EleccionTarjeta {
  uso: string;
  sucursal: string | null;
  quien: QuienLaTrae | null;
  empleado: string | null;
  nombre: string;
  modo: ModoTarjeta;
  desde: string | null;
}

const diaSiguiente = (d: string): string => new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** Lo que ya se sabe, puesto; lo dudoso, sin elegir. ⛔ Quién la trae nunca se propone: Kepler no lo dice. */
export function eleccionInicialDe(t: TarjetaDeEmpresaDto, hoy: string): EleccionTarjeta {
  const v = t.vigente;
  if (v) {
    const quien: QuienLaTrae | null = t.estado === 'sin_persona' ? null : v.empleado ? 'nomina' : v.nombre ? 'otra' : 'sucursal';
    return { uso: v.uso, sucursal: v.sucursal, quien, empleado: quien === 'nomina' ? v.empleado : null, nombre: quien === 'otra' ? v.nombre ?? '' : '', modo: 'cambio', desde: hoy };
  }
  const antes = t.anteriores[0];
  return {
    uso: antes?.uso ?? t.pista.uso ?? '', sucursal: antes?.sucursal ?? t.pista.sucursal, quien: null, empleado: null, nombre: '', modo: 'cambio',
    desde: antes?.hasta ? diaSiguiente(antes.hasta) : t.primera ?? hoy,
  };
}

/** Al decir «estaba mal escrito», la fecha vuelve a la confirmada; al decir «cambió», a hoy. */
export function alCambiarModo(t: TarjetaDeEmpresaDto, e: EleccionTarjeta, modo: ModoTarjeta, hoy: string): EleccionTarjeta {
  return { ...e, modo, desde: modo === 'correccion' ? t.vigente?.desde ?? e.desde : hoy };
}

const limpio = (s: string): string => s.replace(/\s+/g, ' ').trim();

export function eleccionCambioDe(t: TarjetaDeEmpresaDto, e: EleccionTarjeta, hoy: string): boolean {
  const i = eleccionInicialDe(t, hoy);
  return limpio(i.uso) !== limpio(e.uso) || i.sucursal !== e.sucursal || i.quien !== e.quien || i.empleado !== e.empleado || limpio(i.nombre) !== limpio(e.nombre)
    || i.modo !== e.modo || i.desde !== e.desde;
}

/** ¿Dice lo mismo que lo ya confirmado, sin contar la fecha? */
function igualQueLaVigente(v: TramoDeTarjetaDto, e: EleccionTarjeta): boolean {
  if (limpio(e.uso) !== v.uso || e.sucursal !== v.sucursal) return false;
  if (e.quien === 'nomina') return e.empleado === v.empleado;
  if (e.quien === 'otra') return !v.empleado && limpio(e.nombre) === v.nombre;
  return e.quien === 'sucursal' && !v.empleado && !v.nombre;
}

/** El campo que falta, para mandarle el foco. */
export type CampoTarjeta = 'uso' | 'sucursal' | 'quien' | 'persona' | 'nombre' | 'desde';

/** El cuerpo que se manda, o lo primero que falta (en palabras). El servidor vuelve a validar todo. */
export function cuerpoDe(t: TarjetaDeEmpresaDto, e: EleccionTarjeta, hoy: string, llave: string): { ok: true; body: AsignarTarjetaBody } | { ok: false; falta: string; campo: CampoTarjeta | null } {
  const no = (falta: string, campo: CampoTarjeta | null) => ({ ok: false as const, falta, campo });
  const uso = limpio(e.uso);
  if (!uso) return no('Di qué unidad o ruta es', 'uso');
  if (!e.sucursal) return no('Elige la sucursal', 'sucursal');
  if (!e.quien) return no('Di quién la trae', 'quien');
  if (e.quien === 'nomina' && !e.empleado) return no('Elige a la persona', 'persona');
  if (e.quien === 'otra' && !limpio(e.nombre)) return no('Escribe su nombre', 'nombre');
  if (!e.desde) return no('Pon desde qué día', 'desde');
  if (e.desde > hoy) return no('La fecha no puede ser después de hoy', 'desde');
  const v = t.vigente;
  if (v) {
    const igual = igualQueLaVigente(v, e);
    if (igual && (e.modo === 'cambio' || e.desde === v.desde)) return no('Cambia algo para guardar', null);
    if (e.modo === 'cambio' && e.desde < v.desde) return no(`Está confirmada desde el ${dmy(v.desde)}: si cambió antes, elige «Estaba mal escrito»`, 'desde');
    if (e.modo === 'correccion' && e.desde > v.desde) return no(`Está confirmada desde el ${dmy(v.desde)}: si cambió después, elige «Cambió»`, 'desde');
  }
  return {
    ok: true,
    body: {
      account: t.cuenta, card: t.tarjeta, usage: uso, kepler_branch: e.sucursal,
      holder: e.quien === 'nomina' ? { employee_code: e.empleado as string } : e.quien === 'otra' ? { name: limpio(e.nombre) } : 'branch',
      valid_from: e.desde, idempotency_key: llave,
    },
  };
}

/** Qué quedó, después de guardar. */
export function loQueQuedo(t: TarjetaDeEmpresaDto): string {
  const v = t.vigente;
  if (!v) return `Tarjeta ${t.tarjeta}: de baja, su último día fue el ${dmy(t.anteriores[0]?.hasta)}.`;
  return `Tarjeta ${t.tarjeta}: ${v.uso}, ${sucursal(v.sucursal)}, ${v.nombre ? `la trae ${v.nombre}` : 'se queda en la sucursal'} desde el ${dmy(v.desde)}.`;
}

/** Un tramo que ya no vale: «La traía X · del 01/10/2026 al 14/11/2026». */
export function tramoEnPalabras(x: TramoDeTarjetaDto): string {
  return `${x.nombre ? `La traía ${x.nombre}` : 'Se quedaba en la sucursal'} · del ${dmy(x.desde)} al ${dmy(x.hasta)}${x.cierre === 'baja' ? ' · se dio de baja' : ''}`;
}

/** La que sigue por confirmar en la lista que se ve, después de ésta; si no hay más abajo, la primera que quede. */
export function siguienteDe(filas: readonly FilaTarjeta[], t: TarjetaDeEmpresaDto): TarjetaDeEmpresaDto | null {
  const i = filas.findIndex((f) => claveDe(f.t) === claveDe(t));
  const otra = (f: FilaTarjeta): boolean => faltaConfirmar(f.t) && claveDe(f.t) !== claveDe(t);
  return (filas.slice(i + 1).find(otra) ?? filas.find(otra))?.t ?? null;
}

/** La lista con la tarjeta recién guardada en su lugar: no se reordena bajo los ojos de quien la está recorriendo. */
export function conTarjeta(d: TarjetasDeEmpresaDto, t: TarjetaDeEmpresaDto): TarjetasDeEmpresaDto {
  return { ...d, tarjetas: d.tarjetas.map((x) => (claveDe(x) === claveDe(t) ? t : x)) };
}

// ── Fechas del calendario ──────────────────────────────────────────────────────────────────────────────────────────

/** `2026-12-31` ↔ el día del calendario, sin que la zona horaria lo mueva. */
export const aFecha = (iso: string | null): Date | null => (iso ? new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)), 12) : null);
export const deFecha = (d: Date | null | undefined): string | null =>
  (d instanceof Date && !Number.isNaN(d.getTime()) ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : null);
