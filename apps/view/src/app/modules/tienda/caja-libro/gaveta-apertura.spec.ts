/**
 * `[PDV.VAL]` V1 — Las aperturas de la gaveta que van al libro, y cuáles son excepción. Los casos están escritos a mano a
 * partir de la regla: sólo cuenta el paso de cerrada a abierta (y la calibración), y una apertura sin orden de la caja
 * en los 3 s anteriores es `sin_orden`.
 */
import { createHash, randomUUID } from 'node:crypto';
import { problemasDelEvento } from '@megadulces/contracts/pos/protocolo-caja';
import { aperturaDeGaveta, VENTANA_ORDEN_GAVETA_MS } from '../caja-motor';
import { actoGavetaAbierta } from './actos-caja';
import { AlmacenEnMemoria, LibroCaja } from './libro-caja';

const T = 1_000_000;

describe('[PDV.VAL] aperturaDeGaveta — qué apertura va al libro y con qué motivo', () => {
  it('cerrada → abierta con la orden de cobro de hace 1.3 s: cobro en efectivo', () => {
    expect(aperturaDeGaveta('cerrada', 'abierta', { motivo: 'cobro_efectivo', at: T }, T + 1300)).toBe('cobro_efectivo');
  });

  it('cerrada → abierta sin orden: sin_orden (la excepción)', () => {
    expect(aperturaDeGaveta('cerrada', 'abierta', null, T)).toBe('sin_orden');
  });

  it('cerrada → abierta con una orden vieja (fuera de la ventana): sin_orden', () => {
    expect(aperturaDeGaveta('cerrada', 'abierta', { motivo: 'retiro', at: T }, T + VENTANA_ORDEN_GAVETA_MS + 1)).toBe('sin_orden');
  });

  it('en el borde de la ventana todavía es de la orden', () => {
    expect(aperturaDeGaveta('cerrada', 'abierta', { motivo: 'retiro', at: T }, T + VENTANA_ORDEN_GAVETA_MS)).toBe('retiro');
  });

  it('una orden con hora futura (reloj que brincó) no cubre la apertura', () => {
    expect(aperturaDeGaveta('cerrada', 'abierta', { motivo: 'retiro', at: T + 500 }, T)).toBe('sin_orden');
  });

  it('sin_sensor → abierta es la impresora que volvió a contestar: no es apertura nueva', () => {
    expect(aperturaDeGaveta('sin_sensor', 'abierta', null, T)).toBeNull();
    expect(aperturaDeGaveta('sin_sensor', 'abierta', { motivo: 'cobro_efectivo', at: T }, T)).toBeNull();
  });

  it('la calibración al conectar sí cuenta, aunque venga de sin_sensor', () => {
    expect(aperturaDeGaveta('sin_sensor', 'abierta', { motivo: 'calibracion', at: T }, T + 1300)).toBe('calibracion');
  });

  it('cerrarse, o seguir abierta, no es apertura', () => {
    expect(aperturaDeGaveta('abierta', 'cerrada', null, T)).toBeNull();
    expect(aperturaDeGaveta('abierta', 'abierta', null, T)).toBeNull();
    expect(aperturaDeGaveta('cerrada', 'desconectada', null, T)).toBeNull();
  });
});

describe('[PDV.VAL] actoGavetaAbierta — el acto pasa la validación de la central', () => {
  it('se sella como gaveta_abierta, de práctica, con su motivo', async () => {
    const almacen = new AlmacenEnMemoria();
    const l = new LibroCaja(almacen, {
      sha256: async (t) => createHash('sha256').update(t, 'utf8').digest('hex'),
      uuid: randomUUID, ahora: () => new Date('2026-12-15T12:00:00-06:00'),
      candado: (_n, fn) => fn(), subir: async () => { throw new Error('sin red'); },
    });
    await l.registrada('04', 'Caja 1');
    const e = await l.anotar(actoGavetaAbierta('CAJERA1', 'sin_orden'));
    expect(problemasDelEvento(e)).toEqual([]);
    expect(e.kind).toBe('gaveta_abierta');
    expect(e.payload).toEqual({ practica: true, motivo: 'sin_orden' });
  });
});
