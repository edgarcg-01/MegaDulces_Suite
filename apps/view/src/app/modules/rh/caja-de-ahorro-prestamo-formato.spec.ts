import { describe, expect, it } from 'vitest';
import type { ParaPedirPrestamoHttp, PersonaParaPrestamoHttp, PrestamoHttp } from '@megadulces/contracts';
import {
  abonosEnPalabras, cargoEnPalabras, condicionDe, esSabado, estadoEnPalabras, filasDeCotizacion, opcionesDeAval,
  opcionesDeQuienPide, plazoEnPalabras, plazosPara, porAutorizarEnPalabras, queLeFaltaALaSolicitud,
  solicitudParaCotizar, textoDelAval, type FormaDeSolicitud,
  errorDelImporte, plazosQueCaben, sabadosParaPrimerAbono, ultimoAbonoDe,
} from './caja-de-ahorro-prestamo-formato';

/**
 * `[CAH.1.4p]` Pedir préstamo, lo que la pantalla calcula sin red. Calendario de prueba: el 2027-02-03
 * es miércoles; el 2027-02-13 es sábado (el primer abono que se propone).
 */
const persona = (x: Partial<PersonaParaPrestamoHttp> = {}): PersonaParaPrestamoHttp => ({
  employeeCode: 'D1', nombre: 'Daniela Pérez', socio: true, suspendido: false, prestamoVivo: null, ...x,
});
const pp = (x: Partial<ParaPedirPrestamoHttp> = {}): ParaPedirPrestamoHttp => ({
  hoy: '2027-02-03', primerAbonoPropuesto: '2027-02-13', cierreDelCiclo: { year: 2027, ultimoSabado: '2027-12-11' },
  topeMinor: '1000000',
  plazos: [
    { condicion: 'socio', semanas: 15, tasaDelPlazoPct: '6.0000' },
    { condicion: 'socio', semanas: 10, tasaDelPlazoPct: '4.0000' },
    { condicion: 'no_socio', semanas: 10, tasaDelPlazoPct: '8.0000' },
  ],
  cargo: { minor: '0', fijado: false },
  personas: [
    persona(),
    persona({ employeeCode: 'A1', nombre: 'Alberto Ruiz' }),
    persona({ employeeCode: 'N1', nombre: 'Nora Díaz', socio: false }),
    persona({ employeeCode: 'V1', nombre: 'Víctor Gómez', prestamoVivo: 'PCA-2027-0003' }),
    persona({ employeeCode: 'S1', nombre: 'Sara León', suspendido: true }),
  ],
  faltaParaPedir: [], prestamos: [], ...x,
});
const forma = (x: Partial<FormaDeSolicitud> = {}): FormaDeSolicitud => ({
  empleado: 'D1', importe: '5,000', semanas: 10, primerAbono: '2027-02-13', aval: 'A1',
  firma: 'data:image/png;base64,AAA', ...x,
});

describe('quién pide y quién avala', () => {
  it('toda la nómina vigente sale, ordenada por nombre; quien no puede, con su razón', () => {
    const o = opcionesDeQuienPide(pp());
    expect(o.map((x) => x.employeeCode)).toEqual(['A1', 'D1', 'N1', 'S1', 'V1']);
    expect(o.find((x) => x.employeeCode === 'V1')).toMatchObject({ noPuede: 'Ya tiene el préstamo PCA-2027-0003 sin saldar' });
    expect(o.find((x) => x.employeeCode === 'S1')?.noPuede).toMatch(/suspendido/);
    expect(o.find((x) => x.employeeCode === 'N1')).toMatchObject({ noPuede: null, detalle: 'N1 · No es socio' });
    expect(opcionesDeQuienPide(null)).toEqual([]);
  });

  it('el aval puede ser cualquiera vigente menos quien pide', () => {
    expect(opcionesDeAval(pp(), 'D1').map((x) => x.employeeCode)).toEqual(['A1', 'N1', 'S1', 'V1']);
  });

  it('cada condición ve sólo sus plazos, del más corto al más largo', () => {
    expect(plazosPara(pp(), 'socio').map((x) => x.semanas)).toEqual([10, 15]);
    expect(plazosPara(pp(), 'no_socio').map((x) => x.tasaDelPlazoPct)).toEqual(['8.0000']);
    expect(plazosPara(pp(), null)).toEqual([]);
    expect(condicionDe(persona({ socio: false }))).toBe('no_socio');
    expect(plazoEnPalabras({ condicion: 'socio', semanas: 10, tasaDelPlazoPct: '4.0000' })).toBe('10 semanas · 4 %');
  });
});

