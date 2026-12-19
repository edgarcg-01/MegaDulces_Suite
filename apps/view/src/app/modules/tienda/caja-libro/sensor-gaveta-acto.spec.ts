import { createHash, randomUUID } from 'node:crypto';
import { problemasDelEvento, type ExcepcionCaja, type ExcepcionesCajera } from '@megadulces/contracts/pos/protocolo-caja';
import { AlmacenEnMemoria, LibroCaja } from './libro-caja';
import { actoSensorGaveta } from './actos-caja';
import { textoDelActo, totalExcepciones } from './excepciones-caja.service';

/**
 * `[PDV.SEG]` G3 — «Sensor caído» va al libro de la caja y lo ve la encargada. Con el sensor caído, abrir la gaveta con la
 * llave no deja rastro (R7): la encargada tiene que saber desde cuándo esa caja no ve su gaveta.
 */
function libro() {
  return new LibroCaja(new AlmacenEnMemoria(), {
    sha256: async (t) => createHash('sha256').update(t, 'utf8').digest('hex'),
    uuid: randomUUID, ahora: () => new Date('2026-12-18T12:00:00-06:00'),
    candado: (_n, fn) => fn(), subir: async () => { throw new Error('sin red'); },
  });
}

const excepcion = (o: Partial<ExcepcionCaja>): ExcepcionCaja => ({
  warehouse_code: '04', actor: 'ANA', practica: true, kind: 'gaveta_sensor', occurred_at: '2026-12-18T18:00:00.000Z',
  folio: null, motivo: 'no_confirma', accion: null, correccion_inmediata: false, producto: null, importe_con_impuestos: null, ...o,
});

const cajera = (o: Partial<ExcepcionesCajera> = {}): ExcepcionesCajera => ({
  warehouse_code: '04', actor: 'ANA', nombre: 'Ana', practica: true, tickets: 2, vendido_con_impuestos: 150,
  renglones_quitados: 0, quitado_con_impuestos: 0, correcciones_inmediatas: 0, tickets_cancelados: 0, cancelado_con_impuestos: 0,
  gaveta_aperturas: 0, gaveta_sin_orden: 0, retiros: 0, retirado: 0, ultimo_evento: '2026-12-18T18:00:00.000Z', ...o,
});

describe('[PDV.SEG] G3 el sensor de la gaveta en el libro', () => {
  it('el acto se sella, pasa la validación de la central y dice que es práctica', async () => {
    const l = libro();
    await l.registrada('04', 'Caja 1');
    for (const a of [actoSensorGaveta('ANA', 'caido', 'calibracion'), actoSensorGaveta('ANA', 'caido', 'declarado'), actoSensorGaveta('ANA', 'restablecido')]) {
      const ev = await l.anotar(a);
      expect(problemasDelEvento(ev)).toEqual([]);
      expect(ev.kind).toBe('gaveta_sensor');
      expect(ev.payload['practica']).toBe(true);
    }
  });

  it('«caido» lleva su causa; «restablecido» no lleva causa', () => {
    expect(actoSensorGaveta('ANA', 'caido', 'no_confirma').payload).toEqual({ practica: true, estado: 'caido', causa: 'no_confirma' });
    expect(actoSensorGaveta('ANA', 'restablecido', 'no_confirma').payload).toEqual({ practica: true, estado: 'restablecido' });
  });

  it('NEGATIVA: un tipo que el protocolo no conoce sigue sin pasar la validación', async () => {
    const l = libro();
    await l.registrada('04', 'Caja 1');
    const ev = await l.anotar(actoSensorGaveta('ANA', 'caido', 'calibracion'));
    expect(problemasDelEvento({ ...ev, kind: 'gaveta_sensor_x' })).toContain('tipo de evento desconocido (gaveta_sensor_x)');
  });

  it('la encargada lo lee con sus palabras, según la causa', () => {
    expect(textoDelActo(excepcion({ motivo: 'no_confirma' }))).toBe('La gaveta se abrió dos veces sin que el sensor avisara: sin sensor desde aquí');
    expect(textoDelActo(excepcion({ motivo: 'declarado' }))).toBe('Dijo que la gaveta estaba cerrada y el sensor decía abierta: sin sensor desde aquí');
    expect(textoDelActo(excepcion({ motivo: 'calibracion' }))).toBe('La gaveta se conectó sin sensor: no se ve si la abren');
  });

  it('cuenta como excepción de la cajera; ausente es ninguna', () => {
    expect(totalExcepciones(cajera({ gaveta_sensor_caido: 2 }))).toBe(2);
    expect(totalExcepciones(cajera())).toBe(0);
  });
});
