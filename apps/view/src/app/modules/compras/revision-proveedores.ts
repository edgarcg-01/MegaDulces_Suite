import {
  ETIQUETA_PERIODO_REVISION, ETIQUETA_SITUACION_REVISION,
  type CategoriaDeVenta, type CondicionDeLaFicha, type FilaRevision, type ListaRevision, type PeriodoRevision, type PisoDeVenta,
  type SituacionRevision, type VentaDeLaRevision,
} from '@megadulces/contracts';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import { fechaMx } from './acuerdos-proveedores';
import { diaCorto } from './citas-proveedores';

/**
 * `[PQ.3.9]` Compras › Proveedores › Revisión — lo que la pantalla dice y arma, sin Angular (se prueba con vitest). La
 * periodicidad, la situación y el peso los calcula la API (anexo C §10.21, DC10, DC47); aquí sólo se ponen en palabras.
 */

export const SEVERIDAD_REVISION: Readonly<Record<SituacionRevision, 'warn' | 'info' | 'success' | 'secondary'>> = {
  por_programar: 'warn',
  sin_minuta: 'warn',
  agendada: 'info',
  hecha: 'success',
};

/** Las tres vistas de la lista: con revisión periódica, a pedido y (si los hay) los que no se sabe. */
export type VistaRevision = 'periodicas' | 'a_pedido' | 'no_medido';

const NBSP = ' ';
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export const etiquetaSituacion = (s: SituacionRevision) => ETIQUETA_SITUACION_REVISION[s];

/** El proveedor por su nombre; si el catálogo no lo tiene, por su clave. */
export function proveedorEnPalabras(f: Pick<FilaRevision, 'supplier_code' | 'supplier_name'>): string {
  return f.supplier_name?.trim() || `Clave ${f.supplier_code}`;
}

/** El peso en la compra de 12 meses: «12.5 % de la compra», «Sin compra en 12 meses» o «Peso no medido». */
export function pesoEnPalabras(f: Pick<FilaRevision, 'compra_pct'>): string {
  if (f.compra_pct === null) return 'Peso no medido';
  if (f.compra_pct === 0) return 'Sin compra en 12 meses';
  if (f.compra_pct < 0.1) return `Menos de 0.1${NBSP}%`;
  return `${f.compra_pct.toFixed(1)}${NBSP}%`;
}

/** Cada cuánto y por qué: «Trimestral · por su peso», «Semestral · la fijó la gerencia», «Sin saber: no se midió la compra». */
export function periodicidadEnPalabras(f: Pick<FilaRevision, 'periodo' | 'origen'>): string {
  if (!f.periodo) return 'Sin saber: no se midió la compra';
  return `${ETIQUETA_PERIODO_REVISION[f.periodo]} · ${f.origen === 'fijada' ? 'la fijó la gerencia' : 'por su peso'}`;
}

/** La última revisión hecha: «Última: lun 10 nov» o «Nunca». */
export function ultimaEnPalabras(f: Pick<FilaRevision, 'ultima_hecha'>): string {
  return f.ultima_hecha ? `Última: ${diaCorto(fechaMx(f.ultima_hecha))}` : 'Nunca';
}

/** Lo que va junto a la etiqueta de la situación, sin repetirla. */
export function situacionAparte(f: FilaRevision): string | null {
  if (f.situacion === 'hecha' && f.reunion) return `el ${diaCorto(fechaMx(f.reunion.starts_at))}`;
  if (f.situacion === 'agendada' && f.reunion) {
    return `${f.reunion.situacion === 'por_confirmar' ? 'por confirmar, ' : ''}el ${diaCorto(fechaMx(f.reunion.starts_at))}`;
  }
  if (f.situacion === 'sin_minuta') return 'falta su minuta en Citas';
  if (f.situacion === null && f.proxima) return `Agendada el ${diaCorto(fechaMx(f.proxima.starts_at))}`;
  return null;
}

