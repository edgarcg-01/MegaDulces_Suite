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
      actoTurnoAbierto('CAJERA1', { '500': 3, '10': 3, '5': 1, '1': 1, '0.5': 1 }),
      actoRenglonQuitado('CAJERA1', t, 'P-000001', linea({ quitado: { motivo: 'Cliente ya no lo quiere', quien: 'x' } }), { accion: 'quitar', motivo: 'Cliente ya no lo quiere', inmediata: false }),
      actoTicketCerrado('CAJERA1', t, 'P-000001', [linea(), linea({ codigo: '7502', cantidad: 10 })], 147.5, [{ forma: 'Efectivo', recibido: 200, aplicado: 147.5, cambio: 52.5 }]),
      actoTicketCancelado('CAJERA1', t, 'P-000002', [linea()], 37.5, 'Cliente se retiró'),
      actoRetiro('CAJERA1', 'R-0001', { '1000': 2 }),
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

  it('[PDV.TPV] cada pago lleva su código, su clave del SAT, su referencia y de dónde salió', () => {
    const datos = { forma: 'tarjeta_credito' as const, autorizacion: '0A1B2C', referencia: null, ultimos4: '4321', terminal: 'T-1', afiliacion: null, importe: 47.5 };
    const a = actoTicketCerrado('C', 't', 'P-1', [linea(), linea({ cantidad: 10 })], 147.5, [
      { forma: 'Efectivo', recibido: 100, aplicado: 100, cambio: 0 },
      { forma: 'Tarjeta de crédito', recibido: 47.5, aplicado: 47.5, cambio: 0, referencia: '0A1B2C', origen: 'terminal', terminal: datos },
    ]);
    const p = a.payload['pagos'] as Record<string, unknown>[];
    expect(p.map((x) => [x['forma'], x['forma_sat'], x['referencia'], x['origen']])).toEqual([
      ['efectivo', '01', null, 'manual'], ['tarjeta_credito', '04', '0A1B2C', 'terminal'],
    ]);
    expect(p[0]['terminal']).toBeNull();
    expect((p[1]['terminal'] as Record<string, unknown>)['ultimos4']).toBe('4321');
  });

  it('[PDV.CLI] el ticket lleva su cliente registrado, o null si es de público en general', async () => {
    const con = actoTicketCerrado('C', 't', 'P-1', [linea()], 37.5, [], { id: 'alta-1', clave: '10001', nombre: 'ABARROTES LA PIÑA', rfc: 'ALP010101AA1' });
    expect(con.payload['cliente']).toEqual({ id: 'alta-1', clave: '10001', nombre: 'ABARROTES LA PIÑA', rfc: 'ALP010101AA1' });
    expect(actoTicketCerrado('C', 't', 'P-1', [linea()], 37.5, []).payload['cliente']).toBeNull();
    const { l } = libro();
    await l.registrada('04', 'Caja 1');
    expect(problemasDelEvento(await l.anotar(con))).toEqual([]);
  });

  it('[PDV.AUT] AUT.4: el cliente que espera su clave, o de una copia vieja sin alta, se sella con null y no con undefined', async () => {
    const sinClave = actoTicketCerrado('C', 't', 'P-1', [linea()], 37.5, [], { id: 'alta-2', clave: null, nombre: 'ESPERA SU CLAVE', rfc: 'XAXX010101000' });
    expect(sinClave.payload['cliente']).toEqual({ id: 'alta-2', clave: null, nombre: 'ESPERA SU CLAVE', rfc: 'XAXX010101000' });
    const vieja = actoTicketCerrado('C', 't', 'P-1', [linea()], 37.5, [], { clave: '10001', nombre: 'X', rfc: 'ALP010101AA1' } as never);
    expect(vieja.payload['cliente']).toEqual({ id: null, clave: '10001', nombre: 'X', rfc: 'ALP010101AA1' });
    const { l } = libro();
    await l.registrada('04', 'Caja 1');
    expect(problemasDelEvento(await l.anotar(sinClave))).toEqual([]);
    expect(problemasDelEvento(await l.anotar(vieja))).toEqual([]);
  });

  it('[PDV.TPV] NEGATIVA: una forma de pago que el catálogo no conoce no se sella', () => {
    expect(() => actoTicketCerrado('C', 't', 'P-1', [linea()], 37.5, [{ forma: 'Vales' as never, recibido: 37.5, aplicado: 37.5, cambio: 0 }])).toThrow(/desconocida/);
  });

  it('la apertura guarda las piezas con la llave del catálogo: la moneda de $20 no se vuelve billete', () => {
    // 2 × $500 + 1 billete de $20 + 3 monedas de $20 + 4 de 50¢ = 1,000 + 20 + 60 + 2 = $1,082.00 (hecho a mano)
    const a = actoTurnoAbierto('C', { '500': 2, '200': 0, '20': 1, '20m': 3, '0.5': 4 });
    expect(a.payload['fondo']).toBe(1082);
    expect(a.payload['denominations']).toEqual({ '500': 2, '20': 1, '20m': 3, '0.5': 4 });
  });

  it('el retiro acepta billetes de $50 y $20 y monedas, y su monto sale de las piezas', () => {
    // 4 × $50 + 5 × $20 + 3 × $10 = 200 + 100 + 30 = $330.00 (hecho a mano)
    const a = actoRetiro('C', 'R-0001', { '50': 4, '20': 5, '10': 3 });
    expect(a.payload['monto']).toBe(330);
    expect(a.payload['denominations']).toEqual({ '50': 4, '20': 5, '10': 3 });
  });

  it('NEGATIVA: una denominación que no existe o piezas a medias frenan el acto', () => {
    expect(() => actoRetiro('C', 'R-1', { '3': 1 })).toThrow(/desconocida/);
    expect(() => actoTurnoAbierto('C', { '100': 1.5 })).toThrow(/inválidas/);
  });

  it('NEGATIVA: un precio que no es número no se sella (no se guarda algo que la central rechazaría)', async () => {
    const { l, almacen } = libro();
    await l.registrada('04', 'Caja 1');
    await expect(l.anotar(actoTicketCerrado('C', 't', 'P-1', [linea({ lista: Number.NaN })], 0, []))).rejects.toThrow();
    expect(await almacen.conteo()).toEqual({});
  });
  it("[PDV.AUT] AUT.1 R2: cada renglón dice de qué copia salió su precio, y uno viejo se sella con null", async () => {
    const al = "2026-12-16T10:30:00.000Z";
    const a = actoTicketCerrado("C", "t", "P-1", [
      linea({ precioDe: { fuente: "copia", copia_al: al } }),
      linea({ codigo: "7502", precioDe: { fuente: "central", copia_al: null } }),
      linea({ codigo: "7503" }),
    ], 112.5, []);
    const r = a.payload["renglones"] as Record<string, unknown>[];
    expect(r.map((x) => x["precio_de"])).toEqual([{ fuente: "copia", copia_al: al }, { fuente: "central", copia_al: null }, null]);
    const { l } = libro();
    await l.registrada("04", "Caja 1");
    expect(problemasDelEvento(await l.anotar(a))).toEqual([]);
  });
});
