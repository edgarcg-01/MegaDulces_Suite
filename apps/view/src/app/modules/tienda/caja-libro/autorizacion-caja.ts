/**
 * `[PDV.QR]` DH — La caja comprueba a quien autoriza: el código del QR de su teléfono (que el lector teclea como un código
 * de barras) o, de respaldo, su PIN.
 *
 * Con red contesta la central: firma, vigencia, un solo uso en todas las cajas y permiso vigente. Si la central no contesta,
 * la caja comprueba la firma del QR con las llaves públicas que bajó (`qr_sin_red`); un PIN no se puede comprobar sin red, así
 * que pasa y queda marcado (`pin_sin_validar`): la caja no se detiene (DG), y se ve en las excepciones.
 */
import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import {
  TEXTO_NO_AUTORIZA, VIGENCIA_CODIGO_S, leerCodigo, pareceCodigo, vigenciaDeCodigo,
  type ActoAutorizable, type LlavesDeAutorizacion, type MotivoNoAutoriza, type RespuestaAutorizacion, type SelloAutorizacion,
} from '@megadulces/contracts/pos/autorizacion-caja';
import { environment } from '../../../../environments/environment';
import { uuidV4 } from '../../../core/utils/uuid';
import type { Acto } from './libro-caja';

/** Quién autorizó un acto y cómo se comprobó. `quien` es lo que dice la pantalla. */
export interface Sello { autorizacion: SelloAutorizacion; authorized_by: string | null; quien: string; extra: Record<string, string> }
export type Autorizado = { ok: true; sello: Sello } | { ok: false; mensaje: string };

export const SIN_VALIDAR = 'autorizó supervisor (sin comprobar)';

/** El acto con quién lo autorizó: el nombre en `authorized_by`, y en el contenido cómo se comprobó. */
export function conAutorizacion(acto: Acto, s: Sello): Acto {
  return { ...acto, authorized_by: s.authorized_by, payload: { ...acto.payload, autorizacion: s.autorizacion, ...s.extra } };
}

/** Las llaves guardadas en el equipo, con lo que el reloj de la caja se aparta del de la central (`desfase` = central − caja). */
export interface LlavesGuardadas extends LlavesDeAutorizacion { desfase_ms: number }
export const claveLlaves = (suc: string): string => 'md.caja.autorizan.' + suc;
export const CLAVE_USADOS = 'md.caja.autorizaciones-usadas';

type Almacen = Pick<Storage, 'getItem' | 'setItem'>;

export function leerLlaves(alm: Almacen | undefined, suc: string): LlavesGuardadas | null {
  try {
    const x = JSON.parse(alm?.getItem(claveLlaves(suc)) ?? 'null') as LlavesGuardadas | null;
    return x && x.warehouse_code === suc && Array.isArray(x.llaves) ? x : null;
  } catch { return null; }
}

function usados(alm: Almacen | undefined, ahora: number): Record<string, number> {
  try {
    const x = JSON.parse(alm?.getItem(CLAVE_USADOS) ?? '{}') as Record<string, number>;
    // Un código vencido ya no pasa por su hora: no hace falta recordarlo.
    return Object.fromEntries(Object.entries(x).filter(([, t]) => ahora - t < VIGENCIA_CODIGO_S * 3000));
  } catch { return {}; }
}

export type VerificarFirma = (publicKeyB64: string, mensaje: string, firma: Uint8Array<ArrayBuffer>) => Promise<boolean>;

export const verificarFirmaWeb: VerificarFirma = async (pk, mensaje, firma) => {
  const cruda = Uint8Array.from(atob(pk), (c) => c.charCodeAt(0));
  const llave = await crypto.subtle.importKey('raw', cruda, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, llave, firma, new TextEncoder().encode(mensaje));
};

/** El QR comprobado por la caja, sin la central. Los mismos rechazos que la central, salvo lo que sólo ella sabe. */
export async function comprobarSinRed(
  texto: string, o: { llaves: LlavesGuardadas | null; yo: string; ahora: number; alm: Almacen | undefined; verificar: VerificarFirma },
): Promise<Autorizado> {
  const no = (m: MotivoNoAutoriza): Autorizado => ({ ok: false, mensaje: TEXTO_NO_AUTORIZA[m] });
  const cod = leerCodigo(texto);
  if (!cod) return no('mal_leido');
  if (!o.llaves) return { ok: false, mensaje: 'Sin conexión, esta caja no puede comprobar el código. Usa el PIN de respaldo.' };
  const llave = o.llaves.llaves.find((l) => l.key_code === cod.key_code);
  if (!llave) return no('desconocido');
  let buena: boolean;
  try { buena = await o.verificar(llave.public_key, cod.mensaje, cod.firma); }
  catch { return { ok: false, mensaje: 'Sin conexión, esta caja no puede comprobar el código. Usa el PIN de respaldo.' }; }
  if (!buena) return no('firma_mala');
  const v = vigenciaDeCodigo(cod.emitido_ms, o.ahora + o.llaves.desfase_ms);
  if (v !== 'vigente') return no(v);
  if (llave.username === o.yo.trim().toUpperCase()) return no('misma_persona');
  const ya = usados(o.alm, o.ahora);
  if (ya[cod.mensaje]) return no('repetido');
  try { o.alm?.setItem(CLAVE_USADOS, JSON.stringify({ ...ya, [cod.mensaje]: o.ahora })); }
  catch { return { ok: false, mensaje: 'No se pudo guardar el código usado en este equipo. Usa el PIN de respaldo.' }; }
  // El código entero va al libro: con él se puede volver a comprobar la firma.
  return { ok: true, sello: { autorizacion: 'qr_sin_red', authorized_by: llave.username, quien: 'autorizó ' + (llave.nombre ?? llave.username), extra: { codigo_autorizacion: texto.trim().toUpperCase() } } };
}

