/**
 * `[PDV.QR]` DH — El teléfono de quien autoriza: guarda su llave privada y firma los códigos del QR.
 *
 * La llave se crea aquí con WebCrypto y NO se puede exportar: el navegador firma con ella, pero nadie puede leerla ni
 * copiarla a otro equipo. Vive en IndexedDB (localStorage sólo guarda texto), una por usuario. A la central sólo va la
 * pública. Firmar no necesita red.
 */
import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import { mensajeDeRespuesta, type ContestarADistancia, type DecisionADistancia } from '@megadulces/contracts/pos/autorizacion-a-distancia';
import { aBase32, claveDeLlave, codigoFirmado, mensajeDeCodigo, type MiAutorizacion } from '@megadulces/contracts/pos/autorizacion-caja';
import { environment } from '../../../../environments/environment';

export interface LlaveLocal {
  username: string;
  nombre: string | null;
  key_code: string;
  privada: CryptoKey;
  /** Central − teléfono, en ms: el código lleva la hora de la central aunque el reloj del teléfono esté mal. */
  desfase_ms: number;
}

const ALGORITMO = { name: 'ECDSA', namedCurve: 'P-256' } as const;

export async function crearLlave(): Promise<{ privada: CryptoKey; publica: string; key_code: string }> {
  const par = await crypto.subtle.generateKey(ALGORITMO, false, ['sign', 'verify']);
  const cruda = new Uint8Array(await crypto.subtle.exportKey('raw', par.publicKey));
  return {
    privada: par.privateKey,
    publica: btoa(String.fromCharCode(...cruda)),
    key_code: claveDeLlave(new Uint8Array(await crypto.subtle.digest('SHA-256', cruda))),
  };
}

export async function firmarCodigo(l: Pick<LlaveLocal, 'key_code' | 'privada' | 'desfase_ms'>, ahoraMs: number): Promise<string> {
  const mensaje = mensajeDeCodigo(l.key_code, ahoraMs + l.desfase_ms, crypto.getRandomValues(new Uint8Array(4)));
  return codigoFirmado(mensaje, new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, l.privada, new TextEncoder().encode(mensaje))));
}

/** `[PDV.DIS]` Firma la decisión sobre el contenido tal cual llegó: es lo que la pantalla mostró. */
export async function firmarRespuesta(l: Pick<LlaveLocal, 'key_code' | 'privada'>, id: string, decision: DecisionADistancia, contenido: string): Promise<ContestarADistancia> {
  const m = new TextEncoder().encode(mensajeDeRespuesta(id, decision, contenido));
  return { decision, key_code: l.key_code, firma: aBase32(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, l.privada, m))) };
}

/** Cómo se llama este equipo en «Mi teléfono»: lo que la persona reconoce, no el navegador completo. */
export function nombreDelEquipo(ua: string): string {
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return /Mobile/i.test(ua) ? 'Teléfono Android' : 'Tableta Android';
  return 'Computadora';
}

const BASE = 'md-autorizar', TIENDA = 'llaves';
function abrirBase(): Promise<IDBDatabase> {
  return new Promise((ok, mal) => {
    const r = indexedDB.open(BASE, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(TIENDA, { keyPath: 'username' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => mal(r.error);
  });
}
async function enBase<T>(modo: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await abrirBase();
  try {
    return await new Promise<T>((ok, mal) => {
      const tx = db.transaction(TIENDA, modo), r = f(tx.objectStore(TIENDA));
      // Se espera a que la transacción termine: antes de eso la llave todavía podría no quedar guardada.
      tx.oncomplete = () => ok(r.result);
      tx.onerror = tx.onabort = () => mal(tx.error ?? r.error);
    });
  } finally { db.close(); }
}

@Injectable({ providedIn: 'root' })
export class TelefonoAutorizaService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/commercial/pos/approvals`;

  soportado(): boolean { return !!globalThis.crypto?.subtle && !!globalThis.indexedDB; }

  async leer(username: string): Promise<LlaveLocal | null> {
    if (!this.soportado()) return null;
    try { return (await enBase<LlaveLocal | undefined>('readonly', (s) => s.get(username))) ?? null; } catch { return null; }
  }
  guardar(l: LlaveLocal): Promise<unknown> { return enBase('readwrite', (s) => s.put(l)); }
  borrar(username: string): Promise<unknown> { return enBase('readwrite', (s) => s.delete(username)); }

  mia(): Promise<MiAutorizacion> { return firstValueFrom(this.http.get<MiAutorizacion>(this.url + '/me', { headers: { 'ngsw-bypass': 'true' } }).pipe(timeout(10_000))); }
  private mandar(ruta: string, cuerpo: object): Promise<MiAutorizacion> { return firstValueFrom(this.http.post<MiAutorizacion>(this.url + ruta, cuerpo).pipe(timeout(10_000))); }
  quitar(): Promise<MiAutorizacion> { return this.mandar('/phone/revoke', {}); }
  pin(pin: string): Promise<MiAutorizacion> { return this.mandar('/pin', { pin }); }

  /**
   * Deja este teléfono como el que autoriza. Primero guarda la llave aquí y después la registra: al revés, si el teléfono no
   * pudiera guardarla, el anterior ya habría dejado de servir y éste no podría firmar.
   */
  async registrar(username: string): Promise<{ mia: MiAutorizacion; llave: LlaveLocal }> {
    const n = await crearLlave();
    const antes = await this.leer(username);
    const llave: LlaveLocal = { username, nombre: null, key_code: n.key_code, privada: n.privada, desfase_ms: 0 };
    await this.guardar(llave);
    try {
      const mia = await this.mandar('/phone', { public_key: n.publica, label: nombreDelEquipo(navigator.userAgent) });
      const lista = { ...llave, nombre: mia.nombre, desfase_ms: Date.parse(mia.generated_at) - Date.now() };
      await this.guardar(lista);
      // Que el teléfono no borre la llave al limpiar espacio; si no se puede, se registra otra vez.
      void navigator.storage?.persist?.().catch(() => undefined);
      return { mia, llave: lista };
    } catch (e) {
      if (antes) await this.guardar(antes).catch(() => undefined); else await this.borrar(username).catch(() => undefined);
      throw e;
    }
  }
}
