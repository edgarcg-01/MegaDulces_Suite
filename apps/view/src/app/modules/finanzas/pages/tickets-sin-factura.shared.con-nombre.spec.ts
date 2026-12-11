import type { ConfiguracionConversionDto, ConversionTicketDto, DiaSinFacturaDto, TicketSinFacturaDto } from '@megadulces/contracts';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import {
  CLASE, PARA_REVISAR, avanceDeLaConversion, avanceDelDia, camposBuscablesDeTicket, causaDeTicket, cuentasSoloConNombre, desgloseRevisar,
  estadoDeLaEscritura, notaDeLaConversion, queEsLaCuenta, renglonDia, respuestaDelDia, seleccionable, textoDeConvertir, type ValidacionHecha,
} from './tickets-sin-factura.shared';

/**
 * `[CSU.46]` C3 — la pestaña con los tickets de un cliente con nombre (anexo TF §8f, rebanada 4). Clientes e importes
 * ilustrativos (el repo es público). Cada regla nueva tiene su control: sin tickets con nombre, la pestaña dice
 * exactamente lo de antes.
 */
const conf = (p: Partial<ConfiguracionConversionDto> = {}): ConfiguracionConversionDto =>
  ({ encendida: false, motivos: [], tope_dia: 1, escritas_hoy: 0, sucursales_v1: ['03', '08'], ...p });
const CLIENTE = { clave: '20625', nombre: 'FICHA 20625', rfc: 'XAXX010101000', cuenta_ventas: '401-004' };
const tk = (folio: string, p: Partial<TicketSinFacturaDto> = {}): TicketSinFacturaDto => ({
  caja: 4, folio, documento: `UD1004-${folio}`, fecha: '2026-12-09', estado: 'N', total: 100, iva: 0, ieps: 0, saldo: 100, renglones: 1,
  en_factura: 0, clase: 'convertible', importe_sin_factura: 100, sin_costo: [], simulacion: { asientos: [], motivo: null }, conversion: null, ...p,
});
const conv = (estado: ConversionTicketDto['estado']): ConversionTicketDto => ({
  estado, folio: null, poliza: null, tabla_poliza: null, nota: null, intentos: 0, escrito_en: null, confirmado_por: null, confirmado_en: null,
});

describe('[CSU.46] las dos clases nuevas', () => {
  it('se cuentan en «Para revisar», con su causa y diciendo que se corrige en Kepler', () => {
    expect(PARA_REVISAR).toEqual(expect.arrayContaining(['sin_cliente', 'sin_cuenta']));
    expect(CLASE.sin_cliente.label).toBe('Cliente sin ficha');
    expect(CLASE.sin_cuenta.label).toBe('Grupo sin cuenta');
    expect(causaDeTicket({ clase: 'sin_cliente', sin_costo: [] })).toMatch(/Se corrige en Kepler$/);
    expect(causaDeTicket({ clase: 'sin_cuenta', sin_costo: [] })).toMatch(/Se corrige en Kepler$/);
  });
  it('el desglose las dice en llano', () => {
    expect(desgloseRevisar({ sin_cliente: { tickets: 2, importe: 1 }, sin_cuenta: { tickets: 1, importe: 1 } }))
      .toBe('2 con cliente sin ficha · 1 con grupo sin cuenta');
  });
  it('un ticket sin ficha no se puede marcar (sólo lo convertible se marca)', () => {
    expect(seleccionable(tk('1', { clase: 'sin_cliente', cliente: CLIENTE }))).toBe(false);
    expect(seleccionable(tk('1', { cliente: CLIENTE }))).toBe(true);
  });
});

describe('[CSU.46] la tabla de días dice cuántos van a nombre de un cliente', () => {
  const dia = (p: Partial<DiaSinFacturaDto> = {}): DiaSinFacturaDto =>
    ({ fecha: '2026-12-09', por_clase: { convertible: { tickets: 5, importe: 500 } }, conversion: {}, ...p });
  it('con tickets con nombre: su conteo', () => {
    expect(renglonDia(dia({ con_nombre: { tickets: 2, importe: 200 } })).conNombre).toEqual({ tickets: 2, importe: 200 });
  });
  it('sin la cifra, o en cero: nada (no se dibuja «0 a nombre de un cliente»)', () => {
    expect(renglonDia(dia()).conNombre).toBeNull();
    expect(renglonDia(dia({ con_nombre: { tickets: 0, importe: 0 } })).conNombre).toBeNull();
  });
});

