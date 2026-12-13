/**
 * `[PDV.R1b]` Lo que la caja dice de su libro. Los textos esperados están escritos a mano.
 */
import { avisoDelLibro, siguienteNombreDeCaja } from './aviso-libro';
import type { ResumenLibro } from './libro-caja.service';

const reg = { device_id: 'd', warehouse_code: '04', label: 'Caja 1', registrada: true };
const r = (o: Partial<ResumenLibro> = {}): ResumenLibro => ({
  identidad: reg, conteo: {}, ultimaSubida: null, ultimaRespuestaAt: null, subiendo: false, sinRespuesta: null, ...o,
});
const o = { sucursal: '04', puedeRegistrar: false, nombre: (c: string) => (c === '04' ? 'Yurécuaro' : 'Otra') };
const texto = (x: ResumenLibro, extra: Partial<typeof o> = {}) => avisoDelLibro(x, { ...o, ...extra })?.texto ?? null;

describe('[PDV.R1b] aviso del libro de la caja', () => {
  it('sin identidad todavía, no dice nada', () => {
    expect(avisoDelLibro(r({ identidad: null }), o)).toBeNull();
  });

  it('sin registrar: la caja sigue como antes; sólo quien puede registrarla lo ve, en neutro', () => {
    const sin = r({ identidad: { ...reg, registrada: false, warehouse_code: null }, conteo: { pendiente: 3 } });
    expect(avisoDelLibro(sin, { ...o, puedeRegistrar: true })).toEqual({ tono: 'neutro', icono: 'pi pi-info-circle', texto: 'Caja sin registrar' });
    expect(avisoDelLibro(sin, o)).toBeNull();
  });

  it('registrada en otra sucursal: lo dice con el nombre, nunca con el número', () => {
    expect(texto(r(), { sucursal: '07' })).toBe('Esta caja es de Yurécuaro: lo cobrado aquí no se guarda');
  });

  it('todo confirmado o guardado en la central: «Todo enviado», en neutro', () => {
    const a = avisoDelLibro(r({ conteo: { confirmado: 40, guardado: 2 } }), o);
    expect(a).toEqual({ tono: 'neutro', icono: 'pi pi-check', texto: 'Todo enviado' });
  });

  it('cada causa de no enviar se dice distinta: no es lo mismo la red que el permiso o la sesión', () => {
    const p = { pendiente: 2, reintentar: 1 };
    expect(texto(r({ conteo: p, sinRespuesta: 'sin_red' }))).toBe('Sin conexión: 3 movimientos guardados en la caja');
    expect(texto(r({ conteo: { pendiente: 1 }, sinRespuesta: 'sin_red' }))).toBe('Sin conexión: 1 movimiento guardado en la caja');
    expect(texto(r({ conteo: p, sinRespuesta: 'sin_permiso' }))).toBe('Tu usuario no puede enviar la caja: avisa a Sistemas');
    expect(texto(r({ conteo: p, sinRespuesta: 'sin_sesion' }))).toBe('Sesión vencida: 3 movimientos guardados en la caja');
    expect(texto(r({ conteo: p, sinRespuesta: 'falla' }))).toBe('3 movimientos guardados en la caja: se reintenta solo');
    expect(texto(r({ conteo: { pendiente: 1 } }))).toBe('1 movimiento por enviar');
  });

  it('un rechazo gana sobre todo lo demás, en rojo y con a quién avisar', () => {
    const a = avisoDelLibro(r({ conteo: { alarma: 1, pendiente: 4 }, sinRespuesta: 'sin_red' }), o);
    expect(a).toEqual({ tono: 'mal', icono: 'pi pi-times-circle', texto: '1 movimiento rechazado: avisa a Sistemas' });
  });

  it('el nombre de la caja nueva: uno más que la más alta, y las dadas de baja cuentan', () => {
    expect(siguienteNombreDeCaja([])).toBe('Caja 1');
    expect(siguienteNombreDeCaja(['Caja 1', 'Caja 2'])).toBe('Caja 3');
    expect(siguienteNombreDeCaja(['Caja 1', 'Caja 7'])).toBe('Caja 8');
    expect(siguienteNombreDeCaja(['Mostrador', 'Caja 1'])).toBe('Caja 3');
  });
});
