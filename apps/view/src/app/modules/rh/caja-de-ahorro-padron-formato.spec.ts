import {
  avisoDeNoSocios, centavosDePesos, cuotaEnPalabras, porQueNoSePuedeCambiar,
  queLeFaltaAlAlta, siguienteNumeroDeSocio, sociosVisibles,
} from './caja-de-ahorro-padron-formato';
import type { PadronDelFondoHttp, SocioHttp } from '@megadulces/contracts';

/** Un socio con lo mínimo; cada caso cambia sólo lo que mira. */
function socio(p: Partial<SocioHttp> = {}): SocioHttp {
  return {
    employeeCode: 'E100', nombre: 'Ana Ruiz', memberNo: 7, joinedOn: '2026-01-03',
    leftOn: null, leftReason: null, estado: 'activo', motivoDelEstado: null,
    cuotaMinor: '50000', cuotaDesde: '2026-01-03', autoridad: 'Dirección', ...p,
  };
}
const padron = (p: Partial<PadronDelFondoHttp> = {}): PadronDelFondoHttp => ({
  socios: [], activos: 0, suspendidos: 0, dadosDeBaja: 0, descuentanSinSerSocios: 0, ...p,
});

describe('[CAH.1.0a-d] el padrón de la caja de ahorro, en pantalla', () => {
  describe('el aviso de quien descuenta sin estar inscrito', () => {
    it('no dice nada cuando no hay ninguna: un aviso que siempre está no se lee', () => {
      expect(avisoDeNoSocios(padron())).toBeNull();
      expect(avisoDeNoSocios(null)).toBeNull();
    });
    it('dice cuántas son y qué hacer', () => {
      expect(avisoDeNoSocios(padron({ descuentanSinSerSocios: 4 })))
        .toBe('A 4 personas se les descuenta caja de ahorro y no están inscritas. Inscríbelas antes de registrar la semana.');
    });
    it('habla en singular cuando es una sola', () => {
      expect(avisoDeNoSocios(padron({ descuentanSinSerSocios: 1 }))).toContain('A 1 persona se le descuenta');
    });
  });

  describe('el número que se propone para el alta', () => {
    it('es el más alto más uno', () => {
      expect(siguienteNumeroDeSocio([socio({ memberNo: 3 }), socio({ memberNo: 11 })])).toBe(12);
    });
    it('⛔ CUENTA a los dados de baja: su número NO se reutiliza', () => {
      const salido = socio({ memberNo: 40, leftOn: '2026-05-01', leftReason: 'renuncia', estado: null });
      expect(siguienteNumeroDeSocio([socio({ memberNo: 5 }), salido])).toBe(41);
    });
    it('empieza en 1 cuando el padrón está vacío', () => {
      expect(siguienteNumeroDeSocio([])).toBe(1);
    });
  });

  describe('qué socios se ven', () => {
    const activa = socio({ employeeCode: 'E1', nombre: 'Zoe Mora', memberNo: 1 });
    const suspendida = socio({ employeeCode: 'E2', nombre: 'Beto Ríos', memberNo: 2, estado: 'suspendido', motivoDelEstado: 'incapacidad' });
    const baja = socio({ employeeCode: 'E3', nombre: 'Ana Paz', memberNo: 3, leftOn: '2026-03-01', leftReason: 'renuncia', estado: null });

    it('las bajas no se ven si no se piden: son historia, no trabajo', () => {
      expect(sociosVisibles([activa, baja], false, '').map((s) => s.employeeCode)).toEqual(['E1']);
    });
    it('quien pide atención va primero, y el resto por nombre', () => {
      const orden = sociosVisibles([activa, suspendida], false, '').map((s) => s.nombre);
      expect(orden).toEqual(['Beto Ríos', 'Zoe Mora']);
    });
    it('al pedir las bajas, quedan al final', () => {
      const orden = sociosVisibles([baja, activa, suspendida], true, '').map((s) => s.nombre);
      expect(orden).toEqual(['Beto Ríos', 'Zoe Mora', 'Ana Paz']);
    });
    it('busca por nombre sin importar acentos de mayúscula ni el orden de las palabras del rótulo', () => {
      expect(sociosVisibles([activa, suspendida], false, 'ZOE').map((s) => s.nombre)).toEqual(['Zoe Mora']);
    });
    it('busca por número de socio exacto, no por parecido', () => {
      const n12 = socio({ employeeCode: 'E12', nombre: 'Luz Vera', memberNo: 12 });
      expect(sociosVisibles([activa, n12], false, '1').map((s) => s.memberNo)).toEqual([1]);
    });
    it('busca por la clave de la persona', () => {
      expect(sociosVisibles([activa, suspendida], false, 'e2').map((s) => s.employeeCode)).toEqual(['E2']);
    });
    it('no muta la lista que recibe', () => {
      const lista = [activa, suspendida];
      sociosVisibles(lista, false, '');
      expect(lista.map((s) => s.nombre)).toEqual(['Zoe Mora', 'Beto Ríos']);
    });
  });

  describe('qué le falta al alta', () => {
    const alta = { empleado: 'E9', memberNo: 5, desde: '2026-01-03', cuota: '500', autoridad: 'Dirección' };
    it('no le falta nada cuando está completa', () => {
      expect(queLeFaltaAlAlta(alta)).toBeNull();
    });
    it('nombra UNA sola cosa, la primera que falta', () => {
      expect(queLeFaltaAlAlta({ ...alta, empleado: '  ', autoridad: '' })).toBe('Elige a la persona.');
    });
    it('pide el número de socio cuando no hay', () => {
      expect(queLeFaltaAlAlta({ ...alta, memberNo: null })).toBe('Escribe el número de socio.');
    });
    it('⛔ una cuota de cero NO es una cuota', () => {
      expect(queLeFaltaAlAlta({ ...alta, cuota: '0' })).toBe('Escribe la cuota semanal.');
    });
    it('pide quién lo autorizó: es la última, y se exige igual', () => {
      expect(queLeFaltaAlAlta({ ...alta, autoridad: '   ' })).toBe('Escribe quién lo autorizó.');
    });
  });

  describe('los pesos tecleados se vuelven centavos', () => {
    it('acepta lo que sale de copiar una celda', () => {
      expect(centavosDePesos('$1,250.00')).toBe('125000');
      expect(centavosDePesos(' 500 ')).toBe('50000');
    });
    it('completa los centavos que faltan', () => {
      expect(centavosDePesos('500.5')).toBe('50050');
    });
    it('rechaza lo que no es un importe', () => {
      expect(centavosDePesos('quinientos')).toBeNull();
      expect(centavosDePesos('')).toBeNull();
      expect(centavosDePesos('-500')).toBeNull();
      expect(centavosDePesos('500.555')).toBeNull();
    });
    it('rechaza el cero, en todas sus formas', () => {
      expect(centavosDePesos('0')).toBeNull();
      expect(centavosDePesos('0.00')).toBeNull();
    });
  });

  describe('la cuota de la fila', () => {
    it('dice que es por semana', () => {
      expect(cuotaEnPalabras(socio({ cuotaMinor: '50000' }))).toBe('$500.00 por semana');
    });
    it('sin cuota dictada, una raya: no un cero', () => {
      expect(cuotaEnPalabras(socio({ cuotaMinor: null }))).toBe('—');
    });
  });

  describe('por qué no se puede cambiar una fila', () => {
    it('sin la llave, se dice en vez de mostrar un botón muerto', () => {
      expect(porQueNoSePuedeCambiar(socio(), false)).toBe('No tienes permiso para cambiar el padrón.');
    });
    it('a quien ya salió no se le cambia nada', () => {
      expect(porQueNoSePuedeCambiar(socio({ leftOn: '2026-05-01' }), true)).toBe('Ya está dado de baja.');
    });
    it('con la llave y la membresía abierta, se puede', () => {
      expect(porQueNoSePuedeCambiar(socio(), true)).toBeNull();
    });
  });
});
