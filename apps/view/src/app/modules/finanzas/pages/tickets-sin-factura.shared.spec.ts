import type { ConfiguracionConversionDto, DiaSinFacturaDto, TicketSinFacturaDto, ValidacionSeleccionSinFacturaDto } from '@megadulces/contracts';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import {
  CLASE, avanceDeLaConversion, camposBuscablesDeTicket, causaDeTicket, cumpleFiltro, desgloseRevisar, estadoDeLaEscritura, mesLargo, ordenarDias, ordenarTickets, queEsLaCuenta,
  renglonDia, respuestaDelDia, resumenTickets, textoDeConfirmar, claveSeleccion, lineaDeValidacion, puedeConvertirSeleccion, seleccionable,
  sumaTickets, textoDeConvertir, textoMarcarTodos,
} from './tickets-sin-factura.shared';
import { dmy } from './finanzas-format';

/**
 * `[CSU.42]` Las reglas de la pestaña «Tickets sin factura», con los días reales de 8 Esquinas medidos en prod el
 * 2026-12-01 (13-mar 765, 25-abr 957 + 2 que no cuadran, 26-abr 595 + 1, 15-ago 657 ya facturados).
 */
const DIAS: DiaSinFacturaDto[] = [
  { fecha: '2026-08-15', por_clase: { ya_facturado: { tickets: 657, importe: 125319.88 } }, conversion: {} },
  { fecha: '2026-04-26', por_clase: { convertible: { tickets: 595, importe: 141895.37 }, no_cuadra: { tickets: 1, importe: 615.53 } }, conversion: { escrito: 594, rechazado: 1 } },
  { fecha: '2026-03-13', por_clase: { convertible: { tickets: 765, importe: 163883.49 } }, conversion: {} },
  { fecha: '2026-04-25', por_clase: { convertible: { tickets: 957, importe: 206561.93 }, no_cuadra: { tickets: 2, importe: 1489.83 } }, conversion: { pendiente: 10 } },
];
const POR_CLASE = {
  convertible: { tickets: 2317, importe: 512340.79 }, ya_facturado: { tickets: 657, importe: 125319.88 },
  no_cuadra: { tickets: 3, importe: 2105.36 }, reciente: { tickets: 40, importe: 9000 },
};

describe('[CSU.42] la respuesta de arriba', () => {
  it('por convertir, ya facturados, para revisar, lo de los últimos días y lo que escribió la Suite', () => {
    const r = resumenTickets({ por_clase: POR_CLASE, dias: DIAS });
    expect(r.convertible).toEqual({ tickets: 2317, importe: 512340.79 });
    expect(r.diasConvertibles).toBe(3);
    expect(r.yaFacturado.tickets).toBe(657);
    expect(r.revisar).toEqual({ tickets: 3, importe: 2105.36 });
    expect(r.reciente.tickets).toBe(40);
    expect(r).toMatchObject({ escritas: 594, enCurso: 10, noSeEscribieron: 1 });
  });
  it('sin nada medido, ceros de conteo (no de dinero inventado): la pantalla vacía lo dice con su estado', () => {
    expect(resumenTickets({ por_clase: {}, dias: [] })).toMatchObject({ convertible: { tickets: 0, importe: 0 }, escritas: 0 });
  });
});

describe('[CSU.42] la tabla de días', () => {
  const rs = ordenarDias(DIAS.map(renglonDia));
  // [CSU.47] Del más nuevo al más viejo: el trabajo es el día de ayer (antes, del más viejo al más nuevo).
  it('primero lo que se puede convertir, del día más nuevo al más viejo; después lo demás', () => {
    expect(rs.map((r) => r.fecha)).toEqual(['2026-04-26', '2026-04-25', '2026-03-13', '2026-08-15']);
  });
  it('cada día dice lo que no se convierte con su causa y lo que va de la conversión', () => {
    const d = rs.find((r) => r.fecha === '2026-04-26')!;
    expect(d.noSe).toBe('1 no cuadra');
    expect(d.conversion).toBe('594 escritas · 1 no se escribió');
    expect(d.conRechazo).toBe(true);
    expect(rs.find((r) => r.fecha === '2026-08-15')!.noSe).toBe('657 ya facturados');
    expect(rs.find((r) => r.fecha === '2026-04-25')!).toMatchObject({ conversion: '10 en cola', enCurso: true });
  });
  it('los filtros de las cifras de arriba', () => {
    expect(rs.filter((r) => cumpleFiltro(r, 'convertible')).length).toBe(3);
    expect(rs.filter((r) => cumpleFiltro(r, 'ya_facturado')).map((r) => r.fecha)).toEqual(['2026-08-15']);
    expect(rs.filter((r) => cumpleFiltro(r, 'revisar')).map((r) => r.fecha)).toEqual(['2026-04-26', '2026-04-25']);
    expect(rs.filter((r) => cumpleFiltro(r, 'todos')).length).toBe(4);
  });
});

