import type { Cierre13, EtapaDelCierre13 } from '../components/trece-mas-trece.api';
import { moneyShort } from '../../../shared/util/money.util';

/** `[ICR.8E.33]` Las palabras del ajuste inicial y del cierre parcial (Edgar, 2026-12-27). Puro. */

const productos = (n: number): string => `${n.toLocaleString('es-MX')} producto${n === 1 ? '' : 's'}`;

/** «dos tercios del dinero» o «60 % del dinero». */
export function parteEnPalabras(parte: number): string {
  if (Math.abs(parte - 2 / 3) < 0.001) return 'dos tercios';
  return `${Math.round(parte * 100)} %`;
}

/** Lo que haría el ajuste inicial, antes de confirmarlo. */
export function lineasDelAjusteInicial(r: Cierre13): string[] {
  const i = r.inicial;
  if (!i) return [];
  const vendidos = r.por_clase['DV'] ?? 0;
  const negativos = r.por_clase['E1'] ?? 0;
  const quedan = [vendidos ? `${productos(vendidos)} que nadie encontró pero se vendieron después del corte` : '', negativos ? `${productos(negativos)} en negativo que nadie contó` : ''].filter(Boolean);
  return [
    `Pasan a Prevención ${productos(i.a_prevencion)}: los que más dinero mueven, que juntan ${parteEnPalabras(i.parte)} de la diferencia sin confirmar (${moneyShort(i.a_prevencion_sin_iva)} a costo, sin IVA), y los que no se pudieron medir.`,
    `Se ajustan ${productos(r.ajustan)}: ${r.neto_sin_iva > 0 ? '+' : ''}${moneyShort(r.neto_sin_iva)} a costo, sin IVA${r.sin_costo ? ` (${productos(r.sin_costo)} sin costo no suman)` : ''}.`,
    ...(i.a_cero ? [`De ésos, ${productos(i.a_cero)} se van a cero: no se encontró ninguna pieza.`] : []),
    ...(quedan.length ? [`Se quedan como Kepler ${quedan.join(' y ')}.`] : []),
  ];
}

/** El aviso al cerrar. Si la lista de Prevención no se creó, eso es lo que se dice: sin ella nadie revisa nada. */
export function avisoDelAjusteInicial(r: Cierre13): { severity: 'success' | 'warn'; summary: string; detail: string; life?: number } {
  const s = r.seguimiento;
  if (s?.estado === 'sin_sembrar') return { severity: 'warn', summary: 'Cierre parcial, sin lista de Prevención', detail: `No se creó la lista: ${s.motivo}.` };
  return { severity: 'success', summary: 'Cierre parcial', detail: `${productos(r.ajustan)} en el ajuste inicial; ${productos(r.inicial?.a_prevencion ?? 0)} en Prevención.`, life: 8000 };
}

const dia = (iso: string): string => new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', timeZone: 'America/Mexico_City' });

/** En qué va un folio ya cerrado. `corto` va en el encabezado. */
export function textoDeEtapa(e: EtapaDelCierre13): { corto: string; titulo: string; detalle: string } {
  const lleva = `${e.contados.toLocaleString('es-MX')} de ${productos(e.total)}`;
  // `[ICR.SEG.27]` Terminada, lo que no se contó es lo que Prevención sacó de la lista: se dice, no se deja un «240 de 241» sin explicar.
  const fuera = e.total - e.contados;
  const reviso = fuera > 0 ? `${productos(e.contados)} y sacó ${fuera.toLocaleString('es-MX')} de la lista` : lleva;
  if (e.etapa === 'finalizado')
    return {
      corto: 'inventario finalizado', titulo: 'Inventario finalizado.',
      detalle: e.sin_rectificar ? `Prevención terminó. Falta rectificar ${productos(e.sin_rectificar)}.` : e.total ? `Prevención revisó ${reviso}.` : 'No hubo nada que revisara Prevención.',
    };
  if (e.etapa === 'vencido')
    return { corto: 'cierre parcial, Prevención atrasada', titulo: 'Cierre parcial.', detalle: `Venció el plazo de Prevención y lleva ${lleva}. Lo que falta sigue como Kepler.` };
  return { corto: 'cierre parcial', titulo: 'Cierre parcial.', detalle: `Prevención lleva ${lleva}${e.vence ? `; tiene hasta el ${dia(e.vence)}` : ''}.` };
}
