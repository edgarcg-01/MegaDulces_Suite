import { describe, expect, it } from 'vitest';
import type { LineaCaja } from '../caja-motor';
import {
  ESPERA_MAX, actoTicketEnEspera, actoTicketRetomado, leerEnEspera, losQueEsperan, marcarDeEspera, minutosEnEspera, numeroSiguiente, porQueNoEspera,
  productosDeLaEspera, type TicketEnEspera,
} from './tickets-en-espera';
import { textoDelActo, totalExcepciones } from './excepciones-caja.service';

const linea = (nombre: string, cantidad: number, lista: number, quitado = false): LineaCaja => ({
  codigo: nombre, nombre, unidad: 'PZA', lista, escalera: [], ivaPct: 0, iepsPct: 0, granel: false, cantidad,
  quitado: quitado ? { motivo: 'x', quien: 'y' } : null, presentaciones: [],
});
const enEspera = (id: string, numero: number, lineas = [linea('PALETA', 3, 7.5)]): TicketEnEspera => ({
  desde: '2026-12-23T18:00:00.000Z',
  ticket: {
    v: 1, sucursal: '04', ticket_id: id, numero, folio: 'P-00000' + numero, lineas, pagos: [], cliente: null, estado: 'venta',
    ref_pendiente: null, token_factura: null, impresiones: 0, guardado_at: '2026-12-23T18:00:00.000Z', de_espera: true,
  },
});

describe('[PDV.ESP] tickets en espera', () => {
  it('no entra vacío, con un pago, con una referencia pendiente ni uno más del tope', () => {
    const bien = { vivos: 1, pagos: 0, refPendiente: false, esperando: 0 };
    expect(porQueNoEspera(bien)).toBeNull();
    expect(porQueNoEspera({ ...bien, esperando: ESPERA_MAX - 1 })).toBeNull();
    expect(porQueNoEspera({ ...bien, vivos: 0 })).toMatch(/vacío/);
    expect(porQueNoEspera({ ...bien, pagos: 1 })).toMatch(/ya tiene un pago/);
    expect(porQueNoEspera({ ...bien, refPendiente: true })).toMatch(/ya tiene un pago/);
    expect(ESPERA_MAX).toBe(1); // Edgar, 2026-12-24
    expect(porQueNoEspera({ ...bien, esperando: 1 })).toMatch(/Ya hay 1 ticket en espera/);
    expect(porQueNoEspera({ ...bien, esperando: 2 })).toMatch(/Ya hay 2 tickets en espera/); // equipo que ya tenía dos
  });

  it('lo guardado vuelve marcado como de espera; lo dañado, de otra sucursal o repetido no', () => {
    const uno = enEspera('a', 1);
    const sinMarca = { ...uno, ticket: { ...uno.ticket, de_espera: undefined } };
    expect(leerEnEspera(JSON.stringify([sinMarca, uno, { desde: 'ayer', ticket: enEspera('b', 2).ticket }, null, { desde: uno.desde }]), '04'))
      .toEqual([uno]);
    expect(leerEnEspera(JSON.stringify([uno]), '05')).toEqual([]);
    expect(leerEnEspera('{mal', '04')).toEqual([]);
    expect(leerEnEspera(null, '04')).toEqual([]);
  });

  it('el que el libro ya cobró o canceló deja de esperar; sin libro se quedan todos', () => {
    const l = [enEspera('a', 1), enEspera('b', 2), enEspera('c', 3)];
    const ev = [{ kind: 'ticket_en_espera', payload: { ticket_id: 'c' } }, { kind: 'ticket_cerrado', payload: { ticket_id: 'a' } }, { kind: 'ticket_cancelado', payload: { ticket_id: 'b' } }];
    expect(losQueEsperan(l, ev).map((x) => x.ticket.ticket_id)).toEqual(['c']);
    expect(losQueEsperan(l, null)).toHaveLength(3);
  });

  it('el folio nunca se repite al cobrar uno retomado', () => {
    expect(numeroSiguiente(1, 1, [])).toBe(2);
    expect(numeroSiguiente(1, 4, [])).toBe(5);                 // P-1 retomado cuando ya se cobró hasta P-4
    expect(numeroSiguiente(2, 2, [enEspera('z', 6)])).toBe(7); // el que espera también cuenta
  });

  it('dice de quién es sin contar lo quitado, y cuánto lleva', () => {
    const ls = [linea('A', 1, 1), linea('B', 1, 1, true), linea('C', 1, 1), linea('D', 1, 1)];
    expect(productosDeLaEspera(ls)).toBe('A, C y 1 más');
    expect(minutosEnEspera('2026-12-23T18:00:00.000Z', Date.parse('2026-12-23T18:10:59.000Z'))).toBe(10);
  });

  it('los actos llevan folio, total y productos; la marca sólo si estuvo en espera', () => {
    const ls = [linea('PALETA', 3, 7.5), linea('CHICLE', 1, 5, true)];
    expect(actoTicketEnEspera('ANA', 't', 'P-000001', ls)).toEqual({
      kind: 'ticket_en_espera', actor: 'ANA', payload: { practica: true, moneda: 'MXN', ticket_id: 't', folio: 'P-000001', total_con_impuestos: 22.5, productos: 1 },
    });
    expect(actoTicketRetomado('ANA', 't', 'P-000001', ls, 7).payload['minutos']).toBe(7);
    const a = { kind: 'ticket_cancelado' as const, actor: 'ANA', payload: { folio: 'P-000001' } };
    expect(marcarDeEspera(a, true).payload['de_espera']).toBe(true);
    expect(marcarDeEspera(a, false)).toEqual(a);
  });

  it('Prevención lo lee: el cancelado dice que estuvo en espera; el que sigue sin cobrar cuenta como excepción', () => {
    const x = {
      warehouse_code: '04', actor: 'ANA', practica: true, occurred_at: '2026-12-23T18:00:00.000Z', folio: 'P-000001', motivo: 'El cliente ya no lo quiere',
      accion: null, correccion_inmediata: false, producto: null, importe_con_impuestos: 22.5,
    };
    expect(textoDelActo({ ...x, kind: 'ticket_cancelado', de_espera: true })).toBe('Canceló el ticket · El cliente ya no lo quiere · estuvo en espera · ticket P-000001');
    expect(textoDelActo({ ...x, kind: 'ticket_cancelado' })).toBe('Canceló el ticket · El cliente ya no lo quiere · ticket P-000001');
    expect(textoDelActo({ ...x, kind: 'ticket_en_espera', motivo: null })).toBe('Puso el ticket en espera y sigue sin cobrarse · ticket P-000001');
    const c = {
      warehouse_code: '04', actor: 'ANA', nombre: null, practica: true, tickets: 0, vendido_con_impuestos: 0, renglones_quitados: 0, quitado_con_impuestos: 0,
      correcciones_inmediatas: 0, tickets_cancelados: 1, cancelado_con_impuestos: 22.5, gaveta_aperturas: 0, gaveta_sin_orden: 0, retiros: 0, retirado: 0, ultimo_evento: '',
    };
    expect(totalExcepciones({ ...c, incidentes_de_espera: 1, esperas_sin_cobrar: 2 })).toBe(3); // el incidente ya va en cancelados
  });
});
