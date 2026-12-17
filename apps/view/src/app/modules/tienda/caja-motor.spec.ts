// [PDV.31] Sin `import ... from 'vitest'`: la config usa `globals: true`.
import { moverConteo, siguienteSinContar, avisoTrasEntrar, precioDeOrigen, teclaTrasCobrar, abreGavetaAlCobrar, elegirTurnoDeCaja, TurnoElegible, calibrarGaveta, edadTexto, bloqueoPorGaveta, ESC_POS_ESTADO, escPosAbrirGaveta, leerEstadoGaveta, errorEfectivo, esCorreccionInmediata, leerComando, leerImporte, LineaCaja, precioRenglon, totalesCaja } from './caja-motor';

// Los precios son los cobrados en Yurécuaro del 24 al 30 de octubre (prototipo validado con Edgar).
const linea = (p: Partial<LineaCaja>): LineaCaja => ({
  codigo: '0', nombre: 'X', unidad: 'PZA', lista: 0, escalera: [], ivaPct: 0, iepsPct: 0,
  granel: false, cantidad: 1, quitado: null, presentaciones: [], ...p,
});

describe('[PDV.31] caja-motor — precio con escalera de mayoreo', () => {
  const levi = linea({ codigo: '94157', unidad: 'PAQ', lista: 18.5, escalera: [{ desde: 3, precio: 16.68 }], ivaPct: 16 });
  it('debajo del escalón cobra la lista y dice cuánto falta', () => {
    const p = precioRenglon({ ...levi, cantidad: 2 });
    expect(p.precio).toBe(18.5);
    expect(p.siguiente?.desde).toBe(3);
  });
  it('desde el escalón cobra el mayoreo', () => {
    expect(precioRenglon({ ...levi, cantidad: 3 }).precio).toBe(16.68);
  });
  it('varios escalones: gana el más alto alcanzado', () => {
    const cocadaCja = linea({ lista: 653.95, escalera: [{ desde: 10, precio: 642.35 }, { desde: 3, precio: 648.15 }, { desde: 6, precio: 645.25 }] });
    expect(precioRenglon({ ...cocadaCja, cantidad: 7 }).precio).toBe(645.25);
  });
});

describe('[PDV.31] caja-motor — totales con impuestos incluidos', () => {
  // El ticket del prototipo: $220.53, IVA $23.84, IEPS $2.21, ahorro $4.31.
  const ticket: LineaCaja[] = [
    linea({ lista: 18.5, escalera: [{ desde: 3, precio: 16.68 }], ivaPct: 16, cantidad: 2 }),
    linea({ lista: 15.3, escalera: [{ desde: 3, precio: 14.2 }], ivaPct: 16, cantidad: 1 }),
    linea({ lista: 6.55, escalera: [{ desde: 3, precio: 5.97 }], iepsPct: 8, cantidad: 5 }),
    linea({ unidad: 'KG', lista: 63.99, escalera: [{ desde: 3, precio: 59 }], ivaPct: 16, granel: true, cantidad: 1.884 }),
    linea({ lista: 6.41, escalera: [{ desde: 3, precio: 5.94 }], cantidad: 3 }),
  ];
  it('cuadra al centavo con el ticket del prototipo', () => {
    const t = totalesCaja(ticket);
    expect(t).toMatchObject({ total: 220.53, iva: 23.84, ieps: 2.21, ahorro: 4.31, articulos: 12, renglones: 5 });
  });
  it('un renglón quitado no suma, pero sigue en la lista', () => {
    const t = totalesCaja(ticket.map((l, i) => (i === 2 ? { ...l, quitado: { motivo: 'Se escaneó de más', quien: 'Supervisor' } } : l)));
    expect(t.total).toBe(190.68);
    expect(t.renglones).toBe(4);
  });
});

describe('[PDV.31] caja-motor — la línea de comandos', () => {
  it('código, cantidad*código y peso*código', () => {
    expect(leerComando('33061')).toEqual({ tipo: 'codigo', codigo: '33061', cantidad: 1, conCantidad: false });
    expect(leerComando('5*33061')).toEqual({ tipo: 'codigo', codigo: '33061', cantidad: 5, conCantidad: true });
    expect(leerComando('1,884*17083')).toMatchObject({ cantidad: 1.884, codigo: '17083' });
  });
  it('letras = buscar por nombre; vacío y basura se distinguen', () => {
    expect(leerComando('cocada ')).toEqual({ tipo: 'texto', texto: 'cocada' });
    expect(leerComando('  ').tipo).toBe('vacio');
    expect(leerComando('0*33061').tipo).toBe('invalido');
    expect(leerComando('12-4').tipo).toBe('invalido');
  });
});

