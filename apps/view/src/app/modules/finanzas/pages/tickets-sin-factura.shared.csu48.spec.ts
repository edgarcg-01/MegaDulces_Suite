import type { DiaSinFacturaDto, TicketsSinFacturaDto } from '@megadulces/contracts';
import {
  SIN_RANGO, asientosEnColumnas, conRango, enRango, totalPoliza, fechaDeIso, filaDeSucursal, hayRango, isoDeFecha, renglonDia, resumenTickets, sumaImportes, totalDias,
  totalSucursales, type FilaSucursal,
} from './tickets-sin-factura.shared';

/**
 * `[CSU.48]` El contrato de tabla de la pantalla: rango de la fecha del ticket, renglón de total y columnas para ordenar.
 * Los importes son inventados (el repo es público); lo que se prueba es que la tira, la tabla y su total cuenten lo mismo.
 */

const dia = (fecha: string, convertible: number, importe: number, extra: Partial<DiaSinFacturaDto> = {}): DiaSinFacturaDto => ({
  fecha, por_clase: { convertible: { tickets: convertible, importe }, ya_facturado: { tickets: 2, importe: 10 } }, conversion: {}, ...extra,
});

const dto: Pick<TicketsSinFacturaDto, 'por_clase' | 'dias'> = {
  // El por_clase del servidor (todo el periodo): sin rango se usa tal cual.
  por_clase: { convertible: { tickets: 9, importe: 60.3 }, ya_facturado: { tickets: 6, importe: 30 } },
  dias: [
    dia('2026-12-01', 2, 10.1),
    dia('2026-12-05', 3, 20.1, { conversion: { escrito: 4 }, por_clase: { convertible: { tickets: 3, importe: 20.1 }, no_cuadra: { tickets: 1, importe: 5 } } }),
    dia('2026-12-09', 4, 30.1),
  ],
};

describe('[CSU.48] el rango de la fecha del ticket', () => {
  it('los extremos cuentan, y un lado abierto no recorta', () => {
    expect(enRango('2026-12-05', { desde: '2026-12-05', hasta: '2026-12-05' })).toBe(true);
    expect(enRango('2026-12-04', { desde: '2026-12-05', hasta: null })).toBe(false);
    expect(enRango('2026-12-31', { desde: '2026-12-05', hasta: null })).toBe(true);
    expect(enRango('2026-12-06', { desde: null, hasta: '2026-12-05' })).toBe(false);
    expect(hayRango(SIN_RANGO)).toBe(false);
  });

  it('sin rango, la respuesta es la misma (el total del servidor manda)', () => {
    expect(conRango(dto, SIN_RANGO)).toBe(dto);
  });

  it('con rango, los días se recortan y el por_clase se vuelve a sumar de esos días', () => {
    const r = conRango(dto, { desde: '2026-12-05', hasta: '2026-12-09' });
    expect(r.dias.map((d) => d.fecha)).toEqual(['2026-12-05', '2026-12-09']);
    expect(r.por_clase.convertible).toEqual({ tickets: 7, importe: 50.2 });
    expect(r.por_clase.no_cuadra).toEqual({ tickets: 1, importe: 5 });
    expect(r.por_clase.ya_facturado).toEqual({ tickets: 2, importe: 10 });
  });

  it('la tira de arriba cuenta lo mismo que el total de la tabla de días', () => {
    const rango = { desde: '2026-12-02', hasta: null };
    const d = conRango(dto, rango);
    const tira = resumenTickets(d);
    const total = totalDias(d.dias.map(renglonDia));
    expect(total).toEqual({ dias: 2, tickets: 7, importe: 50.2, noSeTickets: 3, escritas: 4 });
    expect(tira.convertible).toEqual({ tickets: total.tickets, importe: total.importe });
  });

  it('un rango sin días deja todo en cero, sin inventar un día', () => {
    const d = conRango(dto, { desde: '2027-01-01', hasta: '2027-01-31' });
    expect(d.dias).toEqual([]);
    expect(totalDias(d.dias.map(renglonDia))).toEqual({ dias: 0, tickets: 0, importe: 0, noSeTickets: 0, escritas: 0 });
  });
});

