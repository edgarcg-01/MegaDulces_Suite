import type { MovimientoBanco } from './lectores';

/**
 * `[CB.100]` **El histórico .xlsx de BBVA no imprime el saldo de cada renglón: se ancla en el saldo que sí imprimió el
 * banco, y sólo entra lo que ese ancla puede atestiguar.**
 *
 * Sin saldo por renglón no hay control del archivo (una cadena calculada encadena siempre), y el saldo final que
 * declara el histórico no sirve de punto de partida: medido el 2026-12-04 contra los `.exp` guardados de las mismas
 * tres cuentas, desde el 25-nov el histórico DEJA FUERA SPEI (15, 23 y 2 por cuenta) que el saldo final sí incluye.
 * El testigo es la descarga del banco ya guardada, que trae el saldo impreso renglón por renglón:
 *
 *  1. **Ancla**: el saldo con que abre el archivo guardado que trae el día más viejo de la cuenta (`F`). Lo del
 *     histórico anterior a `F` se encadena hacia atrás desde ahí, y es lo único que entra.
 *  2. **Lo ya cubierto** (`F`..`L`, lo guardado): cada renglón del histórico tiene que estar en la descarga guardada
 *     (por día e importe, contado como multiconjunto). Si trae uno que la descarga no, se niega: no hay saldo del
 *     banco donde ponerlo. Lo que la descarga trae y el histórico no, se DECLARA (no se pierde: ya está guardado).
 *  3. **Después de `L`** no entra nada: para días recientes se sube el `.exp`.
 *  4. **Entrada**: lo que entra tiene que abrir en el cierre de la cuenta del día anterior (`testigoDeEntrada`, el
 *     libro). Sin saldo por renglón es el ÚNICO control de que no falta nada en lo que entra: sin testigo, o si no
 *     coincide, se niega.
 *
 * Medido el 2026-12-05 con las tres descargas reales (BBVA 5712, 4176 y 4885, del 20-oct al 02-dic): lo anterior al
 * primer `.exp` son 40, 441 y 522 renglones de octubre; anclados así, los 1,003 dan el mismo saldo que el libro
 * renglón por renglón, y cada cuenta abre en el cierre del libro del 19-oct.
 */

export interface GuardadoDelBanco { fecha: string; cargo_centavos: number; abono_centavos: number }
/** El primer día guardado de la cuenta y el saldo con que abre el archivo que lo trae (impreso por el banco). */
export interface AnclaDelBanco { fecha: string; saldo_centavos: number; archivo: string | null; cuadra: boolean }
export interface TestigoDeLaEntrada { fecha: string; saldo_centavos: number }

export interface HistoricoAnclado {
  /** Lo que entra, del más viejo al más nuevo, con el saldo ya anclado. */
  nuevos: MovimientoBanco[];
  ya_cargados: number;
  /** Renglones de la descarga guardada, en los días que trae el histórico, que el histórico no trae. */
  omitidos: { renglones: number; importe: number };
  motivos: string[];
  avisos: string[];
  abre_centavos: number | null;
  cierra_centavos: number | null;
  /** Lo que entra abre en el cierre de la cuenta del día anterior: el único control posible sin saldo por renglón. */
  cuadra: boolean;
}

