import { createHash } from 'node:crypto';

import { movimientosKdc126, type MovimientoCuenta, type PolizaKepler } from '../../shared/kepler-contable';
import type { Evidencia, TraspasoDetectado } from './detector';

/**
 * `[CB.94]` — **El armador del `N-A-26`: qué se escribe en Kepler por un traspaso que el banco ya movió.**
 *
 * Plan: [`FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md`](../../../../../../docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md) §3 C2.
 * Puro: no toca Kepler ni la Suite. El escritor (`[CB.95]`) clona un `N-A-26` que Kepler ya aceptó y le pisa SÓLO lo que
 * esto decide; el folio (`c6`) y el número de póliza los pone él, en el Kepler vivo.
 *
 * ── La forma, MEDIDA en los `N-A-26` reales (sucursal `00`, noviembre de 2026) ─────────────────────────────────
 *  - `kdm1`: `c9` y `c18` la fecha del banco (las dos iguales), `c11` `TE` + `DDMMAA`, `c16` y `c42` el importe (iguales),
 *    `c24` el comentario, `c45` la cuenta de origen, `c47` la de destino (claves de tesorería, `kdb1.c1`), `c48`
 *    «Solicita», `c30` «Autoriza», `c22`/`c32` RFC y beneficiario, `c31` «Tra», `c43` `N`, `c67`/`c68`/`c69` quién y
 *    cuándo se tecleó. Lo de la persona (`c22`, `c32`, `c30`) se queda como en la plantilla: así se captura hoy, y no
 *    viaja por el código (el repositorio es público).
 *  - Póliza E en `kdc2AAMM`: dos renglones en la `102`, el 1 abono y el 2 cargo, el importe en `c5` y `c9`, el nombre del
 *    beneficiario en `c6`, la referencia en `c7`, la sucursal en `c14`, `c23 = '0'`.
 *  - `kdc126`: la fila `102` suma el importe al cargo Y al abono del mes, en los dos juegos de columnas. Medido sin
 *    captura: `kdc126` de la `102` cuadra al centavo con la suma de sus pólizas incluyendo los traspasos (oct y nov).
 *
 * ── Lo que pone la Suite y no ponía la persona ─────────────────────────────────────────────────────────────────
 *  - `c26` = `SUITE TR-<8 hex>`, determinista por el par de renglones del banco: el escritor la busca en el Kepler vivo
 *    antes de escribir (un COMMIT cuya respuesta se perdió no se escribe dos veces).
 *  - `c48` (Solicita) y `c67` (capturó) = `SUITE`: en Kepler se ve de dónde salió.
 *  - `c24` dice la evidencia en corto (DTR3); el detalle va en el PDF de soporte (`[CB.96b]`).
 */

/** La cuenta de bancos: los dos renglones de la póliza (medido, 2 de 2 en cada `N-A-26`). */
export const CUENTA_BANCOS = '102';
/** Quién capturó (`kdm1.c67`) y quién solicita (`c48`): la Suite. El mismo valor que el pago y la requisición. */
export const SUITE = 'SUITE';
/** Ancho de `kdc2AAMM.c6` (el nombre en el renglón de la póliza) en los 9 servidores (`[PGP.179]`). */
export const LARGO_NOMBRE_POLIZA = 40;
/** Lo más largo que se escribe en el comentario (`kdm1.c24`): los reales miden de 13 a 30. El escritor lo acota a la columna. */
export const LARGO_COMENTARIO = 40;

type Valor = string | number;

/** `[CB.95]` El candado de la escritura: apagado si la variable no dice exactamente `encendida`. */
export function escrituraDeTraspasoEncendida(env: Readonly<Record<string, string | undefined>>): boolean {
  return (env['KEPLER_TRASPASO_ESCRITURA'] ?? '').trim() === 'encendida';
}

/** La marca de la Suite (`c26`) de un traspaso, por la llave de sus dos renglones del banco. */
export function marcaDeTraspaso(clave: string): string {
  return `SUITE TR-${createHash('sha256').update(`cb94|${String(clave).trim()}`).digest('hex').slice(0, 8).toUpperCase()}`;
}

/** La referencia como la teclea Tesorería hoy: `TE` + `DDMMAA` de la fecha del banco («TE191126»). */
export function referenciaDelTraspaso(fecha: string): string {
  return `TE${fecha.slice(8, 10)}${fecha.slice(5, 7)}${fecha.slice(2, 4)}`;
}

/** La evidencia en corto para el comentario: lo que unió las dos piernas. */
const CORTO: Record<Evidencia, string> = {
  salida_nombra_cuenta: 'CTA', entrada_nombra_cuenta: 'CTA', llave_compartida: 'RASTREO',
  salida_nombra_banco: 'BANCO', entrada_nombra_banco: 'BANCO', marcado_por_tesoreria: 'TES',
};
export function comentarioDelTraspaso(evidencias: readonly Evidencia[], largo = LARGO_COMENTARIO): string {
  const partes = [...new Set(evidencias.map((e) => CORTO[e]))];
  const texto = partes.length ? `TRASPASO ENTRE CTAS SUITE ${partes.join('+')}` : 'TRASPASO ENTRE CTAS SUITE';
  return texto.slice(0, Math.max(0, largo));
}