describe('[CSU.48] los renglones de total', () => {
  it('cada día trae sus cuentas para ordenar la columna', () => {
    const r = renglonDia(dto.dias[1]);
    expect(r).toMatchObject({ tickets: 3, importe: 20.1, noSeTickets: 1, escritas: 4 });
  });

  it('suma en centavos: 0.1 + 0.2 no da 0.30000000000000004', () => {
    expect(sumaImportes([{ t: 0.1 }, { t: 0.2 }], (x) => x.t)).toBe(0.3);
    expect(sumaImportes([{ t: '12.34' }, { t: null }], (x) => x.t)).toBe(12.34);
  });

  it('la bandeja suma sólo las sucursales leídas: una que no se pudo leer no aporta un cero', () => {
    const base = (codigo: string) => ({ codigo, nombre: codigo });
    const fs: FilaSucursal[] = [
      filaDeSucursal(base('01'), dto),
      filaDeSucursal(base('02'), null),
      { ...base('03'), estado: 'leyendo', convertible: { tickets: 0, importe: 0 }, diaMayor: null, noSeEscribieron: 0 },
    ];
    expect(totalSucursales(fs)).toEqual({ sucursales: 1, convertible: { tickets: 9, importe: 60.3 }, noSeEscribieron: 0 });
  });

  it('con rango, la sucursal cuenta sólo sus días dentro y su día más grande sale de ahí', () => {
    const f = filaDeSucursal({ codigo: '01', nombre: 'Centro' }, dto, { desde: null, hasta: '2026-12-05' });
    expect(f.convertible).toEqual({ tickets: 5, importe: 30.2 });
    expect(f.diaMayor?.fecha).toBe('2026-12-05');
  });
});

describe('[CSU.48] la fecha del selector y la de la dirección', () => {
  it('ida y vuelta sin correrse un día por la zona horaria', () => {
    expect(isoDeFecha(new Date(2026, 11, 1))).toBe('2026-12-01');
    expect(isoDeFecha(fechaDeIso('2026-02-28') as Date)).toBe('2026-02-28');
  });
  it('una fecha mal escrita en la dirección no se toma', () => {
    expect(fechaDeIso('2026-2-8')).toBeNull();
    expect(fechaDeIso('ayer')).toBeNull();
    expect(fechaDeIso(null)).toBeNull();
  });
});

describe('[CSU.48] la póliza: cargo y abono en columnas, y su total', () => {
  it('cada renglón pone su importe en su columna, y la otra vacía', () => {
    const xs = asientosEnColumnas([{ cuenta: '1101', cargo_abono: 'C', importe: 11.6 }, { cuenta: '4101', cargo_abono: 'A', importe: 10 }]);
    expect(xs.map((a) => [a.cargo, a.abono])).toEqual([[11.6, null], [null, 10]]);
  });
  it('una póliza que cuadra no difiere en nada', () => {
    const t = totalPoliza(asientosEnColumnas([
      { cuenta: '1101', cargo_abono: 'C', importe: 11.6 }, { cuenta: '4101', cargo_abono: 'A', importe: 10 }, { cuenta: '2101', cargo_abono: 'A', importe: 1.6 },
    ]));
    expect(t).toEqual({ cargo: 11.6, abono: 11.6, diferencia: 0 });
  });
  it('una que no cuadra dice por cuánto', () => {
    const t = totalPoliza(asientosEnColumnas([{ cuenta: '1101', cargo_abono: 'C', importe: 11.6 }, { cuenta: '4101', cargo_abono: 'A', importe: 10 }]));
    expect(t.diferencia).toBe(1.6);
  });
});
