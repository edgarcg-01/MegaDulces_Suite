import 'reflect-metadata';

import { FinanceExpenseProofsModule } from '../finance-expense-proofs.module';
import { KeplerGastoCancelacionAdapter } from '../comprobacion-kepler/kepler-gasto-cancelacion.adapter';
import { CancelacionSolicitudService } from './cancelacion-solicitud.service';

/**
 * `[PGP.265]` R1 C2b — el adaptador que cancela el gasto llega al servicio. Es opcional (sin él, autorizar dice «cancélalo
 * en Kepler»), así que si el módulo no lo provee Nest inyecta `undefined` y la función queda apagada EN SILENCIO: esto lo
 * frena. Vitest no emite `design:paramtypes` (#414): el grafo se lee del módulo y de la metadata de `@Optional`.
 */
const meta = <T>(clave: string, objetivo: unknown): T[] => (Reflect.getMetadata(clave, objetivo as object) as T[] | undefined) ?? [];

describe('[PGP.265] el módulo le da al servicio el adaptador que cancela el gasto', () => {
  it('el módulo provee KeplerGastoCancelacionAdapter (una sola instancia, con su pozo de conexiones)', () => {
    expect(meta('providers', FinanceExpenseProofsModule)).toContain(KeplerGastoCancelacionAdapter);
    expect(meta('providers', FinanceExpenseProofsModule).filter((p) => p === KeplerGastoCancelacionAdapter)).toHaveLength(1);
  });

  it('el adaptador es el sexto parámetro del servicio y es opcional: sin él, el servicio arranca y dice que se cancele en Kepler', () => {
    expect(CancelacionSolicitudService.length).toBe(6);
    expect(meta<number>('optional:paramtypes', CancelacionSolicitudService)).toContain(5);
  });

  it('PRUEBA NEGATIVA: un módulo sin el adaptador no lo tiene (la comprobación de arriba sí mira)', () => {
    class SinAdaptador {}
    Reflect.defineMetadata('providers', [CancelacionSolicitudService], SinAdaptador);
    expect(meta('providers', SinAdaptador)).not.toContain(KeplerGastoCancelacionAdapter);
  });
});
