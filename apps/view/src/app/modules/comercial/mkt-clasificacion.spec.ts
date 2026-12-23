/**
 * `[PAM.1.1]` R1.2 — La clasificación en la pantalla. Casos armados a mano desde la ficha R1.2.
 */
import type { TemporadaResumen } from '@megadulces/contracts';
import type { AcuerdoResumen, CampanaOpcion, CatalogosMkt, ClasificacionAcuerdo } from './promo-agreements.service';
import {
  acuerdosPorCampana,
  alternarMedio,
  alternarSinMedios,
  armarClasificacion,
  campanasComoTemporadas,
  campanasDelMes,
  campanasElegibles,
  campanasSinFechas,
  clasificacionDe,
  clasificacionVacia,
  elegirActividad,
  elegirOrigen,
  faltantesClasificacion,
  mediosTexto,
  naceDeTexto,
  servidorMandaClasificacion,
  sinClasificar,
  temporadasDeAcuerdo,
} from './mkt-clasificacion';
import { franjasDeSemana } from './mkt-calendario';

const CAT: CatalogosMkt = {
  activities: [
    { id: 'top', code: 'top_52', label: 'TOP 52', moves_default: 'pull' },
    { id: 'cab', code: 'cabecera', label: 'Cabecera', moves_default: 'piso' },
    { id: 'libre', code: 'libre', label: 'Libre', moves_default: null },
  ],
  media: [{ id: 'm1', code: 'flyer_top', label: 'Flyer del TOP' }, { id: 'm2', code: 'whatsapp', label: 'WhatsApp' }],
  opportunity_reasons: [{ id: 'r1', code: 'caducidad', label: 'Caducidad' }],
  campaigns: [],
};

const camp = (id: string, status: string, start: string | null, end: string | null): CampanaOpcion => ({
  id, name: `Campaña ${id}`, campaign_type: 'promociones', start_date: start, end_date: end, status,
});

const clasif = (cambios: Partial<ClasificacionAcuerdo> = {}): ClasificacionAcuerdo => ({
  origin: 'plan_proveedor', campaign: null, opportunity_reason: null, opportunity_note: null,
  activity: { id: 'top', label: 'TOP 52' }, moves: 'pull', media: [{ id: 'm1', label: 'Flyer del TOP' }],
  media_none: false, classified_by_username: 'aux', classified_at: null, ...cambios,
});

describe('[PAM.1.1] la forma del bloque «En el plan del año»', () => {
  it('vacía pide todo; abierta desde una campaña, ya nace de ella', () => {
    expect(faltantesClasificacion(clasificacionVacia())).toEqual(['de dónde nace', 'la activación', 'qué mueve', 'los medios (o «sin medios»)']);
    expect(clasificacionVacia('c1')).toMatchObject({ origin: 'campana', campaign_id: 'c1' });
  });

  it('elegir la activación propone su «mueve»; si la persona lo cambió, ya no lo pisa', () => {
    let f = elegirActividad(clasificacionVacia(), CAT, 'cab');
    expect(f.moves).toBe('piso');
    f = elegirActividad(f, CAT, 'top');
    expect(f.moves).toBe('pull');
    f = { ...f, moves: 'push_y_pull', moves_a_mano: true };
    expect(elegirActividad(f, CAT, 'cab').moves).toBe('push_y_pull');
  });

  it('una activación de cualquiera de las dos vías deja el «mueve» por decir', () => {
    expect(faltantesClasificacion(elegirActividad({ ...clasificacionVacia(), origin: 'plan_proveedor' }, CAT, 'libre'))).toContain('qué mueve');
  });

  it('cambiar a oportunidad quita la campaña; salir de oportunidad quita el motivo y su nota', () => {
    const conCampana = { ...clasificacionVacia('c1') };
    expect(elegirOrigen(conCampana, 'oportunidad').campaign_id).toBeNull();
    const op = { ...clasificacionVacia(), origin: 'oportunidad' as const, opportunity_reason_id: 'r1', opportunity_note: 'vence' };
    expect(elegirOrigen(op, 'plan_proveedor')).toMatchObject({ opportunity_reason_id: null, opportunity_note: '' });
  });

  it('medios: marcar uno quita «sin medios», y «sin medios» quita los medios', () => {
    let f = alternarSinMedios(clasificacionVacia());
    expect(f).toMatchObject({ media_none: true, media_ids: [] });
    f = alternarMedio(f, 'm1');
    expect(f).toMatchObject({ media_none: false, media_ids: ['m1'] });
    expect(alternarSinMedios(f)).toMatchObject({ media_none: true, media_ids: [] });
    expect(alternarMedio(f, 'm1').media_ids).toEqual([]);
  });

  it('falta la campaña si nace de una; falta el motivo si es oportunidad', () => {
    const base = { ...clasificacionVacia(), activity_id: 'top', moves: 'pull' as const, media_none: true };
    expect(faltantesClasificacion({ ...base, origin: 'campana' })).toEqual(['la campaña']);
    expect(faltantesClasificacion({ ...base, origin: 'oportunidad' })).toEqual(['el motivo de la oportunidad']);
    expect(faltantesClasificacion({ ...base, origin: 'plan_proveedor' })).toEqual([]);
  });

  it('el cuerpo que se manda no lleva lo que no aplica a su origen', () => {
    const f = { ...clasificacionVacia('c1'), origin: 'oportunidad' as const, opportunity_reason_id: 'r1',
      opportunity_note: '  vence  ', activity_id: 'top', moves: 'pull' as const, media_ids: ['m1'], media_none: false };
    expect(armarClasificacion(f)).toEqual({
      origin: 'oportunidad', campaign_id: null, opportunity_reason_id: 'r1', opportunity_note: 'vence',
      activity_id: 'top', moves: 'pull', media_ids: ['m1'], media_none: false,
    });
    expect(armarClasificacion({ ...f, origin: 'plan_proveedor' })).toMatchObject({ campaign_id: 'c1', opportunity_reason_id: null, opportunity_note: null });
  });

  it('lo guardado vuelve a la forma y conserva su «mueve»', () => {
    const f = clasificacionDe(clasif({ origin: 'campana', campaign: { id: 'c1', name: 'T', start_date: null, end_date: null, status: 'activa' }, moves: 'push' }));
    expect(f).toMatchObject({ origin: 'campana', campaign_id: 'c1', activity_id: 'top', moves: 'push', moves_a_mano: true, media_ids: ['m1'] });
    expect(clasificacionDe(null)).toEqual(clasificacionVacia());
  });
});

