import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { PermissionsService } from '@megadulces/ui-web/campo';
import { environment } from '../../environments/environment';

export interface Persona { username: string; rol?: string; role_name?: string; permissions?: Record<string, boolean>; exp?: number }

const CLAVE = 'ruta.sesion';
const ESPERA_MS = 15_000;

/** Lo que trae escrito el pase de entrada. `null` si no se puede leer. */
export function leerPase(token: string): Persona | null {
  try {
    const b = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const p = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b), (c) => c.charCodeAt(0)))) as Persona;
    return typeof p?.username === 'string' ? p : null;
  } catch { return null; }
}

/**
 * [RD.CAJA.9] Quién está usando el equipo. La sesión se guarda en él y NO se cierra sola: en la calle, sin señal, ya no se
 * podría volver a entrar. Vencida, se sigue vendiendo; lo que no se puede es respaldar, y la caja lo dice.
 */
@Injectable({ providedIn: 'root' })
export class SesionService {
  private readonly http = inject(HttpClient);
  private readonly permisos = inject(PermissionsService);
  readonly token = signal<string | null>(null);
  readonly user = signal<Persona | null>(null);
  readonly vence = computed(() => { const e = this.user()?.exp; return e ? new Date(e * 1000) : null; });

  constructor() {
    let t: string | null = null;
    try { t = localStorage.getItem(CLAVE); } catch { /* sin almacenamiento: hay que entrar cada vez */ }
    if (t) this.poner(t);
  }

  /** Entrar otra vez con una sesión abierta la reemplaza sólo si el servidor contesta que sí. */
  async entrar(username: string, password: string): Promise<void> {
    const r = await firstValueFrom(this.http.post<{ access_token: string }>(environment.apiUrl + '/auth-mt/login', { tenant_slug: 'mega_dulces', username, password }).pipe(timeout(ESPERA_MS)));
    if (!this.poner(r.access_token)) throw new Error('pase ilegible');
    try { localStorage.setItem(CLAVE, r.access_token); } catch { /* se pide otra vez al prender */ }
  }

  /** Sólo olvida a la persona. Lo vendido sigue en el libro del equipo. */
  salir(): void {
    this.token.set(null); this.user.set(null); this.permisos.clear();
    try { localStorage.removeItem(CLAVE); } catch { /* nada que borrar */ }
  }

  private poner(token: string): boolean {
    const p = leerPase(token);
    if (!p) return false;
    this.token.set(token); this.user.set(p);
    this.permisos.load(p.permissions, p.rol || p.role_name);
    return true;
  }
}
