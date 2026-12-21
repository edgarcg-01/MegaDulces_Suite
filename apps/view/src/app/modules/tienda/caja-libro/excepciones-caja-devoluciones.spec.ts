/**
 * `[PDV.SEG]` S15 — Devoluciones y copias impresas en Arqueos por cajera. Los textos esperados están escritos a mano con el
 * vocabulario de pantalla.
 */
import type { ExcepcionCaja, ExcepcionesCajera } from '@megadulces/contracts/pos/protocolo-caja';
import { textoDelActo, totalExcepciones } from './excepciones-caja.service';

const acto = (o: Partial<ExcepcionCaja>): ExcepcionCaja => ({
  warehouse_code: '04', actor: 'ANA', practica: true, kind: 'ticket_devuelto', occurred_at: '2026-12-21T15:20:00.000Z',
  folio: 'P-000007', motivo: 'El cliente lo regresa', accion: null, correccion_inmediata: false, producto: null,
  importe_con_impuestos: 22.5, ...o,
});

const cajera = (o: Partial<ExcepcionesCajera> = {}): ExcepcionesCajera => ({
  warehouse_code: '04', actor: 'ANA', nombre: 'Ana', practica: true, tickets: 2, vendido_con_impuestos: 150,
  renglones_quitados: 0, quitado_con_impuestos: 0, correcciones_inmediatas: 0, tickets_cancelados: 0, cancelado_con_impuestos: 0,
  gaveta_aperturas: 0, gaveta_sin_orden: 0, retiros: 0, retirado: 0, ultimo_evento: '2026-12-21T18:00:00.000Z', ...o,
});

describe('[PDV.SEG] S15 devoluciones y copias en las excepciones', () => {
  it('la devolución y la copia, en una línea con las palabras de la encargada', () => {
    expect(textoDelActo(acto({}))).toBe('Devolvió el ticket · El cliente lo regresa · ticket P-000007');
    expect(textoDelActo(acto({ kind: 'ticket_impreso', motivo: null, importe_con_impuestos: null, copia: 2 })))
      .toBe('Imprimió la copia 2 · ticket P-000007');
  });

  it('cuentan como excepción de la cajera; sin ellas, la cuenta no cambia', () => {
    expect(totalExcepciones(cajera())).toBe(0);
    expect(totalExcepciones(cajera({ tickets_devueltos: 1, devuelto_con_impuestos: 22.5, reimpresiones: 3 }))).toBe(4);
  });
});
