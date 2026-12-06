import type { CorteTicketSinFacturaDto } from '@megadulces/contracts';
import { INICIO_CORTE_POS } from './facturas-de-contado';

/** El mismo testigo del corte en el ODS y en el servidor de Kepler. `k` es el ticket. */
export function corteDelTicketSql(schema: 'kepler_ods' | 'md'): string {
  const scope = (alias: string) => schema === 'kepler_ods' ? `AND ${alias}.sucursal = k.sucursal` : '';
  return `
    SELECT to_char(f.c5::date, 'YYYY-MM-DD') AS fecha, btrim(f.c3::text) AS apertura,
           d.folios, d.folio
      FROM ${schema}.kdpv_folio_caja f
      CROSS JOIN LATERAL (
        SELECT count(*)::int AS folios, min(btrim(h.c6)) AS folio
          FROM ${schema}.kdue e
          JOIN ${schema}.kdm1 h ON h.c1=e.c1 AND h.c2='U' AND h.c3='D' AND h.c4=23 AND h.c5=1 AND h.c6=e.c6 ${scope('h')}
         WHERE e.c1=k.c1 ${scope('e')} AND e.c2='CONTADO' AND e.c29='C' AND e.c4=23 AND e.c5=1
           AND e.c7::date BETWEEN f.c5::date AND f.c10::date + 1
           AND ltrim(substring(btrim(e.c16) FROM '^Caja ([0-9]+)-'), '0') = k.c5::int::text
           AND ltrim(substring(btrim(e.c16) FROM '^Caja [0-9]+-([0-9]+)$'), '0') = ltrim(btrim(f.c3::text), '0')
           AND coalesce(h.c43, '') <> 'C'
      ) d
     WHERE f.c1=k.c1 ${scope('f')} AND ltrim(btrim(f.c2), '0') = k.c5::int::text
       AND ltrim(btrim(f.c3::text), '0') = ltrim(btrim(k.c80::text), '0') AND ltrim(btrim(f.c3::text), '0') <> ''
       AND f.c4::text='0' AND f.c5::date BETWEEN k.c9::date - 1 AND k.c9::date AND f.c10::date >= k.c9::date
     LIMIT 2`;
}

interface CierreCrudo { fecha: string; apertura: string; folios: number; folio: string | null }

export function corteComprobado(fechaTicket: string, caja: number, candidatos: CierreCrudo[] | null): CorteTicketSinFacturaDto | null {
  if (candidatos?.length !== 1) return null;
  const { fecha, apertura, folios, folio } = candidatos[0];
  if (folios === 1 && folio) return { clave: `corte:${caja}:${fecha}:${apertura}:${folio}`, caja, apertura, fecha, folio };
  if (folios === 0 && fechaTicket < INICIO_CORTE_POS) return { clave: `historico:${caja}:${fecha}:${apertura}`, caja, apertura, fecha, folio: null };
  return null;
}

function monto(valor: unknown): number | null {
  const texto = String(valor ?? '').trim();
  if (!texto) return 0;
  return /^\d+(?:\.\d+)?$/.test(texto) && Number.isFinite(Number(texto)) ? Number(texto) : null;
}

/** c83 es el efectivo neto. c84–c88 son otros medios y se verifican por separado. */
export function pagoDelTicketEnCorte(total: number, medios: unknown[] | null): 'efectivo' | 'no_efectivo' | 'pago_sin_confirmar' {
  if (medios?.length !== 6 || total <= 0) return 'pago_sin_confirmar';
  const importes = medios.map(monto);
  if (importes.some((v) => v === null)) return 'pago_sin_confirmar';
  const valores = importes as number[];
  const centavos = (v: number) => Math.round(v * 100);
  if (centavos(valores.reduce((s, n) => s + n, 0)) !== centavos(total)) return 'pago_sin_confirmar';
  return valores[0] > 0 && valores.slice(1).every((n) => n === 0) ? 'efectivo' : 'no_efectivo';
}
