/**
 * `[CC.40]` Lo único de `@megadulces/platform-core` que necesitan los scripts de esta carpeta. El empaquetador
 * resuelve el barril a este archivo para no arrastrar NestJS, Knex y el resto de la librería a un `.cjs`
 * que corre con `node` pelón en un contenedor de `md`.
 */
export * from '../../../libs/platform-core/src/lib/kepler/kepler-folio';
export * from '../../../libs/platform-core/src/lib/kepler/cliente/lzo1x';
export * from '../../../libs/platform-core/src/lib/kepler/cliente/mensaje';
export * from '../../../libs/platform-core/src/lib/kepler/cliente/conexion';
export * from '../../../libs/platform-core/src/lib/kepler/cliente/formulario';
export * from '../../../libs/platform-core/src/lib/kepler/cliente/consultas';
