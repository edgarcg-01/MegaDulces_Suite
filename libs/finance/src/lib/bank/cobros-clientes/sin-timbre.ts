import type { CobroSinTimbreDto } from '@megadulces/contracts';

/**
 * `[CAU.1.6]` — **Los cobros que la Suite registró y Kepler no timbró.** Pura: recibe las altas escritas de la bitácora
 * con lo que dice el ODS de cada una, y decide cuáles avisar.
 *
 * El testigo del timbre es el ODS, no la respuesta de `DocNew`: un cobro CFDI timbrado tiene su nodo de pago en
 * `kdfe33pagm1`, y Kepler lo escribe al timbrar, no al capturar (medido el 2026-12-10 en la 08). Desde el 1 de
 * noviembre, todo `U-A-7` vivo de la 01, la 06 y la 08 lo tiene; los únicos sin él están cancelados (medido el
 * 2026-12-15). Un cobro ya escrito sin timbre no tiene camino en Kepler para timbrarse después: se cancela.
 *
 * Se avisa a las 48 horas del alta (plan de CAU), no antes: la réplica del ODS tarda minutos, y avisar de lo que todavía
 * no llega es ruido. Un cobro que Kepler ya canceló no se avisa: ya lo atendió alguien.
 */
export const HORAS_PARA_AVISAR = 48;

/** Una alta `escrito` de la bitácora, con lo que el ODS sabe de su cobro. */
export interface AltaEscrita {
  renglon_banco: string;
  fecha_banco: string;
  sucursal: string;
  folio: string;
  cliente: string;
  cliente_nombre: string | null;
  factura: string;
  importe: number | string;
  forma_pago: string;
  /** `written_at`, o `updated_at` si faltara. */
  registrado_en: string | Date;
  /** El ODS tiene su nodo de pago (`kdfe33pagm1`): está timbrado. */
  timbrado: boolean;
  /** Kepler lo canceló (`kdm1.c43 = 'C'`). */
  cancelado: boolean;
}

export function cobrosSinTimbre(altas: AltaEscrita[], ahora: Date, horas = HORAS_PARA_AVISAR): CobroSinTimbreDto[] {
  const t = ahora.getTime();
  return altas
    .flatMap((a): CobroSinTimbreDto[] => {
      if (a.timbrado || a.cancelado) return [];
      const r = a.registrado_en instanceof Date ? a.registrado_en : new Date(a.registrado_en);
      if (Number.isNaN(r.getTime())) return [];
      const transcurridas = Math.floor((t - r.getTime()) / 3_600_000);
      if (transcurridas < horas) return [];
      return [{
        renglon_banco: a.renglon_banco, fecha_banco: a.fecha_banco, sucursal: a.sucursal, folio: a.folio,
        cliente: a.cliente, cliente_nombre: a.cliente_nombre, factura: a.factura, importe: Number(a.importe),
        forma_pago: a.forma_pago, registrado_en: r.toISOString(), horas: transcurridas,
      }];
    })
    .sort((x, y) => x.registrado_en.localeCompare(y.registrado_en));
}
