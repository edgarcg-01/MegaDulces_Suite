import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpEventType } from '@angular/common/http';
import { Observable, Subscription } from 'rxjs';
import { environment } from '../../../environments/environment';

/** Lo que devuelve el agente al terminar (`ops/agente/servidor.mjs`, evento `respuesta`). */
export interface RespuestaAgente {
  ok: boolean;
  respuesta: string | null;
  motivo: string | null;
  costo_usd: number | null;
  vueltas: number | null;
  ms: number;
}

export type EventoAgente =
  | { tipo: 'paso'; texto: string }
  | { tipo: 'respuesta'; datos: RespuestaAgente }
  | { tipo: 'error'; motivo: string };

/**
 * Parte el texto acumulado del stream en eventos completos. Devuelve los eventos y cuántos caracteres
 * consumió; lo que queda es un bloque a medias que se termina de leer en la siguiente entrega.
 * Las líneas `: ping` (latido de la API) no traen `data` y se descartan.
 */
export function leerEventos(texto: string): { eventos: EventoAgente[]; consumido: number } {
  const eventos: EventoAgente[] = [];
  let consumido = 0;
  let idx: number;
  while ((idx = texto.indexOf('\n\n', consumido)) >= 0) {
    const bloque = texto.slice(consumido, idx);
    consumido = idx + 2;
    let evento = 'message';
    let data = '';
    for (const linea of bloque.split('\n')) {
      if (linea.startsWith('event:')) evento = linea.slice(6).trim();
      else if (linea.startsWith('data:')) data += linea.slice(5).trim();
    }
    if (!data) continue;
    try {
      const d = JSON.parse(data);
      if (evento === 'paso') eventos.push({ tipo: 'paso', texto: String(d.texto ?? '') });
      else if (evento === 'respuesta') eventos.push({ tipo: 'respuesta', datos: d as RespuestaAgente });
      else if (evento === 'error') eventos.push({ tipo: 'error', motivo: String(d.motivo ?? '') });
    } catch {
      /* un bloque que no es JSON no es nuestro: se ignora */
    }
  }
  return { eventos, consumido };
}

export type EstadoTurno = 'pensando' | 'lista' | 'fallo' | 'detenida';

export interface Turno {
  id: number;
  pregunta: string;
  pasos: string[];
  estado: EstadoTurno;
  inicio: number;
  /** Cuándo dejó de trabajar; con él se congela la duración de un turno terminado. */
  fin: number | null;
  respuesta: RespuestaAgente | null;
  motivo: string | null;
}

/** Lo que trae un error de HttpClient con `responseType: 'text'`. */
interface ErrorDePeticion {
  status?: number;
  error?: unknown;
}

/**
 * El texto de un error, en palabras de quien pregunta. Con `responseType: 'text'` el cuerpo llega como
 * cadena (`'{"message":"…"}'`): se lee el `message` y nunca se pinta el JSON. Los textos de 0, 401 y 403
 * son de esta pantalla; los demás los escribe la API sin nombres de campo.
 */
export function motivoDelError(e: ErrorDePeticion | null | undefined): string {
  const status = Number(e?.status ?? 0);
  if (!status) return 'No hubo respuesta. Revisa la conexión y vuelve a preguntar.';
  if (status === 401) return 'Tu sesión venció. Vuelve a entrar.';
  if (status === 403) return 'Tu usuario no tiene la llave de Pregúntale a la Suite.';
  let cuerpo: unknown = e?.error;
  if (typeof cuerpo === 'string') {
    const texto = cuerpo;
    try { cuerpo = JSON.parse(texto); } catch { cuerpo = { message: texto.trim().startsWith('<') ? '' : texto }; }
  }
  const m = (cuerpo as { message?: unknown } | null)?.message;
  const texto = (Array.isArray(m) ? m.join(' · ') : String(m ?? '')).slice(0, 300);
  return texto || 'El agente no pudo atender la pregunta. Intenta de nuevo.';
}

/** El corte por tiempo máximo del pod (15 min) no se arregla reintentando igual. */
export function motivoDelCorte(motivo: string): string {
  return /tiempo máximo/i.test(motivo)
    ? 'Tardó más de 15 min. Acota la pregunta.'
    : 'Se cortó a la mitad. Intenta de nuevo.';
}

/**
 * `[PAS.3.1]` «Pregúntale a la Suite». El historial de la visita vive AQUÍ y no en la pantalla: salir y volver
 * (también por una liga de la propia respuesta) no pierde respuestas que costaron minutos, y una pregunta en
 * curso sigue corriendo. Se pierde al recargar o cerrar la pestaña.
 */