describe('[PDV.31] caja-motor — el cobro', () => {
  it('lee importes con coma de miles y sin ella', () => {
    expect(leerImporte('1,250.50')).toBe(1250.5);
    expect(leerImporte('$250')).toBe(250);
    expect(leerImporte('25o')).toBeNull();
  });
  it('límite de cambio: un código tecleado como importe se rechaza', () => {
    expect(errorEfectivo(33061, 220.53)).toContain('$1,000');
    expect(errorEfectivo(1000, 220.53)).toBeNull();
    expect(errorEfectivo(1220.53, 220.53)).toContain('$1,000');
  });
  it('corrección inmediata sólo sobre el último renglón y dentro de 15 s', () => {
    expect(esCorreccionInmediata({ indice: 2, en: 1000 }, 2, 15_999)).toBe(true);
    expect(esCorreccionInmediata({ indice: 2, en: 1000 }, 2, 16_000)).toBe(false);
    expect(esCorreccionInmediata({ indice: 2, en: 1000 }, 1, 2000)).toBe(false);
  });
});

describe('[PDV.34] gaveta por ESC/POS', () => {
  it('el pulso y la consulta son los bytes de ESC/POS', () => {
    expect([...escPosAbrirGaveta()]).toEqual([0x1b, 0x70, 0x00, 0x19, 0xfa]);
    expect([...escPosAbrirGaveta(1)]).toEqual([0x1b, 0x70, 0x01, 0x19, 0xfa]);
    expect([...ESC_POS_ESTADO]).toEqual([0x10, 0x04, 0x01]);
  });
  it('lee el pin 3 contra el nivel calibrado con la gaveta cerrada', () => {
    // 0x12 = bits fijos, pin 3 bajo · 0x16 = pin 3 alto · 0x1a = fuera de línea, pin bajo
    expect(leerEstadoGaveta(0x12, false)).toBe('cerrada');
    expect(leerEstadoGaveta(0x16, false)).toBe('abierta');
    expect(leerEstadoGaveta(0x16, true)).toBe('cerrada');
    expect(leerEstadoGaveta(0x12, true)).toBe('abierta');
    expect(leerEstadoGaveta(0x1a, false)).toBe('cerrada');
  });
  it('calibra por ciclo: el nivel de antes es «cerrada» sólo si el pulso lo cambió', () => {
    // Yurécuaro (Star BSC10, 2026-11-03): ALTO antes del pulso, BAJO al abrirse → cerrada = alto
    expect(calibrarGaveta(0x16, 0x12)).toEqual({ nivelCerrada: true });
    expect(calibrarGaveta(0x12, 0x16)).toEqual({ nivelCerrada: false });
    // Ya estaba abierta (el pulso no la mueve) o no hay sensor: no se calibra, ni al revés
    expect(calibrarGaveta(0x12, 0x12)).toBe('sin_cambio');
    expect(calibrarGaveta(0x16, 0x16)).toBe('sin_cambio');
    expect(calibrarGaveta(0x16, null)).toBe('sin_cambio');
    // Un cambio en otro bit (fuera de línea) no es el cajón
    expect(calibrarGaveta(0x12, 0x1a)).toBe('sin_cambio');
  });
  it('un byte que no es la respuesta de DLE EOT 1 se ignora', () => {
    expect(leerEstadoGaveta(0x00, false)).toBeNull();
    expect(leerEstadoGaveta(0x93, false)).toBeNull();
    expect(leerEstadoGaveta(0x16 | 0x80, false)).toBeNull();
  });
  it('sólo la gaveta ABIERTA bloquea el cobro; sin sensor no se finge cerrada, se declara', () => {
    expect(bloqueoPorGaveta('abierta')).toContain('Cierra la gaveta');
    expect(bloqueoPorGaveta('cerrada')).toBeNull();
    expect(bloqueoPorGaveta('sin_sensor')).toBeNull();
    expect(bloqueoPorGaveta('desconectada')).toBeNull();
  });
  it('se abre al cobrar sólo si hubo efectivo', () => {
    expect(abreGavetaAlCobrar([{ forma: 'Tarjeta' }])).toBe(false);
    expect(abreGavetaAlCobrar([{ forma: 'Tarjeta' }, { forma: 'Efectivo' }])).toBe(true);
    expect(abreGavetaAlCobrar([])).toBe(false);
  });
});

