import { AcuerdosError } from './supplier-agreements.domain';
import {
  fueraPorque, ordenarCandidatos, porQueNoCambiaArea, porQueNoEste, porQueNoSeLiga, validarLiga, validarQuitar,
  type AcuerdoParaLigar, type MktnParaLigar,
} from './supplier-agreements.mktn.domain';

/** `[PQ.3.10.2]` La liga de un acuerdo de Mercadotecnia con su MKTN001 (anexo C §10.24; DC55, DC56). */

const A: AcuerdoParaLigar = { id: 'aaaaaaaa-0000-4000-8000-000000000001', area: 'marketing', status: 'pending', promo_agreement_id: null };
const P: MktnParaLigar = { id: 'bbbbbbbb-0000-4000-8000-000000000001', status: 'autorizado', borrado: false, mismo_proveedor: true, ligado_a: null };

const error = (f: () => unknown) => {
  try { f(); } catch (e) { return e instanceof AcuerdosError ? `${e.tipo}: ${e.message}` : `crudo: ${String(e)}`; }
  return 'nada';
};

describe('[PQ.3.10.2] qué acuerdo se liga', () => {
  it('sólo uno de Mercadotecnia: los de Compras, Finanzas, Dirección y del proveedor, no', () => {
    expect(porQueNoSeLiga(A)).toBeNull();
    for (const area of ['compras', 'finanzas', 'direccion', 'supplier'] as const) {
      expect(porQueNoSeLiga({ ...A, area })).toBe('Sólo un acuerdo de Mercadotecnia se liga a un MKTN001.');
    }
  });

  it('pendiente, en curso o cumplido sí (el MKTN001 puede formalizarse después de cumplir, DC56); cancelado no', () => {
    for (const status of ['pending', 'in_progress', 'done'] as const) expect(porQueNoSeLiga({ ...A, status })).toBeNull();
    expect(porQueNoSeLiga({ ...A, status: 'cancelled' })).toMatch(/cancelado/);
  });
});

describe('[PQ.3.10.2] qué MKTN001 se le liga', () => {
  it('el del mismo proveedor o el que no guarda la clave (lo decide la persona), sí', () => {
    expect(porQueNoEste(A.id, P)).toBeNull();
    expect(porQueNoEste(A.id, { ...P, mismo_proveedor: null })).toBeNull();
    expect(porQueNoEste(A.id, { ...P, status: 'borrador' })).toBeNull();
    expect(porQueNoEste(A.id, { ...P, status: 'cerrado' })).toBeNull();
  });

  it('el de otro proveedor, el cancelado, el borrado y el que ya cumple OTRO acuerdo, no', () => {
    expect(porQueNoEste(A.id, { ...P, mismo_proveedor: false })).toBe('Ese MKTN001 es de otro proveedor.');
    expect(porQueNoEste(A.id, { ...P, status: 'cancelado' })).toMatch(/cancelado/);
    expect(porQueNoEste(A.id, { ...P, borrado: true })).toMatch(/ya no existe/);
    expect(porQueNoEste(A.id, { ...P, ligado_a: 'cccccccc-0000-4000-8000-000000000009' })).toMatch(/ya cumple otro acuerdo/);
  });

  it('el que ya es SUYO sí (sin importar mayúsculas del id)', () => {
    expect(porQueNoEste(A.id, { ...P, ligado_a: A.id.toUpperCase() })).toBeNull();
  });
});

