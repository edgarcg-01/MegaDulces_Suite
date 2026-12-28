/**
 * `[ICR.8E.22]` Mientras alguien trabaja con el teléfono en la mano, la pantalla no se apaga sola (Screen Wake Lock). Una
 * sola pieza para Contar y Recontar. En La Piedad (8-dic) casi la mitad de las pausas de 2 a 10 min tenían dentro una
 * pantalla apagada o una salida de la app. Sin soporte o sin permiso no pasa nada: se trabaja igual.
 *
 * El navegador la suelta solo cuando la app pasa atrás: quien la usa vuelve a pedirla al regresar.
 */
interface Candado {
  release(): Promise<void>;
  addEventListener?(t: string, f: () => void): void;
}

export class PantallaEncendida {
  private candado: Candado | null = null;

  async mantener(): Promise<void> {
    try {
      const wl = (navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<Candado> } }).wakeLock;
      if (!wl || document.visibilityState !== 'visible' || this.candado) return;
      const c = await wl.request('screen');
      this.candado = c;
      c.addEventListener?.('release', () => { if (this.candado === c) this.candado = null; });
    } catch { /* sin soporte o sin permiso */ }
  }

  soltar(): void {
    const c = this.candado;
    this.candado = null;
    try { void c?.release(); } catch { /* ya suelto */ }
  }
}
