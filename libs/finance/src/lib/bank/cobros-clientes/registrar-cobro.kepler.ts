import { Injectable } from '@nestjs/common';
import { normalizarSucursal, urlDeServidor, valorDeEnv, type Env, type Resolucion, type SesionKepler } from '@megadulces/platform-core';
import { Client } from 'pg';

import {
  darDeAltaCobroCfdi, prepararAltaCobroCfdi, verificarAltaCobroCfdi, type PeticionAltaCobroCfdi,
} from '../../customer-ledger/cobro-docnew.escritor';
import type { AltaEnKepler } from './registrar-cobro.motor';

/**
 * `[CAU.1.3]` El interruptor del alta de cobros de clientes desde el banco, **por sucursal**:
 * `KEPLER_COBRO_CFDI_BANCO_ESCRITURA_<NN>=encendida`. Nace apagado: sin esa línea en el secreto `kepler-push`, nada
 * escribe. Aparte de los de terminal: aquel cobra cortes de tienda; éste timbra el cobro de un cliente.
 */
export function altaDeCobroClienteEncendida(sucursal: string, env: Env): Resolucion<string> {
  const n = normalizarSucursal(sucursal);
  if (!n.ok) return n;
  const k = `KEPLER_COBRO_CFDI_BANCO_ESCRITURA_${n.valor}`;
  return valorDeEnv(env, k) === 'encendida'
    ? { ok: true, valor: n.valor }
    : { ok: false, motivo: `${k} no está «encendida»: el registro de cobros de clientes de la ${n.valor} nace apagado` };
}

/**
 * `[CAU.1.7]` El interruptor de registrar **sin clic**, por sucursal: `KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_<NN>=encendida`.
 * Aparte del de escritura y además de él: con éste, al subir el estado de cuenta la Suite registra sola los depósitos
 * nuevos que estén listos. Nace apagado, y se enciende sólo después de revisar las primeras altas con clic.
 */
export function altaSinClicEncendida(sucursal: string, env: Env): Resolucion<string> {
  const n = normalizarSucursal(sucursal);
  if (!n.ok) return n;
  const k = `KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_${n.valor}`;
  return valorDeEnv(env, k) === 'encendida'
    ? { ok: true, valor: n.valor }
    : { ok: false, motivo: `${k} no está «encendida»: en la ${n.valor} el cobro se registra con clic` };
}

/**
 * `[CAU.4.6]` El interruptor del reparto **sin clic**, por sucursal: `KEPLER_COBRO_CFDI_BANCO_REPARTO_SIN_CLIC_<NN>=encendida`.
 * Aparte del sin clic de los depósitos que cuadran con una factura, y además de él: con éste la Suite reparte sola el
 * depósito que no cuadra (`repartoAutomatico`). Nace apagado.
 */
export function repartoSinClicEncendido(sucursal: string, env: Env): Resolucion<string> {
  const n = normalizarSucursal(sucursal);
  if (!n.ok) return n;
  const k = `KEPLER_COBRO_CFDI_BANCO_REPARTO_SIN_CLIC_${n.valor}`;
  return valorDeEnv(env, k) === 'encendida'
    ? { ok: true, valor: n.valor }
    : { ok: false, motivo: `${k} no está «encendida»: en la ${n.valor} el reparto lo hace Crédito` };
}

/**
 * `[CAU.1.8]` Cuántos cobros puede registrar la Suite SOLA en un día, contando todas las sucursales:
 * `KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_TOPE_DIA` (entero ≥ 0). Un dato del secreto, no un número del código (ley 5): lo
 * fijó Edgar en 50 el 2026-12-16. ⛔ Sin la línea, o ilegible, el tope es 0: sin tope declarado no se registra nada solo.
 */
export function topeSinClicPorDia(env: Env): number {
  const v = valorDeEnv(env, 'KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_TOPE_DIA');
  if (!v || !/^\d{1,4}$/.test(v.trim())) return 0;
  return Number(v.trim());
}

/**
 * La sesión del programa Kepler con la que se pide el alta. El servidor de Kepler escucha en el mismo equipo que su
 * Postgres (medido el 2026-12-14: el puerto 1801 contesta en el host de `KEPLER_PUSH_URL_<NN>` de la 01, la 06 y la
 * 08), así que el host sale de esa URL. Usuario, contraseña, rol y nombre: `KEPLER_COBRO_*` del secreto (D12).
 */
