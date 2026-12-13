import type { ConsultaKepler, Resolucion } from '@megadulces/platform-core';

import type { TransferKey } from './receiving-transfer';

/**
 * `[PQ.189]` — **Lo recibido se descuenta del embarque en el servidor del ORIGEN, como lo hace la pantalla de Kepler.**
 *
 * Una recepción de traspaso son dos escrituras en dos servidores (anexo T.5 §10.2): la `U-A-50` en el destino y,
 * en el origen, el pendiente del embarque `U-D-41` que baja por lo recibido. Este módulo es la SEGUNDA. La pantalla
 * de Kepler (`guarda_kdm2`) hace, por renglón, `kdm2.c24 = saldo − recibido` en la llave del embarque, y en el
 * encabezado `c42 = 1, c43 = 'R'` si queda algo pendiente, o `c42 = 0, c43 = 'F'` si no.
 *
 * Los testigos, medidos el 2026-12-13 en prod y sólo lectura (`kepler_ods`):
 *   - **`c24` va en la unidad BASE (`c11`)**, igual que `c9`: 1,008 de 1,008 renglones de embarques TI sin recibir
 *     tenían `c24 = c9`, incluidos los 805 con factor ≠ 1 (ahí `c24 = c56` no se cumplió nunca).
 *   - **El estado sigue la regla de arriba**: los 10 embarques TI que hubo en `R` tienen `c42 = 1` y los 10 conservan
 *     algún renglón con pendiente; los 4,465 en `F` tienen `c42 = 0`.
 *
 * ⚠️ **Una diferencia con Kepler, a propósito.** La pantalla marca `R` también cuando el embarque tiene más renglones
 * que la recepción (`npar_ori > N`), aunque los que faltan ya estén en cero. Aquí el estado sale de TODOS los
 * renglones del embarque después del descuento: `R` si alguno conserva pendiente > 0, `F` si ninguno. En los 10 `R`
 * medidos las dos reglas dan lo mismo.
 *
 * Tres piezas, para probar la regla sin base y escribir con guardas:
 *   1. `planDescuento`: la cuenta, pura. Frena lo que la Suite no debe escribir: un renglón que el embarque no tiene,
 *      uno repetido, una cantidad negativa o ilegible y **recibir más de lo pendiente (DT13)**.
 *   2. `leerFoto`: ANTES de la alta en el destino, sólo lectura. Lee el pendiente vivo, aplica la cuenta y devuelve la
 *      foto que guarda la bandeja. Así DT13 se sabe antes de escribir nada.
 *   3. `aplicarDescuento`: bloquea el embarque, comprueba que siga abierto y que vaya a ESTE destino, y escribe cada
 *      `c24` con la guarda de la foto. **Repetirlo no descuenta dos veces**: si el pendiente ya es foto − recibido,
 *      contesta «ya aplicado» sin escribir (el COMMIT pudo salir y perderse la respuesta). ⛔ **NO hace BEGIN ni
 *      COMMIT**: lo hace quien llama, para que un ensayo termine en ROLLBACK sin dejar nada (mismo molde que
 *      `factura-no-fiscal.escritor.ts`).
 *
 * Permisos que pide en el Kepler del origen: `SELECT` en `md.kdm1`, `md.kdm2` y `md.pv_suc_ip`; `UPDATE (c42, c43)`
 * en `md.kdm1` y `UPDATE (c24)` en `md.kdm2` (con eso alcanza también para el `FOR UPDATE`).
 */

/** Seis decimales: la unidad base es pieza o kilo, y Kepler no guarda más de cuatro. */
const DECIMALES = 6;
const ESCALA = 10n ** BigInt(DECIMALES);
const NUMERO = /^-?\d+(\.\d+)?$/;

/** Un decimal de texto (o un número sin exponente) a millonésimas exactas. `null` si no se puede sin perder nada. */
export function aMillonesimas(v: string | number | null | undefined): bigint | null {
  if (v == null) return null;
  if (typeof v === 'number' && !Number.isFinite(v)) return null;
  const t = String(v).trim();
  if (!NUMERO.test(t)) return null;
  const negativo = t.startsWith('-');
  const [entero, frac = ''] = t.replace('-', '').split('.');
  const sobra = frac.slice(DECIMALES);
  if (/[1-9]/.test(sobra)) return null;
  const n = BigInt(entero) * ESCALA + BigInt(frac.slice(0, DECIMALES).padEnd(DECIMALES, '0'));
  return negativo ? -n : n;
}