describe('[PDV.31] edad del respaldo de precios', () => {
  const ahora = Date.parse('2026-11-03T15:00:00Z');
  it('minutos, horas y días', () => {
    expect(edadTexto('2026-11-03T14:35:00Z', ahora)).toBe('hace 25 min');
    expect(edadTexto('2026-11-03T09:00:00Z', ahora)).toBe('hace 6 h');
    expect(edadTexto('2026-10-31T15:00:00Z', ahora)).toBe('hace 3 días');
  });
  it('sin fecha no se inventa una edad', () => {
    expect(edadTexto(null, ahora)).toBe('fecha desconocida');
    expect(edadTexto('no-es-fecha', ahora)).toBe('fecha desconocida');
  });
});

// [PDV.R0] Punto 1 de la auditoría del 2026-12-12: la caja guardaba el retiro en el turno MÁS VIEJO abierto.
describe('[PDV.R0] elegirTurnoDeCaja — a qué turno de Kepler va el arqueo de la caja', () => {
  const HOY = '2026-12-12';
  const t = (p: Partial<TurnoElegible>): TurnoElegible => ({ warehouse_code: '04', caja: '1', folio: '100', business_date: HOY, cajero_code: 'ANA', abierto: true, ...p });
  // Como los manda el servidor: del más viejo al más nuevo (ORDER BY k.c5 ASC).
  const colgadoDeEnero = t({ folio: '7', business_date: '2026-01-31' });
  const deHoy = t({ folio: '900' });

  it('el caso medido: con un turno colgado desde enero y el de hoy, elige el de HOY (antes: el de enero)', () => {
    expect(elegirTurnoDeCaja([colgadoDeEnero, deHoy], '04', 'ANA', HOY, 10)).toEqual({ tipo: 'uno', turno: deHoy });
  });
  it('NEGATIVA: sin turno abierto no cae en un cerrado (antes: el cerrado más viejo de la semana)', () => {
    expect(elegirTurnoDeCaja([t({ abierto: false })], '04', 'ANA', HOY, 10)).toEqual({ tipo: 'ninguno' });
  });
  it('la caja que cruzó la medianoche (abierta ayer) sigue entrando DE MADRUGADA', () => {
    const deAyer = t({ business_date: '2026-12-11T00:00:00.000Z' });
    expect(elegirTurnoDeCaja([deAyer], '04', 'ANA', HOY, 1)).toEqual({ tipo: 'uno', turno: deAyer });
  });
  it('NEGATIVA (revisión): el turno que Ana dejó colgado ayer NO se lleva el retiro de hoy a media mañana', () => {
    const deAyer = t({ folio: '899', business_date: '2026-12-11' });
    expect(elegirTurnoDeCaja([deAyer], '04', 'ANA', HOY, 10)).toEqual({ tipo: 'ninguno' });
  });
  it('NEGATIVA (revisión): colgado de ayer + el de hoy → el de hoy, no «varios» (que la dejaba trabada)', () => {
    const deAyer = t({ folio: '899', business_date: '2026-12-11' });
    expect(elegirTurnoDeCaja([deAyer, deHoy], '04', 'ANA', HOY, 1)).toEqual({ tipo: 'uno', turno: deHoy });
  });
  it('si hay turnos de quien está en la caja, sólo cuentan los suyos', () => {
    const deBeto = t({ caja: '2', cajero_code: 'BETO' });
    expect(elegirTurnoDeCaja([deBeto, deHoy], '04', 'ana', HOY, 10)).toEqual({ tipo: 'uno', turno: deHoy });
  });
  it('NEGATIVA: con dos abiertos posibles NO elige: los devuelve para que la persona escoja', () => {
    const otro = t({ caja: '2', folio: '901' });
    expect(elegirTurnoDeCaja([deHoy, otro], '04', 'ANA', HOY, 10)).toEqual({ tipo: 'varios', turnos: [deHoy, otro] });
  });
  it('NEGATIVA: otra sucursal o sin sucursal, ninguno', () => {
    expect(elegirTurnoDeCaja([deHoy], '07', 'ANA', HOY, 10)).toEqual({ tipo: 'ninguno' });
    expect(elegirTurnoDeCaja([deHoy], null, 'ANA', HOY, 10)).toEqual({ tipo: 'ninguno' });
  });
  it('el día anterior se calcula bien en el cambio de mes y de año', () => {
    const fin = t({ business_date: '2026-12-31' });
    expect(elegirTurnoDeCaja([fin], '04', 'ANA', '2027-01-01', 2)).toEqual({ tipo: 'uno', turno: fin });
  });
});

