import type { CompraTarjetaConEscrituraDto, ComprasTarjetaDto, EscrituraCompraDto, FacturaRecibidaDto, ParteRepartoDto } from '@megadulces/contracts';
import {
  BLOQUEO_ACREEDOR, QUIEN_AUTOMATICO, alCambiarSucursal, cifras, cuerpo, deFinanzas, eleccionCambio, eleccionInicial, enCamino, escritas,
  distintivoDeReparto, estadoDeCuentaHasta, facturaEnUnaLinea, facturaFaltante, facturasPosibles, facturaUnica, faltantes, filtrarPendientes, folioDeFactura,
  lineaDeConfiguracion, mismoReparto, motivoDeConfirmacion,
  motivoEnPalabras, ofrecerSinFactura, opcionesDe, opcionesSinRepetir, pendientes, deDondeSaleLaPropuesta, encabezadoDeOpciones, eleccionTrasRecargar, sucursalDeLaPropuesta, propuestaVisible, porQueFinanzas, porQueNoSolaEnPalabras, textoDeBusqueda, facturaEnLaCelda, rangoDeLaBandeja, repartoEnUnaLinea, seEscribiraSolaConLaFactura, soloFaltaLaFactura, textoDelConcepto, yaCapturadas,
} from './bancos-tarjeta';

// Datos inventados: el repo es público.
const parte = (importe: number, o: Partial<ParteRepartoDto> = {}): ParteRepartoDto => ({
  concepto: '078', cuenta: '611-006', texto: 'COMBUSTIBLES VENTAS.', proyecto: '9-50-26-02', departamento: '1-09-50-00', importe, ...o,
});
const F1: FacturaRecibidaDto = { uuid: 'aaaaaaaa-bbbb-4ccc-8ddd-000000000001', rfc: 'GDC010101AB1', total: 500, fecha: '2026-11-10', serie: 'B', folio: '1' };
const F2: FacturaRecibidaDto = { ...F1, uuid: 'aaaaaaaa-bbbb-4ccc-8ddd-000000000002', folio: '2' };
let n = 0;
const compra = (o: Partial<CompraTarjetaConEscrituraDto> = {}, p: Partial<NonNullable<CompraTarjetaConEscrituraDto['propuesta']>> = {}): CompraTarjetaConEscrituraDto => {
  const id = o.id ?? `l${++n}`;
  const fecha = o.fecha_banco ?? '2026-11-11';
  const importe = o.importe ?? 500;
  const c = { id, cuenta: '9412', fechaBanco: fecha, fechaCompra: fecha, fechaDe: 'concepto' as const, importe, rfc: 'GDC010101AB1', tarjeta: '1234', comercio: 'GASOLINERA DE PRUEBA' };
  return {
    id, cuenta: '9412', banco: 'BANBAJIO', fecha_banco: fecha, importe, estado: 'por_confirmar', motivo: null, kepler_pago: null, compra: c,
    // Como el servidor: la factura va en la FILA, se proponga o no la compra (`propuesta.factura` es la misma).
    factura: p.factura ?? { estado: 'una', factura: F1 },
    propuesta: {
      compra: c, sucursal: { valor: '00', evidencia: 5, de: 5 }, acreedor: { valor: 'G0042', evidencia: 5, de: 5 },
      factura: { estado: 'una', factura: F1 }, reparto: { partes: [parte(importe)], de: { sucursal: '00', folio: '0000001', fecha: '2026-11-01' }, base: 'tarjeta_y_comercio', evidencia: 3, de_total: 3 },
      pendientes: [], ...p,
    },
    escritura: null, opciones_reparto: [], no_se_escribe_sola: null, ...o,
  };
};
const escritura = (o: Partial<EscrituraCompraDto> = {}): EscrituraCompraDto => ({
  id: 'e1', estado: 'escrito', sucursal: '00', acreedor: 'G0042', partes: [parte(500)], factura: F1.uuid, sin_factura: false, unidad: null,
  confirmado_por: QUIEN_AUTOMATICO, confirmado_en: '2026-12-07T18:00:00.000Z', solicitud: '0000001', gasto: '0000002', pagos: ['0000003'],
  intentos: 1, proximo_intento: null, nota: null, escrito_en: '2026-12-07T18:01:00.000Z', ...o,
});
const datos = (compras: CompraTarjetaConEscrituraDto[], automatico = true): ComprasTarjetaDto => ({
  medido: true, motivo: null, desde: '2026-09-07', hasta: '2026-12-08', compras,
  resumen: { ya_en_kepler: { compras: 0, importe_con_iva: 0 }, detenida: { compras: 0, importe_con_iva: 0 }, fuera_del_frente: { compras: 0, importe_con_iva: 0 },
    por_confirmar: { compras: 0, importe_con_iva: 0 }, confirmada: { compras: 0, importe_con_iva: 0 } },
  historia: { gastos: 0, desde: '2026-08-10' },
  configuracion: { encendida: true, automatico, sucursales_encendidas: ['00'], cuentas: [{ cuenta: '9412', desde: '2026-11-01' }] },
  escrituras: {},
});
const ids = (d: ComprasTarjetaDto) => pendientes(d).map((x) => x.compra.id);