describe('[CSU.46] lo que dice la escritura con los tickets con nombre', () => {
  const CN = (p: Partial<ConfiguracionConversionDto> = {}) => conf({ habilitada: true, encendida: false, motivos: ['su interruptor está apagado'], ...p });
  const sin = (c: ConfiguracionConversionDto) => estadoDeLaEscritura(c, '08', 'Morelia Abastos', '8 Esquinas');

  it('sin interruptor de tickets con nombre (o sin habilitar): exactamente lo de antes', () => {
    for (const c of [conf(), conf({ encendida: true }), conf({ motivos: ['apagada'] })]) {
      expect(estadoDeLaEscritura(c, '08', 'Morelia Abastos', '8 Esquinas', null)).toEqual(sin(c));
      expect(estadoDeLaEscritura(c, '08', 'Morelia Abastos', '8 Esquinas', conf({ habilitada: false, encendida: true }))).toEqual(sin(c));
    }
  });
  it('fuera de la v1: sólo se ve, aunque tenga interruptor', () => {
    const c = conf({ sucursales_v1: ['03'] });
    expect(estadoDeLaEscritura(c, '08', 'Morelia Abastos', '8 Esquinas', CN({ encendida: true }))).toEqual(sin(c));
  });
  it('las dos encendidas: lo de CONTADO y que los de nombre también se escriben, con su tope y lo que va hoy', () => {
    const c = conf({ encendida: true, tope_dia: 3, escritas_hoy: 1 });
    const e = estadoDeLaEscritura(c, '08', 'Morelia Abastos', '8 Esquinas', CN({ encendida: true, motivos: [], tope_dia: 2, escritas_hoy: 0 }));
    expect(e.tono).toBe('info');
    expect(e.texto).toBe(`${sin(c).texto} Los tickets de un cliente con nombre también se escriben, con su propio tope: hasta 2 facturas al día, hoy van 0.`);
  });
  it('CONTADO encendida y los de nombre apagados: aviso y que quedan en cola; «Para Sistemas» no repite sus motivos', () => {
    const c = conf({ encendida: true });
    const e = estadoDeLaEscritura(c, '08', 'Morelia Abastos', '8 Esquinas', CN());
    expect(e.tono).toBe('aviso');
    expect(e.texto).toMatch(/Los tickets de un cliente con nombre se validan y quedan en cola hasta que se habilite su escritura\.$/);
    expect(e.tecnico).toEqual([]);
  });
  it('las dos apagadas: el texto de siempre (ya dice que todo queda en cola) y sólo los motivos de siempre', () => {
    const c = conf({ motivos: ['apagada'] });
    const e = estadoDeLaEscritura(c, '08', 'Morelia Abastos', '8 Esquinas', CN());
    expect(e.texto).toBe(sin(c).texto);
    expect(e.tecnico).toEqual(['apagada']);
  });
  it('CONTADO apagada y los de nombre encendidos: no dice que la Suite no escribe nada (los de nombre sí)', () => {
    const e = estadoDeLaEscritura(conf(), '08', 'Morelia Abastos', '8 Esquinas', CN({ encendida: true, motivos: [], tope_dia: null }));
    expect(e.texto).toBe('La escritura en Kepler de los tickets de contado de Morelia Abastos está apagada: lo confirmado queda en cola hasta que se habilite. '
      + 'Los de un cliente con nombre sí se escriben.');
    expect(e.tono).toBe('aviso');
    const t = estadoDeLaEscritura(conf(), '08', 'Morelia Abastos', '8 Esquinas', CN({ encendida: true, motivos: [], tope_dia: 1, escritas_hoy: 1 }));
    expect(t.texto).toMatch(/Los de un cliente con nombre sí se escriben, con su propio tope: hasta 1 factura al día, hoy van 1\.$/);
  });
});