describe('[PDV.CLI] caja-motor — teclas con el ticket ya cobrado', () => {
  it('F5 elige el cliente del siguiente ticket y F9 imprime el cobrado', () => {
    expect(teclaTrasCobrar('F5')).toBe('cliente');
    expect(teclaTrasCobrar('F9')).toBe('imprimir');
  });
  it('las demás teclas de función no hacen nada sobre un ticket cobrado', () => {
    for (const k of ['F2', 'F3', 'F4', 'F10', 'F12', 'Enter', 'Escape']) expect(teclaTrasCobrar(k)).toBeNull();
  });
});

describe("[PDV.AUT] AUT.1 R2 — de qué copia salió el precio", () => {
  const al = "2026-12-16T10:30:00.000Z";
  it("la copia del equipo y la de respaldo dicen copia, con la hora en que se armó", () => {
    expect(precioDeOrigen("equipo", al)).toEqual({ fuente: "copia", copia_al: al });
    expect(precioDeOrigen("respaldo", al)).toEqual({ fuente: "copia", copia_al: al });
  });
  it("el precio de la central dice central, sin hora de copia", () => {
    expect(precioDeOrigen("live", al)).toEqual({ fuente: "central", copia_al: null });
  });
  it("una copia sin hora se sella con null, nunca con undefined", () => {
    expect(precioDeOrigen("equipo", undefined)).toEqual({ fuente: "copia", copia_al: null });
  });
});

describe("[PDV.CLI] el aviso de un escaneo se quita cuando el siguiente producto entra", () => {
  it("«No encontrado» de un escaneo anterior se quita", () => {
    expect(avisoTrasEntrar({ tipo: "error", texto: "No encontrado: 7501. El producto NO entró al ticket.", escaneo: true })).toBeNull();
  });
  it("un aviso que no salió de un escaneo (la gaveta abierta) se queda", () => {
    const gaveta = { tipo: "error", texto: "La gaveta lleva 30 segundos abierta: ciérrala.", escaneo: false };
    expect(avisoTrasEntrar(gaveta)).toBe(gaveta);
    const sinMarca = { tipo: "ok", texto: "Precios actualizados" };
    expect(avisoTrasEntrar(sinMarca)).toBe(sinMarca);
  });
  it("sin aviso, sigue sin aviso", () => {
    expect(avisoTrasEntrar(null)).toBeNull();
  });
});

describe("[PDV.CLI] el peso o las piezas antes del nombre", () => {
  it("1.58*palomita busca «palomita» y lleva 1.58", () => {
    expect(leerComando("1.58*palomita")).toEqual({ tipo: "texto", texto: "palomita", cantidad: 1.58 });
    expect(leerComando("3 * chocolate abuelita")).toEqual({ tipo: "texto", texto: "chocolate abuelita", cantidad: 3 });
    expect(leerComando("1,5*cacahuate")).toEqual({ tipo: "texto", texto: "cacahuate", cantidad: 1.5 });
  });
  it("sin cantidad el nombre se busca como antes, y con código sigue siendo código", () => {
    expect(leerComando("cocada")).not.toHaveProperty("cantidad");
    expect(leerComando("5*33061")).toEqual({ tipo: "codigo", codigo: "33061", cantidad: 5, conCantidad: true });
  });
  it("NEGATIVA: cero antes del nombre no se acepta", () => {
    expect(leerComando("0*palomita").tipo).toBe("invalido");
  });
});

describe("[PDV.CLI] el conteo del fondo se puede corregir", () => {
  const total = 12;
  it("Enter salta a la siguiente que falta contar, no a la siguiente de la lista", () => {
    // contadas de la 0 a la 4; se corrigió la 1: sigue la 5
    expect(siguienteSinContar([1, 2, 0, 0, 3], 1, total)).toBe(5);
    expect(siguienteSinContar([1, undefined, 0], 0, total)).toBe(1);
  });
  it("con todas contadas, va al paso de confirmar", () => {
    expect(siguienteSinContar(Array(total).fill(0), 3, total)).toBe(total);
  });
  it("↑ y ↓ no salen de la lista", () => {
    expect(moverConteo(0, total, -1)).toBe(0);
    expect(moverConteo(5, total, -1)).toBe(4);
    expect(moverConteo(total, total, 1)).toBe(total);
    expect(moverConteo(total, total, -1)).toBe(total - 1);
  });
});
