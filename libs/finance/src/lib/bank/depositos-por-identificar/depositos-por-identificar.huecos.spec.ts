import { huecosDe, leerTodos } from './depositos-por-identificar.armador';
import { diasSinMovimientos, type HechosDelRango } from './depositos-por-identificar.query';

// `[CSU.51]` R1.1 — De cada rotura del cuadre, los días del rango en que le faltan movimientos a la cuenta.
const rotura = (despues_de: string, antes_de: string) => ({ despues_de, antes_de, cierra: 1, abre: 2 });

describe('[CSU.51] R1.1 los días en que faltan movimientos', () => {
  it('son los de en medio de los dos archivos, de punta a punta', () => {
    expect(diasSinMovimientos([rotura('2026-12-07', '2026-12-09')], '2026-12-01', '2026-12-17')).toEqual([{ desde: '2026-12-08', hasta: '2026-12-08' }]);
    expect(diasSinMovimientos([rotura('2026-12-04', '2026-12-08')], '2026-12-01', '2026-12-17')).toEqual([{ desde: '2026-12-05', hasta: '2026-12-07' }]);
  });

  it('sin días en medio (el archivo abre en un saldo que la cuenta no tuvo), es el día en que abre', () => {
    expect(diasSinMovimientos([rotura('2026-12-08', '2026-12-09')], '2026-12-01', '2026-12-17')).toEqual([{ desde: '2026-12-09', hasta: '2026-12-09' }]);
  });

  it('sólo los que tocan el rango: con un día del hueco adentro basta, y los dos extremos cuentan', () => {
    const r = [rotura('2026-12-04', '2026-12-08')];
    expect(diasSinMovimientos(r, '2026-12-08', '2026-12-17')).toEqual([]);
    expect(diasSinMovimientos(r, '2026-12-07', '2026-12-17')).toHaveLength(1);
    expect(diasSinMovimientos(r, '2026-11-20', '2026-12-05')).toHaveLength(1);
    expect(diasSinMovimientos(r, '2026-11-20', '2026-12-04')).toEqual([]);
  });

  it('cada hueco por separado: no se juntan en uno que diría que faltan los días que sí están', () => {
    expect(diasSinMovimientos([rotura('2026-12-02', '2026-12-04'), rotura('2026-12-09', '2026-12-11')], '2026-12-01', '2026-12-17'))
      .toEqual([{ desde: '2026-12-03', hasta: '2026-12-03' }, { desde: '2026-12-10', hasta: '2026-12-10' }]);
  });
});

describe('[CSU.51] R1.1 de qué lista es cada hueco', () => {
  // Cuentas inventadas. La 9999 recibe de tiendas; la 7777, de telemarketing; la 5555 no es de nadie.
  const regla = (cola: 'tiendas' | 'telemarketing') => ({ cola, mixta: false, vistos: 40, de_tienda: 20 });
  const h = {
    desde: '2026-12-01', hasta: '2026-12-17', hoy: '2026-12-17', cobertura: [], renglones: [], kepler: new Map(), respuestas: new Map(), nombres: new Map(),
    contexto: { terminales: new Map(), sucursales: new Set(['01']), clientes: [], calendario: null, diasConDeposito: new Set(),
      colas: new Map([['9999|efectivo', regla('tiendas')], ['7777|efectivo', regla('telemarketing')]]) },
  } as HechosDelRango;
  const huecos = [
    { banco: 'BANAMEX', cuenta: '9999', desde: '2026-12-08', hasta: '2026-12-08' },
    { banco: 'BBVA', cuenta: '7777', desde: '2026-12-03', hasta: '2026-12-04' },
    { banco: 'BBVA', cuenta: '5555', desde: '2026-12-10', hasta: '2026-12-10' },
  ];
  const de = (cola: 'tiendas' | 'telemarketing' | 'tesoreria') => huecosDe([cola], h, leerTodos(h), huecos);

  it('cada lista ve los de sus cuentas, con el banco por su nombre', () => {
    expect(de('tiendas')).toEqual([{ banco: 'Banamex', cuenta: '9999', desde: '2026-12-08', hasta: '2026-12-08' }]);
    expect(de('telemarketing').map((x) => x.cuenta)).toEqual(['7777']);
  });

  it('Tesorería los ve todos, del más viejo al más nuevo, también el de la cuenta que nadie sabe de quién es', () => {
    expect(de('tesoreria').map((x) => x.cuenta)).toEqual(['7777', '9999', '5555']);
  });
});