describe('[CB.113] la bandeja: sólo lo que espera a una persona', () => {
  const completa = compra({ id: 'completa', fecha_banco: '2026-11-20' });
  const sinFactura = compra({ id: 'sin-factura', fecha_banco: '2026-11-12' }, { factura: { estado: 'ninguna' }, pendientes: ['la factura del comercio no ha llegado: esperarla o confirmar «sin factura»'] });
  const varias = compra({ id: 'varias', fecha_banco: '2026-11-15' }, { factura: { estado: 'varias', candidatas: [F1, F2] }, pendientes: ['hay 2 facturas posibles: elegir la de esta compra'] });
  const sinAcreedor = compra({ id: 'sin-acreedor', fecha_banco: '2026-11-18' }, { acreedor: null, pendientes: ['el RFC del comercio no tiene acreedor en Kepler: darlo de alta o elegirlo'] });
  const rechazada = compra({ id: 'rechazada', estado: 'confirmada', fecha_banco: '2026-11-25', escritura: escritura({ estado: 'rechazado', solicitud: null, gasto: null, pagos: [], nota: 'Kepler (00) no tiene permisos' }) });
  const yaEscrita = compra({ id: 'escrita', estado: 'ya_en_kepler', escritura: escritura() });
  const fuera = compra({ id: 'fuera', estado: 'fuera_del_frente', propuesta: null });

  it('⭐ la compra completa que el servidor dice que se escribe sola NO es pendiente de nadie: va en camino', () => {
    const d = datos([completa, sinFactura, varias, sinAcreedor, rechazada, yaEscrita, fuera]);
    expect(ids(d)).toEqual(['sin-factura', 'varias', 'sin-acreedor', 'rechazada']);
    expect(enCamino(datos([completa, sinFactura]))).toBe(1);
  });

  it('CONTROL: si el servidor dice que NO se escribiría sola (apagada o vieja), la completa sí espera, y se resuelve aquí', () => {
    for (const x of ['apagada', 'vieja'] as const) {
      const p = pendientes(datos([compra({ id: x, no_se_escribe_sola: x })]));
      expect(p).toEqual([expect.objectContaining({ tipo: 'resolver', seResuelveAqui: true, motivo: porQueNoSolaEnPalabras(x).texto })]);
    }
    expect(enCamino(datos([compra({ no_se_escribe_sola: 'apagada' })]))).toBe(0);
  });

  it('⛔ lo que se decide en otra parte (factura frenada, no pasa la revisión) espera, pero la ventana no deja confirmarla', () => {
    const p = pendientes(datos([compra({ id: 'fr', no_se_escribe_sola: 'factura_frenada' }), compra({ id: 'np', no_se_escribe_sola: 'no_pasa' })]));
    expect(p.map((x) => [x.compra.id, x.tipo, x.seResuelveAqui])).toEqual([['fr', 'fuera', false], ['np', 'fuera', false]]);
  });

  it('lo que captura Finanzas (sucursal apagada, cuenta suya, antes del cambio) no es de la bandeja: va a su lista', () => {
    const d = datos([compra({ id: 'sa', no_se_escribe_sola: 'sucursal_apagada' }), compra({ id: 'cf', no_se_escribe_sola: 'cuenta_de_finanzas' }),
      compra({ id: 'ac', no_se_escribe_sola: 'antes_del_cambio' })]);
    expect(ids(d)).toEqual([]);
    expect(deFinanzas(d).map((c) => c.id).sort()).toEqual(['ac', 'cf', 'sa']);
  });

  it('⛔ la que Kepler no aceptó SIN haber escrito nada se corrige aquí; la que dejó un documento, no', () => {
    const aMedias = compra({ id: 'a-medias', fecha_banco: '2026-11-01', escritura: escritura({ estado: 'rechazado', gasto: null, pagos: [] }) });
    const reintento = compra({ id: 'reintento', fecha_banco: '2026-11-02', escritura: escritura({ estado: 'reintento', gasto: null, pagos: [] }) });
    const p = pendientes(datos([rechazada, aMedias, reintento]));
    expect(p.map((x) => [x.compra.id, x.tipo, x.seResuelveAqui])).toEqual([
      ['a-medias', 'a_medias', false], ['reintento', 'a_medias', false], ['rechazada', 'corregir', true],
    ]);
    // ⛔ Sólo lo que el servidor hace: la pasada no tiene reloj y nadie avisa a Sistemas (segunda auditoría).
    expect(p.find((x) => x.compra.id === 'reintento')?.motivo).toMatch(/solicitud 0000001.*se retoma con la siguiente carga del estado de cuenta/);
    expect(p.find((x) => x.compra.id === 'a-medias')?.motivo).toMatch(/se detuvo tras varios intentos y nada la retoma sola/);
    expect(p.map((x) => x.motivo).join(' ')).not.toMatch(/Sistemas|se reintenta sola/);
  });

  it('⛔ la que Kepler ya tiene sin que la Suite escribiera nada la capturó Finanzas: no se pide corregirla', () => {
    const c = compra({ id: 'capturada', estado: 'ya_en_kepler', escritura: escritura({ estado: 'declarado', solicitud: null, gasto: null, pagos: [] }) });
    expect(ids(datos([c]))).toEqual([]);
  });

  it('⛔ los diales van primero también en la INCOMPLETA: si su cuenta la captura Finanzas, no se le pide a una persona', () => {
    const c = compra({ id: 'inc-fin', no_se_escribe_sola: 'cuenta_de_finanzas' }, { factura: { estado: 'ninguna' }, pendientes: ['la factura del comercio no ha llegado: esperarla o confirmar «sin factura»'] });
    const d = datos([c]);
    expect(ids(d)).toEqual([]);
    expect(deFinanzas(d).map((x) => x.id)).toEqual(['inc-fin']);
  });

  it('⛔ la que quedó en duda puede estar escrita: no se ofrece corregirla, ni se lee como «no se escribió»', () => {
    const p = pendientes(datos([compra({ id: 'd', escritura: escritura({ estado: 'en_duda', solicitud: null, gasto: null, pagos: [] }) })]));
    expect(p).toEqual([expect.objectContaining({ tipo: 'en_duda', seResuelveAqui: false })]);
    expect(p[0].motivo).toMatch(/Puede estar ya en Kepler/);
  });

  it('⛔ la nota cruda del servidor nunca llega a la fila', () => {
    expect(pendientes(datos([rechazada]))[0].motivo).not.toMatch(/permisos/);
  });

  it('⛔ sin acreedor: espera, no se confirma aquí y no promete que darlo de alta baste', () => {
    const p = pendientes(datos([sinAcreedor]))[0];
    expect(p).toMatchObject({ tipo: 'fuera', seResuelveAqui: false });
    expect(p.motivo).toMatch(/Captúrala en Kepler/);
    expect(p.motivo).not.toMatch(/elegirlo|darlo de alta/);
  });

  it('la más vieja primero: es la que está más cerca del cierre de su mes', () => {
    const fechas = pendientes(datos([rechazada, varias, sinFactura])).map((x) => x.compra.fecha_banco);
    expect(fechas).toEqual([...fechas].sort());
  });

  it('buscar por comercio, importe o motivo', () => {
    const p = pendientes(datos([sinFactura, varias]));
    expect(filtrarPendientes(p, 'facturas posibles').map((x) => x.compra.id)).toEqual(['varias']);
    expect(filtrarPendientes(p, '500.00').length).toBe(2);
    expect(filtrarPendientes(p, 'otro comercio').length).toBe(0);
  });

  it('a la que sólo le falta la factura se le promete que se escribirá sola SÓLO si la pasada de verdad la va a escribir', () => {
    expect(soloFaltaLaFactura(sinFactura)).toBe(true);
    expect(soloFaltaLaFactura(compra({}, { factura: { estado: 'ninguna' }, reparto: null, pendientes: ['a', 'b'] }))).toBe(false);
    expect(seEscribiraSolaConLaFactura(sinFactura, datos([sinFactura]))).toBe(true);
    // ⛔ con la escritura sola apagada, con un dial que la deja a Finanzas o con el cargo fuera de los 60 días: no
    expect(seEscribiraSolaConLaFactura(sinFactura, datos([sinFactura], false))).toBe(false);
    expect(seEscribiraSolaConLaFactura({ ...sinFactura, no_se_escribe_sola: 'cuenta_de_finanzas' }, datos([sinFactura]))).toBe(false);
    expect(seEscribiraSolaConLaFactura({ ...sinFactura, fecha_banco: '2026-10-09' }, datos([sinFactura]))).toBe(false);
    expect(seEscribiraSolaConLaFactura({ ...sinFactura, fecha_banco: '2026-10-10' }, datos([sinFactura]))).toBe(true);
  });
});

