import { testigoDeKepler, type CobroKepler } from './sombra-cobro';

/**
 * `[CAU.1.5]` El testigo compara también la forma de pago: el complemento la declara. El caso real (2026-12-15, prod):
 * un «SPEI Recibido» que la Suite propone `03` y la persona capturó `01`, y la bandeja lo daba por «coincide».
 */
describe('[CAU.1.5] testigoDeKepler — forma de pago', () => {
  const k = (o: Partial<CobroKepler>): CobroKepler => ({ sucursal: '08', folio: '0000500', cliente: 'C2035', total: 6575.29, fecha_pago: '2026-11-28', forma_pago: '01', facturas: ['0000902'], ...o });
  const p = { sucursal: '08', cliente: 'C2035', factura: '0000902', importe: 6575.29, dia: '2026-11-27' };

  it('mismo cliente y factura, pero Kepler dice efectivo y el banco transferencia: otra_forma_de_pago, con su cobro', () => {
    const t = testigoDeKepler({ ...p, forma_pago: '03' }, [k({})]);
    expect(t.testigo).toBe('otra_forma_de_pago');
    expect(t.cobro?.folio).toBe('0000500');
  });

  it('la misma forma (con espacios del ODS) coincide', () => {
    expect(testigoDeKepler({ ...p, forma_pago: '01' }, [k({ forma_pago: ' 01 ' })]).testigo).toBe('coincide');
  });

  it('⛔ sin forma en alguno de los dos lados no se compara: coincide por cliente y factura', () => {
    expect(testigoDeKepler({ ...p, forma_pago: '03' }, [k({ forma_pago: null })]).testigo).toBe('coincide');
    expect(testigoDeKepler({ ...p, forma_pago: null }, [k({})]).testigo).toBe('coincide');
    expect(testigoDeKepler(p, [k({})]).testigo).toBe('coincide');
  });

  it('⛔ otra factura sigue siendo otra_factura aunque la forma también difiera', () => {
    expect(testigoDeKepler({ ...p, forma_pago: '03' }, [k({ facturas: ['0000777'] })]).testigo).toBe('otra_factura');
  });

  it('el cobro atestiguado con otra forma queda usado: no atestigua otro depósito igual', () => {
    const usados = new Set<string>();
    expect(testigoDeKepler({ ...p, forma_pago: '03' }, [k({})], usados).testigo).toBe('otra_forma_de_pago');
    expect(testigoDeKepler({ ...p, forma_pago: '03' }, [k({})], usados).testigo).toBe('sin_cobro');
  });
});