describe('[CSU.42] lo que dice la escritura, en llano', () => {
  const conf = (p: Partial<ConfiguracionConversionDto>): ConfiguracionConversionDto =>
    ({ encendida: false, motivos: [], tope_dia: 1, escritas_hoy: 0, sucursales_v1: ['03'], ...p });
  it('apagada en la 03: se puede confirmar y queda en cola; los motivos técnicos van aparte', () => {
    const e = estadoDeLaEscritura(conf({ motivos: ['KEPLER_FACTURA_NO_FISCAL_ESCRITURA no está «encendida»'] }), '03', '8 Esquinas', '8 Esquinas');
    expect(e.tono).toBe('aviso');
    expect(e.texto).toMatch(/queda en cola/);
    expect(e.tecnico).toEqual(['KEPLER_FACTURA_NO_FISCAL_ESCRITURA no está «encendida»']);
  });
  it('fuera de la v1: sólo se ve, y dice por qué', () => {
    const e = estadoDeLaEscritura(conf({ motivos: ['La v1 sólo convierte 03: …'] }), '07', 'Morelia Madero', '8 Esquinas');
    expect(e.texto).toMatch(/Morelia Madero.*no está disponible.*8 Esquinas/);
    expect(e.tecnico).toEqual([]);
  });
  it('encendida con tope: lo dice con lo que va hoy', () => {
    expect(estadoDeLaEscritura(conf({ encendida: true, tope_dia: 1, escritas_hoy: 1 }), '03', '8 Esquinas', '8 Esquinas').texto)
      .toMatch(/Hasta 1 factura al día: hoy van 1/);
  });
});

describe('[CSU.40] el avance del día dice por qué espera lo que está en cola', () => {
  const cola = (escritos: number, pendientes: number) => [...Array(escritos).fill('escrito'), ...Array(pendientes).fill('pendiente')];
  it('el caso del 2026-12-07: tope 1, una escrita y 277 esperando a mañana', () => {
    expect(avanceDeLaConversion(cola(1, 277), { encendida: true, tope_dia: 1, escritas_hoy: 1 }))
      .toBe('En la conversión: 1 escrita · 277 en cola. Hoy ya se escribió el tope de 1 factura al día: lo que está en cola sigue mañana.');
  });
  it('sin tope, o con tope sin agotar, no promete mañana', () => {
    expect(avanceDeLaConversion(cola(1, 277), { encendida: true, tope_dia: null, escritas_hoy: 1 })).toBe('En la conversión: 1 escrita · 277 en cola.');
    expect(avanceDeLaConversion(cola(1, 3), { encendida: true, tope_dia: 500, escritas_hoy: 1 })).toBe('En la conversión: 1 escrita · 3 en cola.');
  });
  it('con el tope agotado y nada en cola, no dice nada de mañana', () => {
    expect(avanceDeLaConversion(cola(278, 0), { encendida: true, tope_dia: 278, escritas_hoy: 278 })).toBe('En la conversión: 278 escritas.');
  });
  it('apagada: lo que espera, espera el encendido', () => {
    expect(avanceDeLaConversion(['apagado', 'pendiente'], { encendida: false, tope_dia: 1, escritas_hoy: 0 })).toMatch(/2 en cola. Lo que está en cola espera a que se habilite/);
  });
  it('nada en la conversión: no hay renglón', () => {
    expect(avanceDeLaConversion([], { encendida: true, tope_dia: 1, escritas_hoy: 1 })).toBeNull();
  });
});

