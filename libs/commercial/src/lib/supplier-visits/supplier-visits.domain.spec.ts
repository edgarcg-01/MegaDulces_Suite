import { mensajeVisita, type CrearOfertaVisitaDto } from '@megadulces/contracts';
import {
  huecosLibres, porQueFaltanHuecos, porQueNoCancela, porQueNoElige, situacionOferta, validarHorario, validarNota, validarOferta, VisitasError,
} from './supplier-visits.domain';

/** `[PQ.3.13]` Visitas por WhatsApp — el dominio (anexo C §10.25; DC20, DC21, DC57–DC60). */

const error = (f: () => unknown) => {
  try { f(); } catch (e) { return e instanceof VisitasError ? `${e.tipo}: ${e.message}` : `crudo: ${String(e)}`; }
  return 'nada';
};

describe('[PQ.3.13] el horario de visitas (DC21)', () => {
  it('lo ordena por día y hora; vacío = ya no recibe', () => {
    expect(validarHorario({ rangos: [
      { weekday: 4, start_time: '10:00', end_time: '14:00' },
      { weekday: 2, start_time: '16:00', end_time: '18:00' },
      { weekday: 2, start_time: '10:00', end_time: '12:00' },
    ] }).map((r) => `${r.weekday} ${r.start_time}`)).toEqual(['2 10:00', '2 16:00', '4 10:00']);
    expect(validarHorario({ rangos: [] })).toEqual([]);
  });

  it('tocarse no es encimarse; encimarse no se acepta y se dice cuál', () => {
    expect(validarHorario({ rangos: [{ weekday: 1, start_time: '10:00', end_time: '12:00' }, { weekday: 1, start_time: '12:00', end_time: '14:00' }] })).toHaveLength(2);
    expect(error(() => validarHorario({ rangos: [{ weekday: 1, start_time: '10:00', end_time: '12:00' }, { weekday: 1, start_time: '11:30', end_time: '14:00' }] })))
      .toBe('invalida: El lunes: los rangos de 10:00 a 12:00 y de 11:30 a 14:00 se enciman.');
  });

  it('las negativas: sin lista, día fuera de 1–7, hora mal escrita, menos de una hora, demasiados rangos', () => {
    expect(error(() => validarHorario({}))).toMatch(/^invalida: Falta el horario/);
    expect(error(() => validarHorario({ rangos: [{ weekday: 8, start_time: '10:00', end_time: '12:00' }] }))).toMatch(/día de la semana/);
    expect(error(() => validarHorario({ rangos: [{ weekday: 1, start_time: '10', end_time: '12:00' }] }))).toMatch(/como 10:00/);
    expect(error(() => validarHorario({ rangos: [{ weekday: 1, start_time: '10:00', end_time: '10:45' }] }))).toMatch(/menos de una hora/);
    expect(error(() => validarHorario({ rangos: Array.from({ length: 22 }, (_, i) => ({ weekday: (i % 7) + 1, start_time: '08:00', end_time: '09:00' })) })))
      .toMatch(/hasta 21 rangos/);
  });
});

