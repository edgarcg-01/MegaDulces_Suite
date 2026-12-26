import type { Knex } from 'knex';
import type { DiaParaDepositarDto } from '@megadulces/contracts';

import { referenciaDeTienda, VENTANA_LLAVE_DIAS } from './efectivo-tienda.llave';

/**
 * `[CB.132.3]` — **Los días de venta que la tienda puede depositar, con su referencia.** Sólo lee, y de una sola tabla
 * principal (ley 1): el arqueo del POS del ODS, `kepler_ods.kdpv_folio_caja`.
 *
 * El número NO se calcula acá a mano: lo arma `referenciaDeTienda()`, la misma pieza que lee el depósito del banco
 * (ley 9). Si el formato cambiara, cambia en un solo lugar y las dos puntas siguen diciendo lo mismo.
 *
 * ⛔ **El cero del día en curso no es un cero.** Un corte sin cerrar trae `c15 = 0` porque todavía no se contó, no
 * porque no haya efectivo: medido el 2026-12-26 sobre 30 días y 999 cortes, los **27** con la marca de sin cerrar
 * traen los 27 el efectivo en cero, contra **932** cerrados con importe (y 40 cerrados en cero, que sí es un cero
 * medido). Por eso un día cuyos cortes están TODOS sin cerrar devuelve `null`, y la pantalla lo declara en vez de
 * pintar $0.00 (regla 19 de la hoja).
 */

type Db = Knex | Knex.Transaction;

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * La marca del corte que todavía no cierra, en `kdpv_folio_caja.c4`. ⚠️ El nombre de la columna no dice su
 * significado: esto es lo MEDIDO (ver el encabezado), no lo que promete el ERP.
 */
const CORTE_SIN_CERRAR = '1';

export interface DiasParaDepositar {
  dias: DiaParaDepositarDto[];
  /** Las sucursales que tuvieron arqueo en la ventana, en orden. */
  sucursales: string[];
  arqueoHasta: string | null;
}

/**
 * Los días con arqueo de las sucursales pedidas, de hoy hacia atrás.
 *
 * @param sucursales Las sucursales que el alcance del usuario deja ver, ya recortadas por `ScopeService`. `null` = sin recorte
 *                   (alcance `all`): se ofrecen todas las que tuvieron arqueo. Lista vacía = ninguna, y no se lee nada.
 * @param hoy El día de México, que lo pone quien llama (`todayMx()`): la ventana se cuenta contra él, no contra el reloj del servidor.
 */
export async function leerDiasParaDepositar(db: Db, sucursales: string[] | null, hoy: string): Promise<DiasParaDepositar> {
  if (!FECHA.test(hoy)) throw new Error(`Día inválido: ${hoy}`);
  const claves = sucursales === null ? null : [...new Set(sucursales.map((s) => String(s ?? '').trim()).filter(Boolean))].sort();
  // Lista vacía NO es «todas»: es «ninguna». Confundirlas le enseñaría a una tienda el efectivo de las otras ocho.
  if (claves !== null && !claves.length) return { dias: [], sucursales: [], arqueoHasta: null };

  const filas = (await db.raw(`
    SELECT btrim(a.sucursal) AS sucursal, to_char(a.c5::date, 'YYYY-MM-DD') AS dia,
           sum(coalesce(a.c15, 0)::numeric)::float AS efectivo,
           count(*)::int AS cortes,
           count(*) FILTER (WHERE btrim(coalesce(a.c4::text, '')) = ?)::int AS sin_cerrar
      FROM kepler_ods.kdpv_folio_caja a
     WHERE btrim(a.c1) = btrim(a.sucursal) AND (?::text[] IS NULL OR btrim(a.sucursal) = ANY(?::text[]))
       AND a.c5::date BETWEEN ?::date - ?::int AND ?::date
     GROUP BY 1, 2
     ORDER BY 2 DESC, 1`,
  [CORTE_SIN_CERRAR, claves, claves, hoy, VENTANA_LLAVE_DIAS, hoy]))
    .rows as { sucursal: string; dia: string; efectivo: number; cortes: number; sin_cerrar: number }[];

  const dias = filas.map((f) => {
    const sucursal = String(f.sucursal ?? '').trim();
    const sinCerrar = Number(f.sin_cerrar);
    const cortes = Number(f.cortes);
    return {
      sucursal,
      dia_venta: f.dia,
      referencia: referenciaDeTienda(sucursal, f.dia),
      // Todos los cortes sin cerrar ⇒ nada contado todavía: se declara, no se pinta como cero.
      efectivo_con_impuestos: sinCerrar >= cortes ? null : Number(f.efectivo),
      cortes,
      cortes_sin_cerrar: sinCerrar,
    } satisfies DiaParaDepositarDto;
  });

  const conArqueo = dias.filter((d) => d.efectivo_con_impuestos !== null).map((d) => d.dia_venta);
  return {
    dias,
    sucursales: [...new Set(dias.map((d) => d.sucursal))].sort(),
    arqueoHasta: conArqueo.length ? conArqueo.reduce((a, b) => (a > b ? a : b)) : null,
  };
}
