/**
 * `[ICR.Z.A3]` **El rastro de un renglón, en pasos legibles** — una sola definición (ADR-056).
 *
 * Nació dentro del reporte final (`comercial-inventory-indicadores`, agente G). La integración lo
 * saca aquí porque el rastro también se abre desde el detalle del folio (lista de diferencias) y
 * desde el panel del supervisor: tres pantallas, un solo texto. Puro: sin Angular, se prueba con
 * números.
 */
import type { RastroDelRenglon } from '@megadulces/contracts';
import { nombreDeUnidad } from '../pages/conteo-niveles';

const NUM = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 3 });

export interface PasoDelRastro {
  texto: string;
  /** El paso que suele explicar la diferencia (tránsito, documento después del corte, venta). */
  clave: boolean;
  /** No medido / ya no cuenta: se pinta atenuado, nunca como dato. */
  nm: boolean;
}

/** Una cantidad con su unidad por su nombre («−3 piezas») y el signo menos tipográfico. */
export function cantidadConUnidad(n: number, u: string | null): string {
  return `${n < 0 ? '−' : ''}${NUM.format(Math.abs(Number(n)))}${u ? ` ${nombreDeUnidad(u, Math.abs(Number(n)))}` : ''}`;
}

/** Fecha y hora cortas, en la hora de México. */
export function horaMx(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Date(iso).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Los pasos del rastro: libro al corte → vueltas → recuentos → fijado a mano → Kepler → venta. */
export function pasosDelRastro(r: RastroDelRenglon): PasoDelRastro[] {
  const u = r.item?.unidad ?? null;
  const cant = cantidadConUnidad;
  const out: PasoDelRastro[] = [];
  if (r.item) out.push({ texto: `Libro de Kepler al corte: ${cant(r.item.libro_al_corte, u)}${r.item.libro_al_corte < 0 ? ' (negativo)' : ''}`, clave: false, nm: false });
  if (r.vueltas.medido) {
    if (!r.vueltas.valor.length) out.push({ texto: 'Vueltas: nadie lo capturó', clave: false, nm: false });
    for (const c of r.vueltas.valor)
      out.push({
        texto: `Vuelta ${c.vuelta}${c.clase === 'undo' ? ' · deshizo una captura' : c.clase === 'add' ? ' · sumó' : ''}${c.viva || c.clase === 'undo' ? '' : ' (ya no cuenta)'}: ${c.cantidad == null ? '—' : cant(c.cantidad, u)}${c.unidad && c.factor == null ? ` (en ${c.unidad} sin equivalencia)` : ''} · ${c.persona ?? 'sin nombre'} en ${c.ubicacion ?? 'sin ubicación'}${c.nivel ? ` (nivel ${c.nivel})` : ''} · ${horaMx(c.en)}`,
        clave: false,
        nm: !c.viva && c.clase !== 'undo',
      });
  } else out.push({ texto: `Vueltas: no medido (${r.vueltas.motivo})`, clave: false, nm: true });
  if (r.recuentos.medido) {
    for (const c of r.recuentos.valor)
      out.push({ texto: `Recuento (${c.lista.replace(/_/g, ' ')}): ${c.resultado === 'no_esta' ? 'no está' : 'encontrado'} · ${c.persona ?? ''} en ${c.ubicacion ?? 'toda la tienda'}`, clave: false, nm: false });
  } else out.push({ texto: `Recuento: no medido (${r.recuentos.motivo})`, clave: false, nm: true });
  if (r.fijado_a_mano.medido && r.fijado_a_mano.valor)
    out.push({ texto: `Fijado a mano: ${cant(r.fijado_a_mano.valor.cantidad, u)} · ${r.fijado_a_mano.valor.persona ?? ''}${r.fijado_a_mano.valor.notas ? ` · «${r.fijado_a_mano.valor.notas}»` : ''}`, clave: false, nm: false });
  if (r.documentos_kepler.medido) {
    if (!r.documentos_kepler.valor.length) out.push({ texto: 'Kepler: sin documentos de este producto alrededor del corte, sin tránsito', clave: false, nm: false });
    for (const doc of r.documentos_kepler.valor)
      out.push({
        texto: `Kepler ${doc.lado === 'transito' ? 'en tránsito' : doc.lado === 'antes' ? 'antes del corte' : doc.lado === 'despues' ? 'después del corte' : 'sin hora'}: ${doc.doc_label} (${doc.doc_class ?? doc.direccion}) ${cant(doc.cantidad, doc.unidad)} · ${doc.capturado_en ?? doc.fecha}`,
        clave: doc.lado === 'transito' || doc.lado === 'despues',
        nm: false,
      });
  } else out.push({ texto: `Kepler alrededor del corte: no medido (${r.documentos_kepler.motivo})`, clave: false, nm: true });
  const v = r.venta_desde_ultimo_conteo;
  if (v.medido)
    out.push({
      texto: v.valor.vendio == null ? 'Venta desde el último conteo: no se sabe' : v.valor.vendio ? `Venta desde el último conteo (${v.valor.ultimo_acta}): sí, la última el ${v.valor.ultima_venta}` : `Venta desde el último conteo (${v.valor.ultimo_acta}): no`,
      clave: true,
      nm: v.valor.vendio == null,
    });
  else out.push({ texto: `Venta desde el último conteo: no medido (${v.motivo})`, clave: false, nm: true });
  return out;
}
