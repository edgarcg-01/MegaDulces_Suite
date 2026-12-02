import { motivoParaNoSerCapitan } from './capitan-del-folio';

describe('[ICR.Z1.29] quién puede ser capitán del folio', () => {
  it('una persona activa, en un folio que se cuenta o se revisa, sí', () => {
    expect(motivoParaNoSerCapitan({ status: 'counting' }, { activo: true })).toBeNull();
    expect(motivoParaNoSerCapitan({ status: 'review' }, { activo: true })).toBeNull();
  });

  it('⛔ NEGATIVA: persona que no existe', () => {
    expect(motivoParaNoSerCapitan({ status: 'counting' }, null)).toBe('persona_no_existe');
    expect(motivoParaNoSerCapitan({ status: 'counting' }, undefined)).toBe('persona_no_existe');
  });

  it('⛔ NEGATIVA: persona inactiva (o sin dato de activo)', () => {
    expect(motivoParaNoSerCapitan({ status: 'counting' }, { activo: false })).toBe('persona_inactiva');
    expect(motivoParaNoSerCapitan({ status: 'counting' }, { activo: null })).toBe('persona_inactiva');
  });

  it('⛔ NEGATIVA: folio cerrado o cancelado', () => {
    expect(motivoParaNoSerCapitan({ status: 'reconciled' }, { activo: true })).toBe('folio_cerrado');
    expect(motivoParaNoSerCapitan({ status: 'cancelled' }, { activo: true })).toBe('folio_cerrado');
  });
});
