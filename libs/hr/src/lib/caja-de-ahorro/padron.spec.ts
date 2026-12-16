import {
  inscribir, cambiarCuota, cambiarEstado, darDeBaja,
  cuotaVigenteA, estadoVigenteA, eraSocioA, contrastarRecibo, esMarcaQuePideAtencion,
  esFecha, diaAnterior,
  type Socio, type Cuota, type TramoDeEstado,
} from './padron';

/**
 * `[CAH.1.0a/b/c/d]` — **El padrón.**
 *
 * Lo que estos casos defienden es la DIRECCIÓN de la flecha. Hoy el frente deriva todo del
 * recibo; estas funciones existen para que el fondo dicte y el recibo atestigüe. Si alguien
 * vuelve a derivar —acepta un alta sin autoridad, deja cambiar la cuota con efecto retroactivo,
 * o hace que un descuento de alguien que nadie inscribió pase sin marca— esto se pone rojo.
 *
 * El caso que más importa es `no_es_socio`: es exactamente el defecto medido en prod el
 * 2026-12-14, donde `asentarSemana` le abre una cuenta **inmutable** del libro a quien caiga en
 * el recibo, sin que nadie lo haya autorizado.
 */

const socio = (o: Partial<Socio> = {}): Socio => ({
  employeeCode: '0123', memberNo: 118, joinedOn: '2026-01-03',
  leftOn: null, leftReason: null, authority: 'Edgar', ...o,
});
const cuota = (o: Partial<Cuota> = {}): Cuota => ({
  weeklyAmountMinor: 50_000n, validFrom: '2026-01-03', validTo: null, authority: 'Edgar', ...o,
});
const tramo = (o: Partial<TramoDeEstado> = {}): TramoDeEstado => ({
  status: 'activo', reason: null, validFrom: '2026-01-03', validTo: null, authority: 'Edgar', ...o,
});

describe('las fechas', () => {
  it('rechaza un día que no existe, no sólo un formato raro', () => {
    expect(esFecha('2026-01-03')).toBe(true);
    expect(esFecha('2026-02-30')).toBe(false);   // ⛔ el formato está bien y el día no existe
    expect(esFecha('2026-13-01')).toBe(false);
    expect(esFecha('03/01/2026')).toBe(false);
    expect(esFecha(20260103)).toBe(false);
  });

  it('cierra una vigencia el día anterior, cruzando mes y año', () => {
    expect(diaAnterior('2026-03-01')).toBe('2026-02-28');
    expect(diaAnterior('2027-01-01')).toBe('2026-12-31');
    expect(diaAnterior('2028-03-01')).toBe('2028-02-29');   // bisiesto
  });
});