describe('[PQ.3.13] los huecos libres (DC57, DC60)', () => {
  // 2026-12-02 es miércoles (ISO 3); 12-03 jueves (4).
  const horario = [{ weekday: 3, start_time: '10:00', end_time: '13:00' }, { weekday: 4, start_time: '10:00', end_time: '12:00' }];
  const base = { horario, ocupados: [], desde: '2026-12-02', dias: 28, duracion_min: 60, paso_min: 30, cuantos: 3 };
  const h = (xs: { date: string; start_time: string; end_time: string }[]) => xs.map((x) => `${x.date} ${x.start_time}-${x.end_time}`);

  it('los tres primeros, aunque caigan el mismo día (DC60), sin encimarse entre ellos', () => {
    expect(h(huecosLibres(base))).toEqual(['2026-12-02 10:00-11:00', '2026-12-02 11:00-12:00', '2026-12-02 12:00-13:00']);
  });

  it('lo ocupado no se ofrece; lo que termina a las 10:30 deja libre las 10:30 (se tocan, no se enciman)', () => {
    const r = huecosLibres({ ...base, ocupados: [{ fecha: '2026-12-02', desde_min: 9 * 60 + 30, hasta_min: 10 * 60 + 30 }] });
    expect(h(r)).toEqual(['2026-12-02 10:30-11:30', '2026-12-02 11:30-12:30', '2026-12-03 10:00-11:00']);
  });

  it('un horario ofrecido que espera también ocupa (DC57): el mismo hueco no se ofrece dos veces', () => {
    const r = huecosLibres({ ...base, ocupados: [{ fecha: '2026-12-02', desde_min: 600, hasta_min: 780 }] });
    expect(h(r)).toEqual(['2026-12-03 10:00-11:00', '2026-12-03 11:00-12:00', '2026-12-09 10:00-11:00']);
  });

  it('la duración del tipo cuenta (revisión 1 h 30): no cabe donde sólo hay una hora', () => {
    const r = huecosLibres({ ...base, duracion_min: 90, cuantos: 3 });
    expect(h(r)).toEqual(['2026-12-02 10:00-11:30', '2026-12-02 11:30-13:00', '2026-12-03 10:00-11:30']);
  });

  it('sin horario no inventa nada; la ventana se respeta', () => {
    expect(huecosLibres({ ...base, horario: [] })).toEqual([]);
    expect(huecosLibres({ ...base, dias: 1, cuantos: 9 })).toHaveLength(3); // sólo el miércoles 2: 10, 11, 12 (paso 30 → 10:00, 11:00 y 12:00 sin encimarse)
  });

  it('por qué faltan: sin horario, ninguno o sólo unos', () => {
    expect(porQueFaltanHuecos({ nombre: 'Ana', horario: [], huecos: 0, cuantos: 3, dias: 28 })).toBe('Ana no tiene horario de visitas declarado: sin él la Suite no inventa huecos.');
    expect(porQueFaltanHuecos({ nombre: 'Ana', horario, huecos: 0, cuantos: 3, dias: 28 })).toMatch(/no queda ningún hueco libre/);
    expect(porQueFaltanHuecos({ nombre: 'Ana', horario, huecos: 1, cuantos: 3, dias: 28 })).toMatch(/sólo queda 1 hueco libre/);
    expect(porQueFaltanHuecos({ nombre: 'Ana', horario, huecos: 3, cuantos: 3, dias: 28 })).toBeNull();
  });
});

describe('[PQ.3.13] ofrecer horarios o pedir visita (DC20, DC58)', () => {
  const dto = (o: Partial<CrearOfertaVisitaDto> = {}): CrearOfertaVisitaDto => ({
    supplier_code: 'PRV01', kind: 'executive', origin: 'supplier', executive: { name: 'Ejecutivo Prueba', whatsapp: '33 1234 5678' }, ...o,
  });

  it('normaliza el WhatsApp de México (52 + 10 dígitos) y deja el nombre limpio', () => {
    const o = validarOferta(dto());
    expect(o.executive).toEqual({ name: 'Ejecutivo Prueba', whatsapp: '523312345678' });
    expect(o.reason).toBeNull();
    expect(o.work_plan_year).toBeNull();
  });

  it('Mega Dulces pide visita: el motivo es obligatorio; si la pidió el proveedor, es opcional', () => {
    expect(error(() => validarOferta(dto({ origin: 'mega_dulces' })))).toMatch(/^invalida: Escribe el motivo/);
    expect(validarOferta(dto({ origin: 'mega_dulces', reason: ' Revisar el surtido de diciembre ' })).reason).toBe('Revisar el surtido de diciembre');
  });

  it('sin WhatsApp se puede (WhatsApp deja elegir el chat); uno que no es de México, no', () => {
    expect(validarOferta(dto({ executive: { name: 'X', whatsapp: '' } })).executive.whatsapp).toBeNull();
    expect(error(() => validarOferta(dto({ executive: { name: 'X', whatsapp: '12345' } })))).toMatch(/no es un número de México/);
  });

  it('el plan de trabajo lleva su año; los demás tipos, no', () => {
    expect(error(() => validarOferta(dto({ kind: 'work_plan' })))).toMatch(/necesita su año/);
    expect(validarOferta(dto({ kind: 'work_plan', work_plan_year: 2027 })).work_plan_year).toBe(2027);
    expect(validarOferta(dto({ kind: 'executive', work_plan_year: 2027 })).work_plan_year).toBeNull();
  });

  it('las negativas: sin proveedor, tipo raro, quién pidió raro, sin ejecutivo, quien recibe o acuerdo mal formados', () => {
    expect(error(() => validarOferta(dto({ supplier_code: ' ' })))).toMatch(/Elige el proveedor/);
    expect(error(() => validarOferta(dto({ kind: 'otra' as never })))).toMatch(/tipo de visita/);
    expect(error(() => validarOferta(dto({ origin: 'nadie' as never })))).toMatch(/quién pidió/);
    expect(error(() => validarOferta(dto({ executive: { name: '  ' } })))).toMatch(/nombre del ejecutivo/);
    expect(error(() => validarOferta(dto({ host_user_id: 'yo' })))).toMatch(/Quien recibe/);
    expect(error(() => validarOferta(dto({ agreement_id: 'x' })))).toMatch(/acuerdo no es válido/);
  });
});