describe('[CSU.42] la póliza y la confirmación', () => {
  it('cada cuenta dice la base de su importe', () => {
    expect(queEsLaCuenta({ cuenta: '115', cargo_abono: 'C', importe: 1 })).toMatch(/con impuestos/);
    expect(queEsLaCuenta({ cuenta: '205-001', cargo_abono: 'A', importe: 1 })).toBe('El IVA');
    expect(queEsLaCuenta({ cuenta: '205-002', cargo_abono: 'A', importe: 1 })).toBe('El IEPS');
    expect(queEsLaCuenta({ cuenta: '401-001', cargo_abono: 'A', importe: 1 })).toMatch(/sin impuestos/);
  });
  it('la pregunta de confirmar dice cuántos, cuánto con impuestos, el mes de la póliza y que ya pasó', () => {
    const t = textoDeConfirmar({ fecha: '2026-04-26', nombre: '8 Esquinas', mes_contable: '2026-04', tabla_poliza: 'kdc22604', mes_pasado: true }, 595, 141895.37, dmy);
    expect(t).toMatch(/595 tickets del 26\/04\/26 de 8 Esquinas/);
    expect(t).toMatch(/\$141,895\.37 con impuestos/);
    // [CSU.47] Sin el nombre de la tabla de Kepler (kdc22604): no le dice nada a quien convierte.
    expect(t).toMatch(/abril de 2026, un mes que ya pasó/);
    expect(t).not.toMatch(/kdc/);
    expect(t).toMatch(/se da de baja en Kepler/);
  });
  it('mesLargo', () => {
    expect(mesLargo('2026-03')).toBe('marzo de 2026');
    expect(mesLargo('2026-12-01')).toBe('diciembre de 2026');
  });
});

describe('[CSU.42] la respuesta del día no afirma de más (revisión)', () => {
  const CONF = { encendida: false, motivos: [], tope_dia: 1, escritas_hoy: 0, sucursales_v1: ['03'] };
  const tk = (folio: string, p: Partial<TicketSinFacturaDto>): TicketSinFacturaDto => ({ caja: 1, folio, documento: `UD1001-${folio}`, fecha: '2026-04-26', estado: 'A',
    total: 100, iva: 0, ieps: 0, saldo: 100, renglones: 1, en_factura: 0, clase: 'convertible', importe_sin_factura: 100, sin_costo: [], simulacion: { asientos: [], motivo: null }, conversion: null, ...p });
  const dia = (tickets: TicketSinFacturaDto[], por: number, sucursal = '03') => ({ tickets, por_encolar: { tickets: por, importe: por * 100 }, mes_contable: '2026-04', nombre: sucursal === '03' ? '8 Esquinas' : 'Morelia Madero', sucursal, configuracion: CONF });
  const escrita = { estado: 'escrito' as const, folio: '0000438', poliza: 494, tabla_poliza: 'kdc22604', nota: null, intentos: 1, escrito_en: null, confirmado_por: null, confirmado_en: null };
  it('lo que la simulación rechazó NO se dice «ya en la conversión»', () => {
    const r = respuestaDelDia(dia([tk('1', { simulacion: { asientos: [], motivo: 'NO MEDIDO: el ODS no trae el catálogo' } })], 0));
    expect(r).toBe('Nada por convertir: 1 no se escribiría (cada uno dice por qué).');
  });
  it('lo escrito sí se dice en la conversión', () => {
    expect(respuestaDelDia(dia([tk('1', { conversion: escrita })], 0))).toBe('Nada por convertir: 1 ticket ya está en la conversión.');
  });
  it('fuera de la v1 no dice «se pueden convertir»', () => {
    const r = respuestaDelDia(dia([tk('1', {}), tk('2', {})], 2, '07'));
    expect(r).not.toMatch(/Se pueden convertir/);
    expect(r).toMatch(/2 tickets no tienen factura \(\$200\.00 con impuestos\), pero en Morelia Madero la conversión todavía no está disponible/);
  });
});

