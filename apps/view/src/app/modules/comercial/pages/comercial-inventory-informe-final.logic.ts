/**
 * `[ICR.Z.K]` La lógica pura de la pantalla del informe final (se prueba sin Angular).
 *
 * ⛔ Lo que no se midió se dice «No medido» con su motivo, nunca $0. Todo monto es a costo sin IVA salvo la
 *    venta, que se rotula «sin impuestos». Toda cantidad lleva su unidad.
 */
import type { CascadaDelLibroAlConteo, IndicadorICR, PapelDeFirma, FirmaDelInforme, Semaforo } from '@megadulces/contracts';
import { PAPELES_DE_FIRMA, ROTULO_DE_PAPEL } from '@megadulces/contracts';

const MENOS = '−';

/** `−$1,234.56` (signo tipográfico, dos decimales). */
export function pesos(x: number): string {
  const s = Math.abs(x).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${x < 0 ? MENOS : ''}$${s}`;
}
export function pesosConSigno(x: number): string {
  return x > 0 ? `+${pesos(x)}` : pesos(x);
}
export function porciento(x: number, dec = 1): string {
  return `${x < 0 ? MENOS : ''}${Math.abs(x).toLocaleString('es-MX', { minimumFractionDigits: dec, maximumFractionDigits: dec })} %`;
}
export function numero(x: number): string {
  return x.toLocaleString('es-MX', { maximumFractionDigits: 3 });
}

/** Una cifra lista para pintar: el texto, o «No medido» con su motivo. */
export interface CifraPintada {
  readonly medido: boolean;
  readonly texto: string;
  readonly motivo: string | null;
  readonly universo: string;
  /** Lo que sí se midió de una cifra NO MEDIDA (se muestra rotulado «parcial»). */
  readonly parcial: string | null;
}

export function pintar<T>(i: IndicadorICR<T> | null | undefined, f: (v: T) => string): CifraPintada {
  if (!i) return { medido: false, texto: 'No medido', motivo: 'el servidor no mandó esta cifra', universo: '', parcial: null };
  if (i.medido) return { medido: true, texto: f(i.valor), motivo: null, universo: i.universo, parcial: null };
  return { medido: false, texto: 'No medido', motivo: i.motivo, universo: i.universo, parcial: i.parcial == null ? null : f(i.parcial) };
}

/** Lo que trae un indicador (medido, o la parte medida de uno parcial). */
export function valorDe<T>(i: IndicadorICR<T> | null | undefined): T | null {
  if (!i) return null;
  return i.medido ? i.valor : i.parcial;
}

export interface BarraDelPuente {
  readonly causa: string;
  readonly tipo: 'faltante' | 'sobrante';
  readonly renglones: number;
  readonly valor: number;
  /** Largo de la barra en % del ancho de SU lado, desde 0 (la mayor diferencia = 100). */
  readonly largo: number;
}

/**
 * Las barras del puente: SÓLO las diferencias por causa, cada una desde 0 (no una cascada flotante que
 * obliga a leer dónde empieza). Faltantes a la izquierda, sobrantes a la derecha, en la misma escala.
 */
export function barrasDelPuente(c: CascadaDelLibroAlConteo | null): BarraDelPuente[] {
  if (!c || !c.pasos.length) return [];
  const max = Math.max(...c.pasos.map((p) => Math.abs(p.valor_sin_iva)), 0);
  return c.pasos.map((p) => ({
    causa: p.causa ?? 'Sin causa asignada',
    tipo: p.tipo,
    renglones: p.renglones,
    valor: p.valor_sin_iva,
    largo: max > 0 ? Math.max(1, Math.round((100 * Math.abs(p.valor_sin_iva)) / max)) : 0,
  }));
}

export const ICONO_SEMAFORO: Readonly<Record<Semaforo, string>> = {
  verde: 'pi pi-check-circle',
  amarillo: 'pi pi-exclamation-triangle',
  rojo: 'pi pi-times-circle',
  no_medido: 'pi pi-question-circle',
};
/** El estado también en palabras: el color nunca es el único portador. */
export const TEXTO_SEMAFORO: Readonly<Record<Semaforo, string>> = {
  verde: 'Cumple',
  amarillo: 'Pendiente',
  rojo: 'No cumple',
  no_medido: 'No medido',
};

export interface RenglonDeFirma {
  readonly papel: PapelDeFirma;
  readonly rotulo: string;
  readonly firma: FirmaDelInforme | null;
}

/** Los cinco papeles en su orden, cada uno con su firma o vacío (el impreso deja la línea). */
export function renglonesDeFirma(firmas: readonly FirmaDelInforme[]): RenglonDeFirma[] {
  return PAPELES_DE_FIRMA.map((p) => ({ papel: p, rotulo: ROTULO_DE_PAPEL[p], firma: firmas.find((f) => f.papel === p) ?? null }));
}

/** Índice del informe: id del ancla y nombre corto para el menú. */
export const SECCIONES_DEL_INFORME: readonly { readonly id: string; readonly titulo: string }[] = [
  { id: 'inf-resumen', titulo: '1 · Resumen ejecutivo' },
  { id: 'inf-alcance', titulo: '2 · Alcance y método' },
  { id: 'inf-puente', titulo: '3 · Del libro al conteo' },
  { id: 'inf-merma', titulo: '4 · Análisis de merma' },
  { id: 'inf-hallazgos', titulo: '5 · Hallazgos y plan' },
  { id: 'inf-calidad', titulo: '6 · Calidad del conteo' },
  { id: 'inf-productividad', titulo: '7 · Productividad' },
  { id: 'inf-registro', titulo: '8 · Registro contable' },
  { id: 'inf-comparativo', titulo: '9 · Comparativo' },
  { id: 'inf-anexos', titulo: 'Anexos' },
  { id: 'inf-firmas', titulo: 'Firmas' },
];

/**
 * Postel: el impacto se teclea como sea (`-1,250.50`, `$ 800`, `−300`) y se manda limpio. Vacío = no medido
 * (`null`), nunca 0. `undefined` = no se entiende: la pantalla lo dice y no manda nada.
 */
export function leerImporte(texto: string): number | null | undefined {
  const t = texto.trim().replace(/−/g, '-').replace(/[$\s,]/g, '');
  if (t === '') return null;
  if (!/^-?\d+(\.\d{1,2})?$/.test(t)) return undefined;
  return Number(t);
}
