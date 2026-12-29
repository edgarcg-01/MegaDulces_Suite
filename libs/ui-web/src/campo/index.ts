/**
 * [RD.CAJA.9] Lo que comparten las apps de la calle (la del vendedor y la de Ruta Directa): si hay señal, qué permisos trae
 * la persona y la copia de precios para trabajar sin red. Una app no puede importar de otra; por eso vive aquí.
 */
export * from './sin-senal';
export * from './mx-date';
export * from './connectivity.service';
export * from './permissions.service';
export * from './checador-precios';
export * from './copia-de-precios';