export const sinValidar = (porque: 'sin_red'): Autorizado =>
  ({ ok: true, sello: { autorizacion: 'pin_sin_validar', authorized_by: null, quien: SIN_VALIDAR, extra: { autorizacion_motivo: porque } } });

@Injectable({ providedIn: 'root' })
export class AutorizacionCajaService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/commercial/pos/approvals`;
  private get alm(): Storage | undefined { try { return globalThis.localStorage; } catch { return undefined; } }

  /** ¿Alguien de la sucursal ya registró su teléfono o su PIN? Mientras nadie, la caja no abre turno y dice qué falta. */
  configurada(suc: string | null): boolean {
    const g = suc ? leerLlaves(this.alm, suc) : null;
    return !!g && (g.llaves.length > 0 || g.hay_pin);
  }

  /** `[PDV.DIS]` ¿Aquí se puede pedir a distancia? Lo dice la central al bajar las llaves; lo que no se sabe, es que no. */
  aDistancia(suc: string | null): boolean { return !!suc && leerLlaves(this.alm, suc)?.a_distancia === true; }

  /** Baja las llaves de la sucursal para comprobar sin red. Si no se puede, se queda la copia del equipo. */
  async bajar(suc: string): Promise<void> {
    try {
      const r = await firstValueFrom(this.http.get<LlavesDeAutorizacion>(this.url + '/keys', { params: { warehouse_code: suc }, headers: { 'ngsw-bypass': 'true' } }).pipe(timeout(8000)));
      this.alm?.setItem(claveLlaves(suc), JSON.stringify({ ...r, desfase_ms: Date.parse(r.generated_at) - Date.now() }));
    } catch { /* sin red o sin permiso: sirve la copia que haya */ }
  }

  async pedir(o: { texto: string; acto: ActoAutorizable; suc: string; deviceId: string | null; yo: string }): Promise<Autorizado> {
    const texto = o.texto.trim(), qr = pareceCodigo(texto);
    if (qr && !leerCodigo(texto)) return { ok: false, mensaje: TEXTO_NO_AUTORIZA.mal_leido };
    if (!qr && !/^\d+$/.test(texto)) return { ok: false, mensaje: 'El PIN son sólo números. O pasa el QR del teléfono por el lector.' };
    let r: RespuestaAutorizacion;
    try {
      r = await firstValueFrom(this.http.post<RespuestaAutorizacion>(this.url, {
        id: uuidV4(), warehouse_code: o.suc, device_id: o.deviceId, acto: o.acto, ...(qr ? { codigo: texto } : { pin: texto }),
      }).pipe(timeout(5000)));
    } catch (e) {
      // [PDV.SIM] La central SÍ contestó y dijo que no (sesión vencida, sin permiso): eso no es estar sin red, y un PIN no
      // pasa sin comprobar. El QR sí: la caja comprueba su firma sola.
      if (!qr && e instanceof HttpErrorResponse && e.status >= 400 && e.status < 500) {
        return { ok: false, mensaje: 'La Suite no aceptó comprobar el PIN. Vuelve a entrar con tu usuario, o usa el QR del teléfono.' };
      }
      // La central no contestó: la caja sigue con lo que tiene.
      return qr ? comprobarSinRed(texto, { llaves: leerLlaves(this.alm, o.suc), yo: o.yo, ahora: Date.now(), alm: this.alm, verificar: verificarFirmaWeb }) : sinValidar('sin_red');
    }
    if (r.ok) return { ok: true, sello: { autorizacion: r.metodo, authorized_by: r.username, quien: 'autorizó ' + (r.nombre ?? r.username), extra: { autorizacion_id: r.id } } };
    if (r.motivo === 'sin_configurar') return { ok: false, mensaje: r.mensaje + ' Lo hace la encargada, el jefe de zona o Dirección en su teléfono, en «Autorizar en caja».' };
    return { ok: false, mensaje: r.mensaje };
  }
}