describe('[CSU.46] el avance del día dice por qué espera cada tipo', () => {
  const base = { tickets: [] as TicketSinFacturaDto[], ya_convertidos: [], configuracion: conf({ encendida: true, tope_dia: 3, escritas_hoy: 3 }) };
  const contadoEnCola = tk('1', { conversion: conv('pendiente') });
  const nombreEnCola = tk('2', { conversion: conv('pendiente'), cliente: CLIENTE });

  it('sin tickets con nombre en cola: letra por letra el de siempre', () => {
    const d = { ...base, tickets: [contadoEnCola, tk('3', { conversion: conv('escrito'), cliente: CLIENTE })], configuracion_con_nombre: conf({ habilitada: true }) };
    expect(avanceDelDia(d)).toBe(avanceDeLaConversion(['pendiente', 'escrito'], d.configuracion));
  });
  it('sin interruptor de tickets con nombre: el de siempre', () => {
    const d = { ...base, tickets: [contadoEnCola, nombreEnCola] };
    expect(avanceDelDia(d)).toBe(avanceDeLaConversion(['pendiente', 'pendiente'], d.configuracion));
  });
  it('CONTADO llegó a su tope y los de nombre están apagados: cada uno con su porqué (no «sigue mañana» para todo)', () => {
    const d = { ...base, tickets: [contadoEnCola, nombreEnCola], configuracion_con_nombre: conf({ habilitada: true, encendida: false }) };
    expect(avanceDelDia(d)).toBe('En la conversión: 2 en cola. De contado: hoy ya se escribió el tope de 3 facturas al día: lo que está en cola sigue mañana.'
      + ' De un cliente con nombre: lo que está en cola espera a que se habilite su escritura en Kepler.');
  });
  it('los de nombre sin nada que los detenga: no se inventa un porqué', () => {
    const d = { ...base, configuracion: conf({ encendida: true, tope_dia: null }), tickets: [nombreEnCola],
      configuracion_con_nombre: conf({ habilitada: true, encendida: true, tope_dia: 2, escritas_hoy: 0 }) };
    expect(avanceDelDia(d)).toBe('En la conversión: 1 en cola.');
  });
});

describe('[CSU.46] buscar y la respuesta del día', () => {
  const lista = [tk('0000301', { cliente: CLIENTE }), tk('0000302')];
  const buscar = (q: string) => filtrarPorBusqueda(lista, q, camposBuscablesDeTicket).map((x) => x.folio);

  it('se llega al ticket por el nombre, la clave o el RFC de su cliente', () => {
    expect(buscar('ficha 20625')).toEqual(['0000301']);
    expect(buscar('20625')).toEqual(['0000301']);
    expect(buscar('XAXX010101000')).toEqual(['0000301']);
  });
  it('un ticket de CONTADO no trae campos de cliente', () => {
    expect(camposBuscablesDeTicket(tk('0000302'))).not.toContain('con nombre');
  });
  it('la respuesta dice cuántos de los que se convierten van a nombre de un cliente', () => {
    const dia = { tickets: lista, por_encolar: { tickets: 2, importe: 200 }, mes_contable: '2026-12', nombre: 'Morelia Abastos', sucursal: '08',
      configuracion: conf() };
    expect(respuestaDelDia(dia)).toMatch(/^Se pueden convertir 2 tickets \(1 a nombre de un cliente\) por \$200\.00 con impuestos:/);
    // Uno con nombre que no se puede marcar (cliente sin ficha) no se cuenta entre los que se convierten.
    const conSinFicha = { ...dia, tickets: [...lista, tk('0000304', { clase: 'sin_cliente', cliente: CLIENTE })] };
    expect(respuestaDelDia(conSinFicha)).toMatch(/^Se pueden convertir 2 tickets \(1 a nombre de un cliente\)/);
    expect(respuestaDelDia({ ...dia, tickets: [tk('0000302'), tk('0000303')] })).toMatch(/^Se pueden convertir 2 tickets por \$200\.00/);
  });
});

describe('[CSU.46] revisión de diseño de C3: el ritmo de la cola de los de nombre (no «sigue mañana» para todos)', () => {
  const enCola = (n: number) => Array.from({ length: n }, (_, i) => tk(String(i + 1), { conversion: conv('pendiente'), cliente: CLIENTE }));
  const avance = (n: number, cn: Partial<ConfiguracionConversionDto>) => avanceDelDia({
    tickets: enCola(n), ya_convertidos: [], configuracion: conf({ encendida: true, tope_dia: null }),
    configuracion_con_nombre: conf({ habilitada: true, encendida: true, ...cn }),
  });

  it('tope 1 ya usado hoy y tres en cola: sale una por día, de la más vieja a la más nueva', () => {
    expect(avance(3, { tope_dia: 1, escritas_hoy: 1 }))
      .toBe('En la conversión: 3 en cola. De un cliente con nombre: sale a 1 factura por día, del ticket más viejo al más nuevo: la de hoy ya salió.');
  });
  it('tope 1 sin usar: hoy cabe una más', () => {
    expect(avance(3, { tope_dia: 1, escritas_hoy: 0 })).toMatch(/sale a 1 factura por día, del ticket más viejo al más nuevo: hoy cabe 1 más\.$/);
  });
  it('tope 3 con una escrita y cinco en cola: caben dos más', () => {
    expect(avance(5, { tope_dia: 3, escritas_hoy: 1 })).toMatch(/sale a 3 facturas por día, del ticket más viejo al más nuevo: hoy caben 2 más\.$/);
    expect(avance(5, { tope_dia: 3, escritas_hoy: 3 })).toMatch(/las de hoy ya salieron\.$/);
  });
  it('lo que cabe hoy no tiene porqué', () => {
    expect(avance(2, { tope_dia: 3, escritas_hoy: 1 })).toBe('En la conversión: 2 en cola.');
  });
});

