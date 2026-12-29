/**
 * ⭐ `[ICR.8E.18]` (Edgar, pre-captura de 8 Esquinas, 2026-12-27) **Al teclear el SKU, el quinto número lo mete solo.**
 *
 * Medido en el catálogo el 2026-12-28: 10,287 de los 10,303 SKU tienen cinco números, y ninguno es el principio de otro
 * más largo. Por eso, con el botón «SKU» encendido, cinco números ya son un producto: no hace falta otra tecla.
 *
 * ⛔ El lector escribe en el MISMO campo. Un código de barras pasa por sus primeros cinco números en milésimas, y uno de
 * cada diez grupos de cinco es un SKU: sin la pausa, el teléfono abriría un producto que nadie tiene en la mano. La pausa
 * se reinicia con cada tecla, así que el lector siempre llega completo.
 */
export const DIGITOS_DEL_SKU = 5;
/** El teléfono conoce ese SKU: una pausa corta. */
export const PAUSA_CONOCIDO_MS = 350;
/** No lo conoce (otro folio, un SKU de seis): se espera más por si sigue escribiendo, y se pregunta al servidor. */
export const PAUSA_DESCONOCIDO_MS = 900;

export class SkuTecleado {
  private espera: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly loConoce: (sku: string) => boolean,
    private readonly entrar: (sku: string) => void,
  ) {}

  /** Cada cambio del campo. `conTeclado`: el botón «SKU» está encendido; con el lector o buscando por nombre, nada entra solo. */
  cambio(texto: string, conTeclado: boolean): void {
    this.soltar();
    const sku = texto.trim();
    if (!conTeclado || sku.length !== DIGITOS_DEL_SKU || !/^[0-9]+$/.test(sku)) return;
    this.espera = setTimeout(() => {
      this.espera = null;
      this.entrar(sku);
    }, this.loConoce(sku) ? PAUSA_CONOCIDO_MS : PAUSA_DESCONOCIDO_MS);
  }

  soltar(): void {
    if (this.espera) clearTimeout(this.espera);
    this.espera = null;
  }
}
