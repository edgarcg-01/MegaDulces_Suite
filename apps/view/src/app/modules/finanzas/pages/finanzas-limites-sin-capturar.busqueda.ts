import { warehouseName } from '@megadulces/contracts';
import type { ClienteSinLimite } from '@megadulces/contracts';

/**
 * `[GP.A.3.e]` El texto buscable de una fila de «Sin límite».
 *
 * Vive fuera del componente a propósito, por dos razones:
 *
 * 1. **Se puede probar.** Un archivo con `@Component` arrastra los ayudantes de decoradores que el
 *    transpilador inyecta, y hoy ese paquete no está ni en `node_modules` ni en el lockfile: todo
 *    spec que importe un componente de `apps/view` muere al resolver el import, el mío y los que ya
 *    existían. Una función pura en su propio archivo se prueba igual en cualquiera de los dos casos.
 * 2. ⛔ **El filtro es el canónico, no uno propio** (`coincideMultiToken`, `[BU.6]`). Su
 *    documentación pide que **quien llama arme el texto con todas las formas del dato**, y eso es
 *    justo lo que hace esta función — no es un primitivo nuevo (ADR-056), es el argumento del que sí.
 */
export function textoBuscable(f: ClienteSinLimite): string {
  // ⛔ La sucursal va en sus DOS escrituras: con el código se busca en Kepler, y el nombre es lo
  // único que la persona conoce («pedro huerta», no «07»).
  return [f.cliente, f.nombre ?? '', f.sucursal, warehouseName(f.sucursal)].join(' ');
}
