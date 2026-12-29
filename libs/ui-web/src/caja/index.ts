/**
 * [RD.CAJA.1] La caja sin pantalla: precios del ticket, libro que no pierde actos, turno y corte. La usan la caja de tienda
 * (`apps/view`) y la caja de ruta en el handheld (`apps/ruta`). Una app no puede importar de otra; por eso vive aquí.
 */
export * from './caja-motor';
export * from './actos-caja';
export * from './almacen-dexie';
export * from './autorizacion-caja';
export * from './formas-de-pago';
export * from './huella';
export * from './libro-caja';
export * from './limite-gaveta';
export * from './quien-vende';
export * from './retiro-cabe';
export * from './teclas-en-espera';
export * from './ticket-en-curso';
export * from './tickets-del-turno';
export * from './tickets-en-espera';
export * from './token-factura';
export * from './turno-del-libro';
export * from './terminal-de-pago';
export * from './clientes';
export * from './candado';
export * from './linea-de-producto';
