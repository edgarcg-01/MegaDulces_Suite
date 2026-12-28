import { Injectable, inject } from '@angular/core';
import { HapticService } from '../../../core/services/haptic.service';
import { SENALES, type TipoDeSenal } from '../pages/conteo-senal';

/**
 * `[ICR.8E.22]` El sonido y la vibración del inventario, una sola pieza para Contar y Recontar (ley 9). Cada señal suena
 * y vibra distinto (`conteo-senal.ts`): reconocido · anotado · pregunta · error. En la app nativa vibra
 * `@capacitor/haptics` (iOS no tiene `navigator.vibrate`).
 */
@Injectable({ providedIn: 'root' })
export class SenalDeConteoService {
  private readonly haptic = inject(HapticService);
  private audio: AudioContext | null = null;

  dar(tipo: TipoDeSenal): void {
    const s = SENALES[tipo];
    try { if (navigator.vibrate) navigator.vibrate(s.vibrar); } catch { /* sin vibración web */ }
    if (s.haptic === 'light' || s.haptic === 'medium') void this.haptic.impact(s.haptic);
    else void this.haptic.notification(s.haptic);
    try {
      const Ctx = window.AudioContext;
      if (!Ctx) return;
      this.audio ??= new Ctx();
      const ctx = this.audio;
      let t = ctx.currentTime;
      for (const [hz, ms] of s.tonos) {
        const osc = ctx.createOscillator();
        const vol = ctx.createGain();
        osc.frequency.value = hz;
        vol.gain.setValueAtTime(0.08, t);
        vol.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
        osc.connect(vol).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + ms / 1000 + 0.01);
        t += ms / 1000 + 0.03;
      }
    } catch { /* sin audio: queda la vibración y lo visual */ }
  }
}
