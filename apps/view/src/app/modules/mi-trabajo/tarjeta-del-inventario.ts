/**
 * ⭐ `[ICR.FL.E1]` **La tarjeta del inventario en «Mi trabajo»: una sola, con una sola acción.**
 *
 * Práctica de Padre Hidalgo (2026-12-24): a quien ya había terminado de contar la portada le ofrecía «Contar» Y
 * «Recontar» a la vez, y en el teléfono la metía sola a «Contar», donde ya no había nada para ella. Tampoco decía la
 * sucursal, si era una práctica ni cuántos recuentos había. Aquí se decide UNA cosa, la que sigue.
 *
 * ⛔ Lo que el servidor no mandó no se inventa: sin `recounts_ready` la tarjeta no dice cuántos hay.
 */
export interface ConteoMio {
  id?: string;
  folio: string;
  warehouse_name?: string | null;
  /** Ya terminó su parte del conteo. Opcional: un servidor anterior no lo manda. */
  finished?: boolean;
  is_practice?: boolean;
}

export interface RecuentoMio {
  id: string;
  folio: string;
  sucursal?: string | null;
  es_prueba?: boolean;
  papeles?: string[];
  /** Recuentos que esta persona puede hacer ahora. */
  recounts_ready?: number;
  /** Anaqueles tomados y sin cerrar. ⛔ No se publica como cifra: el que nadie ha tomado todavía no tiene fila y no cuenta. */
  racks_open?: number;
}

export interface TarjetaDelInventario {
  acto: 'contar' | 'recontar' | 'esperar' | 'supervisar';
  icono: string;
  titulo: string;
  detalle: string | null;
  folio: string;
  practica: boolean;
  boton: string;
  /** El botón va en color de acción sólo si hay trabajo esperando. */
  principal: boolean;
  ruta: string[];
}

export const RUTA_CONTAR = '/almacen/inventory/count';
export const RUTA_RECUENTO = '/almacen/inventory/recuento';

const recuenta = (r: RecuentoMio) => !!(r.papeles?.includes('recounter') || r.papeles?.includes('counter'));
const en = (sucursal: string | null | undefined) => (sucursal ? ` en ${sucursal}` : '');

/** Terminó: lo dice el servidor o, con uno anterior, que el mismo folio ya le ofrezca recontar como contador. */
function termino(c: ConteoMio, recuentos: readonly RecuentoMio[]): boolean {
  return c.finished === true || recuentos.some((r) => r.folio === c.folio && !!r.papeles?.includes('counter'));
}

export function tarjetaDelInventario(conteos: readonly ConteoMio[], recuentos: readonly RecuentoMio[]): TarjetaDelInventario | null {
  // 1 · Un conteo sin terminar manda: es lo que detiene a los demás.
  const vivo = conteos.find((c) => !termino(c, recuentos));
  if (vivo)
    return {
      acto: 'contar', icono: 'pi pi-barcode', titulo: `Te toca contar${en(vivo.warehouse_name)}`, detalle: null,
      folio: vivo.folio, practica: vivo.is_practice === true, boton: 'Contar', principal: true, ruta: [RUTA_CONTAR],
    };

  // 2 · Recontar: primero el folio que sí tiene recuentos para la persona.
  const mios = recuentos.filter(recuenta);
  const r = mios.find((x) => (x.recounts_ready ?? 0) > 0) ?? mios[0];
  if (r) {
    const base = { folio: r.folio, practica: r.es_prueba === true, ruta: [RUTA_RECUENTO] };
    const n = r.recounts_ready;
    if (n === undefined || n > 0)
      return {
        ...base, acto: 'recontar', icono: 'pi pi-replay', titulo: `Te toca recontar${en(r.sucursal)}`,
        detalle: n === undefined ? null : n === 1 ? 'Hay 1 recuento que puedes hacer' : `Hay ${n} recuentos que puedes hacer`,
        boton: 'Recontar', principal: true,
      };
    const abiertos = (r.racks_open ?? 0) > 0;
    const conto = !!r.papeles?.includes('counter');
    return {
      ...base, acto: 'esperar', icono: abiertos ? 'pi pi-hourglass' : 'pi pi-check-circle',
      titulo: abiertos && conto ? `Terminaste de contar${en(r.sucursal)}` : `No tienes recuentos pendientes${en(r.sucursal)}`,
      detalle: abiertos ? 'Todavía hay anaqueles por cerrar. Después pueden salir recuentos para ti.' : null,
      boton: 'Ver', principal: false,
    };
  }

  // 3 · Sólo supervisa: su panel.
  const s = recuentos[0];
  if (s)
    return {
      acto: 'supervisar', icono: 'pi pi-sitemap', titulo: `Supervisas el inventario${en(s.sucursal)}`,
      detalle: null,
      folio: s.folio, practica: s.es_prueba === true, boton: 'Ver el panel', principal: true,
      ruta: ['/almacen/inventory/sessions', s.id, 'trece'],
    };

  // 4 · Terminó y el folio todavía no le ofrece recontar (p. ej. la precaptura de bodega, antes del corte).
  const c = conteos[0];
  return c
    ? {
        acto: 'esperar', icono: 'pi pi-hourglass', titulo: `Terminaste tu parte${en(c.warehouse_name)}`, detalle: 'Por ahora no hay más para ti.',
        folio: c.folio, practica: c.is_practice === true, boton: 'Ver', principal: false, ruta: [RUTA_CONTAR],
      }
    : null;
}