describe('[CB.113] lo resuelto, a un clic', () => {
  it('escritas: lo más nuevo primero, y dice si se escribió sola', () => {
    const a = compra({ id: 'a', escritura: escritura({ escrito_en: '2026-12-07T10:00:00.000Z' }) });
    const b = compra({ id: 'b', escritura: escritura({ escrito_en: '2026-12-07T12:00:00.000Z', confirmado_por: 'persona-de-finanzas' }) });
    expect(escritas(datos([a, b])).map((x) => [x.compra.id, x.sola])).toEqual([['b', false], ['a', true]]);
  });
  it('las que captura Finanzas: lo que no es gasolina ni casetas, y el renglón que no se deja leer', () => {
    const d = datos([compra({ id: 'f', estado: 'fuera_del_frente' }), compra({ id: 'd', estado: 'detenida', propuesta: null }), compra({ id: 'p' })]);
    expect(deFinanzas(d).map((c) => c.id).sort()).toEqual(['d', 'f']);
  });
  it('la tira de cifras: primero lo que espera, con su monto con impuestos, en neutro (pendiente no es «mal»); un cero dice «nada pendiente»', () => {
    const d = datos([compra({ id: 'x' }, { factura: { estado: 'ninguna' }, pendientes: ['falta'] }), compra({ id: 'k', estado: 'ya_en_kepler', propuesta: null })]);
    const c = cifras(d);
    expect(c[0]).toMatchObject({ label: 'Esperan a una persona', value: 1, tone: 'default', drill: 'pendientes' });
    expect(String(c[0].sub)).toMatch(/con impuestos/);
    // el lector de pantalla oye el conteo, no sólo el rótulo
    expect(c[0].drillLabel).toMatch(/\b1\b/);
    // el universo cuadra: lo que Finanzas ya capturó en Kepler está DENTRO de la lista, y el rótulo lo dice
    expect(c[2]).toMatchObject({ label: 'Las captura Finanzas', value: 1, sub: '1 ya capturada, 0 por capturar' });
    expect(cifras(datos([]))[0]).toMatchObject({ value: 0, sub: 'nada pendiente' });
  });
  it('hasta qué día trae el estado de cuenta: el cargo más reciente', () => {
    expect(estadoDeCuentaHasta(datos([compra({ fecha_banco: '2026-11-03' }), compra({ fecha_banco: '2026-12-02' })]))).toBe('2026-12-02');
    expect(estadoDeCuentaHasta(datos([]))).toBeNull();
  });
});