describe('[CSU.42] el buscador del día encuentra un ticket por lo que trae la persona', () => {
  const t = (folio: string, p: Partial<TicketSinFacturaDto> = {}): TicketSinFacturaDto => ({
    caja: 1, folio, documento: `UD1001-${folio}`, fecha: '2026-03-13', estado: 'A', total: 179.1, iva: 0, ieps: 0, saldo: 179.1, renglones: 2,
    en_factura: 0, clase: 'convertible', importe_sin_factura: 179.1, sin_costo: [], simulacion: null, conversion: null, ...p,
  });
  const lista = [t('0020447'), t('0021459', { clase: 'no_cuadra', total: 478.21 }),
    t('0020448', { conversion: { estado: 'escrito', folio: '0000437', poliza: 272, tabla_poliza: 'kdc22603', nota: null, intentos: 1, escrito_en: null, confirmado_por: null, confirmado_en: null } })];
  const buscar = (q: string) => filtrarPorBusqueda(lista, q, camposBuscablesDeTicket).map((x) => x.folio);
  it('el que no se convierte va primero (en un día de 596 quedaba enterrado); luego por caja y folio', () => {
    expect(ordenarTickets(lista).map((x) => x.folio)).toEqual(['0021459', '0020447', '0020448']);
  });
  it('por folio sin ceros, por documento, por monto, por su clase y por la factura que se le escribió', () => {
    expect(buscar('20447')).toEqual(['0020447']);
    expect(buscar('UD1001-0021459')).toEqual(['0021459']);
    expect(buscar('478.21')).toEqual(['0021459']);
    expect(buscar('no cuadra')).toEqual(['0021459']);
    expect(buscar('UD1201-0000437')).toEqual(['0020448']);
  });
});

/**
 * `[CSU.35c]` Un ticket con un producto sin costo estándar en la ficha de la sucursal. Medido en prod el 2026-12-04: 6
 * tickets de la 03 (el `40216` sin ficha en ninguna sucursal; el `17178` sólo con ficha en la 07). Antes salían como
 * «Se puede convertir» y, confirmados, el escritor los dejaba «No se escribió».
 */
describe('[CSU.35c] sin costo estándar: se dice antes de confirmar, con el producto', () => {
  const t = (folio: string, p: Partial<TicketSinFacturaDto> = {}): TicketSinFacturaDto => ({
    caja: 1, folio, documento: `UD1001-${folio}`, fecha: '2026-04-26', estado: 'A', total: 23.14, iva: 0, ieps: 0, saldo: 23.14, renglones: 2,
    en_factura: 0, clase: 'sin_costo', importe_sin_factura: 23.14, sin_costo: ['40216'], simulacion: null, conversion: null, ...p,
  });

  it('la causa nombra el producto que hay que corregir en la ficha de Kepler', () => {
    expect(causaDeTicket(t('0033139'))).toBe('Kepler no tiene costo estándar del producto 40216 en la ficha de esta sucursal: la factura llevaría un costo inventado. Se convierte cuando la ficha lo tenga');
    expect(causaDeTicket(t('1', { sin_costo: ['17178', '40216'] }))).toMatch(/^Kepler no tiene costo estándar de los productos 17178, 40216 en la ficha/);
  });

  it('las demás clases conservan su causa; un sin costo sin lista cae a la de su clase (no inventa producto)', () => {
    expect(causaDeTicket(t('1', { clase: 'no_cuadra', sin_costo: ['40216'] }))).toBe(CLASE.no_cuadra.causa);
    expect(causaDeTicket(t('1', { sin_costo: [] }))).toBe(CLASE.sin_costo.causa);
  });

  it('cuenta en «Para revisar en Kepler» y la cifra dice de qué se compone', () => {
    const por = { convertible: { tickets: 561, importe: 94_000 }, no_cuadra: { tickets: 1, importe: 615.53 }, sin_costo: { tickets: 3, importe: 534.45 } };
    expect(resumenTickets({ por_clase: por, dias: [] }).revisar).toEqual({ tickets: 4, importe: 1149.98 });
    expect(desgloseRevisar(por)).toBe('1 no cuadra · 3 sin costo estándar');
    expect(desgloseRevisar({ convertible: { tickets: 1, importe: 1 } })).toBe('');
  });

  it('el día dice cuántos no tienen costo, y el filtro «para revisar» lo encuentra', () => {
    const r = renglonDia({ fecha: '2026-04-26', por_clase: { convertible: { tickets: 561, importe: 94_000 }, sin_costo: { tickets: 3, importe: 534.45 } }, conversion: {} });
    expect(r.noSe).toBe('3 sin costo estándar');
    expect(cumpleFiltro(r, 'revisar')).toBe(true);
    const ya = renglonDia({ fecha: '2026-08-15', por_clase: { ya_facturado: { tickets: 1, importe: 1 }, no_cuadra: { tickets: 2, importe: 2 }, sin_costo: { tickets: 1, importe: 1 } }, conversion: {} });
    expect(ya.noSe).toBe('1 ya facturado · 2 no cuadran · 1 sin costo estándar');
  });

  it('va arriba con los que no se convierten, y se busca por la clave del producto', () => {
    const lista = [t('0033100', { clase: 'convertible', sin_costo: [] }), t('0033139'), t('0033291', { sin_costo: ['40216', '95785'] })];
    expect(ordenarTickets(lista).map((x) => x.folio)).toEqual(['0033139', '0033291', '0033100']);
    expect(filtrarPorBusqueda(lista, '40216', camposBuscablesDeTicket).map((x) => x.folio)).toEqual(['0033139', '0033291']);
    expect(filtrarPorBusqueda(lista, 'sin costo', camposBuscablesDeTicket).map((x) => x.folio)).toEqual(['0033139', '0033291']);
  });
});

