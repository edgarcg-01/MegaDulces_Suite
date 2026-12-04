import 'reflect-metadata';
import { ServiceDeskModule } from '@megadulces/service-desk';
import { ServiceDeskNotificationsService } from '@megadulces/service-desk';

/**
 * ⛔ `[OBS.0.3]` — **Lo que se rompe al tocar un constructor de Nest es el ARRANQUE**, y eso no lo ven
 * `nx build`, ni vitest, ni el CI (#414 tiró la API en prod con el CI en verde).
 *
 * Acá se le agregó a `ServiceDeskNotificationsService` su 4ª dependencia, `RemitenteService`, para que el
 * aviso por correo salga firmado con el buzón del área de quien lo provocó. Es la pieza que decide **quién
 * firma un correo que sale de la empresa**, así que su forma de fallar importa:
 *
 *  · va **después** de los dos `@Optional()` que ya existían — una dependencia obligatoria puesta detrás de
 *    una opcional arranca con `undefined` y revienta en la primera consulta, no al arrancar;
 *  · y es ella misma `@Optional()` **a propósito**: sin el proveedor, el correo sale con el remitente
 *    general, que es exactamente lo que hacía antes. Un catálogo de buzones ausente no puede apagar el
 *    único canal de aviso que sale del edificio, que ya estuvo dos meses mudo por otra causa.
 *
 * Se prueba por `design:paramtypes`, que es lo que Nest lee al instanciar.
 */
type Clase = { name: string };

describe('[OBS.0.3] el aviso de Mesa de Servicio sabe de qué buzón sale, y arranca', () => {
  it('el servicio recibe RemitenteService por su CLASE, al final y sin desplazar a los opcionales', () => {
    const tipos = Reflect.getMetadata('design:paramtypes', ServiceDeskNotificationsService) as Clase[] | undefined;
    // Sin `emitDecoratorMetadata` esto vendría vacío y la prueba no mediría nada: se dice.
    expect(
      Array.isArray(tipos) && tipos.length === 4,
      `sin design:paramtypes esta prueba no mide nada (${tipos?.length})`
    ).toBe(true);
    expect(tipos?.map((t) => t?.name)).toEqual([
      'TenantKnexService',
      'Object', // MAILER_PORT: es un token, no una clase
      'Object', // SERVICE_DESK_CHANNEL_PORT: idem
      'RemitenteService',
    ]);
  });

  it('el módulo lo registra como proveedor: si no, el @Optional() lo deja en undefined para siempre', () => {
    const provs = ((Reflect.getMetadata('providers', ServiceDeskModule) ?? []) as Clase[])
      .map((p) => (typeof p === 'function' ? p.name : (p as { provide?: unknown })?.provide))
      .map((n) => (typeof n === 'function' ? (n as Clase).name : String(n)));
    expect(provs).toContain('RemitenteService');
  });
});