export function sesionDeCobro(sucursal: string, env: Env): Resolucion<SesionKepler & { nombreUsuario: string }> {
  const url = urlDeServidor(sucursal, env);
  if (!url.ok) return url;
  let host: string;
  try {
    host = new URL(url.valor).hostname;
  } catch {
    return { ok: false, motivo: `La URL de Kepler de la ${sucursal} no se puede leer` };
  }
  const faltan = ['KEPLER_COBRO_USUARIO', 'KEPLER_COBRO_CONTRASENA', 'KEPLER_COBRO_ROL', 'KEPLER_COBRO_NOMBRE'].filter((k) => !valorDeEnv(env, k));
  if (!host || faltan.length) return { ok: false, motivo: `Falta configurar la sesión de Kepler: ${faltan.join(', ') || 'host'}` };
  return {
    ok: true,
    valor: {
      host,
      usuario: valorDeEnv(env, 'KEPLER_COBRO_USUARIO') as string,
      contrasena: valorDeEnv(env, 'KEPLER_COBRO_CONTRASENA') as string,
      rol: valorDeEnv(env, 'KEPLER_COBRO_ROL') as string,
      nombreUsuario: valorDeEnv(env, 'KEPLER_COBRO_NOMBRE') as string,
    },
  };
}

/**
 * `[CAU.1.3]` Kepler para el motor del alta. Una conexión al Postgres de la sucursal **por clic**, cerrada al terminar:
 * es un acto de una persona, no una pasada, y no deja un pozo abierto contra cada Kepler.
 */
@Injectable()
export class CobroClienteKeplerAdapter {
  /** Las variables de entorno en un método, no en el constructor (el caso de #414). */
  protected get env(): Env { return process.env; }

  encendida(sucursal: string): { encendida: boolean; motivo: string | null } {
    const motivos: string[] = [];
    const on = altaDeCobroClienteEncendida(sucursal, this.env);
    if (!on.ok) motivos.push(on.motivo);
    const s = sesionDeCobro(sucursal, this.env);
    if (!s.ok) motivos.push(s.motivo);
    return { encendida: !motivos.length, motivo: motivos.length ? motivos.join(' · ') : null };
  }

  /** `[CAU.1.7]` Registra sola (sin clic): su interruptor propio Y el de escritura con su sesión. */
  sinClic(sucursal: string): boolean {
    return altaSinClicEncendida(sucursal, this.env).ok && this.encendida(sucursal).encendida;
  }

  /** `[CAU.4.6]` Reparte sola: su interruptor propio Y el sin clic de la sucursal (que a su vez exige el de escritura). */
  repartoSinClic(sucursal: string): boolean {
    return repartoSinClicEncendido(sucursal, this.env).ok && this.sinClic(sucursal);
  }

  /** `[CAU.1.8]` El tope diario de lo que se registra sin clic (0 = nada). */
  topeSinClic(): number {
    return topeSinClicPorDia(this.env);
  }

  /** Las sucursales donde hoy se registra: todas las del secreto con su interruptor y su sesión, no sólo las del periodo. */
  encendidas(): string[] {
    return Object.keys(this.env)
      .map((k) => /^KEPLER_COBRO_CFDI_BANCO_ESCRITURA_(\d{2})$/.exec(k)?.[1])
      .filter((s): s is string => !!s && this.encendida(s).encendida)
      .sort();
  }

  private async conKepler<T>(sucursal: string, fn: (c: Client) => Promise<T>): Promise<T> {
    const url = urlDeServidor(sucursal, this.env);
    if (!url.ok) throw new Error(url.motivo);
    const c = new Client({ connectionString: url.valor, connectionTimeoutMillis: 8000, statement_timeout: 30000 });
    await c.connect();
    try {
      return await fn(c);
    } finally {
      await c.end().catch(() => undefined);
    }
  }

  vivos(p: PeticionAltaCobroCfdi): Promise<{ folio: string; estatus: string }[]> {
    return this.conKepler(p.sucursal, (c) => verificarAltaCobroCfdi(c, p));
  }

  /** Prepara en una transacción de sólo lectura y, si se pudo, pide el alta (o el ensayo, sin `DocNew`). */
  async alta(
    p: PeticionAltaCobroCfdi,
    o: { ensayo: boolean },
    nombreSucursal: string,
    hoy: string,
    regimenes: Readonly<Record<string, string>>,
  ): Promise<AltaEnKepler> {
    const sesion = sesionDeCobro(p.sucursal, this.env);
    if (!sesion.ok) return { preparada: false, motivo: sesion.motivo };
    const encendida = altaDeCobroClienteEncendida(p.sucursal, this.env).ok;
    return this.conKepler(p.sucursal, async (c) => {
      const ctx = { kepler: c, nombreSucursal, sesion: sesion.valor, hoy, regimenes };
      await c.query('BEGIN READ ONLY');
      let prep: Awaited<ReturnType<typeof prepararAltaCobroCfdi>>;
      try {
        prep = await prepararAltaCobroCfdi(ctx, p);
      } finally {
        await c.query('ROLLBACK').catch(() => undefined);
      }
      if (!prep.ok) return { preparada: false, motivo: prep.motivo };
      return { preparada: true, resultado: await darDeAltaCobroCfdi(ctx, prep.valor, { encendida, ensayo: o.ensayo }) };
    });
  }
}
