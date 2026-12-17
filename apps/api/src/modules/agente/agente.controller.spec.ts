import 'reflect-metadata';
import { SIN_GOD_MODE_KEY, Permission } from '@megadulces/platform-core';
import { AgenteController } from './agente.controller';

/**
 * ⛔ `[PAS.2.1]` El agente lee TODO prod (nómina y banco incluidos). Si el endpoint aceptara el atajo de
 * administrador, los 7 superadmin y los admin entrarían sin que nadie les diera la llave (D1 de ADR-137).
 * Se prueba por la metadata que lee `RolesGuard`, no por el comentario.
 */
describe('[PAS.2.1] Pregúntale a la Suite no se abre por rol de administrador', () => {
  const handler = AgenteController.prototype.preguntar;

  it('el endpoint lleva @SinGodMode()', () => {
    expect(Reflect.getMetadata(SIN_GOD_MODE_KEY, handler)).toBe(true);
  });

  it('y exige la llave propia, no otra', () => {
    const claves = Reflect.getMetadataKeys(handler)
      .map((k) => Reflect.getMetadata(k, handler))
      .flat()
      .filter((v) => typeof v === 'string');
    expect(claves).toContain(Permission.PLATFORM_AGENTE_PREGUNTAR);
  });

  it('⛔ NEGATIVA: un handler sin el decorador no trae la marca (la prueba sí puede dar rojo)', () => {
    class Otro { metodo() { return 1; } }
    expect(Reflect.getMetadata(SIN_GOD_MODE_KEY, Otro.prototype.metodo)).toBeUndefined();
  });
});