/** Millonésimas a decimal de texto, sin ceros de sobra: `48000000n` → `'48'`, `1250000n` → `'1.25'`. */
export function deMillonesimas(n: bigint): string {
  const negativo = n < 0n;
  const a = negativo ? -n : n;
  const entero = (a / ESCALA).toString();
  const frac = (a % ESCALA).toString().padStart(DECIMALES, '0').replace(/0+$/, '');
  return `${negativo ? '-' : ''}${entero}${frac ? `.${frac}` : ''}`;
}

/** Un renglón del embarque como está en Kepler: `kdm2.c7` y `kdm2.c24` (pendiente, en unidad base). */
export interface RenglonEmbarque {
  renglon: number;
  pendiente: string | number;
}

/** Lo que el vale recibió de un renglón del embarque, **ya en unidad base** (cajas × factor). */
export interface RecibidoDelRenglon {
  renglon: number;
  recibidoBase: string | number;
}

export interface RenglonDescontado {
  renglon: number;
  /** El `c24` como estaba: va de guarda en el UPDATE. */
  pendienteAntes: string;
  recibidoBase: string;
  pendienteDespues: string;
}

/** El estado del encabezado del embarque después del descuento, como lo escribe la pantalla de Kepler. */
export type EstadoEmbarque = { c42: 1; c43: 'R' } | { c42: 0; c43: 'F' };

export interface PlanDescuento {
  /** Sólo los renglones con algo recibido: los demás no cambian. */
  renglones: RenglonDescontado[];
  estado: EstadoEmbarque;
  /** Cuántos renglones del embarque conservan pendiente después del descuento. */
  renglonesConPendiente: number;
}

/** La cuenta del descuento, sin base. Ver el encabezado del módulo. */
export function planDescuento(embarque: readonly RenglonEmbarque[], recibidos: readonly RecibidoDelRenglon[]): Resolucion<PlanDescuento> {
  if (!embarque.length) return { ok: false, motivo: 'El embarque no tiene renglones en Kepler' };

  const pendientes = new Map<number, bigint>();
  for (const r of embarque) {
    const p = aMillonesimas(r.pendiente);
    if (p == null) return { ok: false, motivo: `El renglón ${r.renglon} del embarque trae un pendiente ilegible: ${String(r.pendiente)}` };
    if (pendientes.has(r.renglon)) return { ok: false, motivo: `El embarque trae dos veces el renglón ${r.renglon}` };
    pendientes.set(r.renglon, p);
  }

  const vistos = new Set<number>();
  const renglones: RenglonDescontado[] = [];
  const despues = new Map(pendientes);
  for (const r of recibidos) {
    if (vistos.has(r.renglon)) return { ok: false, motivo: `El renglón ${r.renglon} viene dos veces en lo recibido` };
    vistos.add(r.renglon);
    const antes = pendientes.get(r.renglon);
    if (antes === undefined) return { ok: false, motivo: `El embarque no tiene el renglón ${r.renglon}` };
    const q = aMillonesimas(r.recibidoBase);
    if (q == null) return { ok: false, motivo: `Lo recibido del renglón ${r.renglon} es ilegible: ${String(r.recibidoBase)}` };
    if (q < 0n) return { ok: false, motivo: `Lo recibido del renglón ${r.renglon} es negativo: ${deMillonesimas(q)}` };
    if (q === 0n) continue;
    if (q > antes) {
      return {
        ok: false,
        motivo: `Renglón ${r.renglon}: se recibió ${deMillonesimas(q)} y el embarque sólo tiene ${deMillonesimas(antes)} pendiente (DT13: no se recibe más de lo embarcado)`,
      };
    }
    despues.set(r.renglon, antes - q);
    renglones.push({ renglon: r.renglon, pendienteAntes: deMillonesimas(antes), recibidoBase: deMillonesimas(q), pendienteDespues: deMillonesimas(antes - q) });
  }
  if (!renglones.length) return { ok: false, motivo: 'No hay nada recibido que descontar' };

  const renglonesConPendiente = [...despues.values()].filter((p) => p > 0n).length;
  const estado: EstadoEmbarque = renglonesConPendiente > 0 ? { c42: 1, c43: 'R' } : { c42: 0, c43: 'F' };
  return { ok: true, valor: { renglones, estado, renglonesConPendiente } };
}

/** La llave del embarque en `md.kdm1`/`md.kdm2` (sucursal, serie, folio): `$1`, `$2`, `$3`. */
export const LLAVE_EMBARQUE_SQL = `c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 41::numeric AND c5 = $2::numeric AND c6 = $3`;

const SUCURSAL = /^\d{2}$/;
const FOLIO = /^\d{7}$/;