describe('[CSU.46] revisión de diseño de C3: la nota del ticket en la cola dice la verdad', () => {
  const dia = (c: Partial<ConfiguracionConversionDto>, cn: Partial<ConfiguracionConversionDto> | null) => ({
    configuracion: conf(c), ...(cn ? { configuracion_con_nombre: conf({ habilitada: true, ...cn }) } : {}),
  });
  const pendiente = (p: Partial<ConversionTicketDto> = {}) => ({
    ...conv('pendiente'), nota: 'Confirmado por Ana: lo escribe la siguiente pasada', confirmado_por: 'Ana', ...p,
  });

  it('control: con su escritura encendida y sin tope alcanzado, la siguiente revisión de la cola', () => {
    expect(notaDeLaConversion({ conversion: pendiente() }, dia({ encendida: true, tope_dia: null }, null)))
      .toBe('Confirmó Ana. La Suite lo escribe en su siguiente revisión de la cola (a lo más una hora).');
  });
  it('con nombre y su escritura apagada: espera a que se habilite, aunque la de contado esté encendida', () => {
    expect(notaDeLaConversion({ conversion: pendiente(), cliente: CLIENTE }, dia({ encendida: true, tope_dia: null }, { encendida: false })))
      .toBe('Confirmó Ana. Espera a que se habilite su escritura en Kepler.');
    // La sucursal sin interruptor de los de nombre: también apagada (falla cerrada).
    expect(notaDeLaConversion({ conversion: pendiente(), cliente: CLIENTE }, dia({ encendida: true }, null)))
      .toBe('Confirmó Ana. Espera a que se habilite su escritura en Kepler.');
  });
  it('de contado con su tope de hoy alcanzado: sale en otro día', () => {
    expect(notaDeLaConversion({ conversion: pendiente({ confirmado_por: null }) }, dia({ encendida: true, tope_dia: 2, escritas_hoy: 2 }, null)))
      .toBe('Hoy ya se escribió el tope de 2 facturas al día: sale en otro día, del ticket más viejo al más nuevo.');
  });
  it('un reintento conserva su motivo; lo escrito no lleva nota; el rechazo dice el suyo; el que pide su corte, el guardado', () => {
    const d = dia({ encendida: true, tope_dia: null }, null);
    expect(notaDeLaConversion({ conversion: pendiente({ intentos: 1, nota: 'Kepler no contestó (intento 1 de 3)' }) }, d)).toBe('Kepler no contestó (intento 1 de 3)');
    expect(notaDeLaConversion({ conversion: { ...conv('escrito'), nota: 'Escrita: UD1201-1' } }, d)).toBeNull();
    expect(notaDeLaConversion({ conversion: { ...conv('rechazado'), nota: 'El cliente cambió' } }, d)).toBe('El cliente cambió');
    expect(notaDeLaConversion({ conversion: pendiente({ requiere_confirmar_corte: true }) }, d)).toBe('Confirmado por Ana: lo escribe la siguiente pasada');
    expect(notaDeLaConversion({ conversion: null }, d)).toBeNull();
  });
});

