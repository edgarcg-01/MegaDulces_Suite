/** [RD.CAJA.1] Vive en `libs/ui-web/src/caja/formas-de-pago.ts`: la usan la caja de tienda y la de ruta. Aquí sólo se reenvía. */
export {
  FORMAS_DE_PAGO,
  formaPorTecla,
  formaPorCodigo,
  formaPorEtiqueta,
  normalizarReferencia,
  errorReferencia,
} from '@megadulces/ui-web/caja';
export type {
  CodigoForma,
  EtiquetaForma,
  TeclaForma,
  FormaDePago,
} from '@megadulces/ui-web/caja';
