import { PARAMETROS_PROPUESTOS } from '@megadulces/contracts';
import { armarBandeja, type LecturaBandeja } from './autorizacion-pedidos.service';
import { fotoDeLaRegla } from './autorizacion-decision.service';

/**
 * `[CAU.8.10]` R1: la bandeja calcula la autorización vigente en sombra y la decisión de la persona la guarda a su
 * lado. Aquí, el cableado puro: de lo leído de la bitácora al veredicto de cada pedido. La regla, en contracts.
 */
const P = PARAMETROS_PROPUESTOS;
const lectura = (o: Partial<LecturaBandeja> = {}): LecturaBandeja => ({
  hoy: '2026-12-29',
  pedidos: [
    { sucursal: '08', serie: 1, folio: '0001842', cliente: 'C3104', importe: 1_000, fecha: '2026-12-29', nombre: 'ABARROTES EL SOL', limite: 10_000, plazo: 15, por_cobrar: 4_000, ruta_vecinal: false },
  ],
  abiertos: [],
  facturas: [],
  carril: [],
  decisiones: [],
  automaticas_hoy: [],
  freshness: { data_as_of: '2026-12-29T17:58:00Z', status: 'fresh', stale: false, age_human: '2 min', inputs: [] },
  ahora: new Date('2026-12-29T18:00:00Z'),
  ...o,
});
/** Lo que guardó la bitácora ayer al autorizarle a ese cliente un pedido igual (sin foto: como lo viejo). */
const ayer = (o: Partial<NonNullable<LecturaBandeja['previas']>[number]> = {}) => ({
  sucursal: '08', cliente: 'C3104 ', fecha: '2026-12-28',
  regla: { motivos: [], numeros: { importe: 1_000, por_cobrar_kepler: 4_000, otros_pedidos: 0 } }, ...o,
});

describe('[CAU.8.10] la autorización vigente en la bandeja', () => {
  it('con una autorización igual de ayer (la clave con espacios) → pasaría', () => {
    const p = armarBandeja(lectura({ previas: [ayer()] }), P).pendientes[0];
    expect(p.vigente).toEqual({ pasaria: true, razones: [], foto: { importe: 1_000, deuda: 5_000, vencido: 0, atraso: 0 } });
  });

  it('la de otra sucursal o de otro cliente no cuenta', () => {
    for (const v of [ayer({ sucursal: '01' }), ayer({ cliente: 'C9999' })]) {
      expect(armarBandeja(lectura({ previas: [v] }), P).pendientes[0].vigente?.razones)
        .toEqual(['nadie le autorizó un pedido en los últimos 7 días']);
    }
  });

  it('una foto que no se puede reconstruir no cuenta como aprobación', () => {
    const p = armarBandeja(lectura({ previas: [ayer({ regla: { regresa: 'abc' } })] }), P).pendientes[0];
    expect(p.vigente?.pasaria).toBe(false);
  });

  it('sin leer la bitácora (null) no se dibuja un veredicto: queda ausente', () => {
    expect(armarBandeja(lectura({ previas: null }), P).pendientes[0].vigente).toBeUndefined();
    expect(armarBandeja(lectura(), P).pendientes[0].vigente).toBeUndefined();
  });

  it('contado → null: no usa crédito', () => {
    const b = armarBandeja(lectura({
      previas: [],
      pedidos: [{ sucursal: '08', serie: 1, folio: '9', cliente: 'CONTADO', importe: 50, fecha: '2026-12-29', nombre: 'CONTADO', limite: null, plazo: null, por_cobrar: null, ruta_vecinal: false }],
    }), P);
    expect(b.contado[0].vigente).toBeNull();
  });

  it('la decisión guarda la sombra junto a lo que decidió la persona, y la vuelve a leer igual', () => {
    const p = armarBandeja(lectura({ previas: [ayer()] }), P).pendientes[0];
    const regla = fotoDeLaRegla(p, '2026-12-29T17:58:00Z');
    expect(regla['vigente']).toEqual(p.vigente);
  });
});