/** La respuesta en una frase (§Q.1): cuántas revisiones faltan en el periodo, y qué hay agendado y hecho. */
export function respuestaRevision(l: ListaRevision): string {
  const c = l.conteos;
  const periodicas = c.por_programar + c.sin_minuta + c.agendada + c.hecha;
  if (!periodicas) {
    return l.peso.measured
      ? 'Ningún proveedor tiene revisión periódica.'
      : 'No se pudo medir la compra: sólo cuentan las periodicidades que fijó la gerencia, y no hay ninguna.';
  }
  const t = l.periodos.quarter;
  const quedan = t.dias_restantes === 0 ? 'cierra hoy' : `cierra en ${t.dias_restantes} día${t.dias_restantes === 1 ? '' : 's'}`;
  // El número manda el verbo (la prueba visual leyó «Faltan 1 de 4»).
  const falta = c.por_programar
    ? `${c.por_programar === 1 ? 'Falta' : 'Faltan'} ${c.por_programar} de ${periodicas} revisiones de negocio del periodo`
    : periodicas === 1
      ? 'La revisión de negocio del periodo ya está hecha o agendada'
      : `Las ${periodicas} revisiones de negocio del periodo ya están hechas o agendadas`;
  const resto = [
    c.sin_minuta ? `${c.sin_minuta} ${c.sin_minuta === 1 ? 'pasó' : 'pasaron'} sin minuta` : null,
    `${c.agendada} agendada${c.agendada === 1 ? '' : 's'}`,
    `${c.hecha} hecha${c.hecha === 1 ? '' : 's'}`,
  ].filter(Boolean).join(' · ');
  return `${falta}: el trimestre ${t.etiqueta} ${quedan}. ${resto}.`;
}

/** Los campos donde busca el buscador común (`[BU]`): nombre, clave, periodicidad y situación. */
const campos = (f: FilaRevision) => [f.supplier_name, f.supplier_code, f.periodo ? ETIQUETA_PERIODO_REVISION[f.periodo] : null,
  f.situacion ? ETIQUETA_SITUACION_REVISION[f.situacion] : null];

export function enLaVista(f: FilaRevision, v: VistaRevision): boolean {
  if (v === 'a_pedido') return f.periodo === 'on_request';
  if (v === 'no_medido') return f.periodo === null;
  return f.periodo !== null && f.periodo !== 'on_request';
}

/** La lista de la vista, por situación (si se eligió una cifra) y por el buscador. Conserva el orden de la API. */
export function filtrarRevision(l: ListaRevision, f: { vista: VistaRevision; situacion: SituacionRevision | null; q: string }): FilaRevision[] {
  const xs = l.proveedores.filter((p) => enLaVista(p, f.vista) && (!f.situacion || p.situacion === f.situacion));
  return filtrarPorBusqueda(xs, f.q, campos);
}

/** El enlace a Citas que abre «Agendar» con el proveedor y el tipo puestos. */
export function agendarRevision(f: Pick<FilaRevision, 'supplier_code' | 'supplier_name'>): Record<string, string> {
  return { agendar: f.supplier_code, nombre: proveedorEnPalabras(f), tipo: 'business_review' };
}

/** Las opciones del diálogo de periodicidad: las cuatro y «volver a la regla del peso». */
export const OPCIONES_PERIODICIDAD: readonly { label: string; value: PeriodoRevision | null }[] = [
  { label: 'Trimestral', value: 'quarter' },
  { label: 'Semestral', value: 'semester' },
  { label: 'Anual', value: 'year' },
  { label: 'A pedido (sin revisión periódica)', value: 'on_request' },
  { label: 'Volver a la regla del peso', value: null },
];

const PESOS = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
const PESOS_CENTAVOS = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Dinero de la ficha: sin centavos para la compra; con centavos para la cartera (es lo que se paga). */
export const pesos = (n: number) => PESOS.format(n);
export const pesosConCentavos = (n: number) => PESOS_CENTAVOS.format(n);

/**
 * El saldo con el acreedor, en palabras: negativo es dinero a favor de Mega Dulces (anticipos y pagos sin aplicar, como
 * lo llama el estado de cuenta de Finanzas). La prueba visual lo encontró con signo menos («-$…»), que no dice de quién es.
 */
export function saldoDeCartera(saldo: number): { etiqueta: string; monto: string } {
  return saldo < 0
    ? { etiqueta: 'Saldo a favor de Mega Dulces', monto: pesosConCentavos(-saldo) }
    : { etiqueta: 'Saldo por pagar', monto: pesosConCentavos(saldo) };
}

