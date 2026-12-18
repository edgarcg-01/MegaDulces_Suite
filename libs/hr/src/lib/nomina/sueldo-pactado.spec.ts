/**
 * `[NE.4.4]` El sueldo pactado con vigencia. ⛔ Importes inventados: el repo es público.
 */
import { bonoACentavos, cambiarSueldo, importesDelAccess, pesosACentavos, sueldoVigenteA, type TramoDeSueldo } from './sueldo-pactado';

const IMP = { weeklyPayMinor: 250000n, baseMinor: 400000n, pantryMinor: 10000n, punctualityMinor: 40000n, attendanceMinor: 40000n, bankMinor: 0n };
const tramo = (o: Partial<TramoDeSueldo> = {}): TramoDeSueldo => ({ ...IMP, validFrom: '2026-12-01', validTo: null, authority: 'RH', ...o });

describe('[NE.4.4] sueldo pactado', () => {
  it('rige el tramo que cubre la fecha; antes del primero no hay sueldo (null, no cero)', () => {
    const t = [tramo({ validTo: '2026-12-31' }), tramo({ validFrom: '2027-01-01', weeklyPayMinor: 260000n })];
    expect(sueldoVigenteA('2026-12-15', t)?.weeklyPayMinor).toBe(250000n);
    expect(sueldoVigenteA('2027-01-01', t)?.weeklyPayMinor).toBe(260000n);
    expect(sueldoVigenteA('2026-11-30', t)).toBeNull();
  });

  it('relevar cierra el vigente el día anterior, sin hueco ni solape', () => {
    const r = cambiarSueldo([tramo()], { ...IMP, weeklyPayMinor: 270000n, desde: '2027-01-08', authority: 'Dirección' });
    expect(r).toEqual({
      ok: true,
      valor: { cierre: { validTo: '2027-01-07' }, alta: { ...IMP, weeklyPayMinor: 270000n, validFrom: '2027-01-08', validTo: null, authority: 'Dirección' } },
    });
  });

  it('el primer sueldo de una persona no cierra nada', () => {
    const r = cambiarSueldo([], { ...IMP, desde: '2027-01-08', authority: 'RH' });
    expect(r.ok && r.valor.cierre).toBeNull();
  });

  it('no reescribe la historia: un sueldo que empieza el mismo día o antes del último se rechaza', () => {
    const t = [tramo()];
    expect(cambiarSueldo(t, { ...IMP, weeklyPayMinor: 1n, desde: '2026-12-01', authority: 'RH' })).toMatchObject({ ok: false, motivo: 'fecha_no_posterior' });
    expect(cambiarSueldo(t, { ...IMP, weeklyPayMinor: 1n, desde: '2026-11-01', authority: 'RH' })).toMatchObject({ ok: false, motivo: 'fecha_no_posterior' });
    const cerrado = [tramo({ validTo: '2027-01-31' })];
    expect(cambiarSueldo(cerrado, { ...IMP, weeklyPayMinor: 1n, desde: '2027-01-15', authority: 'RH' })).toMatchObject({ ok: false, motivo: 'fecha_no_posterior' });
  });

  it('rechaza lo que no se puede auditar ni pagar', () => {
    const t = [tramo()];
    expect(cambiarSueldo(t, { ...IMP, desde: '2027-01-08', authority: 'RH' })).toMatchObject({ ok: false, motivo: 'mismo_sueldo' });
    expect(cambiarSueldo(t, { ...IMP, weeklyPayMinor: 0n, desde: '2027-01-08', authority: 'RH' })).toMatchObject({ ok: false, motivo: 'importe_invalido' });
    expect(cambiarSueldo(t, { ...IMP, pantryMinor: -1n, desde: '2027-01-08', authority: 'RH' })).toMatchObject({ ok: false, motivo: 'importe_invalido' });
    expect(cambiarSueldo(t, { ...IMP, weeklyPayMinor: 1n, desde: '2027-02-30', authority: 'RH' })).toMatchObject({ ok: false, motivo: 'fecha_invalida' });
    expect(cambiarSueldo(t, { ...IMP, weeklyPayMinor: 1n, desde: '2027-01-08', authority: '  ' })).toMatchObject({ ok: false, motivo: 'autoridad_vacia' });
  });

  it('del Access a centavos: exacto o rechazo, nunca un redondeo callado', () => {
    expect(pesosACentavos(2333.31)).toEqual({ ok: true, valor: 233331n });
    expect(pesosACentavos(null)).toEqual({ ok: true, valor: 0n });
    expect(pesosACentavos(10.005)).toMatchObject({ ok: false, motivo: 'importe_no_exacto' });
    expect(pesosACentavos('abc')).toMatchObject({ ok: false, motivo: 'importe_invalido' });
    const f = { SueldoARecibir: 1500.5, Sueldo: 2500, DespensaTotal: 60.25, PuntualidadTotal: 250, AsistenciaTotal: 250, PagoBanco: 0 };
    expect(importesDelAccess(f)).toEqual({
      ok: true,
      valor: { weeklyPayMinor: 150050n, baseMinor: 250000n, pantryMinor: 6025n, punctualityMinor: 25000n, attendanceMinor: 25000n, bankMinor: 0n },
    });
    expect(importesDelAccess({ ...f, SueldoARecibir: 0 })).toMatchObject({ ok: false, motivo: 'importe_invalido' });
  });
});

