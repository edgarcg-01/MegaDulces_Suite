/**
 * `[PQ.97]` C2 — Lo que la API guarda unos minutos (D10): «En curso» tarda segundos y la regla pide medio segundo.
 *
 * Las reglas, las mismas que ya usa Temporadas para sus candidatos (`temporadas.service.ts`):
 *  · Se guarda por llave; la llave la arma quien llama, con la empresa, la temporada-año y lo que cambia su cálculo.
 *  · Lo guardado caduca a los `ttlMs`.
 *  · Un cálculo que falla no se guarda; quien calcula puede decir además «no lo guardes» (si las fechas cambiaron
 *    mientras calculaba, lo calculado puede ser de cualquiera de las dos).
 *  · Dos consultas iguales al mismo tiempo calculan UNA vez: la segunda espera a la primera (son segundos de base).
 *  · Al guardar se borra lo viejo del mismo grupo (la misma temporada-año con otra llave), y nunca pasa de `max`.
 * Pura salvo el reloj, que se inyecta para probarla.
 */

export interface Guardado<T> {
  readonly valor: T;
  readonly at: number;
}

export class GuardaConCaducidad<T> {
  private readonly hechos = new Map<string, Guardado<T>>();
  private readonly enVuelo = new Map<string, Promise<Guardado<T>>>();

  constructor(
    private readonly ttlMs: number,
    private readonly max: number,
    private readonly reloj: () => number = Date.now,
  ) {}

  /** Lo guardado y vigente para esa llave, o lo que se esté calculando para ella, o un cálculo nuevo. */
  obtener(llave: string, calcular: () => Promise<{ readonly valor: T; readonly guardar: boolean }>, grupo?: string): Promise<Guardado<T>> {
    const g = this.hechos.get(llave);
    if (g && this.reloj() - g.at < this.ttlMs) return Promise.resolve(g);
    const yaVa = this.enVuelo.get(llave);
    if (yaVa) return yaVa;
    const p = (async () => {
      try {
        // Siempre después de un turno: si `calcular` truena sin promesa, `finally` no corre antes de anotarlo en vuelo.
        const { valor, guardar } = await Promise.resolve().then(calcular);
        const nuevo: Guardado<T> = { valor, at: this.reloj() };
        if (guardar) this.guardar(llave, nuevo, grupo);
        return nuevo;
      } finally {
        this.enVuelo.delete(llave);
      }
    })();
    this.enVuelo.set(llave, p);
    return p;
  }

  /** Cuántas llaves hay guardadas (para las pruebas y para el registro). */
  get tamano(): number {
    return this.hechos.size;
  }

  private guardar(llave: string, g: Guardado<T>, grupo?: string): void {
    this.hechos.delete(llave);
    if (grupo) for (const k of [...this.hechos.keys()]) if (k.startsWith(grupo)) this.hechos.delete(k);
    while (this.hechos.size > 0 && this.hechos.size >= this.max) this.hechos.delete(this.hechos.keys().next().value as string);
    this.hechos.set(llave, g);
  }
}
