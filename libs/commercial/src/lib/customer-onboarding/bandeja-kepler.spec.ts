import type { EstadoServidorAlta } from '@megadulces/contracts';
import { SERVIDORES_CLIENTE } from './kepler-cliente.armador';
import {
  RESULTADO_EN_BANDEJA, RESULTADOS_QUE_QUEDAN, SUCURSALES_QUE_EXIGEN, basesVivas, marcaAlta, sucursalesPendientes,
  valeLaPenaReintentar,
} from './bandeja-kepler';

/**
 * `[ALC.7.15]` Las reglas de la bandeja, sin base ni Kepler.
 *
 * ⛔ Cada caso tiene su **negativa**: una traducción de estados que se equivoca en silencio es el
 * defecto que la bandeja existe para evitar, y un control que sólo prueba el camino feliz no lo ve.
 */
describe('[ALC.7.15] el vocabulario de la bandeja', () => {
  const TODOS: EstadoServidorAlta[] = ['escrita', 'ya_estaba', 'rechazada', 'omitida'];

  it('traduce los CUATRO estados del sink, sin dejar ninguno fuera', () => {
    // Si alguien agrega un estado a `EstadoServidorAlta` y no lo mapea, `undefined` se insertaría
    // en la bandeja y el CHECK de la base lo rebotaría en producción, no aquí. Que falle aquí.
    for (const e of TODOS) {
      expect(RESULTADO_EN_BANDEJA[e], `el estado '${e}' no está traducido`).toBeDefined();
    }
    expect(Object.keys(RESULTADO_EN_BANDEJA).sort()).toEqual([...TODOS].sort());
  });

  it('sólo `escrita` y `ya_estaba` sacan a un servidor de la bandeja', () => {
    expect(RESULTADOS_QUE_QUEDAN).toEqual(['escrito', 'ya_estaba']);
    // ⛔ La negativa que importa: `omitida` NO cuenta como escrita. Es lo que no se pudo medir,
    // dicho — y dibujarla como lograda sería exactamente lo que la ley 12 prohíbe.
    expect(RESULTADOS_QUE_QUEDAN).not.toContain(RESULTADO_EN_BANDEJA.omitida);
    expect(RESULTADOS_QUE_QUEDAN).not.toContain(RESULTADO_EN_BANDEJA.rechazada);
  });

  it('la bandeja exige NUEVE sucursales, y el sink intenta DIEZ', () => {
    // El defecto medido el 2026-12-10: el CHECK de la migración dejaba fuera a `SC`, que es el
    // PRIMER servidor que el sink intenta. Se registran diez; se exigen nueve.
    expect(SERVIDORES_CLIENTE).toHaveLength(10);
    expect(SERVIDORES_CLIENTE[0]).toBe('SC');
    expect(SUCURSALES_QUE_EXIGEN).toHaveLength(9);
    expect(SUCURSALES_QUE_EXIGEN).not.toContain('SC');
    expect([...SUCURSALES_QUE_EXIGEN]).toEqual(SERVIDORES_CLIENTE.filter((s) => s !== 'SC'));
  });
});

describe('[ALC.7.15] qué queda pendiente', () => {
  const todasBien = SERVIDORES_CLIENTE.map((servidor) => ({ servidor, estado: 'escrita' as EstadoServidorAlta }));

  it('con las nueve escritas, no queda nada pendiente', () => {
    expect(sucursalesPendientes(todasBien)).toEqual([]);
  });

  it('el concentrador omitido NO deja el alta incompleta', () => {
    // `[ALC.7.1b]`: el concentrador es opcional. La ficha quedó donde se factura.
    const conScOmitido = todasBien.map((s) => (s.servidor === 'SC' ? { ...s, estado: 'omitida' as EstadoServidorAlta } : s));
    expect(sucursalesPendientes(conScOmitido)).toEqual([]);
  });

  it('una sucursal rechazada SÍ queda pendiente, y se dice cuál', () => {
    const con05Rechazada = todasBien.map((s) => (s.servidor === '05' ? { ...s, estado: 'rechazada' as EstadoServidorAlta } : s));
    expect(sucursalesPendientes(con05Rechazada)).toEqual(['05']);
  });

  it('`ya_estaba` cuenta como puesta: un reintento no la vuelve a pedir', () => {
    const con03YaEstaba = todasBien.map((s) => (s.servidor === '03' ? { ...s, estado: 'ya_estaba' as EstadoServidorAlta } : s));
    expect(sucursalesPendientes(con03YaEstaba)).toEqual([]);
  });

  it('⛔ el caso que motivó la pieza: cuatro escritas y cinco sin intentar', () => {
    // El sink escribe por servidor SIN transacción entre servidores. Si la quinta base no contesta,
    // cuatro ya quedaron y nada registraba que faltaban cinco. Ahora sí se nombran.
    const partida = SERVIDORES_CLIENTE.map((servidor) => ({
      servidor,
      estado: (['SC', '00', '01', '02', '03'].includes(servidor) ? 'escrita' : 'rechazada') as EstadoServidorAlta,
    }));
    expect(sucursalesPendientes(partida)).toEqual(['04', '05', '06', '07', '08']);
  });

  it('un servidor que no contestó nunca también es pendiente', () => {
    // Lo que no aparece en la respuesta no se puede dar por escrito.
    expect(sucursalesPendientes([{ servidor: '00', estado: 'escrita' }])).toEqual(['01', '02', '03', '04', '05', '06', '07', '08']);
  });
});