describe('lo que le falta a la solicitud, en el orden del formulario', () => {
  it('completa no le falta nada', () => {
    expect(queLeFaltaALaSolicitud(forma(), pp())).toBe('');
  });

  it.each([
    ['sin reglas', forma(), pp({ faltaParaPedir: ['el tope por persona'] }), 'Todavía no se puede pedir.'],
    ['sin persona', forma({ empleado: '' }), pp(), 'Escoge para quién es el préstamo.'],
    ['ya debe', forma({ empleado: 'V1' }), pp(), 'Víctor Gómez no puede pedir: ya tiene el préstamo PCA-2027-0003 sin saldar.'],
    ['sin importe', forma({ importe: '' }), pp(), 'Escribe el importe del préstamo, en pesos.'],
    ['importe en cero', forma({ importe: '0' }), pp(), 'Escribe el importe del préstamo, en pesos.'],
    ['pasa del tope', forma({ importe: '10,000.01' }), pp(), 'Pasa del tope por persona: hasta $10,000.00.'],
    ['plazo que no se ofrece a no socios', forma({ empleado: 'N1', semanas: 15 }), pp(), 'Escoge el plazo.'],
    ['no socio sin plazos', forma({ empleado: 'N1' }), pp({ plazos: [{ condicion: 'socio', semanas: 10, tasaDelPlazoPct: '4.0000' }] }), 'Hoy no se presta a quien no es socio.'],
    ['primer abono en viernes', forma({ primerAbono: '2027-02-12' }), pp(), 'El primer abono va en sábado.'],
    ['primer abono pasado', forma({ primerAbono: '2027-01-30' }), pp(), 'El primer abono va después de hoy.'],
    ['sin aval', forma({ aval: '' }), pp(), 'Escoge al aval.'],
    ['aval = quien pide', forma({ aval: 'D1' }), pp(), 'El aval no puede ser quien recibe el préstamo.'],
    ['aval que no está en la nómina', forma({ aval: 'X9' }), pp(), 'El aval tiene que estar vigente en la nómina.'],
    ['sin firma', forma({ firma: null }), pp(), 'Falta la firma del aval.'],
  ])('%s', (_n, f, p, esperado) => {
    expect(queLeFaltaALaSolicitud(f, p)).toBe(esperado);
  });

  it('el tope es exacto: el tope mismo sí se puede pedir', () => {
    expect(queLeFaltaALaSolicitud(forma({ importe: '$10,000.00' }), pp())).toBe('');
  });

  it('sin tope fijado no se inventa uno (la base no deja prestar, y lo dice faltaParaPedir)', () => {
    expect(queLeFaltaALaSolicitud(forma({ importe: '99,999' }), pp({ topeMinor: null }))).toBe('');
  });
});

