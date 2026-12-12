/**
 * `[AUD-UI.10]` — **El resumen de la cartera de clientes, sobre TODAS las fichas.**
 *
 * Nace porque la tira de cifras de `/comercial/customers` las calculaba en el navegador, sobre las
 * filas que el listado alcanzaba a traer. Y el listado **topa en 200** (`Math.min(200, …)`), aunque
 * la pantalla pidiera 9999: medido en prod el 2026-12-12, publicaba **200 de 2,050 fichas** y un
 * «Crédito asignado» de **$20,000** donde la cartera suma **$315,000** — uno de cada dieciséis pesos.
 *
 * ⛔ Por eso estas cifras **no se derivan de una página**: las cuenta el servidor sobre el universo
 * entero, en una sola consulta, y cada una viaja con el universo del que salió.
 */

/** Una cifra de la tira, con el universo sobre el que se contó. */
export interface CifraDeCartera {
  /** Cuántas fichas cumplen. */
  valor: number;
  /** Sobre cuántas se contó. Es lo que vuelve comparable al número, y lo que la pantalla rotula. */
  de: number;
}

export interface ResumenDeCartera {
  /** Fichas vivas, activas y no activas. Es el universo de todo lo demás. */
  fichas: number;
  /** Activas: el universo de las tres cifras siguientes. */
  activas: number;
  /** Activas con ruta de reparto asignada. */
  con_ruta: CifraDeCartera;
  /** Activas enlazadas a una tienda de Trade. */
  con_tienda: CifraDeCartera;
  /**
   * Suma de los límites de crédito de las fichas activas, **en pesos mexicanos y sin impuestos**:
   * un límite es un tope de saldo, no un importe facturado (ley 2).
   */
  credito_asignado: number;
  /** La moneda viaja con el monto, nunca se supone. */
  credito_moneda: 'MXN';
  /** Cuándo se contó, para que la pantalla pueda decir la edad del dato. */
  medido_en: string;
}

/** Un día de la serie de altas. Los días sin altas vienen en cero: la serie no tiene huecos. */
export interface AltaPorDia {
  dia: string;
  altas: number;
}
