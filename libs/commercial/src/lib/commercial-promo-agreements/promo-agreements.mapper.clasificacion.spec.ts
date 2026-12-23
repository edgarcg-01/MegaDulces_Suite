/**
 * `[PAM.1.1]` R1.2 — Cómo sale la clasificación en la lista y el expediente. Lo de antes de R1.2
 * sale «sin clasificar» (`null`), nunca con un valor inventado; y la vista de la sucursal no la trae.
 */
import { mapearClasificacion, mapearResumen } from './promo-agreements.mapper';

const fila = {
  origin: 'campana',
  campaign_id: 'c1',
  campaign_name: 'Tianguis',
  campaign_start_date: '2027-03-01',
  campaign_end_date: null,
  campaign_status: 'activa',
  opportunity_reason_id: null,
  opportunity_reason_label: null,
  opportunity_note: null,
  activity_id: 'a1',
  activity_label: 'TOP 52',
  moves: 'pull',
  media: [{ id: 'm1', label: 'Flyer del TOP' }, { id: 'm2', label: 'WhatsApp' }],
  media_none: false,
  classified_by_username: 'mkt_aux',
  classified_at: new Date('2027-01-05T16:30:00Z'),
};

describe('[PAM.1.1] mapearClasificacion', () => {
  it('sin «nace de», el acuerdo está sin clasificar: null', () => {
    expect(mapearClasificacion({ origin: null, activity_id: null })).toBeNull();
    expect(mapearClasificacion({})).toBeNull();
  });

  it('arma la campaña, la activación, el «mueve» y los medios con sus nombres', () => {
    expect(mapearClasificacion(fila)).toEqual({
      origin: 'campana',
      campaign: { id: 'c1', name: 'Tianguis', start_date: '2027-03-01', end_date: null, status: 'activa' },
      opportunity_reason: null,
      opportunity_note: null,
      activity: { id: 'a1', label: 'TOP 52' },
      moves: 'pull',
      media: [{ id: 'm1', label: 'Flyer del TOP' }, { id: 'm2', label: 'WhatsApp' }],
      media_none: false,
      classified_by_username: 'mkt_aux',
      classified_at: '2027-01-05T16:30:00.000Z',
    });
  });

  it('una oportunidad trae su motivo y su nota; sin campaña', () => {
    const r = mapearClasificacion({
      ...fila, origin: 'oportunidad', campaign_id: null, opportunity_reason_id: 'r1',
      opportunity_reason_label: 'Caducidad', opportunity_note: 'vence en marzo',
    });
    expect(r?.campaign).toBeNull();
    expect(r?.opportunity_reason).toEqual({ id: 'r1', label: 'Caducidad' });
    expect(r?.opportunity_note).toBe('vence en marzo');
  });

  it('los medios llegan como JSON en texto o como lista; «sin medios» sale con la lista vacía', () => {
    expect(mapearClasificacion({ ...fila, media: JSON.stringify([{ id: 'm1', label: 'Reel' }]) })?.media).toEqual([{ id: 'm1', label: 'Reel' }]);
    expect(mapearClasificacion({ ...fila, media: [], media_none: true })).toMatchObject({ media: [], media_none: true });
  });
});

describe('[PAM.1.1] la fila del tablero no trae la clasificación por sí sola', () => {
  it('mapearResumen no agrega la clave: la vista de la sucursal (D18) sale igual que antes', () => {
    const r = mapearResumen({ id: '1', proveedor: 'P', status: 'vigente', ...fila }, false);
    expect('clasificacion' in r).toBe(false);
  });
});
