import type { EstadoServidorAlta } from '@megadulces/contracts';
import { SUCURSALES_QUE_EXIGEN, seCompletaLigada } from './bandeja-kepler';

/**
 * `[ALC.7.29]` Una solicitud ligada que la Suite escribió a medias se completa.
 *
 * El testigo es el caso de prod del 2026-12-17: `AC-ALC-00171`, clave `25075`, escrita en la 07 y
 * la 08, rechazada («permiso denegado a la tabla kdud») en la 00 a la 06, omitida en el
 * concentrador, y ligada por la 08 a la misma `25075`. Cada caso que dice «sí» tiene su negativa.
 */
type Servidor = { servidor: string; estado: EstadoServidorAlta };

const CASO_171: Servidor[] = [
  { servidor: 'SC', estado: 'omitida' },
  ...['00', '01', '02', '03', '04', '05', '06'].map((servidor) => ({ servidor, estado: 'rechazada' as const })),
  { servidor: '07', estado: 'escrita' },
  { servidor: '08', estado: 'escrita' },
];

const solicitud = (over: Partial<Parameters<typeof seCompletaLigada>[0]> = {}) => ({
  estado: 'ligada',
  erp_customer_code: '25075',
  kepler: { clave: '25075', escrita_el: null, servidores: CASO_171 },
  ...over,
});

describe('[ALC.7.29] la ligada a medias se completa', () => {
  it('el caso de prod (folio 171) se completa', () => {
    expect(seCompletaLigada(solicitud())).toBe(true);
  });

  it('NO si está completa en las nueve (aunque el concentrador quede omitido)', () => {
    const nueve: Servidor[] = [{ servidor: 'SC', estado: 'omitida' }, ...SUCURSALES_QUE_EXIGEN.map((servidor) => ({ servidor, estado: 'escrita' as const }))];
    expect(seCompletaLigada(solicitud({ kepler: { clave: '25075', escrita_el: null, servidores: nueve } }))).toBe(false);
  });

  it('«ya_estaba» cuenta como puesta: no la reabre', () => {
    const nueve: Servidor[] = SUCURSALES_QUE_EXIGEN.map((servidor) => ({ servidor, estado: 'ya_estaba' as const }));
    expect(seCompletaLigada(solicitud({ kepler: { clave: '25075', escrita_el: null, servidores: nueve } }))).toBe(false);
  });

  it('NO si se ligó a OTRA clave: esa ficha no la escribió la Suite', () => {
    expect(seCompletaLigada(solicitud({ erp_customer_code: '25076' }))).toBe(false);
    expect(seCompletaLigada(solicitud({ erp_customer_code: null }))).toBe(false);
  });

  it('NO si la Suite nunca escribió (sin intento o sin clave)', () => {
    expect(seCompletaLigada(solicitud({ kepler: null }))).toBe(false);
    expect(seCompletaLigada(solicitud({ kepler: { clave: '', escrita_el: null, servidores: CASO_171 } }))).toBe(false);
  });

  it('NO si ya quedó escrita en las nueve', () => {
    expect(seCompletaLigada(solicitud({ kepler: { clave: '25075', escrita_el: '2026-12-15T17:11:43Z', servidores: CASO_171 } }))).toBe(false);
  });

  it('NO en otro estado: una cancelada o una lista no pasan por aquí', () => {
    expect(seCompletaLigada(solicitud({ estado: 'cancelada' }))).toBe(false);
    expect(seCompletaLigada(solicitud({ estado: 'lista_para_kepler' }))).toBe(false);
    expect(seCompletaLigada(solicitud({ estado: 'credito_por_aprobar' }))).toBe(false);
  });

  it('la clave con espacios de Kepler sigue siendo la misma', () => {
    expect(seCompletaLigada(solicitud({ erp_customer_code: ' 25075 ' }))).toBe(true);
  });
});