/**
 * Lo recibido de un renglón con la FOTO de su pendiente: el `c24` del origen tal como estaba antes de la alta. La
 * toma `leerFoto`, la guarda la bandeja y el descuento la exige. Es lo que hace que repetir el descuento no descuente
 * dos veces (ver `clasificarContraLaFoto`).
 */
export interface RecibidoConFoto extends RecibidoDelRenglon {
  pendienteAntes: string;
}

/**
 * ¿El descuento falta o ya salió? Compara el pendiente vivo con la foto, renglón por renglón:
 *   · `c24` = foto → `falta`;
 *   · `c24` = foto − recibido → `aplicado` (un intento anterior confirmó y se perdió la respuesta);
 *   · cualquier otra cosa → alguien más movió el embarque desde la foto: no se escribe, lo ve una persona.
 * Como lo recibido es > 0, las dos primeras no se confunden. Todos los renglones van en UNA transacción, así que
 * unos `falta` y otros `aplicado` no lo deja la Suite: también se frena.
 */
export function clasificarContraLaFoto(
  vivo: readonly RenglonEmbarque[], recibidos: readonly RecibidoConFoto[],
): Resolucion<'falta' | 'aplicado'> {
  const ahora = new Map<number, bigint | null>(vivo.map((r) => [r.renglon, aMillonesimas(r.pendiente)]));
  const vistos = new Set<string>();
  for (const r of recibidos) {
    const q = aMillonesimas(r.recibidoBase);
    if (q == null || q < 0n) return { ok: false, motivo: `Lo recibido del renglón ${r.renglon} es ilegible o negativo: ${String(r.recibidoBase)}` };
    if (q === 0n) continue;
    const foto = aMillonesimas(r.pendienteAntes);
    if (foto == null) return { ok: false, motivo: `La foto del renglón ${r.renglon} es ilegible: ${String(r.pendienteAntes)}` };
    if (!ahora.has(r.renglon)) return { ok: false, motivo: `El embarque no tiene el renglón ${r.renglon}` };
    const vivoR = ahora.get(r.renglon);
    if (vivoR == null) return { ok: false, motivo: `El renglón ${r.renglon} del embarque trae un pendiente ilegible` };
    if (vivoR === foto) vistos.add('falta');
    else if (vivoR === foto - q) vistos.add('aplicado');
    else {
      return {
        ok: false,
        motivo: `El renglón ${r.renglon} cambió desde la foto: tenía ${deMillonesimas(foto)} pendiente y ahora ${deMillonesimas(vivoR)} (se esperaba ${deMillonesimas(foto)}, o ${deMillonesimas(foto - q)} si ya se había descontado): alguien más movió el embarque`,
      };
    }
  }
  if (!vistos.size) return { ok: false, motivo: 'No hay nada recibido que descontar' };
  if (vistos.size > 1) return { ok: false, motivo: 'Unos renglones ya están descontados y otros no: la Suite no lo deja así, alguien más movió el embarque' };
  return { ok: true, valor: vistos.has('falta') ? 'falta' : 'aplicado' };
}

interface LlaveValida { llave: [string, number, string]; nombre: string; destino: string }

function validarLlave(embarque: TransferKey, destinoCrudo: string): Resolucion<LlaveValida> {
  const origen = String(embarque.origen).trim();
  const folio = String(embarque.folio).trim();
  const destino = String(destinoCrudo).trim();
  if (!SUCURSAL.test(origen)) return { ok: false, motivo: `Sucursal de origen inválida: ${origen}` };
  if (!SUCURSAL.test(destino)) return { ok: false, motivo: `Sucursal destino inválida: ${destino}` };
  if (origen === destino) return { ok: false, motivo: `El embarque ${origen} no puede ser recibido por su misma sucursal` };
  if (!Number.isInteger(embarque.serie) || embarque.serie <= 0) return { ok: false, motivo: `Serie del embarque inválida: ${embarque.serie}` };
  if (!FOLIO.test(folio)) return { ok: false, motivo: `Folio del embarque inválido (van 7 dígitos): ${folio}` };
  return { ok: true, valor: { llave: [origen, embarque.serie, folio], nombre: `U-D-41 ${origen}/${embarque.serie}/${folio}`, destino } };
}

interface EmbarqueLeido { estado: string; c42: string; renglones: RenglonEmbarque[] }

/**
 * Lee el embarque: renglones y encabezado, en ESE orden (el de `guarda_kdm2` en la pantalla de Kepler, para no
 * cruzar candados con ella), y comprueba que exista, que no esté cancelado y que vaya al destino. Con `bloquear`, los
 * dos con `FOR UPDATE`.
 */
