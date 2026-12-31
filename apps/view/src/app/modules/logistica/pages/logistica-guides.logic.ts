import { ayudantesDeLaGuia, pendientesDeLaGuia } from '@megadulces/contracts';
import { coincideBusqueda } from '@megadulces/ui-web';
import type { DeliveryGuide, Driver, GuideStatus } from '../logistica.service';

/**
 * FCO.R.2 — Guías de entrega: lo que la pantalla calcula, sin Angular para poder probarlo.
 *
 * Medido el 2026-12-04 en prod: 14 guías, 8 incompletas (sin chofer o sin horario), $1,080.00 de
 * comisiones, todas en guías completas. La pantalla pegaba los montos como texto
 * («180.00» + «120.00» + «0.00» = «180.00120.000.00») y el formato de moneda tronaba.
 */

export const ETIQUETA_ESTADO: Record<GuideStatus, string> = {
  pendiente: 'Pendiente',
  en_ruta: 'En ruta',
  entregada: 'Entregada',
  cancelada: 'Cancelada',
};

/** Un ayudante de la guía con su nombre (`null` = no se pudo leer). */
export interface AyudanteEnFila {
  driver_id: string;
  name: string | null;
}

export interface FilaGuia extends DeliveryGuide {
  driver_name: string | null;
  helper1_name: string | null;
  helper2_name: string | null;
  /** `[EMB.MAS-AYUDANTES]` Todos los ayudantes, en orden: 1 y 2, y del 3 al 6 los de `extra_helpers`. */
  ayudantes: AyudanteEnFila[];
  /** Le falta el chofer o el horario: su comisión y sus viáticos todavía no se calculan. */
  incompleta: boolean;
  /** `null` = sin calcular (guía incompleta). Nunca 0 por falta de dato. */
  comision: number | null;
  viaticos: number | null;
}

export interface ResumenGuias {
  total: number;
  pendientes: number;
  en_ruta: number;
  entregadas: number;
  completas: number;
  incompletas: number;
  /** Suma de las guías completas; `null` si no hay ninguna completa. */
  comisiones: number | null;
}

/** Los montos llegan de un `numeric` de Postgres; se suman en centavos y como número, nunca como texto. */
const centavos = (v: unknown): number => Math.round((Number(v) || 0) * 100);

/**
 * La comisión de la guía: chofer + ayudante 1 + ayudante 2 + `[EMB.MAS-AYUDANTES]` los del 3 al 6
 * (`extra_helpers`, cada uno con la comisión que le calculó la API al cerrar el viaje).
 */
export function comisionDeLaGuia(
  g: Pick<DeliveryGuide, 'driver_commission' | 'helper1_commission' | 'helper2_commission' | 'extra_helpers'>,
): number {
  // Sólo `extra_helpers`: el 1 y el 2 ya se suman de sus columnas.
  const extras = ayudantesDeLaGuia({ extra_helpers: g.extra_helpers }).reduce((t, a) => t + centavos(a.commission), 0);
  return (centavos(g.driver_commission) + centavos(g.helper1_commission) + centavos(g.helper2_commission) + extras) / 100;
}

/**
 * Cada guía con los nombres de su tripulación y sus montos. Se recalcula cuando llegan los
 * choferes: antes, los nombres se pegaban una sola vez y, si los choferes llegaban después que las
 * guías, la columna decía «—» aunque la guía sí tuviera chofer.
 */
export function filasDeGuias(guias: DeliveryGuide[], choferes: Pick<Driver, 'id' | 'full_name'>[]): FilaGuia[] {
  const nombre = new Map(choferes.map((d) => [d.id, d.full_name]));
  const de = (id?: string | null): string | null => (id ? nombre.get(id) ?? null : null);
  return guias.map((g) => {
    const incompleta = pendientesDeLaGuia(g).length > 0;
    return {
      ...g,
      driver_name: de(g.driver_id),
      helper1_name: de(g.helper1_id),
      helper2_name: de(g.helper2_id),
      ayudantes: ayudantesDeLaGuia(g).map((a) => ({ driver_id: a.driver_id, name: de(a.driver_id) })),
      incompleta,
      comision: incompleta ? null : comisionDeLaGuia(g),
      viaticos: incompleta ? null : centavos(g.per_diem_total) / 100,
    };
  });
}

/** En qué va la lista de choferes, de la que salen los nombres. */
export type EstadoChoferes = 'cargando' | 'listos' | 'error';

/**
 * Lo que dice la celda de una persona de la tripulación. «—» es SÓLO «la guía no tiene a nadie
 * ahí»: si tiene a alguien y su nombre no se pudo leer, se dice, en vez de parecer vacía.
 */
export function etiquetaPersona(id: string | null | undefined, nombre: string | null, choferes: EstadoChoferes): string {
  if (nombre) return nombre;
  if (!id) return '—';
  return choferes === 'cargando' ? '…' : 'sin nombre';
}

export function resumenDeGuias(filas: FilaGuia[]): ResumenGuias {
  const por = (s: GuideStatus) => filas.filter((g) => g.status === s).length;
  const completas = filas.filter((g) => !g.incompleta);
  return {
    total: filas.length,
    pendientes: por('pendiente'),
    en_ruta: por('en_ruta'),
    entregadas: por('entregada'),
    completas: completas.length,
    incompletas: filas.length - completas.length,
    comisiones: completas.length
      ? completas.reduce((acc, g) => acc + centavos(g.comision), 0) / 100
      : null,
  };
}

/** Qué dice la tarjeta de comisiones debajo de la cifra. */
export function pieDeComisiones(r: ResumenGuias): string {
  if (!r.total) return 'Sin guías registradas.';
  if (!r.completas) return `Ninguna de las ${r.total} guías está completa: falta el chofer o el horario.`;
  const de = `De ${r.completas} ${r.completas === 1 ? 'guía completa' : 'guías completas'}`;
  if (!r.incompletas) return `${de}.`;
  return `${de}; ${r.incompletas} ${r.incompletas === 1 ? 'incompleta sin calcular' : 'incompletas sin calcular'}.`;
}

export interface FiltroGuias {
  q: string;
  estado: GuideStatus | null;
  /** Chofer o ayudante. */
  persona: string | null;
}

/**
 * Busca por guía y por nombre de la tripulación, en cualquier orden y sin acentos. `[EMB.MAS-AYUDANTES]`
 * Los ayudantes del 3 al 6 cuentan igual que el 1 y el 2.
 */
export function filtrarGuias(filas: FilaGuia[], f: FiltroGuias): FilaGuia[] {
  return filas.filter(
    (g) =>
      (!f.estado || g.status === f.estado) &&
      (!f.persona || g.driver_id === f.persona || g.helper1_id === f.persona || g.helper2_id === f.persona
        || g.ayudantes.some((a) => a.driver_id === f.persona)) &&
      coincideBusqueda(f.q, g.number, g.driver_name, g.helper1_name, g.helper2_name, ...g.ayudantes.map((a) => a.name)),
  );
}
