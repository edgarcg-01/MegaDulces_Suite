/**
 * `[VTK.24]` **«Mi ruta» sin señal: la copia del teléfono, diciendo de cuándo es.**
 *
 * Auditado el 2026-11-16: «Mi ruta» (`GET /commercial/vendor-routes/home`) no tenía respaldo propio. En
 * el navegador la cubría a ciegas el service worker (`vendor-freshness`, hasta 2 h): servía la última
 * respuesta como si fuera de ese momento, sin distinguir usuario en un teléfono compartido. En la app
 * instalada no había nada. Sin señal, la vendedora se quedaba sin su lista de clientes.
 *
 * Ahora, cada vez que «Mi ruta» se lee CON señal, se guarda en Dexie (llave por vendedor). Sin señal se
 * muestra esa copia y la pantalla dice la hora en que se leyó (ADR-056: un dato viejo se declara).
 *
 * Sólo sirve COMO RUTA la copia del MISMO día (hora de CDMX). La de otro día trae otra ronda, y sus
 * marcas de «pidió» o «visitado» son de ese día: pintarlas como de hoy sería afirmar lo que no es.
 * Decisión del 2026-11-16: la copia de otro día se muestra **sólo como historial** (`filasDeHistorial`):
 * de sólo lectura, con su fecha, y cada estado dicho en pasado («Pidió», no «Pedido hoy»).
 */
import type { Order } from '../portal/portal.service';
import type { HomeCustomer } from './vendor.service';
import { hoyMx } from './mis-pedidos-dia';
import { estadoDelCliente, ventaDeHoyPorCliente } from './ruta-estado';

/** Lo que se guarda: la cartera anotada y los pedidos de hoy, leídos juntos (los dos o ninguno). */
export interface CopiaMiRuta {
  home: HomeCustomer[];
  today: Order[];
}

/** ¿La copia se guardó hoy (CDMX)? */
export function esCopiaDeHoy(guardadaAl: string | null | undefined, ahora: Date = new Date()): boolean {
  if (!guardadaAl) return false;
  const d = new Date(guardadaAl);
  if (isNaN(d.getTime())) return false;
  return hoyMx(d) === hoyMx(ahora);
}

/** ¿Lo guardado tiene la forma de una copia (dos listas)? Una fila dañada no se pinta. */
export function esCopiaValida(datos: unknown): datos is CopiaMiRuta {
  const c = datos as Partial<CopiaMiRuta> | null | undefined;
  return !!c && Array.isArray(c.home) && Array.isArray(c.today);
}

const FECHA = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

/** «dom 15 de nov», para decir de qué día es una copia que ya no sirve. */
export function fechaCorta(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : FECHA.format(d).replace(/\./g, '');
}

/** Un renglón del historial: sólo para leer, nada se puede tocar. */
export interface FilaHistorial {
  id: string;
  nombre: string;
  clave: string;
  /** Lo que pasó con el cliente ESE día, en pasado. */
  texto: string;
  icono: string | null;
}

/**
 * `[VTK.24]` La copia de otro día como historial: lo mismo que decía «Mi ruta» ese día, sin la palabra
 * «hoy» (el estado de «pedido» se dice «Pidió $X»; los demás ya no hablan de hoy).
 */
export function filasDeHistorial(copia: CopiaMiRuta, dinero: (n: number) => string): FilaHistorial[] {
  const venta = ventaDeHoyPorCliente(copia.today);
  return copia.home.map((c) => {
    const monto = venta.get(c.id);
    const e = estadoDelCliente(c, monto ? dinero(monto) : null);
    const texto = e.clave === 'pedido' ? (monto ? `Pidió ${dinero(monto)}` : 'Pidió') : e.texto;
    return { id: c.id, nombre: c.name, clave: c.code, texto, icono: e.icono };
  });
}