describe('[NE.4.4] R4b — los bonos derivados del Access', () => {
  it('puntualidad y asistencia se redondean al centavo; el sueldo a recibir sigue exacto o rechazo', () => {
    expect(bonoACentavos(123.008)).toEqual({ ok: true, valor: 12301n });
    expect(bonoACentavos(123.004)).toEqual({ ok: true, valor: 12300n });
    expect(bonoACentavos(123.005)).toEqual({ ok: true, valor: 12301n });
    expect(bonoACentavos(-1)).toMatchObject({ ok: false, motivo: 'importe_invalido' });
    const f = { SueldoARecibir: 1500.5, Sueldo: 1230.08, DespensaTotal: 60.25, PuntualidadTotal: 123.008, AsistenciaTotal: 123.008, PagoBanco: 0 };
    expect(importesDelAccess(f)).toMatchObject({ ok: true, valor: { punctualityMinor: 12301n, attendanceMinor: 12301n, baseMinor: 123008n } });
    expect(importesDelAccess({ ...f, SueldoARecibir: 1500.505 })).toMatchObject({ ok: false, motivo: 'importe_no_exacto' });
    expect(importesDelAccess({ ...f, Sueldo: 1230.085 })).toMatchObject({ ok: false, motivo: 'importe_no_exacto' });
  });
});

describe('[NE.4.4] R4c — el banco pactado', () => {
  it('el banco va de 0 a lo pactado: más que eso dejaría el efectivo negativo', () => {
    const f = { SueldoARecibir: 1500.5, Sueldo: 2500, DespensaTotal: 60.25, PuntualidadTotal: 250, AsistenciaTotal: 250, PagoBanco: 1200.25 };
    expect(importesDelAccess(f)).toMatchObject({ ok: true, valor: { weeklyPayMinor: 150050n, bankMinor: 120025n } });
    expect(importesDelAccess({ ...f, PagoBanco: 1500.5 })).toMatchObject({ ok: true, valor: { bankMinor: 150050n } });
    expect(importesDelAccess({ ...f, PagoBanco: null })).toMatchObject({ ok: true, valor: { bankMinor: 0n } });
    expect(importesDelAccess({ ...f, PagoBanco: 1500.51 })).toMatchObject({ ok: false, motivo: 'importe_invalido' });
    expect(importesDelAccess({ ...f, PagoBanco: 1200.255 })).toMatchObject({ ok: false, motivo: 'importe_no_exacto' });
  });

  it('cambiar sólo el banco es un cambio de sueldo: abre otra vigencia', () => {
    const r = cambiarSueldo([tramo()], { ...IMP, bankMinor: 100000n, desde: '2027-01-08', authority: 'RH' });
    expect(r).toMatchObject({ ok: true, valor: { cierre: { validTo: '2027-01-07' }, alta: { bankMinor: 100000n } } });
    expect(cambiarSueldo([tramo()], { ...IMP, bankMinor: 250001n, desde: '2027-01-08', authority: 'RH' })).toMatchObject({ ok: false, motivo: 'importe_invalido' });
  });
});
