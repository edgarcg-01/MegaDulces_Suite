/**
 * `[CB.112]` Lo único de `@megadulces/platform-core` que usan los escritores de la solicitud y del pago: la conexión por
 * servidor (con el contador de folios), la contabilidad y el ayudante que clona filas. No al barril: trae media API.
 * Es la unión de `../ensayo-solicitud-gasto/platform-core-minimo.ts` y `../ensayo-pago-kepler/platform-core-minimo.ts`.
 */
export * from '../../../libs/platform-core/src/lib/kepler/kepler-servidor';
export * from '../../../libs/platform-core/src/lib/kepler/kepler-contable';
export * from '../../../libs/platform-core/src/lib/kepler/kepler-filas';
