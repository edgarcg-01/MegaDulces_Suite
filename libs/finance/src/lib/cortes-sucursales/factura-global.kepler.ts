import { Injectable } from '@nestjs/common';
import { normalizarSucursal, urlDeServidor, valorDeEnv, type Env, type Resolucion, type SesionKepler } from '@megadulces/platform-core';
import { Client } from 'pg';

import { periodoDeLaGlobal, type TicketPedido } from './factura-global-docnew.armador';
import {
  concluirFacturaGlobal, globalesDelDia, pedirFacturaGlobal, prepararFacturaGlobal,
  type ConclusionFacturaGlobal, type ContextoFacturaGlobal, type EncabezadoFacturaGlobal, type GlobalEnKepler, type PeticionFacturaGlobal,
} from './factura-global.escritor';

/** El candado del proceso, además del interruptor por sucursal. Vive en el secreto del worker. */
export const DIAL_FACTURA_GLOBAL = 'KEPLER_FACTURA_GLOBAL_ESCRITURA';
/** El usuario de Kepler de la Suite (D6): el suyo, no el de una persona ni el de los cobros. Sin él no se pide ninguna. */
const SESION = ['KEPLER_GLOBAL_USUARIO', 'KEPLER_GLOBAL_CONTRASENA', 'KEPLER_GLOBAL_ROL', 'KEPLER_GLOBAL_NOMBRE'] as const;

/** La sesión del programa Kepler: el servidor escucha en el mismo equipo que su Postgres, así que el host sale de su URL. */
export function sesionDeGlobal(sucursal: string, env: Env): Resolucion<SesionKepler & { nombreUsuario: string }> {
  const url = urlDeServidor(sucursal, env);
  if (!url.ok) return url;
  const faltan = SESION.filter((k) => !valorDeEnv(env, k));
  if (faltan.length) return { ok: false, motivo: `Falta el usuario de Kepler de la Suite (${faltan.join(', ')})` };
  let host = '';
  try { host = new URL(url.valor).hostname; } catch { /* se dice abajo */ }
  if (!host) return { ok: false, motivo: 'La dirección del Kepler de esa sucursal no se puede leer' };
  const [usuario, contrasena, rol, nombreUsuario] = SESION.map((k) => valorDeEnv(env, k));
  return { ok: true, valor: { host, usuario, contrasena, rol, nombreUsuario } };
}

/** `[CSU.GL.3.2]` Kepler para los pedidos de la factura global. Una conexión por pedido, de sólo lectura, que se cierra al terminar. */
@Injectable()
export class FacturaGlobalKeplerAdapter {
  /** Las variables de entorno en un método, no en el constructor (el caso de #414). */
  protected get env(): Env { return process.env; }

  /** Lo que le falta a este proceso para pedir una global en esa sucursal. Vacío = puede. */
  motivos(sucursal: string): string[] {
    const n = normalizarSucursal(sucursal);
    if (!n.ok) return [n.motivo];
    const s = sesionDeGlobal(n.valor, this.env);
    return [
      ...(valorDeEnv(this.env, DIAL_FACTURA_GLOBAL) === 'encendida' ? [] : [`${DIAL_FACTURA_GLOBAL} no está «encendida»`]),
      ...(s.ok ? [] : [s.motivo]),
    ];
  }

  private async conKepler<T>(sucursal: string, fn: (c: Client) => Promise<T>): Promise<T> {
    const url = urlDeServidor(sucursal, this.env);
    if (!url.ok) throw new Error(url.motivo);
    // Sólo lectura por la conexión y no con `BEGIN READ ONLY`: el alta puede tardar minutos y no se deja una transacción abierta allá.
    const c = new Client({
      connectionString: url.valor, connectionTimeoutMillis: 8000, statement_timeout: 60_000, application_name: 'suite-factura-global',
      options: '-c default_transaction_read_only=on',
    });
    // Un corte de red en lo que Kepler timbra no tumba el worker: la siguiente consulta falla y el pedido queda en duda.
    c.on('error', () => undefined);
    await c.connect();
    try {
      return await fn(c);
    } finally {
      await c.end().catch(() => undefined);
    }
  }

  /**
   * Las globales vivas de ese día en Kepler; `null` si no contesta (no es lo mismo que ninguna). `[CSU.GL.6.2]` Las fechadas en el
   * periodo (`desde` a `dia`) y las que tomaron alguno de `tickets`, cada una con los suyos.
   */
  async globales(sucursal: string, dia: string, desde = dia, tickets: readonly Pick<TicketPedido, 'caja' | 'folio'>[] = []): Promise<GlobalEnKepler[] | null> {
    return this.conKepler(sucursal, (c) => globalesDelDia(c, sucursal, dia, desde, tickets)).catch(() => null);
  }

  /** Prepara, pide y comprueba en la base de Kepler. **Timbra ante el SAT.** */
  async pedir(p: PeticionFacturaGlobal, encabezado: EncabezadoFacturaGlobal, hoy: string): Promise<ConclusionFacturaGlobal> {
    const faltan = this.motivos(p.sucursal);
    const sesion = sesionDeGlobal(p.sucursal, this.env);
    if (faltan.length || !sesion.ok) return { estado: 'sin_enviar', motivo: 'La factura global desde la Suite está apagada: se hace en Kepler', detalle: faltan.join(' · ') };
    let pedida = false;
    try {
      return await this.conKepler(p.sucursal, async (c): Promise<ConclusionFacturaGlobal> => {
        const ctx: ContextoFacturaGlobal = { kepler: c, sesion: sesion.valor, encabezado, hoy };
        const prep = await prepararFacturaGlobal(ctx, p);
        if (!prep.ok) return { estado: 'sin_enviar', motivo: prep.motivo, detalle: prep.detalle };
        pedida = true;
        const r = await pedirFacturaGlobal(ctx, prep.valor, { encendida: true });
        if (r.estado === 'sin_enviar') return r;
        // Pudo haberse timbrado: si no se puede mirar su base, es duda y no «no se mandó».
        const enKepler = await this.globales(p.sucursal, p.dia, periodoDeLaGlobal(p).desde, p.tickets);
        if (!enKepler) return { estado: 'en_duda', motivo: `${'motivo' in r ? r.motivo : 'Kepler contestó'}, y después no se pudo leer Kepler para comprobarlo`, detalle: 'detalle' in r ? r.detalle : undefined };
        return concluirFacturaGlobal(prep.valor, r, enKepler);
      });
    } catch (e) {
      const detalle = e instanceof Error ? e.message : String(e);
      return pedida ? { estado: 'en_duda', motivo: 'La conexión con Kepler se cortó mientras se pedía', detalle } : { estado: 'sin_enviar', motivo: 'Kepler no contesta', detalle };
    }
  }
}