/** «2026-11» → «nov 2026». */
export function mesEnPalabras(mes: string): string {
  const m = Number(mes.slice(5, 7));
  return `${MESES[m - 1] ?? mes} ${mes.slice(0, 4)}`;
}

/** La historia sin huecos de cada sucursal, en una línea: «02 desde oct 2025 · 03 desde ene 2026 · …». */
export function historiaEnPalabras(h: readonly { sucursal: string; desde: string }[]): string {
  return h.map((x) => `${x.sucursal} desde ${mesEnPalabras(x.desde)}`).join(' · ');
}

/** El plazo pactado en palabras (RE.30). */
export function plazoEnPalabras(c: CondicionDeLaFicha): string {
  if (c.estado === 'sin_ficha') return 'La clave no tiene ficha viva en el catálogo.';
  if (c.estado === 'interno') return 'Proveedor interno: no lleva plazo.';
  if (c.estado === 'sin_plazo' || c.plazo_dias === null) return 'Sin plazo capturado.';
  const desde = c.base_plazo === 'recepcion' ? ' desde la recepción' : c.base_plazo === 'factura' ? ' desde la factura' : '';
  const dias = c.plazo_dias === 0 ? 'De contado' : `${c.plazo_dias} días${desde}`;
  return c.estado === 'confirmado' ? dias : `${dias} (sin confirmar)`;
}

// ── `[PQ.3.30]` La ficha del lado VENTA (anexo C §10.22; DC48, DC50, DC51, DC52) ─────────────────────────────────────

/** «2026-10-01» → «1 oct 2026». */
function fechaConAnio(f: string): string {
  return `${Number(f.slice(8, 10))} ${MESES[Number(f.slice(5, 7)) - 1] ?? f.slice(5, 7)} ${f.slice(0, 4)}`;
}

/**
 * El periodo de la venta en palabras (DC52): cuál es, sus días, por qué no es el trimestre cerrado (si no lo es) y hasta
 * qué día hay venta registrada. «Oct–dic 2026, a la fecha: del 1 oct 2026 al 29 nov 2026. El trimestre jul–sep 2026 no
 * está completo en Kepler: … Con venta hasta el 29 nov 2026.»
 */
export function ventanaEnPalabras(v: Pick<VentaDeLaRevision, 'ventana' | 'al'>): string {
  const w = v.ventana;
  const etiqueta = w.etiqueta.charAt(0).toUpperCase() + w.etiqueta.slice(1);
  const partes = [`${etiqueta}: del ${fechaConAnio(w.desde)} al ${fechaConAnio(w.hasta)}.`];
  if (w.motivo) partes.push(w.motivo);
  partes.push(v.al ? `Con venta hasta el ${fechaConAnio(v.al)}.` : 'Su línea no vendió en el periodo.');
  return partes.join(' ');
}

/** La categoría de Kepler: «DULCES › GOMITAS»; sin tipo ni grupo, se dice. */
export function categoriaEnPalabras(c: Pick<CategoriaDeVenta, 'tipo' | 'grupo'>): string {
  if (c.tipo && c.grupo) return `${c.tipo} › ${c.grupo}`;
  return c.tipo ?? c.grupo ?? 'Sin categoría en Kepler';
}

/** Cuántas categorías se ven de entrada: las que juntan el 80 % de su venta, al menos 3 (si hay); el resto, a un clic. */
export function categoriasDeEntrada(cs: readonly Pick<CategoriaDeVenta, 'venta'>[]): number {
  const total = cs.reduce((a, c) => a + Math.max(0, c.venta), 0);
  let acum = 0;
  let n = 0;
  for (const c of cs) {
    n += 1;
    acum += Math.max(0, c.venta);
    if (total > 0 && acum / total >= 0.8) break;
  }
  return Math.min(cs.length, Math.max(n, 3));
}

/** Dónde se vende: el nombre de la sucursal, o «Rutas de reparto (6)». */
export function pisoEnPalabras(p: Pick<PisoDeVenta, 'nombre' | 'rutas'>): string {
  return p.rutas ? `${p.nombre} (${p.rutas})` : p.nombre;
}
