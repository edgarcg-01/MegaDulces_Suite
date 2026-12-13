/**
 * `[PDV.R1b]` Cada acto de la pantalla se sella y la central lo aceptaría (la misma validación que corre en el
 * servidor), y todos llevan `practica: true`. Los importes esperados están hechos a mano.
 */
import { createHash, randomUUID } from 'node:crypto';
import { problemasDelEvento, textoParaHuella } from '@megadulces/contracts/pos/protocolo-caja';
import type { LineaCaja } from '../caja-motor';
import { AlmacenEnMemoria, LibroCaja } from './libro-caja';
import {
  actoRenglonQuitado, actoRetiro, actoTicketCancelado, actoTicketCerrado, actoTurnoAbierto, actoTurnoCerrado,
} from './actos-caja';

const linea = (o: Partial<LineaCaja> = {}): LineaCaja => ({
  codigo: '7501', nombre: 'Paleta de cajeta', unidad: 'PZA', lista: 12.5, escalera: [{ desde: 10, precio: 11 }],
  ivaPct: 0, iepsPct: 8, granel: false, cantidad: 3, quitado: null, presentaciones: [], ...o,
});

function libro() {
  const almacen = new AlmacenEnMemoria();
  const l = new LibroCaja(almacen, {
    sha256: async (t) => createHash('sha256').update(t, 'utf8').digest('hex'),
    uuid: randomUUID, ahora: () => new Date('2026-12-12T12:00:00-06:00'),
    candado: (_n, fn) => fn(), subir: async () => { throw new Error('sin red'); },
  });
  return { l, almacen };
}

describe('[PDV.R1b] actos de la caja de práctica', () => {
  it('cada acto se sella, pasa la validación de la central y dice que es práctica', async () => {
    const { l } = libro();
    await l.registrada('04', 'Caja 1');
    const t = 'b3f1c2d4-0000-4000-8000-000000000001';
    const actos = [
      actoTurnoAbierto('CAJERA1', 1536.5, [{ valor: 500, cantidad: 3 }], 36.5),
      actoRenglonQuitado('CAJERA1', t, 'P-000001', linea({ quitado: { motivo: 'Cliente ya no lo quiere', quien: 'x' } }), { accion: 'quitar', motivo: 'Cliente ya no lo quiere', inmediata: false }),
      actoTicketCerrado('CAJERA1', t, 'P-000001', [linea(), linea({ codigo: '7502', cantidad: 10 })], 147.5, [{ forma: 'Efectivo', recibido: 200, aplicado: 147.5, cambio: 52.5 }]),
      actoTicketCancelado('CAJERA1', t, 'P-000002', [linea()], 37.5, 'Cliente se retiró'),
      actoRetiro('CAJERA1', 'R-0001', 2000, [{ valor: 1000, cantidad: 2 }]),
      actoTurnoCerrado('CAJERA1', 'sin turno de Kepler'),
    ];
    for (const a of actos) {
      const ev = await l.anotar(a);
      expect(problemasDelEvento(ev)).toEqual([]);
      expect(ev.hash).toBe(createHash('sha256').update(textoParaHuella(ev), 'utf8').digest('hex'));
      expect(ev.payload['practica']).toBe(true);
    }
  });

  it('el ticket lleva su precio de mayoreo e importe con impuestos, hechos a mano', () => {
    // 3 a $12.50 = $37.50 · 10 a $11.00 (escalón desde 10) = $110.00
    const a = actoTicketCerrado('C', 't', 'P-1', [linea(), linea({ cantidad: 10 })], 147.5, []);
    const r = a.payload['renglones'] as { precio_con_impuestos: number; importe_con_impuestos: number }[];
    expect(r.map((x) => [x.precio_con_impuestos, x.importe_con_impuestos])).toEqual([[12.5, 37.5], [11, 110]]);
    expect(a.payload['moneda']).toBe('MXN');
  });

  it('NEGATIVA: un precio que no es número no se sella (no se guarda algo que la central rechazaría)', async () => {
    const { l, almacen } = libro();
    await l.registrada('04', 'Caja 1');
    await expect(l.anotar(actoTicketCerrado('C', 't', 'P-1', [linea({ lista: Number.NaN })], 0, []))).rejects.toThrow();
    expect(await almacen.conteo()).toEqual({});
  });
});
