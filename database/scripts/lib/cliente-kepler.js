/**
 * Sólo el protocolo del cliente de Kepler (`libs/platform-core/src/lib/kepler/cliente`), sin el resto de platform-core, que
 * arrastra NestJS. Para los guiones que arman una petición sin mandarla: se le da a jiti como `@megadulces/platform-core`.
 */
const path = require('path');

const REPO = path.resolve(__dirname, '../../..');
const jiti = require(path.join(REPO, 'node_modules/jiti'))(__filename);
const pieza = (n) => jiti(path.join(REPO, 'libs/platform-core/src/lib/kepler/cliente', n));

module.exports = { ...pieza('mensaje.ts'), ...pieza('formulario.ts'), ...pieza('consultas.ts'), comandosXsp: pieza('conexion.ts').comandosXsp };