describe('[CB.113] la compra que Kepler ya tiene se VE, y con la factura que la Suite le encontró', () => {
  const yaEnKepler = compra({
    id: 'ya', estado: 'ya_en_kepler', fecha_banco: '2026-12-15', propuesta: null, motivo: 'Kepler ya tiene el pago X-D-26 0001706…',
    kepler_pago: { sucursal: '08', doc: 'X-D-26 0001706' }, factura: { estado: 'una', factura: F1 },
  });

  it('⛔ CONTROL: cae en la lista de Finanzas con su factura. Antes no caía en NINGUNA de las tres y la factura ni siquiera llegaba a la pantalla (medido el 2026-12-15: 543 compras de 626 así, 406 con factura escondida)', () => {
    const d = datos([yaEnKepler]);
    expect(pendientes(d)).toEqual([]);
    expect(escritas(d)).toEqual([]);
    expect(deFinanzas(d).map((c) => c.id)).toEqual(['ya']);
    expect(porQueFinanzas(yaEnKepler)).toBe('Ya la capturó Finanzas: X-D-26 0001706');
    expect(facturaUnica(yaEnKepler)).toEqual(F1);
    expect(folioDeFactura(facturaUnica(yaEnKepler))).toBe('B1');
    expect(facturaFaltante(yaEnKepler)).toBe('');
  });

  it('PRUEBA NEGATIVA: la que escribió la SUITE no entra a la lista de Finanzas — sigue en «escritas», y no se cuenta dos veces', () => {
    const d = datos([compra({ id: 'suite', estado: 'ya_en_kepler', escritura: escritura() })]);
    expect(deFinanzas(d)).toEqual([]);
    expect(escritas(d).map((x) => x.compra.id)).toEqual(['suite']);
    expect(yaCapturadas(d)).toBe(0);
  });

  it('⛔ con ninguna o con varias NO se afirma cuál es su factura: se muestran y se dice por qué', () => {
    const sin = compra({ id: 'sin', estado: 'ya_en_kepler', propuesta: null, factura: { estado: 'ninguna' } });
    expect(facturaUnica(sin)).toBeNull();
    expect(folioDeFactura(facturaUnica(sin))).toBe('—');
    expect(facturaFaltante(sin)).toBe('La factura no ha llegado.');
    const varias = compra({ id: 'v', estado: 'ya_en_kepler', propuesta: null, factura: { estado: 'varias', candidatas: [F1, F2] } });
    expect(facturaUnica(varias)).toBeNull();
    expect(facturasPosibles(varias)).toEqual([F1, F2]);
    expect(facturaFaltante(varias)).toBe('2 facturas calzan con esta compra: no se puede decir cuál es.');
    // Una sola candidata «varias» es la factura que también calza con otra compra: se dice así, no «hay 1 facturas».
    const compartida = compra({ id: 'c', estado: 'ya_en_kepler', propuesta: null, factura: { estado: 'varias', candidatas: [F1] } });
    expect(facturaFaltante(compartida)).toMatch(/también calza con otra compra/);
  });

  it('la que no se deja leer sigue sin factura (no tiene RFC con qué casarla) y sigue en la lista de Finanzas', () => {
    const d = compra({ id: 'det', estado: 'detenida', propuesta: null, compra: null, factura: { estado: 'ninguna' }, motivo: 'sin RFC en el concepto' });
    expect(facturaUnica(d)).toBeNull();
    expect(deFinanzas(datos([d])).map((c) => c.id)).toEqual(['det']);
  });

  it('se busca por el folio de la factura, y el campo no promete la sucursal, que esta lista no busca', () => {
    const d = datos([yaEnKepler, compra({ id: 'otra', estado: 'fuera_del_frente', propuesta: null, factura: { estado: 'ninguna' } })]);
    expect(deFinanzas(d, 'B1').map((c) => c.id)).toEqual(['ya']);
    expect(deFinanzas(d, 'Padre Hidalgo')).toEqual([]);
    expect(textoDeBusqueda('finanzas')).toBe('Comercio, importe o folio de la factura');
    expect(textoDeBusqueda('finanzas')).not.toMatch(/sucursal/);
    expect(textoDeBusqueda('pendientes')).toMatch(/sucursal/);
  });

  it('⛔⛔ NINGUNA compra sale en DOS listas: la que Kepler ya tiene y la Suite dejó a medias espera a una persona, y NO se repite en Finanzas', () => {
    // El motor crea este caso solo: pone «en_duda» justo cuando Kepler ya tiene la compra y hay gasto sin pago.
    for (const e of ['en_duda', 'rechazado', 'reintento', 'declarado'] as const) {
      const c = compra({ id: `am-${e}`, estado: 'ya_en_kepler', kepler_pago: { sucursal: '08', doc: 'X-D-26 0001706' },
        escritura: escritura({ estado: e, gasto: '0000002', pagos: [] }) });
      const d = datos([c]);
      const listas = [pendientes(d).length, escritas(d).length, deFinanzas(d).length];
      expect([e, listas]).toEqual([e, [1, 0, 0]]);
      expect(porQueFinanzas(c)).toBeNull();
      // y el subtítulo de la tira no la cuenta como «ya capturada», porque la lista no la muestra
      expect(yaCapturadas(d)).toBe(0);
      expect(cifras(d)[2]).toMatchObject({ value: 0, sub: '0 ya capturadas, 0 por capturar' });
    }
  });

  it('CONTROL de lo anterior: la MISMA compra, pero sin que la Suite alcanzara a escribir nada, sí va a Finanzas (y a una sola lista)', () => {
    const c = compra({ id: 'nada-escrito', estado: 'ya_en_kepler', kepler_pago: { sucursal: '08', doc: 'X-D-26 0001706' },
      escritura: escritura({ estado: 'declarado', solicitud: null, gasto: null, pagos: [] }) });
    const d = datos([c]);
    expect([pendientes(d).length, escritas(d).length, deFinanzas(d).length]).toEqual([0, 0, 1]);
    expect(yaCapturadas(d)).toBe(1);
  });

  it('⛔ la celda «Factura» no dice «—» cuando sí hay facturas: «—» significa que no hay (regla 19)', () => {
    expect(facturaEnLaCelda(yaEnKepler)).toBe('B1');
    expect(facturaEnLaCelda(compra({ estado: 'ya_en_kepler', propuesta: null, factura: { estado: 'ninguna' } }))).toBe('—');
    expect(facturaEnLaCelda(compra({ estado: 'ya_en_kepler', propuesta: null, factura: { estado: 'varias', candidatas: [F1, F2] } }))).toBe('2 posibles');
    expect(facturaEnLaCelda(compra({ estado: 'ya_en_kepler', propuesta: null, factura: { estado: 'varias', candidatas: [F1] } }))).toBe('compartida');
  });
});

