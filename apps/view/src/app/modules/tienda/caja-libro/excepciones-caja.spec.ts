/**
 * `[PDV.VAL]` V1 — Cómo se lee cada excepción en Arqueos por cajera y a qué renglón pertenece. Los textos esperados están
 * escritos a mano con el vocabulario de pantalla (sin claves técnicas: «sin_orden» nunca llega a la pantalla).
 */
import type { ExcepcionCaja, ExcepcionesCajera } from '@megadulces/contracts/pos/protocolo-caja';
import { actosDe, claveCajera, textoDelActo, totalExcepciones } from './excepciones-caja.service';

const acto = (o: Partial<ExcepcionCaja>): ExcepcionCaja => ({
  warehouse_code: '04', actor: 'ANA', practica: true, kind: 'renglon_quitado', occurred_at: '2026-12-15T15:20:00.000Z',
  folio: 'P-000001', motivo: 'Cliente ya no lo quiere', accion: 'quitar', correccion_inmediata: false, producto: 'Paleta de cajeta',
  importe_con_impuestos: 37.5, ...o,
});

const cajera = (o: Partial<ExcepcionesCajera> = {}): ExcepcionesCajera => ({
  warehouse_code: '04', actor: 'ANA', nombre: 'Ana', practica: true, tickets: 2, vendido_con_impuestos: 150,
  renglones_quitados: 2, quitado_con_impuestos: 50, correcciones_inmediatas: 1, tickets_cancelados: 1, cancelado_con_impuestos: 40,
  gaveta_aperturas: 2, gaveta_sin_orden: 1, retiros: 1, retirado: 2000, ultimo_evento: '2026-12-15T18:00:00.000Z', ...o,
});

describe('[PDV.VAL] excepciones de la caja en pantalla', () => {
  it('cada acto en una línea, con las palabras de la encargada', () => {
    expect(textoDelActo(acto({}))).toBe('Quitó Paleta de cajeta · Cliente ya no lo quiere · ticket P-000001');
    expect(textoDelActo(acto({ accion: 'bajar' }))).toBe('Bajó uno de Paleta de cajeta · Cliente ya no lo quiere · ticket P-000001');
    expect(textoDelActo(acto({ correccion_inmediata: true, motivo: 'Corrección inmediata' })))
      .toBe('Quitó Paleta de cajeta · corrección en 15 s, sin supervisor · ticket P-000001');
    expect(textoDelActo(acto({ kind: 'ticket_cancelado', motivo: 'Cliente se retiró', folio: 'P-000002' })))
      .toBe('Canceló el ticket · Cliente se retiró · ticket P-000002');
    expect(textoDelActo(acto({ kind: 'gaveta_abierta', motivo: null, folio: null, producto: null, importe_con_impuestos: null })))
      .toBe('Abrió la gaveta a mano, sin cobrar ni retirar');
  });

  it('sin folio ni producto no inventa nada', () => {
    expect(textoDelActo(acto({ folio: null, producto: null }))).toBe('Quitó un producto · Cliente ya no lo quiere');
  });

  it('los actos van con su cajera: otra sucursal o el mismo nombre en real no se mezclan', () => {
    const todos = [
      acto({}),
      acto({ warehouse_code: '01' }),
      acto({ practica: false }),
      acto({ actor: 'BETO' }),
      acto({ kind: 'gaveta_abierta' }),
    ];
    expect(actosDe(cajera(), todos)).toEqual([todos[0], todos[4]]);
    expect(claveCajera(cajera())).not.toBe(claveCajera(cajera({ practica: false })));
  });

  it('el total de excepciones suma quitados, correcciones, cancelados y gaveta a mano; no los retiros', () => {
    expect(totalExcepciones(cajera())).toBe(2 + 1 + 1 + 1);
  });
});
