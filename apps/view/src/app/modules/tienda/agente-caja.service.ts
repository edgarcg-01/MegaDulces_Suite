import { Injectable, signal } from '@angular/core';

/**
 * `[PDV.AGT]` R1 — La caja habla con el programa local de su PC (`ops/cajas/agente/agente-caja.js`), que lleva a la
 * impresora el ticket y el pulso de la gaveta y le pregunta si la gaveta está abierta. Escucha sólo en 127.0.0.1, así que
 * funciona sin red hacia el servidor.
 *
 * La primera vez se empareja: el programa le da una llave a la primera caja que se presenta desde la Suite, y la caja la
 * guarda en esta computadora. Sin esa llave no da el estado ni manda nada (D2). Si el programa se reinstala o Sistemas lo
 * reempareja (`instalar.ps1 -Reemparejar`), el programa ya no tiene llave y la caja se vuelve a emparejar sola, aunque
 * guarde la vieja (R3).
 *
 * Sin programa, nada cambia: la caja imprime por el navegador y la gaveta va por puerto COM, como antes.
 */
export const AGENTE_URL = 'http://127.0.0.1:17411';
const LLAVE = 'md-caja-agente-llave';
const ESPERA_MS = 800;
/** Lo que imprime la Star de red por renglón (Font A): el ancho del ticket cuando el programa no dice otro. */
export const COLUMNAS_SI_NO_LO_DICE = 42;

/** Cómo está el programa para esta caja. `sin_llave`: está, pero lo emparejó otra caja o se perdió la llave. */
export type EstadoAgente = 'sin_revisar' | 'sin_programa' | 'sin_llave' | 'listo';

export interface EstadoImpresoraAgente {
  impresora: string;
  conectada: boolean;
  responde: boolean;
  /** La última respuesta a DLE EOT 1 (con el nivel del sensor de la gaveta en el bit 2), o `null` si no contesta. */
  byte: number | null;
  byteAt: number | null;
}

@Injectable({ providedIn: 'root' })
export class AgenteCajaService {
  readonly estado = signal<EstadoAgente>('sin_revisar');
  /** Qué impresora maneja el programa («red 192.168.0.240:9100»), para decirlo en pantalla. */
  readonly impresora = signal<string | null>(null);
  /** La versión del programa y si su impresora contesta, según su último saludo: lo que «Turno y equipo» dice de él. */
  readonly version = signal<string | null>(null);
  readonly responde = signal<boolean | null>(null);
  /**
   * `[PDV.AGT]` T1 (D1) — Caracteres por renglón de su impresora, como lo dice el programa. Un programa anterior a 1.2.0
   * no lo dice: 42, lo de la Star de red (medido el 2026-12-17; a 45 cada renglón lleno se partía).
   */
  readonly columnas = signal<number>(COLUMNAS_SI_NO_LO_DICE);

  private llave(): string | null { try { return localStorage.getItem(LLAVE); } catch { return null; } }

  /**
   * Si esta computadora ya se emparejó con el programa. Sólo entonces se le busca al entrar: buscarlo en cada caja haría
   * que Chrome pidiera permiso de red local también donde no hay programa. La primera vez se empareja con «Conectar gaveta».
   */
  emparejada(): boolean { return !!this.llave(); }

  private async pedir(ruta: string, init: RequestInit = {}, ms = ESPERA_MS): Promise<Response | null> {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    const llave = this.llave();
    try {
      return await fetch(AGENTE_URL + ruta, {
        ...init,
        signal: ctl.signal,
        cache: 'no-store',
        headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(llave ? { 'X-Caja-Llave': llave } : {}) },
      });
    } catch {
      return null;
    } finally {
      clearTimeout(t);
    }
  }

  /** Busca el programa y, si todavía nadie lo emparejó, se empareja. Devuelve el estado al que llegó. */
  async detectar(): Promise<EstadoAgente> {
    const r = await this.pedir('/v1/hola');
    if (!r?.ok) {
      this.version.set(null);
      this.responde.set(null);
      this.estado.set('sin_programa');
      return 'sin_programa';
    }
    const h = (await r.json().catch(() => null)) as { emparejado?: boolean; impresora?: string; version?: string; responde?: boolean; columnas?: number } | null;
    this.impresora.set(h?.impresora ?? null);
    this.version.set(h?.version ?? null);
    this.responde.set(typeof h?.responde === 'boolean' ? h.responde : null);
    const col = h?.columnas;
    this.columnas.set(typeof col === 'number' && Number.isInteger(col) && col >= 24 && col <= 80 ? col : COLUMNAS_SI_NO_LO_DICE);
    // El programa sin llave se empareja con esta caja aunque ella guarde una vieja: la vieja era de una instalación anterior.
    if (h && !h.emparejado) {
      const e = await this.pedir('/v1/emparejar', { method: 'POST' });
      const j = e?.ok ? ((await e.json().catch(() => null)) as { llave?: string } | null) : null;
      if (j?.llave) { try { localStorage.setItem(LLAVE, j.llave); } catch { /* sin almacenamiento no hay llave */ } }
    }
    // 401: el programa está pero no reconoce esta caja (lo emparejó otro navegador). No es «sin programa».
    const e = await this.pedir('/v1/estado');
    const fin: EstadoAgente = e?.ok ? 'listo' : e?.status === 401 ? 'sin_llave' : 'sin_programa';
    this.estado.set(fin);
    return fin;
  }

  /** El estado de la impresora según el programa, o `null` si el programa no contesta o no reconoce la llave. */
  async leerEstado(): Promise<EstadoImpresoraAgente | null> {
    const r = await this.pedir('/v1/estado');
    if (!r?.ok) return null;
    return (await r.json().catch(() => null)) as EstadoImpresoraAgente | null;
  }

  /**
   * Manda bytes a la impresora. `id` hace que un reintento no imprima dos veces. Devuelve `null` si la impresora los
   * recibió, o el porqué en palabras. «Recibido» no es «impreso»: eso sólo lo ve quien está en la caja.
   */
  async enviar(id: string, bytes: Uint8Array): Promise<string | null> {
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    const r = await this.pedir('/v1/enviar', { method: 'POST', body: JSON.stringify({ id, datos: btoa(bin) }) }, 5000);
    if (!r) return 'El programa de la caja no contestó. Revisa que esté abierto en esta computadora.';
    if (r.status === 401) return 'El programa de la caja no reconoce esta caja. Avisa a Sistemas.';
    if (r.status === 503) return 'La impresora no contestó. Revisa que esté prendida y con su cable de red.';
    // [PDV.SEG] Ese mismo envío ya se está imprimiendo (un reintento que llegó a la vez): no es un error.
    if (r.status === 409) return null;
    return r.ok ? null : 'El programa de la caja rechazó la impresión. Avisa a Sistemas.';
  }
}