@Injectable({ providedIn: 'root' })
export class AgenteSuiteService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/agent/questions`;

  readonly turnos = signal<Turno[]>([]);
  /** Reloj de la pregunta en curso; sólo avanza mientras hay una. */
  readonly ahora = signal(Date.now());
  readonly pensando = computed(() => this.turnos().some((t) => t.estado === 'pensando'));

  private sub: Subscription | null = null;
  private reloj: ReturnType<typeof setInterval> | null = null;
  private siguienteId = 1;

  /** Al desuscribirse se corta la petición, y la API corta al agente. */
  stream(pregunta: string): Observable<EventoAgente> {
    return new Observable<EventoAgente>((sub) => {
      let consumido = 0;
      const procesar = (texto: string) => {
        const r = leerEventos(texto.slice(consumido));
        consumido += r.consumido;
        for (const e of r.eventos) sub.next(e);
      };
      const peticion = this.http
        .post(this.url, { question: pregunta }, { observe: 'events', responseType: 'text', reportProgress: true })
        .subscribe({
          next: (ev) => {
            if (ev.type === HttpEventType.DownloadProgress) procesar((ev as { partialText?: string }).partialText ?? '');
            else if (ev.type === HttpEventType.Response) {
              procesar(ev.body ?? '');
              sub.complete();
            }
          },
          error: (e) => sub.error(e),
        });
      return () => peticion.unsubscribe();
    });
  }

  /** Devuelve false si ya hay una pregunta en curso (el pod atiende pocas a la vez). */
  preguntar(pregunta: string): boolean {
    const texto = pregunta.trim();
    if (!texto || this.pensando()) return false;
    const id = this.siguienteId++;
    // Se marca «pensando» ANTES de la petición: un segundo Enter ya no envía otra.
    this.turnos.update((ts) => [
      { id, pregunta: texto, pasos: [], estado: 'pensando', inicio: Date.now(), fin: null, respuesta: null, motivo: null },
      ...ts,
    ]);
    this.ahora.set(Date.now());
    this.reloj = setInterval(() => this.ahora.set(Date.now()), 1000);

    this.sub = this.stream(texto).subscribe({
      next: (ev) => {
        if (ev.tipo === 'paso') this.cambiar(id, (t) => ({ ...t, pasos: [...t.pasos, ev.texto] }));
        else if (ev.tipo === 'respuesta') {
          const d = ev.datos;
          const conTexto = d.ok && !!d.respuesta?.trim();
          this.cambiar(id, (t) => ({
            ...t,
            fin: Date.now(),
            respuesta: d,
            estado: conTexto ? 'lista' : 'fallo',
            motivo: conTexto ? null : 'El agente no terminó. Reformula la pregunta o intenta de nuevo.',
          }));
        } else if (ev.tipo === 'error') {
          this.cambiar(id, (t) => ({ ...t, fin: Date.now(), estado: 'fallo', motivo: motivoDelCorte(ev.motivo) }));
        }
      },
      error: (e) => {
        this.cambiar(id, (t) => ({ ...t, fin: Date.now(), estado: 'fallo', motivo: motivoDelError(e) }));
        this.terminar();
      },
      complete: () => {
        // Si el stream cerró sin respuesta, no se queda «trabajando» para siempre.
        this.cambiar(id, (t) =>
          t.estado === 'pensando' ? { ...t, fin: Date.now(), estado: 'fallo', motivo: 'Se cortó a la mitad. Intenta de nuevo.' } : t,
        );
        this.terminar();
      },
    });
    return true;
  }

  /** La misma pregunta otra vez; el turno fallido se quita para no dejar dos copias. */
  reintentar(t: Turno): void {
    if (this.pensando()) return;
    this.turnos.update((ts) => ts.filter((x) => x.id !== t.id));
    this.preguntar(t.pregunta);
  }

  detener(): void {
    if (!this.sub) return;
    this.sub.unsubscribe();
    const fin = Date.now();
    this.turnos.update((ts) => ts.map((t) => (t.estado === 'pensando' ? { ...t, estado: 'detenida' as const, fin } : t)));
    this.terminar();
  }

  private cambiar(id: number, f: (t: Turno) => Turno): void {
    this.turnos.update((ts) => ts.map((t) => (t.id === id ? f(t) : t)));
  }

  private terminar(): void {
    if (this.reloj) clearInterval(this.reloj);
    this.reloj = null;
    this.sub = null;
  }
}