async function leerEmbarque(c: ConsultaKepler, k: LlaveValida, bloquear: boolean): Promise<Resolucion<EmbarqueLeido>> {
  const forUpdate = bloquear ? ' FOR UPDATE' : '';
  const r = await c.query(
    `-- [PQ.189] renglones del embarque
     SELECT c7::int AS renglon, c24::text AS pendiente FROM md.kdm2 WHERE ${LLAVE_EMBARQUE_SQL} ORDER BY c7${forUpdate}`,
    k.llave,
  );
  const h = await c.query(
    `-- [PQ.189] encabezado del embarque
     SELECT btrim(c43) AS c43, c42::text AS c42, btrim(c10) AS c10 FROM md.kdm1 WHERE ${LLAVE_EMBARQUE_SQL}${forUpdate}`,
    k.llave,
  );
  if (!h.rowCount) return { ok: false, motivo: `El embarque ${k.nombre} no existe en Kepler` };
  const estado = String(h.rows[0]['c43'] ?? '').toUpperCase();
  if (estado === 'C') return { ok: false, motivo: `El embarque ${k.nombre} está cancelado` };
  if (!['N', 'R', 'F'].includes(estado)) return { ok: false, motivo: `El embarque ${k.nombre} está en un estado que no se recibe: ${estado || 'vacío'}` };

  // El embarque va a un pseudo-cliente `TI###` que no se deduce del número de sucursal: la equivalencia vive en
  // `md.pv_suc_ip` (`c1` sucursal → `c7` TI), la misma que usa el traspaso de PQ.134.
  const ti = await c.query(
    `-- [PQ.189] TI del destino
     SELECT btrim(c7) AS ti FROM md.pv_suc_ip WHERE btrim(c1) = $1 AND btrim(coalesce(c7, '')) <> ''`,
    [k.destino],
  );
  if (!ti.rowCount) return { ok: false, motivo: `pv_suc_ip no tiene el TI### de la sucursal ${k.destino}: no se puede comprobar a quién va el embarque` };
  const tiDestino = String(ti.rows[0]['ti']);
  const c10 = String(h.rows[0]['c10'] ?? '');
  if (c10 !== tiDestino) return { ok: false, motivo: `El embarque ${k.nombre} va a ${c10 || 'nadie'}, no a la sucursal ${k.destino} (${tiDestino})` };

  return {
    ok: true,
    valor: {
      estado,
      c42: String(h.rows[0]['c42'] ?? ''),
      renglones: r.rows.map((x) => ({ renglon: Number(x['renglon']), pendiente: String(x['pendiente'] ?? '') })),
    },
  };
}

const cerrado = (nombre: string) => `El embarque ${nombre} ya está cerrado (F): recibido completo o saldado`;

/**
 * **La foto, ANTES de la alta, sólo lectura.** Lee el embarque vivo en el origen, frena lo que no se debe recibir
 * —cancelado, cerrado, otro destino y, sobre todo, **recibir más de lo pendiente (DT13)**, que así se sabe antes de
 * escribir nada en el destino— y devuelve lo recibido con el pendiente de cada renglón. La bandeja lo guarda y el
 * descuento lo exige después.
 */
export async function leerFoto(
  c: ConsultaKepler,
  e: { embarque: TransferKey; destino: string; recibidos: readonly RecibidoDelRenglon[] },
): Promise<Resolucion<RecibidoConFoto[]>> {
  const k = validarLlave(e.embarque, e.destino);
  if (!k.ok) return k;
  const emb = await leerEmbarque(c, k.valor, false);
  if (!emb.ok) return emb;
  if (emb.valor.estado === 'F') return { ok: false, motivo: cerrado(k.valor.nombre) };
  const plan = planDescuento(emb.valor.renglones, e.recibidos);
  if (!plan.ok) return { ok: false, motivo: `${k.valor.nombre}: ${plan.motivo}` };
  return { ok: true, valor: plan.valor.renglones.map((x) => ({ renglon: x.renglon, recibidoBase: x.recibidoBase, pendienteAntes: x.pendienteAntes })) };
}

export interface DescuentoAplicado extends PlanDescuento {
  /** `kdm1.c43` como estaba al empezar: `N` o `R` si se descontó ahora; el de llegada si ya estaba aplicado. */
  estadoAntes: string;
  /** `true` = un intento anterior ya lo había descontado: esta vez no se escribió nada. */
  yaAplicado: boolean;
}

