/**
 * `[ECA.11]` R0 — Lo único de `@megadulces/platform-core` que el escritor de la nota usa: la conexión por servidor, el
 * contador de folios, la contabilidad de Kepler (póliza, `kdc126`, `kdxg`) y el ayudante que clona filas. El ensayo
 * empaquetado apunta el alias aquí y no al barril, que trae media API. ⚠️ Si falta una línea el paquete sale SIN esas
 * funciones y sin una advertencia (esbuild no sabe si un import de TS es un tipo): el ensayo local lo corre entero.
 */
// `kepler-servidor` re-exporta el contador de folios (`kepler-folio`).
export * from '../../../libs/platform-core/src/lib/kepler/kepler-servidor';
export * from '../../../libs/platform-core/src/lib/kepler/kepler-contable';
export * from '../../../libs/platform-core/src/lib/kepler/kepler-filas';