describe('[PAM.1.1] las campañas que se ofrecen', () => {
  const lista = [camp('a', 'activa', null, null), camp('c', 'cerrada', null, null)];
  it('en el alta, no las cerradas (salvo la que el borrador ya tenía); en «Clasificar», todas', () => {
    expect(campanasElegibles(lista, 'alta').map((c) => c.id)).toEqual(['a']);
    expect(campanasElegibles(lista, 'alta', 'c').map((c) => c.id)).toEqual(['a', 'c']);
    expect(campanasElegibles(lista, 'clasificar').map((c) => c.id)).toEqual(['a', 'c']);
  });
});

describe('[PAM.1.1] lectura: expediente y calendario', () => {
  it('nace de, en palabras', () => {
    expect(naceDeTexto(clasif())).toBe('Plan del proveedor');
    expect(naceDeTexto(clasif({ origin: 'campana', campaign: { id: 'c', name: 'Tianguis', start_date: null, end_date: null, status: null } }))).toBe('Campaña · Tianguis');
    expect(naceDeTexto(clasif({ origin: 'oportunidad', opportunity_reason: { id: 'r', label: 'Caducidad' } }))).toBe('Oportunidad · Caducidad');
  });

  it('los medios, o «Sin medios»', () => {
    expect(mediosTexto(clasif({ media: [{ id: 'a', label: 'Folleto' }, { id: 'b', label: 'Reel' }] }))).toBe('Folleto · Reel');
    expect(mediosTexto(clasif({ media: [], media_none: true }))).toBe('Sin medios');
  });

  it('la temporada sale de las fechas: uno que cruza dos, las dice las dos', () => {
    const t = (name: string, from: string, to: string) =>
      ({ id: name, key: name, name, date_rule: 'fija', fechas: [{ id: name, sale_from: from, sale_to: to, status: 'confirmada' }], productos: { confirmados: 0, descartados: 0 } }) as unknown as TemporadaResumen;
    const temporadas = [t('Día del Niño', '2027-03-20', '2027-04-30'), t('Día de las Madres', '2027-04-15', '2027-05-10'), t('Navidad', '2027-11-01', '2027-12-24')];
    expect(temporadasDeAcuerdo({ vigencia_desde: '2027-04-10', vigencia_hasta: '2027-04-20' }, temporadas)).toEqual(['Día del Niño', 'Día de las Madres']);
    expect(temporadasDeAcuerdo({ vigencia_desde: '2027-06-01', vigencia_hasta: '2027-06-30' }, temporadas)).toEqual([]);
    // «Hasta agotar»: se toma desde su arranque.
    expect(temporadasDeAcuerdo({ vigencia_desde: '2027-11-05', vigencia_hasta: null }, temporadas)).toEqual(['Navidad']);
  });

  it('sin clasificar: lo que el servidor dijo que no tiene; ni los cancelados ni lo que no se sabe', () => {
    const a = (id: string, c: ClasificacionAcuerdo | null | undefined, status = 'vigente') =>
      ({ id, status, clasificacion: c }) as unknown as AcuerdoResumen;
    const lista = [a('1', null), a('2', clasif()), a('3', null, 'cancelado'), a('4', undefined)];
    expect(sinClasificar(lista).map((x) => x.id)).toEqual(['1']);
    expect(servidorMandaClasificacion(lista)).toBe(true);
    expect(servidorMandaClasificacion([a('4', undefined)])).toBe(false);
  });

  it('las campañas con fechas se acomodan en los carriles de las temporadas; sin las dos fechas van aparte', () => {
    const lista = [camp('t', 'activa', '2027-03-08', '2027-03-14'), camp('s', 'activa', '2027-03-01', null), camp('x', 'cerrada', null, null)];
    const semana = ['2027-03-08', '2027-03-09', '2027-03-10', '2027-03-11', '2027-03-12', '2027-03-13', '2027-03-14'];
    const fr = franjasDeSemana(campanasComoTemporadas(lista), semana);
    expect(fr.map((f) => [f.nombre, f.colDesde, f.colHasta, f.clave.startsWith('camp:')])).toEqual([['Campaña t', 1, 7, true]]);
    expect(campanasSinFechas(lista).map((c) => c.id)).toEqual(['s']);
    expect(campanasDelMes(lista, '2027-03-01', '2027-03-31').map((c) => c.id)).toEqual(['t']);
  });

  it('cuántos acuerdos corren en cada campaña (sin los cancelados)', () => {
    const conCamp = (id: string, status = 'vigente') =>
      ({ id, status, clasificacion: clasif({ campaign: { id: 'c1', name: 'T', start_date: null, end_date: null, status: null } }) }) as unknown as AcuerdoResumen;
    expect(acuerdosPorCampana([conCamp('1'), conCamp('2'), conCamp('3', 'cancelado')]).get('c1')).toBe(2);
  });
});
