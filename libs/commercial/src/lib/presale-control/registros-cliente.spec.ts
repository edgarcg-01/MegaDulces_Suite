/** `[MCP.89]` El cliente con dos registros en Kepler: la cajera elige a cuál se carga, y lo ya cobrado en el otro se ve. */
import { delMismoTotal, motivosDeTicketsAMano, type TicketAMano } from './ticket-kepler/ticket-kepler.compuerta';
import { elegirRegistro, opcionesDeRegistro, type OtroRegistro } from './registros-cliente';

const otro = (clave: string, activo = true): OtroRegistro => ({ clave, nombre: 'ABARROTES PRUEBA', telefono: '3510000000', activo });

describe('[MCP.89] elegirRegistro', () => {
  it('con un solo registro no hay nada que elegir', () => {
    expect(elegirRegistro('90001', [])).toEqual({ cliente: '90001', falta: false, motivo: null, otrasClaves: [] });
  });
  it('⭐ con dos y sin elegir, falta: no se decide sola', () => {
    expect(elegirRegistro('90001', [otro('90002')])).toMatchObject({ falta: true, motivo: null, otrasClaves: ['90002'] });
  });
  it('⭐ al elegir el otro se cobra a ése, y el del pedido pasa a vigilarse', () => {
    expect(elegirRegistro('90001', [otro('90002')], '90002')).toEqual({ cliente: '90002', falta: false, motivo: null, otrasClaves: ['90001'] });
  });
  it('los ceros de adelante no cambian la clave, y va la escrita en Kepler', () => {
    expect(elegirRegistro('90001', [otro('00777')], '777').cliente).toBe('00777');
  });
  it('NEGATIVO: una clave ajena, vacía o que no es texto se rechaza', () => {
    for (const malo of ['99999', '', 5, {}]) {
      const e = elegirRegistro('90001', [otro('90002')], malo);
      expect(e.motivo).toContain('no es de este cliente');
      expect(e.cliente).toBe('90001');
    }
  });
  it('un registro inactivo no se ofrece ni se acepta, pero se vigila', () => {
    const e = elegirRegistro('90001', [otro('90002', false)]);
    expect(e).toMatchObject({ falta: false, otrasClaves: ['90002'] });
    expect(elegirRegistro('90001', [otro('90002', false)], '90002').motivo).toBeTruthy();
    expect(opcionesDeRegistro('90001', 'X', null, [otro('90002', false)], new Map())).toEqual([]);
  });
});

describe('[MCP.89] las opciones y el doble cobro', () => {
  it('la del pedido va primero y lo que no se leyó va en null, no inventado', () => {
    const o = opcionesDeRegistro('90001', 'ABARROTES PRUEBA', null, [otro('90002')], new Map([['90002', { direccion: 'CALLE 1', ultima: '2026-12-20' }]]));
    expect(o).toEqual([
      { code: '90001', name: 'ABARROTES PRUEBA', phone: null, address: null, last_purchase: null, from_order: true },
      { code: '90002', name: 'ABARROTES PRUEBA', phone: '3510000000', address: 'CALLE 1', last_purchase: '2026-12-20', from_order: false },
    ]);
  });
  it('el RFC sale sólo si es propio; el genérico o mal escrito se dice «sin RFC», y si no se leyó no se dice nada', () => {
    const d = (rfc?: string | null) => new Map([['90002', { direccion: null, ultima: null, rfc }]]);
    const rfc = (x?: string | null) => opcionesDeRegistro('90001', 'X', null, [otro('90002')], d(x))[1];
    expect(rfc('AAA010101AAA').rfc).toBe('AAA010101AAA');
    for (const malo of ['XAXX010101000', '', '123']) expect(rfc(malo).rfc).toBe('');
    expect(rfc(null)).not.toHaveProperty('rfc');
  });
  const t = (folioDigital: string, total: number): TicketAMano => ({ folioDigital, fecha: '2026-12-20', total });
  it('⭐ del otro registro sólo frena el ticket del mismo total, a un peso', () => {
    const r = delMismoTotal([t('01UD1004-1', 100.4), t('01UD1004-2', 98.9), t('01UD1004-3', 500)], 100, '90002');
    expect(r.map((x) => x.folioDigital)).toEqual(['01UD1004-1']);
    const [m] = motivosDeTicketsAMano(r);
    expect(m).toContain('01UD1004-1');
    expect(m).toContain('registro 90002');
    expect(m).toContain('No lo cobres otra vez');
  });
  it('sin tickets no hay motivo; propios y ajenos salen por separado', () => {
    expect(motivosDeTicketsAMano([])).toEqual([]);
    expect(motivosDeTicketsAMano([t('01UD1004-9', 1), ...delMismoTotal([t('01UD1004-1', 100)], 100, '90002')])).toHaveLength(2);
  });
});