describe('[CSU.43] marcar, validar y convertir', () => {
  const tk = (folio: string, p: Partial<TicketSinFacturaDto> = {}): TicketSinFacturaDto => ({ caja: 1, folio, documento: `UD1001-${folio}`, fecha: '2026-04-26', estado: 'A',
    total: 100, iva: 0, ieps: 0, saldo: 100, renglones: 1, en_factura: 0, clase: 'convertible', importe_sin_factura: 100, sin_costo: [],
    simulacion: { asientos: [], motivo: null }, conversion: null, ...p });
  const conv = (estado: 'pendiente' | 'escribiendo' | 'escrito' | 'rechazado' | 'en_duda' | 'apagado') =>
    ({ estado, folio: null, poliza: null, tabla_poliza: null, nota: null, intentos: 1, escrito_en: null, confirmado_por: null, confirmado_en: null });
  const hora = () => '10:42';
  const VAL: ValidacionSeleccionSinFacturaDto = {
    ok: true, sucursal: '03', fecha: '2026-04-26', validado_en: '2026-12-05T16:42:00.000Z', listos: { tickets: 2, importe: 236.63 },
    poliza: [], tabla_poliza: 'kdc22604', mes_pasado: true,
    tickets: [
      { caja: 1, folio: '1', documento: 'UD1001-1', total: 184.5, listo: true, reintento: false, motivo: null },
      { caja: 1, folio: '2', documento: 'UD1001-2', total: 52.13, listo: true, reintento: true, motivo: null },
      { caja: 1, folio: '3', documento: 'UD1001-3', total: 311.4, listo: false, reintento: false, motivo: 'Ya está en cola para convertirse' },
    ],
  };

  it('se marca sólo lo que el servidor convertiría: convertible, simulación sin motivo, fuera de la conversión (o no se escribió)', () => {
    expect(seleccionable(tk('1'))).toBe(true);
    expect(seleccionable(tk('1', { conversion: conv('rechazado') }))).toBe(true);
    expect(seleccionable(tk('1', { conversion: conv('en_duda') }))).toBe(true);
    for (const e of ['pendiente', 'escribiendo', 'escrito', 'apagado'] as const) expect(seleccionable(tk('1', { conversion: conv(e) }))).toBe(false);
    expect(seleccionable(tk('1', { clase: 'sin_costo', simulacion: null }))).toBe(false);
    expect(seleccionable(tk('1', { clase: 'no_cuadra', simulacion: null }))).toBe(false);
    expect(seleccionable(tk('1', { simulacion: { asientos: [], motivo: 'NO MEDIDO: …' } }))).toBe(false);
    expect(seleccionable(tk('1', { simulacion: null }))).toBe(false);
  });

  it('una validación vale para SU selección: el orden no importa, una marca de más o de menos sí', () => {
    expect(claveSeleccion([tk('2'), tk('1')])).toBe(claveSeleccion([tk('1'), tk('2'), tk('1')]));
    expect(claveSeleccion([tk('1')])).not.toBe(claveSeleccion([tk('1'), tk('2')]));
  });

  it('la suma de lo marcado, a centavos y con impuestos', () => {
    expect(sumaTickets([{ total: 0.1 }, { total: 0.2 }, { total: null }])).toEqual({ tickets: 3, importe: 0.3 });
  });

  it('la línea de la validación: qué falta, qué dijo, o que la selección cambió', () => {
    expect(lineaDeValidacion(0, null, false, hora)).toMatchObject({ tono: 'info', texto: expect.stringMatching(/^Marca los tickets/) });
    expect(lineaDeValidacion(3, null, false, hora)).toMatchObject({ tono: 'info', texto: expect.stringMatching(/^Valida los marcados antes de convertir/) });
    expect(lineaDeValidacion(3, VAL, false, hora)).toEqual({ tono: 'aviso', texto: 'Cambiaste los marcados después de validar: vuelve a validar.' });
    expect(lineaDeValidacion(3, VAL, true, hora)).toEqual({
      tono: 'aviso', texto: 'Validado a las 10:42: 2 listos para convertir · $236.63 con impuestos · 1 no pasa (cada uno dice por qué en su renglón).',
    });
    const todos = { ...VAL, tickets: VAL.tickets.slice(0, 2) } as ValidacionSeleccionSinFacturaDto;
    expect(lineaDeValidacion(2, todos, true, hora).tono).toBe('ok');
    const ninguno = { ...VAL, listos: { tickets: 0, importe: 0 }, tickets: VAL.tickets.slice(2) } as ValidacionSeleccionSinFacturaDto;
    expect(lineaDeValidacion(1, ninguno, true, hora).texto).toMatch(/ninguno de los marcados se puede convertir ahora · 1 no pasa/);
    expect(lineaDeValidacion(1, { ok: false, motivo: 'La v1 sólo convierte 03' }, true, hora)).toEqual({ tono: 'aviso', texto: 'No se puede convertir: La v1 sólo convierte 03.' });
  });

  it('❌ convertir se enciende sólo con la validación vigente que dejó algo listo', () => {
    expect(puedeConvertirSeleccion(VAL, true)).toBe(true);
    expect(puedeConvertirSeleccion(VAL, false)).toBe(false);
    expect(puedeConvertirSeleccion(null, true)).toBe(false);
    expect(puedeConvertirSeleccion({ ok: false, motivo: 'x' }, true)).toBe(false);
    expect(puedeConvertirSeleccion({ ...VAL, listos: { tickets: 0, importe: 0 } } as ValidacionSeleccionSinFacturaDto, true)).toBe(false);
  });

  it('la pregunta de convertir dice cuántos y cuánto de los listos, el mes de la póliza, y lo marcado que no se manda', () => {
    const t = textoDeConvertir({ fecha: '2026-04-26', nombre: '8 Esquinas', mes_contable: '2026-04', tabla_poliza: 'kdc22604', mes_pasado: true },
      VAL as Extract<ValidacionSeleccionSinFacturaDto, { ok: true }>, dmy);
    expect(t).toContain('Se ponen en cola 2 tickets del 26/04/26 de 8 Esquinas, por $236.63 con impuestos');
    expect(t).toContain('abril de 2026, un mes que ya pasó');
    expect(t.endsWith('1 marcado no pasó la validación y no se manda.')).toBe(true);
  });

  it('el botón de marcar todos, en singular y en plural, y para quitar', () => {
    expect(textoMarcarTodos(1, false)).toBe('Marcar el que se puede convertir');
    expect(textoMarcarTodos(957, false)).toBe('Marcar los 957 que se pueden convertir');
    expect(textoMarcarTodos(957, true)).toBe('Quitar las marcas');
  });
});
