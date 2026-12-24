import { firstValueFrom, type Observable } from 'rxjs';
import type { Paso } from './hoy-formato';

/**
 * Fase RH · `[RH.17.7]` (D2 de R2) — el «Deshacer» de Reclutamiento, en UNA pieza que usan «Hoy» y la ficha del
 * candidato (ley 9). Antes vivía dentro de `rh-reclutamiento-hoy.component.ts`.
 *
 * Una respuesta se ve aplicada al instante y se GUARDA a los `ms` (5 s), o antes si se contesta otra, se sale o se
 * cierra la pestaña. Mientras, `cancelar()` la regresa sin que nada haya llegado al servidor. Esta clase sólo lleva el
 * reloj y lo pendiente; QUÉ se guarda lo decide `planDe` (`hoy-formato.ts`) y CÓMO se manda, `ejecutarPlan`.
 */
export class GuardadoDiferido<T> {
  private pendienteDe: { dato: T; timer: ReturnType<typeof setTimeout> } | null = null;

  constructor(private readonly ms: number) {}

  /** Deja `dato` por guardar; al vencer el plazo llama a `alVencer`. Lo que hubiera pendiente se debe guardar ANTES. */
  programar(dato: T, alVencer: () => void): void {
    if (this.pendienteDe) clearTimeout(this.pendienteDe.timer);
    this.pendienteDe = { dato, timer: setTimeout(alVencer, this.ms) };
  }

  /** Lo pendiente, sin tocarlo (o null). */
  pendiente(): T | null { return this.pendienteDe?.dato ?? null; }

  /** Saca lo pendiente y apaga el reloj: lo usa tanto «Deshacer» como «guardar ya». */
  tomar(): T | null {
    const p = this.pendienteDe;
    if (!p) return null;
    clearTimeout(p.timer);
    this.pendienteDe = null;
    return p.dato;
  }
}

/** Un paso del plan falló: `hechos` dice cuántos sí quedaron antes (para avisar «una parte sí quedó»). */
export class FalloDePlan extends Error {
  constructor(readonly causa: unknown, readonly hechos: number) { super('fallo-de-plan'); }
}

/** Lo mínimo del servicio que hace falta para mandar un plan. */
export interface EjecutorDePlan {
  evento(id: string, cuerpo: Extract<Paso, { tipo: 'evento' }>['cuerpo']): Observable<unknown>;
  moverEtapa(id: string, stage: Extract<Paso, { tipo: 'etapa' }>['stage'], confirm?: boolean): Observable<unknown>;
}

/** Manda los pasos EN ORDEN (si uno falla, los anteriores ya quedaron). Lanza `FalloDePlan` con lo que sí se hizo. */
export async function ejecutarPlan(api: EjecutorDePlan, id: string, plan: Paso[]): Promise<void> {
  let hechos = 0;
  try {
    for (const paso of plan) {
      if (paso.tipo === 'evento') await firstValueFrom(api.evento(id, paso.cuerpo));
      else await firstValueFrom(api.moverEtapa(id, paso.stage, paso.confirm === true));
      hechos += 1;
    }
  } catch (e) {
    throw new FalloDePlan(e, hechos);
  }
}
