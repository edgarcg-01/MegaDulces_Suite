import { describe, expect, it } from 'vitest';
import type { VerificadorSnapshotItem } from '@megadulces/contracts';
import { lineaDeProducto } from '@megadulces/ui-web/caja';
import { ANCHO_PAPEL, entregaDelTicket, errorRecibido, pagosProbables, productoDeCopia, terminaEn, ticketEnPapel, type VentaCobrada } from './caja-ruta.logica';

const it1: VerificadorSnapshotItem = { c: 'A1', b: ['7501000000011'], bu: ['PZA'], n: 'Paleta de caramelo surtida con chile y limón de la casa', u: [{ u: 'PZA', p: 10, s: 5 }], t: [0, 8] };

describe('[RD.CAJA.2] cómo recibe su ticket el cliente', () => {
  const con = { whatsapp: '4431234567', permiso: true };
  it('con WhatsApp, permiso y señal: solo, por WhatsApp', () => expect(entregaDelTicket(con, true)).toEqual({ medio: 'whatsapp', termina: '4567' }));
  it('sin señal se imprime, y el de WhatsApp queda para después', () => expect(entregaDelTicket(con, false)).toEqual({ medio: 'papel', termina: '4567' }));
  it('sin permiso no se le manda nada', () => {
    for (const permiso of [false, null]) {
      expect(entregaDelTicket({ ...con, permiso }, true)).toEqual({ medio: 'qr' });
      expect(entregaDelTicket({ ...con, permiso }, false)).toEqual({ medio: 'papel', termina: null });
    }
  });
  it('un número que no es celular no cuenta como WhatsApp', () => { expect(terminaEn('12345')).toBeNull(); expect(entregaDelTicket({ whatsapp: '12345', permiso: true }, true)).toEqual({ medio: 'qr' }); });
  it('público en general: QR con señal, papel sin ella', () => { expect(entregaDelTicket(null, true)).toEqual({ medio: 'qr' }); expect(entregaDelTicket(null, false)).toEqual({ medio: 'papel', termina: null }); });
});

describe('[RD.CAJA.2] el dinero', () => {
  it('no deja cobrar de menos ni con un importe absurdo', () => {
    expect(errorRecibido(0, 80)).toContain('con cuánto paga');
    expect(errorRecibido(79.99, 80)).toContain('$0.01');
    expect(errorRecibido(80, 80)).toBeNull();
    expect(errorRecibido(100, 80)).toBeNull();
    expect(errorRecibido(10000, 80)).toContain('mucho más');
  });
  it('propone billetes mayores que el total, sin repetir', () => {
    expect(pagosProbables(83.5)).toEqual([100, 200, 500]);
    expect(pagosProbables(100)).toEqual([200, 500, 1000]);
    for (const t of [1, 49.99, 250, 999, 1234.56]) for (const b of pagosProbables(t)) expect(b).toBeGreaterThan(t);
  });
  it('un producto sin impuestos en la copia no se cobra', () => { expect(productoDeCopia({ ...it1, t: undefined })).toBeNull(); expect(productoDeCopia(it1)).toMatchObject({ ivaPct: 0, iepsPct: 8 }); });
});

describe('[RD.CAJA.2] el ticket en papel', () => {
  const linea = lineaDeProducto(productoDeCopia(it1)!, 'PZA')!;
  const v: VentaCobrada = {
    ticket_id: 't', folio: 'P-000001', at: '2026-12-27T18:05:00.000Z', total: 30, recibido: 50, cambio: 20, forma: 'Efectivo', referencia: null, cliente: null,
    lineas: [{ ...linea, cantidad: 3 }, { ...linea, nombre: 'QUITADO', cantidad: 1, quitado: { motivo: 'x', quien: 'y' } }], entrega: { medio: 'qr' },
  };
  const r = ticketEnPapel(v, { ruta: 'Ruta 21', sucursal: 'Padre Hidalgo', vendedor: 'VENDE21' });
  it('ningún renglón se sale del papel', () => { for (const l of r) expect(l.length).toBeLessThanOrEqual(ANCHO_PAPEL); });
  it('dice que es de práctica al principio y al final', () => expect(r.filter((l) => l.includes('PRÁCTICA')).length).toBe(2));
  it('trae total, recibido, cambio y la hora de México; no lo quitado', () => {
    const t = r.join('\n');
    expect(t).toMatch(/Total con impuestos +\$30\.00/); expect(t).toMatch(/Cambio +\$20\.00/); expect(t).toContain('12:05'); expect(t).not.toContain('QUITADO');
  });
});
