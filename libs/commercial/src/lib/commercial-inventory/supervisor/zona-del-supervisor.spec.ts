import { rotuloDeZona, zonaDelSupervisor, zonaDelSupervisorSql } from './zona-del-supervisor';

/** `[ICR.Z1.27]` La zona del supervisor = zona + pasillo (4 supervisores en Yurécuaro: TA, TB, TC, bodega). */
describe('[ICR.Z1.27] zona del supervisor', () => {
  it('zona + pasillo; sin pasillo, la zona; sin nada, null', () => {
    expect(zonaDelSupervisor('T', 'A')).toBe('TA');
    expect(zonaDelSupervisor('B', 'C')).toBe('BC');
    expect(zonaDelSupervisor('T', null)).toBe('T');
    expect(zonaDelSupervisor(null, null)).toBeNull();
    expect(zonaDelSupervisor(' T ', ' B ')).toBe('TB');
  });
  it('el rótulo dice dónde: Tienda/Bodega y el pasillo', () => {
    expect(['TA', 'BC', 'T', 'B', '-', 'X9'].map(rotuloDeZona)).toEqual(['Tienda · pasillo A', 'Bodega · pasillo C', 'Tienda', 'Bodega', 'Sin zona', 'X9']);
  });
  it('⛔ la llave SQL concatena zona y pasillo de la MISMA fila (alias)', () => {
    expect(zonaDelSupervisorSql('b')).toBe("NULLIF(btrim(COALESCE(b.zona, '')) || btrim(COALESCE(b.pasillo, '')), '')");
  });
});
