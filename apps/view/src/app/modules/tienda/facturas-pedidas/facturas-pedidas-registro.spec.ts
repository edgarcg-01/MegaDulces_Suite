import type { PedidoFacturaSucursal } from '@megadulces/contracts/pos/protocolo-caja';
import { motivoDelAlta, registroDelPedido, solicitudAltaDelPedido, textoAlta } from './facturas-pedidas.logica';

/** `[PDV.VAL]` R3 — Registrar al cliente desde la bandeja. Datos sintéticos (RFC con forma, no de nadie). */
const p = (o: Partial<PedidoFacturaSucursal>): PedidoFacturaSucursal => ({
  id: 'x', warehouse_code: '04', folio: 'P-000123', fecha: '2026-12-19', total_con_impuestos: 100, practica: false,
  rfc: 'ZZZ010101AB1', razon_social: 'ABARROTES DE PRUEBA', regimen_fiscal: '601', uso_cfdi: 'G03', codigo_postal: '59500',
  correo: 'compras@ejemplo.mx', origen_datos: 'capturado', registrar: true, celular: '3531234567', pedido_at: '2026-12-19T16:00:00.000Z',
  vence_at: '2026-12-21T05:59:59.000Z', cfdi: null, estado: 'por_facturar', candidatos: [], alta: null, ...o,
});

describe('[PDV.VAL] R3 registrar al cliente desde la bandeja', () => {
  it('sólo hay botón si el cliente lo pidió, no es práctica, no es RFC genérico y su RFC no tiene ya una solicitud', () => {
    expect(registroDelPedido(p({}))?.accion).toBe('registrar');
    expect(registroDelPedido(p({ registrar: false }))).toBeNull();
    expect(registroDelPedido(p({ alta: { folio: 'ALC-00012', estado: 'lista_para_kepler', kepler_clave: null } }))).toBeNull();
    expect(registroDelPedido(p({ practica: true }))).toEqual({ accion: 'no', texto: 'Es un pedido de simulación: el cliente no se registra.' });
    expect(registroDelPedido(p({ rfc: 'XAXX010101000' }))?.accion).toBe('no');
  });

  it('la solicitud lleva lo que el cliente ya capturó: nada se teclea otra vez', () => {
    const b = solicitudAltaDelPedido(p({}));
    expect(b).toMatchObject({
      branch: '04', origen: 'manual', tipo_persona: 'moral', rfc: 'ZZZ010101AB1', nombre_fiscal: 'ABARROTES DE PRUEBA',
      regimen_fiscal: '601', codigo_postal_fiscal: '59500', uso_cfdi: 'G03',
    });
    expect(b.ficha).toMatchObject({ nombre: 'ABARROTES DE PRUEBA', rfc: 'ZZZ010101AB1', codigo_postal: '59500', telefono_1: '3531234567', email: 'compras@ejemplo.mx' });
    expect(b.comentarios).toContain('P-000123');
  });

  it('el tipo de persona sale del largo del RFC (13 física, 12 moral), y sin correo ni celular la casilla va vacía', () => {
    const b = solicitudAltaDelPedido(p({ rfc: 'ZZZZ010101AB1', correo: null, celular: null }));
    expect(b.tipo_persona).toBe('fisica');
    expect(b.ficha.email).toBe('');
    expect(b.ficha.telefono_1).toBe('');
  });

  it('el estado del alta dice qué sigue, y la ligada dice su clave de Kepler', () => {
    expect(textoAlta({ folio: 'ALC-00012', estado: 'lista_para_kepler', kepler_clave: null })).toBe('Registro ALC-00012: falta darlo de alta en Kepler.');
    expect(textoAlta({ folio: 'ALC-00012', estado: 'ligada', kepler_clave: '77001' })).toBe('Ya es cliente de Kepler (clave 77001) · ALC-00012.');
    expect(textoAlta({ folio: 'ALC-00012', estado: 'credito_por_aprobar', kepler_clave: null })).toContain('Crédito y Cobranza');
  });
});

describe('[PDV.VAL] R3 lo que dijo Alta de clientes al rechazar el registro', () => {
  it('un cliente que ya está en Kepler no se confirma desde la bandeja: dice que no hace falta y a dónde ir si es otra persona', () => {
    const m = motivoDelAlta(409, { message: 'Ya hay en Kepler un cliente que se parece: 77001 ABARROTES (mismo RFC). Si de verdad es otra ficha, confírmalo.' });
    expect(m).toBe('Ya hay en Kepler un cliente que se parece: 77001 ABARROTES (mismo RFC). No hace falta registrarlo otra vez; si es otra persona, dala de alta en Alta de clientes.');
    expect(m).not.toContain('confírmalo');
  });

  it('un dato que no se puede guardar dice cuál, con el mensaje de la revisión del alta', () => {
    const cuerpo = { message: 'La solicitud tiene datos que no se pueden guardar así.', revision: { hallazgos: [
      { campo: 'codigo_postal_fiscal', gravedad: 'bloquea', mensaje: 'El código postal 00000 no está en el catálogo del SAT.' },
      { campo: 'ficha.nombre', gravedad: 'aviso', mensaje: 'No cabe entero.' },
    ] } };
    expect(motivoDelAlta(400, cuerpo)).toBe('No se pudo registrar: El código postal 00000 no está en el catálogo del SAT.');
  });

  it('lo demás (otra solicitud abierta, sin red, permiso) usa el motivo general', () => {
    expect(motivoDelAlta(409, { message: 'Ese RFC ya tiene una solicitud de alta abierta: búscala en la bandeja.' })).toBeNull();
    expect(motivoDelAlta(0, null)).toBeNull();
    expect(motivoDelAlta(403, { message: 'x' })).toBeNull();
  });
});
