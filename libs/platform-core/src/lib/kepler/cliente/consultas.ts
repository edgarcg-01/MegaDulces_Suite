/**
 * `[CSU.GL.2]` **Las consultas que una pantalla de Kepler le hace a su servidor** (el manejador `KDB75` del programa): `sp`
 * llama un procedimiento del servidor y `search` busca un renglón en una tabla. Sólo leen; las altas van por `xsp`
 * (`conexion.ts`).
 *
 * Medido en la captura del 2026-12-14 (04, la ventana que escoge los tickets de la global): van con el código 7777, no con
 * el 8888 de `xsp`, y en una conexión abierta como `Servicio7`. Los cuatro turnos de esa ventana, rehechos con estas piezas,
 * pesan exactamente lo mismo que los capturados (532, 1512 y 160 bytes de ida, 258 de vuelta): ver `consultas.spec.ts`.
 */
import { campoKepler } from './formulario';
import type { KComando, KHijo } from './mensaje';

export const CODIGO_CONSULTA = 7777;
/** El servicio con que se abre la conexión de consultas (la de `xsp` es `SERVICIO_LIBRERIAS`). */
export const SERVICIO_CONSULTA = 'Servicio7';

const comando = (nombre: string, hijos: KHijo[]): KComando => ({ codigo: CODIGO_CONSULTA, nodo: { nombre, valor: '', hijos } });

/** `open`: las tablas que la conexión va a leer (`alias,tabla,…`). Va en el primer turno, antes de la primera consulta. */
export const comandoAbrirTablas = (texto: string): KComando => comando('open', [campoKepler('', texto)]);

/**
 * `sp <procedimiento> <alias de la respuesta> <argumentos…>`. Un argumento que la pantalla saca de una celda viaja con el
 * nombre de su columna; uno suelto, sin nombre.
 */
export function comandoProcedimiento(procedimiento: string, alias: string, argumentos: (string | { columna: string; valor: string })[]): KComando {
  return comando('sp', [
    campoKepler('', procedimiento),
    campoKepler('', alias),
    ...argumentos.map((x) => (typeof x === 'string' ? campoKepler('', x) : campoKepler(x.columna, x.valor))),
  ]);
}

/** `search`: el texto ya armado con la gramática del programa (`alias,tabla,índice,0,llaves…,&,columnas`). */
export const comandoBusqueda = (texto: string): KComando => comando('search', [campoKepler('', texto)]);

/** El cierre de un turno de consultas: sin él el servidor no contesta. */
export const comandoEjecutarConsulta = (): KComando => comando('exec', []);