describe('[ALC.7.15] la marca idempotente', () => {
  it('tiene el mismo molde que la del vale de gasto', () => {
    expect(marcaAlta('ALC-00110')).toBe('SUITE AC-ALC-00110');
  });

  it('es estable: el mismo folio da la misma marca', () => {
    // Si no lo fuera, el reintento escribiría una ficha nueva en vez de completar la anterior.
    expect(marcaAlta('ALC-00110')).toBe(marcaAlta(' ALC-00110 '));
  });

  it('⛔ sin folio no hay marca: revienta en vez de inventar una', () => {
    // La negativa: una marca vacía pasaría el índice único una sola vez y luego chocaría contra
    // solicitudes ajenas. Mejor fallar al escribirla que duplicar en Kepler.
    expect(() => marcaAlta('')).toThrow('sin marca');
    expect(() => marcaAlta('   ')).toThrow('sin marca');
    expect(() => marcaAlta(undefined as unknown as string)).toThrow('sin marca');
  });
});

describe('[ALC.7.17] el reintento por evento', () => {
  const r = (servidor: string, estado: EstadoServidorAlta) => ({ servidor, estado });

  describe('basesVivas', () => {
    it('cuenta como viva la que escribió y la que ya tenía la ficha', () => {
      expect(basesVivas([r('00', 'escrita'), r('01', 'ya_estaba')])).toEqual(['00', '01']);
    });

    it('⛔ la que rechazó NO está viva: es justo la que no hay que reintentar', () => {
      expect(basesVivas([r('00', 'escrita'), r('01', 'rechazada')])).toEqual(['00']);
    });

    it('⛔ la omitida tampoco: no se intentó, así que no probó nada', () => {
      expect(basesVivas([r('SC', 'omitida'), r('00', 'escrita')])).toEqual(['00']);
    });

    it('incluye al concentrador cuando sí escribió — vive, aunque no se exija', () => {
      expect(basesVivas([r('SC', 'escrita'), r('00', 'escrita')])).toEqual(['SC', '00']);
    });
  });

  describe('valeLaPenaReintentar', () => {
    it('sí, cuando una de las que faltan acaba de contestar', () => {
      expect(valeLaPenaReintentar(['02', '03'], ['00', '01', '02'])).toBe(true);
    });

    it('⛔ NO, cuando ninguna de las que faltan contestó: gastaría el intento para volver a fallar', () => {
      expect(valeLaPenaReintentar(['02', '03'], ['00', '01'])).toBe(false);
    });

    it('⛔ NO, sin pendientes: no hay nada que completar', () => {
      expect(valeLaPenaReintentar([], ['00', '01'])).toBe(false);
    });

    it('⛔ NO, sin bases vivas: el alta que lo dispara falló entera', () => {
      expect(valeLaPenaReintentar(['02'], [])).toBe(false);
    });

    it('el caso que lo motiva: 4 escritas y 5 caídas; cuando vuelven, se reintenta', () => {
      const intento = [
        r('SC', 'escrita'), r('00', 'escrita'), r('01', 'escrita'), r('02', 'escrita'),
        r('03', 'rechazada'), r('04', 'rechazada'), r('05', 'rechazada'), r('06', 'rechazada'), r('07', 'rechazada'), r('08', 'rechazada'),
      ];
      const faltan = sucursalesPendientes(intento);
      expect(faltan).toEqual(['03', '04', '05', '06', '07', '08']);
      // mientras siguen caídas, no se gasta el intento
      expect(valeLaPenaReintentar(faltan, basesVivas(intento))).toBe(false);
      // un alta posterior prueba que la 03 ya contesta: ahora sí
      expect(valeLaPenaReintentar(faltan, ['SC', '00', '01', '02', '03'])).toBe(true);
    });
  });
});