describe('inscribir', () => {
  it('produce las TRES filas del alta: socio, cuota y estado, todas desde el mismo día', () => {
    const r = inscribir({ employeeCode: '0123', memberNo: 118, joinedOn: '2026-01-03', weeklyAmountMinor: 50_000n, authority: 'Edgar' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.socio.memberNo).toBe(118);
    expect(r.valor.socio.leftOn).toBeNull();
    expect(r.valor.cuota.weeklyAmountMinor).toBe(50_000n);
    expect(r.valor.cuota.validFrom).toBe('2026-01-03');
    expect(r.valor.tramo.status).toBe('activo');
    expect(r.valor.tramo.validFrom).toBe('2026-01-03');
  });

  it('⛔ un alta SIN AUTORIDAD no se puede auditar: se rechaza', () => {
    const r = inscribir({ employeeCode: '0123', memberNo: 118, joinedOn: '2026-01-03', weeklyAmountMinor: 50_000n, authority: '   ' });
    expect(r).toMatchObject({ ok: false, motivo: 'autoridad_vacia' });
  });

  it('⛔ una cuota de CERO es una suspensión, no un alta', () => {
    const r = inscribir({ employeeCode: '0123', memberNo: 118, joinedOn: '2026-01-03', weeklyAmountMinor: 0n, authority: 'Edgar' });
    expect(r).toMatchObject({ ok: false, motivo: 'cuota_invalida' });
  });

  it('⛔ rechaza número cero, negativo o con decimales, y fecha inválida', () => {
    const base = { employeeCode: '0123', joinedOn: '2026-01-03', weeklyAmountMinor: 50_000n, authority: 'Edgar' };
    expect(inscribir({ ...base, memberNo: 0 })).toMatchObject({ motivo: 'numero_invalido' });
    expect(inscribir({ ...base, memberNo: -3 })).toMatchObject({ motivo: 'numero_invalido' });
    expect(inscribir({ ...base, memberNo: 1.5 })).toMatchObject({ motivo: 'numero_invalido' });
    expect(inscribir({ ...base, memberNo: 118, joinedOn: '2026-02-30' })).toMatchObject({ motivo: 'fecha_invalida' });
    expect(inscribir({ ...base, memberNo: 118, employeeCode: '  ' })).toMatchObject({ motivo: 'empleado_vacio' });
  });
});

describe('cambiar la cuota', () => {
  it('cierra la vigente el día ANTERIOR: ni hueco ni solape', () => {
    const r = cambiarCuota(socio(), [cuota()], { desde: '2026-07-04', weeklyAmountMinor: 80_000n, authority: 'Edgar' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.cierre.validTo).toBe('2026-07-03');
    expect(r.valor.alta.validFrom).toBe('2026-07-04');
    expect(r.valor.alta.weeklyAmountMinor).toBe(80_000n);
  });

  it('⛔ no deja empezar el mismo día que la vigente: eso es el solape que la base rechaza', () => {
    const r = cambiarCuota(socio(), [cuota()], { desde: '2026-01-03', weeklyAmountMinor: 80_000n, authority: 'Edgar' });
    expect(r).toMatchObject({ ok: false, motivo: 'fecha_no_posterior' });
  });

  it('⛔ no deja regir desde antes del alta', () => {
    const r = cambiarCuota(socio(), [cuota()], { desde: '2025-12-01', weeklyAmountMinor: 80_000n, authority: 'Edgar' });
    expect(r).toMatchObject({ ok: false, motivo: 'fecha_anterior_al_alta' });
  });

  it('⛔ cambiar a la MISMA cuota no es un cambio', () => {
    const r = cambiarCuota(socio(), [cuota()], { desde: '2026-07-04', weeklyAmountMinor: 50_000n, authority: 'Edgar' });
    expect(r).toMatchObject({ ok: false, motivo: 'misma_cuota' });
  });

  it('⛔ a quien ya salió del fondo no se le cambia la cuota', () => {
    const r = cambiarCuota(socio({ leftOn: '2026-06-01', leftReason: 'renuncia' }), [cuota()], { desde: '2026-07-04', weeklyAmountMinor: 80_000n, authority: 'Edgar' });
    expect(r).toMatchObject({ ok: false, motivo: 'ya_dado_de_baja' });
  });
});

describe('suspender y reanudar', () => {
  it('suspende con su motivo y cierra el tramo anterior el día antes', () => {
    const r = cambiarEstado(socio(), [tramo()], { desde: '2026-05-02', status: 'suspendido', reason: 'incapacidad', authority: 'RH' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.cierre.validTo).toBe('2026-05-01');
    expect(r.valor.alta).toMatchObject({ status: 'suspendido', reason: 'incapacidad', validFrom: '2026-05-02' });
  });

  it('⛔ una suspensión SIN MOTIVO no se puede auditar', () => {
    const r = cambiarEstado(socio(), [tramo()], { desde: '2026-05-02', status: 'suspendido', reason: '  ', authority: 'RH' });
    expect(r).toMatchObject({ ok: false, motivo: 'motivo_vacio' });
  });

  it('reanudar no pide motivo, y rechaza reanudar a quien ya estaba activo', () => {
    const tramos = [tramo({ status: 'suspendido', reason: 'incapacidad', validFrom: '2026-05-02' })];
    expect(cambiarEstado(socio(), tramos, { desde: '2026-06-06', status: 'activo', reason: null, authority: 'RH' }).ok).toBe(true);
    expect(cambiarEstado(socio(), [tramo()], { desde: '2026-06-06', status: 'activo', reason: null, authority: 'RH' }))
      .toMatchObject({ ok: false, motivo: 'mismo_estado' });
  });
});

describe('dar de baja', () => {
  it('cierra la membresía, el tramo y la cuota el mismo día', () => {
    const r = darDeBaja(socio(), [cuota()], [tramo()], { el: '2026-09-05', reason: 'fin de la relación laboral' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.socio).toEqual({ leftOn: '2026-09-05', leftReason: 'fin de la relación laboral' });
    expect(r.valor.cierreDelTramo.validTo).toBe('2026-09-05');
    expect(r.valor.cierreDeLaCuota).toEqual({ validTo: '2026-09-05' });
  });

  it('⛔ una baja SIN MOTIVO no entra: es lo mismo que la base rechaza con baja_ck', () => {
    expect(darDeBaja(socio(), [cuota()], [tramo()], { el: '2026-09-05', reason: '   ' }))
      .toMatchObject({ ok: false, motivo: 'motivo_vacio' });
  });

  it('⛔ no se da de baja dos veces', () => {
    const s = socio({ leftOn: '2026-06-01', leftReason: 'renuncia' });
    expect(darDeBaja(s, [], [], { el: '2026-09-05', reason: 'otra vez' })).toMatchObject({ ok: false, motivo: 'ya_dado_de_baja' });
  });

  it('el día de la baja la persona TODAVÍA era socia; el siguiente ya no', () => {
    const s = socio({ leftOn: '2026-09-05', leftReason: 'renuncia' });
    expect(eraSocioA('2026-09-05', s)).toBe(true);
    expect(eraSocioA('2026-09-06', s)).toBe(false);
    expect(eraSocioA('2025-12-31', s)).toBe(false);
  });
});

describe('leer el padrón a una fecha', () => {
  const cuotas = [
    cuota({ weeklyAmountMinor: 80_000n, validFrom: '2026-07-04', validTo: null }),
    cuota({ weeklyAmountMinor: 50_000n, validFrom: '2026-01-03', validTo: '2026-07-03' }),
  ];
  it('la cuota del 3 de julio es la vieja, y la del 4 la nueva', () => {
    expect(cuotaVigenteA('2026-07-03', cuotas)?.weeklyAmountMinor).toBe(50_000n);
    expect(cuotaVigenteA('2026-07-04', cuotas)?.weeklyAmountMinor).toBe(80_000n);
  });
  it('⛔ antes del alta NO hay cuota: null, que no es cero', () => {
    expect(cuotaVigenteA('2025-12-31', cuotas)).toBeNull();
  });
  it('el estado se lee igual', () => {
    const tramos = [tramo({ status: 'suspendido', reason: 'incapacidad', validFrom: '2026-05-02', validTo: '2026-06-05' }), tramo({ validTo: '2026-05-01' })];
    expect(estadoVigenteA('2026-05-10', tramos)?.status).toBe('suspendido');
    expect(estadoVigenteA('2026-04-10', tramos)?.status).toBe('activo');
    expect(estadoVigenteA('2026-07-10', tramos)).toBeNull();
  });
});

describe('⭐⭐ el recibo como TESTIGO', () => {
  const base = { employeeCode: '0123', semana: '2026-03-07', cuotas: [cuota()], tramos: [tramo()] };

  it('cuadra cuando el recibo descontó lo dictado', () => {
    const c = contrastarRecibo({ ...base, descontado: 50_000n, socio: socio() });
    expect(c.marca).toBe('cuadra');
    expect(esMarcaQuePideAtencion(c.marca)).toBe(false);
    expect(c.explicacion).toBe('$500.00, como se dictó');
  });

  it('⭐ marca cuando el recibo descontó OTRA COSA, y dice los dos importes', () => {
    const c = contrastarRecibo({ ...base, descontado: 30_000n, socio: socio() });
    expect(c.marca).toBe('importe_distinto');
    expect(c.dictado).toBe(50_000n);
    expect(c.descontado).toBe(30_000n);
    expect(c.explicacion).toBe('el fondo dictó $500.00 y el recibo descontó $300.00');
  });

  it('⭐ marca cuando NO descontó nada y la persona estaba activa', () => {
    const c = contrastarRecibo({ ...base, descontado: null, socio: socio() });
    expect(c.marca).toBe('sin_descuento');
    expect(c.explicacion).toBe('el fondo dictó $500.00 y el recibo no descontó nada');
  });

  it('⭐⭐ EL CASO QUE IMPORTA: descontarle a quien nadie inscribió se marca, no se asienta', () => {
    const c = contrastarRecibo({ ...base, descontado: 50_000n, socio: null });
    expect(c.marca).toBe('no_es_socio');
    expect(c.dictado).toBeNull();
    expect(c.explicacion).toContain('nadie la inscribió');
  });

  it('⭐⭐ y también a quien se dio de baja ANTES de esa semana', () => {
    const c = contrastarRecibo({ ...base, descontado: 50_000n, socio: socio({ leftOn: '2026-02-01', leftReason: 'renuncia' }) });
    expect(c.marca).toBe('no_es_socio');
  });

  it('suspendido y sin descuento CUADRA: no es un hueco, es lo esperado', () => {
    const tramos = [tramo({ status: 'suspendido', reason: 'incapacidad' })];
    const c = contrastarRecibo({ ...base, tramos, descontado: null, socio: socio() });
    expect(c.marca).toBe('cuadra');
    expect(c.explicacion).toContain('incapacidad');
  });

  it('⭐ pero suspendido CON descuento se marca', () => {
    const tramos = [tramo({ status: 'suspendido', reason: 'incapacidad' })];
    const c = contrastarRecibo({ ...base, tramos, descontado: 50_000n, socio: socio() });
    expect(c.marca).toBe('descuento_en_suspension');
    expect(esMarcaQuePideAtencion(c.marca)).toBe(true);
  });

  it('⛔ socio sin cuota que rija esa semana: se declara, no se asume cero', () => {
    const c = contrastarRecibo({ ...base, semana: '2025-12-27', descontado: 50_000n, socio: socio({ joinedOn: '2025-12-01' }) });
    expect(c.marca).toBe('sin_cuota_dictada');
    expect(c.dictado).toBeNull();
  });

  it('las cinco marcas que no son «cuadra» piden atención, y «cuadra» no', () => {
    for (const m of ['importe_distinto', 'sin_descuento', 'descuento_en_suspension', 'no_es_socio', 'sin_cuota_dictada'] as const) {
      expect(esMarcaQuePideAtencion(m)).toBe(true);
    }
    expect(esMarcaQuePideAtencion('cuadra')).toBe(false);
  });
});

describe('[CAH.2.1] un cambio con fecha ANTERIOR al último no reescribe la historia', () => {
  // Medido contra Postgres el 2026-12-16: con la fecha dentro de una vigencia YA CERRADA, el relevo
  // cerraba la vigencia ABIERTA con un fin anterior a su inicio, y la base respondía con un 500.
  const dosCuotas = [cuota({ validTo: '2026-02-27' }), cuota({ weeklyAmountMinor: 80_000n, validFrom: '2026-02-28' })];
  const dosTramos = [
    tramo({ validTo: '2026-05-01' }),
    tramo({ status: 'suspendido', reason: 'incapacidad', validFrom: '2026-05-02', validTo: '2026-06-05' }),
    tramo({ validFrom: '2026-06-06' }),
  ];

  it('⛔ una cuota que caería en la historia cerrada se rechaza, y dice desde cuándo rige la vigente', () => {
    const r = cambiarCuota(socio(), dosCuotas, { desde: '2026-02-07', weeklyAmountMinor: 60_000n, authority: 'Edgar' });
    expect(r).toMatchObject({ ok: false, motivo: 'fecha_no_posterior' });
    expect(r.ok ? '' : r.razon).toMatch(/2026-02-28/);
  });

  it('después de la última, sí: cierra la vigente el día antes', () => {
    const r = cambiarCuota(socio(), dosCuotas, { desde: '2026-04-04', weeklyAmountMinor: 60_000n, authority: 'Edgar' });
    expect(r.ok && r.valor.cierre.validTo).toBe('2026-04-03');
  });

  it('⛔ un estado que caería en la historia cerrada se rechaza, y dice desde cuándo rige el vigente', () => {
    const r = cambiarEstado(socio(), dosTramos, { desde: '2026-05-16', status: 'activo', reason: null, authority: 'RH' });
    expect(r).toMatchObject({ ok: false, motivo: 'fecha_no_posterior' });
    expect(r.ok ? '' : r.razon).toMatch(/2026-06-06/);
  });

  it('⛔ una baja antes del último cambio (de estado o de cuota) se rechaza; el mismo día, no', () => {
    const r = darDeBaja(socio(), dosCuotas, dosTramos, { el: '2026-05-09', reason: 'renuncia' });
    expect(r).toMatchObject({ ok: false, motivo: 'baja_antes_del_ultimo_cambio' });
    expect(r.ok ? '' : r.razon).toMatch(/2026-06-06/);
    expect(darDeBaja(socio(), dosCuotas, [tramo()], { el: '2026-02-20', reason: 'renuncia' }))
      .toMatchObject({ ok: false, motivo: 'baja_antes_del_ultimo_cambio' });
    expect(darDeBaja(socio(), dosCuotas, dosTramos, { el: '2026-06-06', reason: 'renuncia' }).ok).toBe(true);
  });
});
