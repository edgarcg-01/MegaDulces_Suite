import {
  capturaVacia, cuerpoDelPedido, fechaLegible, guardarRecordados, leerFalla, leerRecordados, LLAVE_RECORDAR, normalizarRfc,
  puedeEnviar, regimenesPara, textoRecibido, tipoPorRfc, usoPropuesto, usosPara,
} from './factura-qr.logica';

/** `[PDV.VAL]` R1d — Lo que decide la página pública de la factura por QR. RFC sintéticos con su forma (no son de nadie). */
const MORAL = 'AAA010101AA1';
const FISICA = 'AAAA010101AA1';
const REGS = [
  { clave: '601', descripcion: 'General de Ley Personas Morales', persona_fisica: false, persona_moral: true },
  { clave: '612', descripcion: 'Personas Físicas con Actividades Empresariales', persona_fisica: true, persona_moral: false },
  { clave: '626', descripcion: 'Régimen Simplificado de Confianza', persona_fisica: true, persona_moral: true },
];
const USOS = [
  { clave: 'G01', descripcion: 'Adquisición de mercancías', regimenes: ['601', '612', '626'] },
  { clave: 'G03', descripcion: 'Gastos en general', regimenes: ['601', '612', '626'] },
  { clave: 'D01', descripcion: 'Honorarios médicos', regimenes: ['612'] },
];

describe('[PDV.VAL] R1d la página de la factura por QR', () => {
  it('el RFC como lo teclean; 12 es empresa, 13 es persona; otra forma, ninguno', () => {
    expect(normalizarRfc(' aaa 010101-aa1 ')).toBe(MORAL);
    expect(tipoPorRfc(MORAL)).toBe('moral');
    expect(tipoPorRfc(FISICA)).toBe('fisica');
    expect(tipoPorRfc('AAA010101')).toBeNull();
    expect(tipoPorRfc('P-000001')).toBeNull();
  });

  it('los regímenes según el tipo de persona, y los usos según el régimen; sin RFC o sin régimen, ninguno', () => {
    expect(regimenesPara(REGS, 'moral').map((r) => r.clave)).toEqual(['601', '626']);
    expect(regimenesPara(REGS, 'fisica').map((r) => r.clave)).toEqual(['612', '626']);
    expect(regimenesPara(REGS, null)).toEqual([]);
    expect(usosPara(USOS, '601').map((u) => u.clave)).toEqual(['G01', 'G03']);
    expect(usosPara(USOS, '')).toEqual([]);
    expect(usoPropuesto(usosPara(USOS, '601'))).toBe('G03');
    expect(usoPropuesto([USOS[2]])).toBe('D01');
    expect(usoPropuesto([])).toBe('');
  });

  it('el cuerpo del pedido manda sólo lo del paso, sin adornos, y siempre el aviso', () => {
    const c = { ...capturaVacia(), rfc: 'aaa010101aa1', razon_social: '  abarrotes   de  prueba ', regimen_fiscal: '601', uso_cfdi: 'G03', codigo_postal: ' 59000 ', correo: '' };
    expect(cuerpoDelPedido('cliente', c, true)).toEqual({ aviso_aceptado: true });
    expect(cuerpoDelPedido('rfc', c, true)).toEqual({ aviso_aceptado: true, rfc: MORAL });
    expect(cuerpoDelPedido('datos', { ...c, correo: ' a@b.mx ' }, true)).toEqual({
      aviso_aceptado: true, correo: 'a@b.mx', rfc: MORAL, razon_social: 'abarrotes de prueba', regimen_fiscal: '601', uso_cfdi: 'G03', codigo_postal: '59000',
    });
  });

  it('NEGATIVA: sin aceptar el aviso, sin RFC con forma o con un dato faltante, el botón no se prende', () => {
    const c = { ...capturaVacia(), rfc: MORAL, razon_social: 'X', regimen_fiscal: '601', uso_cfdi: 'G03', codigo_postal: '59000' };
    expect(puedeEnviar('cliente', c, false)).toBe(false);
    expect(puedeEnviar('cliente', capturaVacia(), true)).toBe(true);
    expect(puedeEnviar('rfc', { ...c, rfc: 'AAA0101' }, true)).toBe(false);
    expect(puedeEnviar('rfc', c, true)).toBe(true);
    expect(puedeEnviar('datos', c, true)).toBe(true);
    expect(puedeEnviar('datos', { ...c, codigo_postal: '590' }, true)).toBe(false);
    expect(puedeEnviar('datos', { ...c, uso_cfdi: '' }, true)).toBe(false);
  });

  it('al recibir no repite los datos (S4) ni promete cómo llega la factura; la práctica lo dice', () => {
    expect(textoRecibido({ estado: 'recibido', a_nombre_de: 'cliente_del_ticket', practica: false }, 'Yurécuaro'))
      .toBe('Recibimos tu solicitud, a nombre del cliente registrado en tu compra. La sucursal Yurécuaro hará tu factura.');
    expect(textoRecibido({ estado: 'recibido', a_nombre_de: 'rfc_conocido', practica: true }, 'Yurécuaro'))
      .toBe('Solicitud de simulación recibida, con los datos que ya teníamos de ese RFC. No se va a facturar.');
    expect(textoRecibido({ estado: 'recibido', a_nombre_de: 'datos_escritos', practica: false }, 'Yurécuaro')).not.toMatch(/correo|AAA/);
  });

  it('las fallas: 409 y 410 cambian la página; el mensaje del servidor manda; sin red o 5xx, palabras de cliente', () => {
    expect(leerFalla({ status: 409 }, 'x')).toEqual({ tipo: 'ya_tiene' });
    expect(leerFalla({ status: 410 }, 'x')).toEqual({ tipo: 'vencida' });
    expect(leerFalla({ status: 400, error: { message: 'Elige tu régimen fiscal de la lista.' } }, 'x')).toEqual({ tipo: 'linea', texto: 'Elige tu régimen fiscal de la lista.' });
    expect(leerFalla({ status: 404, error: { message: 'No encontramos ese ticket.' } }, 'x')).toEqual({ tipo: 'sin_ticket', texto: 'No encontramos ese ticket.' });
    const sinRed = leerFalla({ status: 0 }, 'x');
    const caido = leerFalla({ status: 503 }, 'x');
    expect('texto' in sinRed && sinRed.texto).toMatch(/internet/);
    expect('texto' in caido && caido.texto).not.toMatch(/sistemas|bodega|503/i);
  });

  it('la fecha del papel, sin que la zona horaria la mueva de día', () => {
    expect(fechaLegible('2026-12-18')).toBe('18 de diciembre de 2026');
    expect(fechaLegible('no-es-fecha')).toBe('no-es-fecha');
  });

  it('recordar en el teléfono: se guarda con el RFC limpio, se lee, y se olvida; lo que no tiene RFC válido no se usa', () => {
    const m = new Map<string, string>();
    const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    guardarRecordados(s, { ...capturaVacia(), rfc: 'aaa-010101-aa1', razon_social: 'X' });
    expect(JSON.parse(m.get(LLAVE_RECORDAR)!).rfc).toBe(MORAL);
    expect(leerRecordados(s)?.razon_social).toBe('X');
    guardarRecordados(s, null);
    expect(leerRecordados(s)).toBeNull();
    m.set(LLAVE_RECORDAR, JSON.stringify({ rfc: 'basura' }));
    expect(leerRecordados(s)).toBeNull();
    m.set(LLAVE_RECORDAR, '{no es json');
    expect(leerRecordados(s)).toBeNull();
  });
});