describe('[CB.113] resolver: lo que la Suite sabe, elegido de entrada; lo que falta, pedido', () => {
  it('lo propuesto viene elegido: la factura única, el reparto propuesto y la sucursal', () => {
    expect(eleccionInicial(compra({ id: 'q' }))).toEqual({ factura: F1.uuid, reparto: 'propuesta', sucursal: '00' });
  });
  it('para corregir una que Kepler no aceptó, se parte de lo que se había confirmado', () => {
    const c = compra({ escritura: escritura({ estado: 'rechazado', solicitud: null, gasto: null, pagos: [], sucursal: '05', sin_factura: true, factura: null }) });
    expect(eleccionInicial(c)).toEqual({ factura: 'sin', reparto: 'escritura', sucursal: '05' });
  });
  it('con varias facturas no elige ninguna: la persona escoge', () => {
    const c = compra({ id: 'v' }, { factura: { estado: 'varias', candidatas: [F1, F2] } });
    expect(eleccionInicial(c).factura).toBeNull();
    expect(faltantes(c).factura).toBe('elegir');
    expect(cuerpo(c, eleccionInicial(c))).toEqual({ ok: false, falta: 'Elige la factura' });
    expect(cuerpo(c, { ...eleccionInicial(c), factura: F2.uuid })).toMatchObject({ ok: true, body: { invoice_uuid: F2.uuid, without_invoice: false } });
  });
  it('«sin factura» se declara (sin folio fiscal) y sólo se ofrece si no hay UNA factura exacta', () => {
    const c = compra({ id: 's' }, { factura: { estado: 'ninguna' } });
    expect(cuerpo(c, { ...eleccionInicial(c), factura: 'sin' })).toMatchObject({ ok: true, body: { invoice_uuid: null, without_invoice: true } });
    expect(ofrecerSinFactura(c)).toBe(true);
    expect(ofrecerSinFactura(compra())).toBe(false);
  });
  // Una opción de reparto como la manda el servidor: con cuántas formas tiene su sucursal.
  const op = (partes: ParteRepartoDto[], veces: number, sucursal: string, formas = 1) => ({ partes, veces, sucursal, formas_en_sucursal: formas });
  it('sin reparto propuesto, se elige entre las formas DE ESA sucursal; con una sola, viene elegida', () => {
    const c = compra({ id: 'r', opciones_reparto: [
      op([parte(300), parte(200, { concepto: '514', cuenta: '514-002', texto: 'COMBUSTIBLE TRASPASO MERCANCIA' })], 4, '00'),
      op([parte(500, { proyecto: '9-50-26-05' })], 2, '05'),
    ] }, { reparto: null });
    expect(opcionesDe(c, '00').map((x) => x.i)).toEqual([0]);
    expect(eleccionInicial(c).reparto).toBe(0);
    const r = cuerpo(c, eleccionInicial(c));
    expect(r.ok && r.body.parts.map((p) => p.importe)).toEqual([300, 200]);
    expect(cuerpo(compra({ id: 'r2' }, { reparto: null }), { factura: F1.uuid, reparto: null, sucursal: '00' })).toEqual({ ok: false, falta: 'Elige el reparto' });
  });
  it('⛔ al cambiar de sucursal, un reparto de la otra deja de valer (sus proyectos son de allá)', () => {
    const c = compra({ opciones_reparto: [op([parte(500)], 4, '00'), op([parte(500)], 2, '05')] }, { reparto: null });
    expect(alCambiarSucursal(c, eleccionInicial(c), '05')).toMatchObject({ sucursal: '05', reparto: 1 });
    expect(alCambiarSucursal(compra(), eleccionInicial(compra()), '05').reparto).toBeNull();
  });
  it('⛔ la opción de la MISMA FORMA que la propuesta no se lista dos veces, aunque sus importes difieran (medido en prod: 39 de 335)', () => {
    const mismaForma = op([parte(499.5)], 35, '00');  // misma forma, otras proporciones: el servidor la junta igual
    const otra = op([parte(500, { proyecto: '9-30-26-02', departamento: '1-09-30-00' })], 7, '00');
    const c = compra({ opciones_reparto: [mismaForma, otra] });
    expect(opcionesSinRepetir(c, '00').map((x) => x.i)).toEqual([1]);
    // CONTROL: en otra sucursal la propuesta no se ve, así que no oculta nada
    expect(opcionesSinRepetir(compra({ opciones_reparto: [{ ...mismaForma, sucursal: '05' }] }), '05').length).toBe(1);
  });
  it('la propuesta dice de dónde sale con su universo verdadero (los gastos de ESTA tarjeta), no las veces de la sucursal', () => {
    expect(deDondeSaleLaPropuesta({ base: 'tarjeta', evidencia: 4, de_total: 6 })).toBe('con esta tarjeta, 4 de 6 veces');
    expect(deDondeSaleLaPropuesta({ base: 'tarjeta_y_comercio', evidencia: 1, de_total: 1 })).toBe('con esta tarjeta en este comercio, 1 de 1 vez');
  });
  it('⛔ el universo de las demás formas va una vez, con su periodo, y el tope se dice («las 8 más usadas de 31»)', () => {
    expect(encabezadoDeOpciones('Morelia', 8, 31, true)).toBe('Otras formas usadas en Morelia en los últimos 4 meses · las 8 más usadas de 31');
    expect(encabezadoDeOpciones('Morelia', 3, 3, false)).toBe('Formas usadas en Morelia en los últimos 4 meses');
  });
  it('⛔ dos repartos que se leen igual se distinguen por lo que DE VERDAD difiere: el proyecto (el caso de Morelia) o el departamento', () => {
    const tlmk = [parte(200, { proyecto: '2-73-26-02', departamento: '1-02-30-73' })];
    const abastos = [parte(200, { proyecto: '2-30-26-02', departamento: '1-02-30-73' })];
    expect(distintivoDeReparto(tlmk, [tlmk, abastos])).toBe('proyecto 2-73-26-02');
    const a = [parte(200, { departamento: '1-02-30-73' })];
    const b = [parte(200, { departamento: '1-02-30-00' })];
    expect(distintivoDeReparto(a, [a, b])).toBe('departamento 1-02-30-73');
    const otro = [parte(200, { texto: 'CASETAS ADMINISTRACION.' })];
    expect(distintivoDeReparto(otro, [a, b, otro])).toBe('');
    expect(mismoReparto(a, b)).toBe(false);
    expect(mismoReparto(a, [parte(150, { departamento: '1-02-30-73' })])).toBe(true);
  });
  it('al volver a la sucursal de la propuesta se elige la propuesta, nunca una opción oculta por repetida', () => {
    const c = compra({ opciones_reparto: [op([parte(500)], 35, '00'), op([parte(500)], 2, '05')] });
    const en05 = alCambiarSucursal(c, eleccionInicial(c), '05');
    expect(en05.reparto).toBe(1);
    expect(alCambiarSucursal(c, { ...en05, reparto: null }, '00').reparto).toBe('propuesta');
  });
  it('⛔ la propuesta sin sucursal (votos empatados) no queda elegida sin verse; aparece al elegir la sucursal de su gasto', () => {
    const c = compra({}, { sucursal: null, pendientes: ['la tarjeta ••1234 no tiene historia que diga su sucursal: elegirla'] });
    expect(sucursalDeLaPropuesta(c)).toBe('00');  // la del gasto del que salió (reparto.de.sucursal)
    expect(eleccionInicial(c)).toMatchObject({ sucursal: null, reparto: null });
    expect(propuestaVisible(c, '00')).toBe(true);
    expect(alCambiarSucursal(c, eleccionInicial(c), '00').reparto).toBe('propuesta');
  });
  it('⛔ al recargar, lo elegido se conserva por su FORMA aunque las opciones cambien de orden', () => {
    const a = op([parte(500, { departamento: '1-09-01-00' })], 5, '05');
    const b = op([parte(500, { departamento: '1-09-02-00' })], 4, '05');
    const vieja = compra({ opciones_reparto: [a, b] }, { reparto: null, sucursal: { valor: '05', evidencia: 2, de: 2 } });
    const nueva = compra({ opciones_reparto: [{ ...b, veces: 9 }, a] }, { reparto: null, sucursal: { valor: '05', evidencia: 2, de: 2 } });
    expect(eleccionTrasRecargar(vieja, nueva, { factura: null, reparto: 1, sucursal: '05' }).reparto).toBe(0);
    expect(eleccionTrasRecargar(vieja, compra({ opciones_reparto: [a] }), { factura: null, reparto: 1, sucursal: '05' }).reparto).toBeNull();
  });
  it('⛔ al corregir, la propuesta que es la misma forma que lo ya confirmado no sale dos veces', () => {
    const c = compra({ escritura: escritura({ estado: 'rechazado', solicitud: null, gasto: null, pagos: [] }) });
    expect(propuestaVisible(c, '00')).toBe(false);
    expect(alCambiarSucursal(c, { ...eleccionInicial(c), reparto: null }, '00').reparto).toBe('escritura');
  });
  it('⛔ sin acreedor conocido no se manda nada: la compra se captura en Kepler', () => {
    const c = compra({ id: 'a' }, { acreedor: null });
    expect(cuerpo(c, eleccionInicial(c))).toEqual({ ok: false, falta: BLOQUEO_ACREEDOR });
  });
  it('⛔ sin sucursal, se pide', () => {
    const c = compra({ id: 'su' }, { sucursal: null });
    expect(faltantes(c).sucursal).toBe(true);
    expect(cuerpo(c, eleccionInicial(c))).toEqual({ ok: false, falta: 'Elige la sucursal' });
  });
  it('cerrar la ventana con algo cambiado pregunta; sin cambios, no', () => {
    const c = compra();
    expect(eleccionCambio(c, eleccionInicial(c))).toBe(false);
    expect(eleccionCambio(c, { ...eleccionInicial(c), sucursal: '05' })).toBe(true);
  });
});