describe('[CSU.46] revisión de diseño de C3: confirmar, la respuesta, la cuenta, la causa y buscar', () => {
  const D = { fecha: '2026-12-09', nombre: 'Morelia Abastos', mes_contable: '2026-12', tabla_poliza: 'kdc22612', mes_pasado: false };
  const v = (docs: [string, boolean][]): ValidacionHecha => ({
    ok: true, sucursal: '08', fecha: D.fecha, validado_en: '2026-12-10T12:00:00.000Z', listos: { tickets: docs.filter((x) => x[1]).length, importe: 100 },
    poliza: [], tabla_poliza: D.tabla_poliza, mes_pasado: false,
    tickets: docs.map(([documento, listo]) => ({ caja: 4, folio: documento.slice(-7), documento, total: 100, listo, reintento: false, motivo: listo ? null : 'x' })),
  });
  const tickets = [tk('0000301', { cliente: CLIENTE }), tk('0000302'), tk('0000303', { cliente: CLIENTE })];
  const sel = v([['UD1004-0000301', true], ['UD1004-0000302', true], ['UD1004-0000303', false]]);
  const dmy = (f: string) => f;

  it('control: sin los tickets del día, convertir dice exactamente lo de antes', () => {
    expect(textoDeConvertir(D, sel, dmy)).not.toMatch(/cliente/);
  });
  it('convertir cuenta sólo los listos con nombre y dice si quedan en cola', () => {
    expect(textoDeConvertir({ ...D, tickets, configuracion_con_nombre: conf({ habilitada: true, encendida: false }) }, sel, dmy))
      .toMatch(/De ellos, 1 va a nombre de un cliente\. La de un cliente con nombre sale a su nombre y queda en cola hasta que se habilite su escritura\. 1 marcado no pasó/);
    expect(textoDeConvertir({ ...D, tickets, configuracion_con_nombre: conf({ habilitada: true, encendida: true }) }, sel, dmy))
      .toMatch(/De ellos, 1 va a nombre de un cliente\. La de un cliente con nombre sale a su nombre\. 1 marcado/);
  });
  it('la respuesta del día dice qué pasa con los de nombre', () => {
    const dia = { tickets: [tk('1', { cliente: CLIENTE }), tk('2', { cliente: CLIENTE }), tk('3')], por_encolar: { tickets: 3, importe: 300 },
      mes_contable: '2026-12', nombre: 'Morelia Abastos', sucursal: '08', configuracion: conf() };
    expect(respuestaDelDia({ ...dia, configuracion_con_nombre: conf({ habilitada: true }) }))
      .toMatch(/póliza en diciembre de 2026\. Las de un cliente con nombre salen a su nombre y quedan en cola hasta que se habilite su escritura\.$/);
    expect(respuestaDelDia({ ...dia, configuracion_con_nombre: conf({ habilitada: true, encendida: true }) })).toMatch(/salen a su nombre\.$/);
  });
  it('la venta que sólo va a la cuenta del grupo lo dice; la que comparten, no', () => {
    const asi = (cuenta: string) => ({ asientos: [{ cuenta: '115', cargo_abono: 'C' as const, importe: 1 }, { cuenta, cargo_abono: 'A' as const, importe: 1 }], motivo: null });
    const ts = [tk('1', { cliente: CLIENTE, simulacion: asi('401-004') }), tk('2', { cliente: CLIENTE, simulacion: asi('401-001') }), tk('3', { simulacion: asi('401-001') })];
    const solo = cuentasSoloConNombre(ts);
    expect([...solo]).toEqual(['401-004']);
    expect(queEsLaCuenta({ cuenta: '401-004', cargo_abono: 'A', importe: 1 }, solo)).toBe('La venta de los tickets con nombre, sin impuestos (la cuenta de su grupo)');
    expect(queEsLaCuenta({ cuenta: '401-001', cargo_abono: 'A', importe: 1 }, solo)).toBe('La venta, sin impuestos');
    expect(queEsLaCuenta({ cuenta: '401-001', cargo_abono: 'A', importe: 1 })).toBe('La venta, sin impuestos');
  });
  it('la causa dice qué cliente o qué grupo; otra clase conserva la suya', () => {
    const causa = 'El grupo 8ZZ99 de su cliente no está en el catálogo de grupos de la sucursal en Kepler: no se sabe a qué cuenta va la venta.';
    expect(causaDeTicket({ clase: 'sin_cuenta', sin_costo: [], cliente: { ...CLIENTE, causa } })).toBe(`${causa} Se corrige en Kepler`);
    expect(causaDeTicket({ clase: 'no_cuadra', sin_costo: [], cliente: { ...CLIENTE, causa } })).toBe(CLASE.no_cuadra.causa);
    expect(causaDeTicket({ clase: 'sin_cliente', sin_costo: [], cliente: CLIENTE })).toBe(CLASE.sin_cliente.causa);
  });
  it('«cliente» en la búsqueda trae a todos los de nombre', () => {
    expect(filtrarPorBusqueda(tickets, 'cliente', camposBuscablesDeTicket).map((x) => x.folio)).toEqual(['0000301', '0000303']);
  });
});