describe('[PQ.3.10.2] ligar', () => {
  it('lo normal: se liga (false = hay que escribir)', () => {
    expect(validarLiga(A, P)).toBe(false);
  });

  it('ligar dos veces al mismo no escribe nada ni truena', () => {
    expect(validarLiga({ ...A, promo_agreement_id: P.id }, { ...P, ligado_a: A.id })).toBe(true);
  });

  it('un acuerdo ligado a OTRO MKTN001 no se cambia en silencio (409)', () => {
    expect(error(() => validarLiga({ ...A, promo_agreement_id: 'dddddddd-0000-4000-8000-000000000001' }, P)))
      .toBe('conflicto: Este acuerdo ya está ligado a otro MKTN001: quita esa liga primero.');
  });

  it('las negativas, cada una con su código: área (409), cancelado (409), borrado (404), otro proveedor (409), de otro acuerdo (409)', () => {
    expect(error(() => validarLiga({ ...A, area: 'compras' }, P))).toMatch(/^conflicto: Sólo un acuerdo de Mercadotecnia/);
    expect(error(() => validarLiga({ ...A, status: 'cancelled' }, P))).toMatch(/^conflicto: El acuerdo está cancelado/);
    expect(error(() => validarLiga(A, { ...P, borrado: true }))).toMatch(/^no_encontrado: /);
    expect(error(() => validarLiga(A, { ...P, mismo_proveedor: false }))).toMatch(/^conflicto: Ese MKTN001 es de otro proveedor/);
    expect(error(() => validarLiga(A, { ...P, status: 'cancelado' }))).toMatch(/^conflicto: Ese MKTN001 está cancelado/);
    expect(error(() => validarLiga(A, { ...P, ligado_a: 'cccccccc-0000-4000-8000-000000000009' }))).toMatch(/^conflicto: Ese MKTN001 ya cumple otro/);
  });

  it('el área se revisa antes que el MKTN001: el motivo es el del acuerdo', () => {
    expect(error(() => validarLiga({ ...A, area: 'finanzas' }, { ...P, mismo_proveedor: false }))).toMatch(/Mercadotecnia/);
  });
});

describe('[PQ.3.10.2] quitar la liga y cambiar el área', () => {
  it('sólo se quita la que existe', () => {
    expect(error(() => validarQuitar({ promo_agreement_id: P.id }))).toBe('nada');
    expect(error(() => validarQuitar({ promo_agreement_id: null }))).toBe('conflicto: El acuerdo no está ligado a ningún MKTN001.');
  });

  it('el ligado se queda en Mercadotecnia; el que no está ligado cambia de área libre', () => {
    expect(porQueNoCambiaArea(P.id, 'marketing')).toBeNull();
    expect(porQueNoCambiaArea(P.id, 'compras')).toMatch(/quita la liga antes/);
    expect(porQueNoCambiaArea(null, 'compras')).toBeNull();
  });
});

describe('[PQ.3.10.2] la lista para elegir', () => {
  it('por qué no se ofrece cada uno, para contarlo', () => {
    expect(fueraPorque(A.id, P)).toBeNull();
    expect(fueraPorque(A.id, { ...P, status: 'cancelado', mismo_proveedor: false })).toBe('cancelados');
    expect(fueraPorque(A.id, { ...P, mismo_proveedor: false })).toBe('otro_proveedor');
    expect(fueraPorque(A.id, { ...P, ligado_a: 'cccccccc-0000-4000-8000-000000000009' })).toBe('de_otro_acuerdo');
    expect(fueraPorque(A.id, { ...P, ligado_a: A.id })).toBeNull();
  });

  it('mismo proveedor primero, después sin clave; lo negociado más nuevo arriba; empates por id', () => {
    const xs = [
      { id: 'b', mismo_proveedor: null, fecha_negociacion: '2026-12-01' },
      { id: 'a', mismo_proveedor: true, fecha_negociacion: '2026-10-01' },
      { id: 'c', mismo_proveedor: true, fecha_negociacion: '2026-11-15' },
      { id: 'e', mismo_proveedor: null, fecha_negociacion: '2026-12-01' },
    ];
    expect(ordenarCandidatos(xs).map((x) => x.id)).toEqual(['c', 'a', 'b', 'e']);
    expect(xs.map((x) => x.id)).toEqual(['b', 'a', 'c', 'e']); // no toca el arreglo de entrada
  });
});