/**
 * Descuenta lo recibido del embarque en el Kepler del ORIGEN, contra la foto. `c` es una conexión a ese servidor con
 * la transacción YA abierta (el `SET LOCAL` del tope de espera vive en ella). Si devuelve `ok: false` no escribió
 * nada. Si una guarda falla a media escritura, LANZA, para que el ROLLBACK de quien llama deshaga lo escrito.
 *
 * **Repetirlo no descuenta dos veces**: si el pendiente ya es foto − recibido en todos los renglones y el encabezado
 * ya quedó como debía, devuelve `ok` con `yaAplicado` y no escribe.
 */
export async function aplicarDescuento(
  c: ConsultaKepler,
  e: { embarque: TransferKey; destino: string; recibidos: readonly RecibidoConFoto[] },
): Promise<Resolucion<DescuentoAplicado>> {
  const k = validarLlave(e.embarque, e.destino);
  if (!k.ok) return k;
  const { llave, nombre } = k.valor;

  // Que un candado de la pantalla de Kepler no deje esperando a la pasada: a los 5 s, error y se reintenta.
  await c.query(`-- [PQ.189] tope de espera
     SET LOCAL lock_timeout = '5s'`);
  const emb = await leerEmbarque(c, k.valor, true);
  if (!emb.ok) return emb;
  const { estado: estadoAntes, renglones: vivo } = emb.valor;

  const clase = clasificarContraLaFoto(vivo, e.recibidos);
  if (!clase.ok) return { ok: false, motivo: `${nombre}: ${clase.motivo}` };

  if (clase.valor === 'aplicado') {
    // El pendiente ya bajó; el encabezado tiene que estar como lo deja la regla, o algo más lo movió.
    const conPendiente = vivo.filter((r) => (aMillonesimas(r.pendiente) ?? 0n) > 0n).length;
    const estado: EstadoEmbarque = conPendiente > 0 ? { c42: 1, c43: 'R' } : { c42: 0, c43: 'F' };
    if (estadoAntes !== estado.c43 || aMillonesimas(emb.valor.c42) !== BigInt(estado.c42) * ESCALA) {
      return { ok: false, motivo: `${nombre}: el pendiente ya está descontado pero el encabezado quedó ${estadoAntes} (c42 ${emb.valor.c42}) y debía quedar ${estado.c43} (c42 ${estado.c42})` };
    }
    const renglones = e.recibidos
      .filter((x) => (aMillonesimas(x.recibidoBase) ?? 0n) > 0n)
      .map((x) => {
        const antes = aMillonesimas(x.pendienteAntes) as bigint;
        const q = aMillonesimas(x.recibidoBase) as bigint;
        return { renglon: x.renglon, pendienteAntes: deMillonesimas(antes), recibidoBase: deMillonesimas(q), pendienteDespues: deMillonesimas(antes - q) };
      });
    return { ok: true, valor: { renglones, estado, renglonesConPendiente: conPendiente, estadoAntes, yaAplicado: true } };
  }

  if (estadoAntes === 'F') return { ok: false, motivo: cerrado(nombre) };
  const plan = planDescuento(vivo, e.recibidos);
  if (!plan.ok) return { ok: false, motivo: `${nombre}: ${plan.motivo}` };

  // Desde aquí se escribe: una guarda que falla LANZA, para que el ROLLBACK de quien llama deshaga lo anterior.
  // `$5`/`$6` sin tipo: Postgres les da el de `c24`, y el valor anterior regresa tal como se leyó.
  for (const x of plan.valor.renglones) {
    const u = await c.query(
      `-- [PQ.189] descontar renglón
       UPDATE md.kdm2 SET c24 = $5 WHERE ${LLAVE_EMBARQUE_SQL} AND c7 = $4::numeric AND c24 = $6`,
      [...llave, x.renglon, x.pendienteDespues, x.pendienteAntes],
    );
    if (u.rowCount !== 1) throw new Error(`${nombre}: el renglón ${x.renglon} cambió mientras se descontaba (${u.rowCount ?? 0} filas); no se escribe nada`);
  }
  const { c42, c43 } = plan.valor.estado;
  const u = await c.query(
    `-- [PQ.189] estado del embarque
     UPDATE md.kdm1 SET c42 = $4, c43 = $5 WHERE ${LLAVE_EMBARQUE_SQL} AND btrim(c43) = $6`,
    [...llave, c42, c43, estadoAntes],
  );
  if (u.rowCount !== 1) throw new Error(`${nombre}: el encabezado cambió mientras se descontaba (${u.rowCount ?? 0} filas); no se escribe nada`);

  return { ok: true, valor: { ...plan.valor, estadoAntes, yaAplicado: false } };
}