export interface DatosTraspasoKepler {
  /** El servidor: los `N-A-26` viven sólo en `00` (medido). */
  sucursal: string;
  traspaso: Pick<TraspasoDetectado, 'clave' | 'fecha' | 'importe' | 'estado' | 'evidencias' | 'origen' | 'destino'>;
  /** Quién confirmó un `por_confirmar` (la persona, en la Suite). Sin él, sólo se arma un `falta_en_kepler`. */
  confirmadoPor?: string | null;
  /** `YYYY-MM-DD` y `HH:MM` de la captura (`c68`/`c69`): el momento en que la Suite lo escribe. */
  capturadaEn: { fecha: string; hora: string };
  /** Lo que el escritor leyó de la plantilla viva: el nombre del beneficiario (`c32`), para el renglón de la póliza. */
  plantilla: { beneficiario: string };
  /** El ancho real de `kdm1.c24` en ese servidor, si el escritor lo leyó. */
  largoComentario?: number;
}

export interface PlanTraspasoKepler {
  /** Las columnas que se pisan en el clon de la plantilla `kdm1` (sin `c6`, el folio: lo pone el escritor). */
  kdm1: Record<string, Valor>;
  /** La póliza E: sus renglones sin número (`c1`) ni el documento (`c15`–`c19`), que pone el escritor. */
  poliza: PolizaKepler;
  /** Lo que suma a `kdc126`, del año y mes de la fecha del banco. */
  acumulados: { anio: number; mes: number; cuentas: MovimientoCuenta[] };
  /** La marca (`c26`) que el escritor busca antes de escribir. */
  marca: string;
}

export type ResultadoArmadoTraspaso = { ok: true; plan: PlanTraspasoKepler } | { ok: false; motivos: string[] };

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const cent = (n: unknown) => Math.round(Number(n) * 100);

/**
 * Traduce un traspaso detectado a lo que se escribe, o dice por qué no. **Fail-closed: un motivo basta.**
 * ⛔ No decide si Kepler ya lo tiene: eso lo revisa el escritor contra el Kepler VIVO (la marca y las mismas cuentas,
 * importe y ±3 días), porque el ODS puede venir atrasado.
 */
export function armarTraspasoKepler(d: DatosTraspasoKepler): ResultadoArmadoTraspaso {
  const motivos: string[] = [];
  const t = d.traspaso;
  if (String(d.sucursal) !== '00') motivos.push(`Los N-A-26 viven en la sucursal 00, no en «${d.sucursal}»`);
  const escribible = t.estado === 'falta_en_kepler' || (t.estado === 'por_confirmar' && !!String(d.confirmadoPor ?? '').trim());
  if (!escribible) {
    motivos.push(t.estado === 'por_confirmar'
      ? 'La evidencia no alcanza para escribirlo solo y nadie lo ha confirmado'
      : `Un traspaso «${t.estado}» no se escribe`);
  }
  const o = String(t.origen.clave_kepler ?? '').trim();
  const de = String(t.destino.clave_kepler ?? '').trim();
  if (!o || !de) motivos.push('Una de las dos cuentas no tiene clave de tesorería en Kepler');
  if (o && o === de) motivos.push(`El origen y el destino son la misma cuenta (${o})`);
  if (!(cent(t.importe) > 0)) motivos.push(`Importe inválido «${t.importe}»`);
  if (!FECHA.test(String(t.fecha))) motivos.push(`Fecha inválida «${t.fecha}»`);
  if (!FECHA.test(String(d.capturadaEn.fecha)) || !/^\d{2}:\d{2}$/.test(String(d.capturadaEn.hora))) {
    motivos.push(`Momento de captura inválido «${d.capturadaEn.fecha} ${d.capturadaEn.hora}»`);
  }
  if (FECHA.test(String(t.fecha)) && FECHA.test(String(d.capturadaEn.fecha))) {
    if (t.fecha > d.capturadaEn.fecha) motivos.push(`El traspaso es del ${t.fecha}, después de hoy (${d.capturadaEn.fecha})`);
    // kdc126 guarda el año en curso: un traspaso de otro año no se sabe dónde se acumula (como el pago, [PGP.106]).
    if (t.fecha.slice(0, 4) !== d.capturadaEn.fecha.slice(0, 4)) {
      motivos.push(`El traspaso es de ${t.fecha.slice(0, 4)} y los acumulados de Kepler (kdc126) son del año en curso`);
    }
  }
  const beneficiario = String(d.plantilla.beneficiario ?? '').trim();
  if (!beneficiario) motivos.push('La plantilla no trae beneficiario (kdm1.c32): no se inventa');
  if (motivos.length) return { ok: false, motivos };

  const importe = cent(t.importe) / 100;
  const referencia = referenciaDelTraspaso(t.fecha);
  const marca = marcaDeTraspaso(t.clave);
  const renglon = (c10: number, c4: 'A' | 'C') => ({
    c3: CUENTA_BANCOS, c4, c5: importe, c9: importe, c6: beneficiario.slice(0, LARGO_NOMBRE_POLIZA), c7: referencia,
    c10, c14: d.sucursal, c23: '0',
  });
  const poliza: PolizaKepler = { tipo: 'E', fecha: t.fecha, renglones: [renglon(1, 'A'), renglon(2, 'C')] };
  return {
    ok: true,
    plan: {
      kdm1: {
        c9: t.fecha, c18: t.fecha, c11: referencia, c16: importe, c42: importe,
        c24: comentarioDelTraspaso(t.evidencias, d.largoComentario ?? LARGO_COMENTARIO),
        c45: o, c47: de, c48: SUITE, c26: marca, c31: 'Tra', c43: 'N',
        c67: SUITE, c68: d.capturadaEn.fecha, c69: d.capturadaEn.hora,
      },
      poliza,
      acumulados: { anio: Number(t.fecha.slice(0, 4)), mes: Number(t.fecha.slice(5, 7)), cuentas: movimientosKdc126(poliza) },
      marca,
    },
  };
}