describe('[CB.113] el texto', () => {
  it('los motivos del servidor, dichos con lo que esta pantalla deja hacer', () => {
    expect(motivoEnPalabras('hay 3 facturas posibles: elegir la de esta compra')).toBe('Hay 3 facturas posibles: elige la de esta compra');
    // Medido en prod: «hay 1 facturas posibles» = una factura que también calza con otra compra del mismo importe.
    expect(motivoEnPalabras('hay 1 facturas posibles: elegir la de esta compra')).toBe('Su factura también calza con otra compra del mismo importe: confírmala');
    expect(motivoEnPalabras('la factura del comercio no ha llegado: esperarla o confirmar «sin factura»')).toBe('La factura no ha llegado');
    expect(motivoEnPalabras('esta tarjeta no tiene un reparto anterior: repartir el gasto')).toBe('La tarjeta no tiene un reparto anterior: elige uno');
    expect(motivoEnPalabras('el RFC del comercio no tiene acreedor en Kepler: darlo de alta o elegirlo')).toBe('No se sabe el acreedor del comercio');
    expect(motivoEnPalabras('la tarjeta ••1234 no tiene historia que diga su sucursal: elegirla')).toBe('No se sabe la sucursal de la tarjeta: elígela');
    expect(motivoEnPalabras('algo nuevo del servidor')).toBe('Algo nuevo del servidor');
  });
  it('⛔ lo que contesta el servidor al confirmar, sin nombres de campo ni estados internos (reglas 18 y 20)', () => {
    expect(motivoDeConfirmacion('statement_line_id: el renglón del banco (UUID)')).toBe('El servidor no aceptó la confirmación: recarga la pantalla e intenta otra vez');
    expect(motivoDeConfirmacion('Esta compra ya se empezó a escribir en Kepler (está «en_duda»): ya no se corrige')).toBe('Esta compra ya se empezó a escribir en Kepler: ya no se corrige aquí');
    expect(motivoDeConfirmacion('el reparto no suma la compra')).toBe('El reparto no suma la compra');
  });
  it('⛔ ningún motivo promete que «lo revisa Sistemas»: nadie le avisa', () => {
    for (const x of ['apagada', 'vieja', 'factura_frenada', 'no_pasa', 'sucursal_apagada', 'cuenta_de_finanzas', 'antes_del_cambio'] as const) {
      expect(porQueNoSolaEnPalabras(x).texto).not.toMatch(/Sistemas/);
    }
  });
  it('el concepto de Kepler como se lee; el reparto y la factura dicen «con impuestos» (la gasolina lleva IEPS)', () => {
    expect(textoDelConcepto('COMBUSTIBLES VENTAS.')).toBe('Combustibles ventas');
    expect(repartoEnUnaLinea([parte(1000)])).toBe('Combustibles ventas $1,000.00, con impuestos');
    expect(facturaEnUnaLinea(F1)).toBe('B1 · 10/11/2026 · $500.00 con impuestos');
    expect(facturaEnUnaLinea({ ...F1, serie: null, folio: null })).toMatch(/^sin folio · /);
  });
  it('la línea de cómo se escribe: apagada, sola o confirmando', () => {
    expect(lineaDeConfiguracion(datos([], true)).texto).toMatch(/se escribe solo/);
    expect(lineaDeConfiguracion(datos([], false)).texto).toMatch(/cuando alguien la confirma/);
    expect(lineaDeConfiguracion({ ...datos([]), configuracion: { ...datos([]).configuracion, encendida: false } }).encendida).toBe(false);
  });
  it('la ventana: tres meses hasta hoy', () => {
    expect(rangoDeLaBandeja('2026-12-08')).toEqual({ desde: '2026-09-07', hasta: '2026-12-08' });
  });
});