describe('[PQ.3.13] la oferta: cómo va, elegir y cancelar', () => {
  const AHORA = '2026-12-02T18:00:00Z';
  const futuro = { starts_at: '2026-12-03T16:00:00Z' };
  const pasado = { starts_at: '2026-12-02T16:00:00Z' };

  it('se vence sola cuando TODOS sus horarios ya empezaron (DC57); agendada y cancelada mandan', () => {
    expect(situacionOferta({ status: 'waiting', horarios: [pasado, futuro] }, AHORA)).toBe('esperando');
    expect(situacionOferta({ status: 'waiting', horarios: [pasado] }, AHORA)).toBe('vencida');
    expect(situacionOferta({ status: 'scheduled', horarios: [pasado] }, AHORA)).toBe('agendada');
    expect(situacionOferta({ status: 'cancelled', horarios: [futuro] }, AHORA)).toBe('cancelada');
  });

  it('elegir: un horario que no ha pasado de una oferta que espera; los demás casos dicen por qué', () => {
    expect(porQueNoElige({ status: 'waiting' }, futuro, AHORA)).toBeNull();
    expect(porQueNoElige({ status: 'waiting' }, pasado, AHORA)).toBe('Ese horario ya pasó: ofrece otros.');
    expect(porQueNoElige({ status: 'scheduled' }, futuro, AHORA)).toMatch(/ya quedó agendada/);
    expect(porQueNoElige({ status: 'cancelled' }, futuro, AHORA)).toMatch(/cancelada/);
  });

  it('cancelar: sólo la que espera (también la vencida), con nota', () => {
    expect(porQueNoCancela({ status: 'waiting' })).toBeNull();
    expect(porQueNoCancela({ status: 'scheduled' })).toMatch(/cancélala en Citas/);
    expect(error(() => validarNota({ note: ' ' }))).toMatch(/por qué ya no procede/);
    expect(validarNota({ note: ' El proveedor ya no vendrá ' })).toBe('El proveedor ya no vendrá');
  });
});

describe('[PQ.3.13] el mensaje (contrato, puro)', () => {
  const huecos = [{ date: '2026-12-08', start_time: '10:00', end_time: '11:00' }, { date: '2026-12-09', start_time: '12:30', end_time: '13:30' }];

  it('cuando la pidió el proveedor: quién escribe, la visita que pidió, los horarios numerados y la pregunta', () => {
    expect(mensajeVisita({ ejecutivo: 'Luis', quien: 'Ana Compras', origin: 'supplier', reason: null, huecos })).toBe([
      'Hola, Luis. Le escribe Ana Compras, de Compras de Mega Dulces.',
      'Sobre la visita que nos pidió:',
      'Le propongo estos horarios:',
      '1) martes 8 de diciembre, de 10:00 a 11:00',
      '2) miércoles 9 de diciembre, de 12:30 a 13:30',
      '¿Cuál le acomoda? Con su respuesta la dejamos agendada.',
    ].join('\n'));
  });

  it('cuando la pide Mega Dulces: con su motivo, sin el punto final repetido', () => {
    const m = mensajeVisita({ ejecutivo: 'Luis', quien: 'Ana', origin: 'mega_dulces', reason: 'revisar el surtido de diciembre.', huecos });
    expect(m.split('\n')[1]).toBe('Nos gustaría que nos visitara para revisar el surtido de diciembre.');
  });
});