const pesos = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const $ = (c: number) => pesos.format(c / 100);
const dm = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`;
const llave = (x: { fecha: string; cargo_centavos: number; abono_centavos: number }) => `${x.fecha}|${x.cargo_centavos}|${x.abono_centavos}`;

export function anclarHistorico(p: {
  movimientos: readonly MovimientoBanco[];
  /** Lo guardado de la cuenta en los días que trae el histórico. */
  guardados: readonly GuardadoDelBanco[];
  ancla: AnclaDelBanco | null;
  /** Último día guardado de la cuenta (`L`). */
  ultimo_guardado: string | null;
  /** El cierre de la cuenta el último día antes del primero que entra. */
  testigo: TestigoDeLaEntrada | null;
}): HistoricoAnclado {
  const movs = [...p.movimientos].sort((a, b) => a.fecha.localeCompare(b.fecha)); // estable: el orden del día se queda
  const vacio: HistoricoAnclado = { nuevos: [], ya_cargados: 0, omitidos: { renglones: 0, importe: 0 }, motivos: [], avisos: [], abre_centavos: null, cierra_centavos: null, cuadra: false };
  if (!movs.length) return vacio;
  const desde = movs[0].fecha, hasta = movs[movs.length - 1].fecha;
  if (!p.ancla || !p.ultimo_guardado) {
    return { ...vacio, motivos: ['el histórico de BBVA no trae el saldo de cada renglón y esta cuenta no tiene ninguna descarga .exp guardada donde anclarlo: sube primero el .exp'] };
  }
  const F = p.ancla.fecha, L = p.ultimo_guardado;
  const motivos: string[] = [];
  if (!p.ancla.cuadra) motivos.push(`la descarga del ${dm(F)} con que se anclaría (${p.ancla.archivo ?? 'sin nombre'}) no cuadra: no sirve de testigo`);

  const despues = movs.filter((m) => m.fecha > L);
  if (despues.length) motivos.push(`trae ${despues.length} movimiento(s) después del ${dm(L)}, lo último cargado del banco: para esos días sube el .exp (el histórico deja fuera SPEI recientes)`);

  // Lo ya cubierto: cada renglón del histórico consume uno guardado del mismo día e importe.
  const pool = new Map<string, number>();
  for (const g of p.guardados) if (g.fecha >= F && g.fecha <= L) pool.set(llave(g), (pool.get(llave(g)) ?? 0) + 1);
  const cubiertos = movs.filter((m) => m.fecha >= F && m.fecha <= L);
  const sinPareja: MovimientoBanco[] = [];
  for (const m of cubiertos) {
    const n = pool.get(llave(m)) ?? 0;
    if (n > 0) pool.set(llave(m), n - 1); else sinPareja.push(m);
  }
  if (sinPareja.length) {
    const ej = sinPareja.slice(0, 3).map((m) => `renglón ${m.linea}: ${dm(m.fecha)} ${$(m.abono_centavos - m.cargo_centavos)}`).join('; ');
    motivos.push(`${sinPareja.length} movimiento(s) del archivo no están en la descarga .exp ya guardada de esos días (${ej}${sinPareja.length > 3 ? '…' : ''})`);
  }
  // Lo que la descarga trae y el histórico no, en los días que el histórico cubre: se dice, no bloquea.
  let omitidos = 0, omitidoImporte = 0;
  for (const g of p.guardados) {
    if (g.fecha < F || g.fecha > L || g.fecha < desde || g.fecha > hasta) continue;
    const n = pool.get(llave(g)) ?? 0;
    if (n > 0) { pool.set(llave(g), n - 1); omitidos++; omitidoImporte += g.abono_centavos + g.cargo_centavos; }
  }

  // Lo que entra: lo anterior a F, encadenado hacia atrás desde el saldo con que abre F.
  const antes = movs.filter((m) => m.fecha < F);
  if (!antes.length && !motivos.length) motivos.push(`no trae nada nuevo: del ${dm(desde)} al ${dm(hasta)} ya está la descarga .exp`);
  let nuevos: MovimientoBanco[] = [];
  let abre: number | null = null, cierra: number | null = null;
  if (antes.length) {
    const delta = p.ancla.saldo_centavos - antes[antes.length - 1].saldo_centavos;
    nuevos = antes.map((m) => ({ ...m, saldo_centavos: m.saldo_centavos + delta }));
    abre = nuevos[0].saldo_centavos - nuevos[0].abono_centavos + nuevos[0].cargo_centavos;
    cierra = nuevos[nuevos.length - 1].saldo_centavos;
    if (!p.testigo) motivos.push(`no hay un cierre de la cuenta antes del ${dm(nuevos[0].fecha)} con qué comprobar que el histórico trae todo (no imprime el saldo de cada renglón)`);
    else if (p.testigo.saldo_centavos !== abre) motivos.push(`abre el ${dm(nuevos[0].fecha)} en ${$(abre)} y la cuenta cerró el ${dm(p.testigo.fecha)} en ${$(p.testigo.saldo_centavos)}: al histórico le falta o le sobra algo`);
  }
  const cuadra = abre !== null && p.testigo !== null && p.testigo.saldo_centavos === abre && p.ancla.cuadra;

  const avisos: string[] = [];
  if (cuadra && nuevos.length && p.testigo) {
    avisos.push(`Sin saldo por renglón: se ancló en la descarga .exp del ${dm(F)} y abre en el cierre del ${dm(p.testigo.fecha)}.`);
  }
  if (cubiertos.length) {
    avisos.push(`Del ${dm(F > desde ? F : desde)} en adelante ya estaba la descarga .exp${omitidos ? `; el histórico omite ${omitidos} movimiento(s) que esa descarga sí trae (${$(omitidoImporte)})` : ''}.`);
  }
  return {
    nuevos, ya_cargados: cubiertos.length - sinPareja.length, omitidos: { renglones: omitidos, importe: omitidoImporte / 100 },
    motivos, avisos, abre_centavos: abre, cierra_centavos: cierra, cuadra,
  };
}