describe('cotizar', () => {
  it('sólo cuando ya hay con qué; sin la firma y sin el aval, que firma sabiendo el total', () => {
    expect(solicitudParaCotizar(forma({ firma: null }))).toEqual({
      empleado: 'D1', aval: 'A1', importeMinor: '500000', semanas: 10, primerAbono: '2027-02-13',
    });
    expect(solicitudParaCotizar(forma({ aval: '' }))).toEqual({
      empleado: 'D1', aval: null, importeMinor: '500000', semanas: 10, primerAbono: '2027-02-13',
    });
    expect(solicitudParaCotizar(forma({ empleado: '' }))).toBeNull();
    expect(solicitudParaCotizar(forma({ importe: 'cinco' }))).toBeNull();
    expect(solicitudParaCotizar(forma({ semanas: null }))).toBeNull();
    expect(solicitudParaCotizar(forma({ primerAbono: '2027-02-12' }))).toBeNull();
  });

  it('los abonos se dicen parejos, o con los dos montos si sobra un centavo', () => {
    expect(abonosEnPalabras({ semanas: 10, abonoMinor: '52000', abonosConCentavo: 0 })).toBe('10 abonos de $520.00');
    expect(abonosEnPalabras({ semanas: 3, abonoMinor: '33333', abonosConCentavo: 1 })).toBe('1 abono de $333.34 y 2 de $333.33');
    expect(abonosEnPalabras({ semanas: 3, abonoMinor: '33333', abonosConCentavo: 2 })).toBe('2 abonos de $333.34 y 1 de $333.33');
  });

  it('sin cargo se dice «Sin cargo», no se pinta un cero', () => {
    expect(cargoEnPalabras('0', false)).toBe('Sin cargo');
    expect(cargoEnPalabras('0', true)).toBe('Sin cargo');
    expect(cargoEnPalabras('5000', true)).toBe('$50.00');
  });

  it('el importe mal escrito se distingue del vacío', () => {
    expect(errorDelImporte('')).toBe('');
    expect(errorDelImporte('5,000.00')).toBe('');
    expect(errorDelImporte('5 mil')).toMatch(/con números/);
  });

  it('el primer abono se escoge entre los próximos sábados, a partir de mañana', () => {
    const s = sabadosParaPrimerAbono('2027-02-03');               // miércoles
    expect(s.map((x) => x.value)).toEqual(['2027-02-06', '2027-02-13', '2027-02-20', '2027-02-27', '2027-03-06', '2027-03-13']);
    expect(sabadosParaPrimerAbono('2027-02-06')[0].value).toBe('2027-02-13');   // si hoy es sábado, el siguiente
    expect(s.every((x) => esSabado(x.value))).toBe(true);
  });

  it('el plazo que ya no cabe antes del cierre se aparta, con el primer abono escogido', () => {
    expect(ultimoAbonoDe('2027-02-13', 10)).toBe('2027-04-17');
    const plazos = [10, 25].map((semanas) => ({ condicion: 'socio' as const, semanas, tasaDelPlazoPct: '4.0000' }));
    const r = plazosQueCaben(plazos, '2027-10-02', '2027-12-11');
    expect(r.caben.map((x) => x.semanas)).toEqual([10]);
    expect(r.noCaben.map((x) => x.semanas)).toEqual([25]);
    expect(plazosQueCaben(plazos, '', '2027-12-11').caben).toHaveLength(2);
  });

  it('las filas de la cotización suman lo que dice el total', () => {
    const f = filasDeCotizacion({
      ok: true, condicion: 'socio', semanas: 10, tasaDelPlazoPct: '4.0000', importeMinor: '500000', interesMinor: '20000',
      cargoMinor: '0', totalMinor: '520000', abonoMinor: '52000', abonosConCentavo: 0, ultimoAbono: '2027-04-17',
    }, false);
    expect(f).toEqual([
      { que: 'Se entrega', cuanto: '$5,000.00' },
      { que: 'Interés (4 % del plazo)', cuanto: '$200.00' },
      { que: 'Cargo por préstamo', cuanto: 'Sin cargo' },
      { que: 'Paga en total', cuanto: '$5,200.00', fuerte: true },
    ]);
    expect(filasDeCotizacion({ ok: false, motivo: 'pasa_del_tope', razon: 'x' }, false)).toBeNull();
    expect(filasDeCotizacion(null, false)).toBeNull();
  });
});

describe('palabras', () => {
  it('sábado de verdad, y fechas imposibles no', () => {
    expect(esSabado('2027-02-13')).toBe(true);
    expect(esSabado('2027-02-12')).toBe(false);
    expect(esSabado('2027-02-31')).toBe(false);
    expect(esSabado('')).toBe(false);
  });

  it('estado y conteo de los que esperan', () => {
    expect(estadoEnPalabras('por_autorizar')).toBe('Por autorizar');
    const p = { estado: 'por_autorizar' } as PrestamoHttp;
    expect(porAutorizarEnPalabras([])).toBe('');
    expect(porAutorizarEnPalabras([p])).toBe('Hay 1 préstamo esperando autorización.');
    expect(porAutorizarEnPalabras([p, p, { estado: 'cancelado' } as PrestamoHttp])).toBe('Hay 2 préstamos esperando autorización.');
  });

  it('lo que firma el aval nombra a los dos, el total y el descuento por nómina', () => {
    const t = textoDelAval('Daniela Pérez', 'Alberto Ruiz', '520000');
    expect(t).toContain('Alberto Ruiz');
    expect(t).toContain('Daniela Pérez');
    expect(t).toContain('$5,200.00');
    expect(t).toMatch(/descuente por nómina/);
  });
});
