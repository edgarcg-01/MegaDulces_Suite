import * as contratos from '@megadulces/contracts';
import * as bancos from '../bank/estado-de-cuenta/motor-de-categoria';
import { armarRespuesta } from './cortes-sucursales.engine';
import { llegadaDelCorte } from './llegada-del-corte';

/**
 * `[CSU.49]` Bancos y Cortes medían lo mismo con dos reglas: 5 días hábiles y 3 corridos. Este candado cuida que sea UNA:
 * si alguien vuelve a escribir el plazo o la cuenta de días en uno de los dos lados, se pone en rojo.
 */
describe('[CSU.49] el plazo de captura es uno solo', () => {
  it('Bancos usa la función y el plazo de contracts, no una copia', () => {
    expect(bancos.diasHabiles).toBe(contratos.diasHabiles);
    expect(bancos.PLAZO_DE_CAPTURA).toBe(contratos.PLAZO_DE_CAPTURA);
  });
  it('la respuesta de Cortes publica ese mismo plazo', () => {
    expect(armarRespuesta([], {}, { from: '2026-12-01', to: '2026-12-15' }).plazo_cobro_dias).toBe(bancos.PLAZO_DE_CAPTURA);
  });
  it('la edad de un corte sin capturar va en días hábiles: del viernes 11 al martes 15 son 2, no 4', () => {
    expect(llegadaDelCorte({ monto: 100, fecha: '2026-12-11' }, [], '2026-12-15')).toMatchObject({ estado: 'sin_deposito', edad_dias: 2 });
  });
});
