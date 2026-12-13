/**
 * `[PDV.R1b]` La única pieza que la caja muestra de su libro: si lo cobrado ya se envió, o cuánto queda guardado en la
 * caja y qué hacer. Una línea, palabra e icono (no sólo color), y nunca dice «sin conexión» cuando lo que falta es un
 * permiso o la sesión.
 *
 * Registrar la caja es el interruptor, caja por caja (ley 15): sin registro la caja sigue como la práctica de antes y a
 * quien no puede registrarla no se le dice nada; a quien puede, en neutro, para que la registre cuando toque.
 */
import type { ResumenLibro } from './libro-caja.service';

export interface AvisoLibro {
  texto: string;
  icono: string;
  tono: 'neutro' | 'aviso' | 'mal';
}

const movs = (n: number, adj: string) => n + (n === 1 ? ' movimiento ' + adj : ' movimientos ' + adj + 's');

export function avisoDelLibro(
  r: ResumenLibro,
  o: { sucursal: string | null; puedeRegistrar: boolean; nombre: (codigo: string) => string },
): AvisoLibro | null {
  const id = r.identidad;
  if (!id) return null;
  if (!id.registrada || !id.warehouse_code) {
    return o.puedeRegistrar ? { tono: 'neutro', icono: 'pi pi-info-circle', texto: 'Caja sin registrar' } : null;
  }
  if (o.sucursal && id.warehouse_code !== o.sucursal) {
    return { tono: 'aviso', icono: 'pi pi-exclamation-triangle', texto: 'Esta caja es de ' + o.nombre(id.warehouse_code) + ': lo cobrado aquí no se guarda' };
  }
  const c = r.conteo;
  const alarmas = c.alarma ?? 0;
  if (alarmas) return { tono: 'mal', icono: 'pi pi-times-circle', texto: movs(alarmas, 'rechazado') + ': avisa a Sistemas' };
  const pendientes = (c.pendiente ?? 0) + (c.reintentar ?? 0) + (c.esperar_registro ?? 0);
  if (!pendientes) return { tono: 'neutro', icono: 'pi pi-check', texto: 'Todo enviado' };
  switch (r.sinRespuesta) {
    case 'sin_permiso': return { tono: 'mal', icono: 'pi pi-lock', texto: 'Tu usuario no puede enviar la caja: avisa a Sistemas' };
    case 'sin_sesion': return { tono: 'aviso', icono: 'pi pi-sign-in', texto: 'Sesión vencida: ' + movs(pendientes, 'guardado') + ' en la caja' };
    case 'sin_red': return { tono: 'aviso', icono: 'pi pi-save', texto: 'Sin conexión: ' + movs(pendientes, 'guardado') + ' en la caja' };
    case 'falla': return { tono: 'aviso', icono: 'pi pi-save', texto: movs(pendientes, 'guardado') + ' en la caja: se reintenta solo' };
    default: return { tono: 'neutro', icono: 'pi pi-upload', texto: pendientes + (pendientes === 1 ? ' movimiento' : ' movimientos') + ' por enviar' };
  }
}

/** El nombre de una caja nueva: «Caja N», uno más que la más alta de la sucursal (las dadas de baja también cuentan). */
export function siguienteNombreDeCaja(existentes: string[]): string {
  const n = existentes.map((x) => /^caja\s+(\d+)$/i.exec(x.trim())?.[1]).filter(Boolean).map(Number);
  return 'Caja ' + (Math.max(0, existentes.length, ...n) + 1);
}
