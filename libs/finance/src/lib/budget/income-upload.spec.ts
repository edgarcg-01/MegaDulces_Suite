import * as ExcelJS from 'exceljs';
import { leerLibro, leerTabla, masDias } from './income-upload';
import { huecoContraLaVigente, periodo } from './income-forecast-versions.service';
import { paraElTope } from './income-forecast.sql';

/** Montos inventados: el repo es público. */
const ENC = ['Fecha', 'Día', 'Bancos', 'Caja general', 'Tope bancos', 'Tope caja general', 'Inhábil'];
const HOY = '2026-12-15';
const d = (f: string) => new Date(`${f}T00:00:00Z`);

/** Del 1 al 10 de enero de 2027: el 1 es inhábil. */
const archivo = (): unknown[][] => [
  ['Estimado de ingresos'], [], ENC,
  ...Array.from({ length: 10 }, (_, i) => {
    const f = masDias('2027-01-01', i);
    return [d(f), 'x', 1000 + i, 200, 950 + i, 150, f === '2027-01-01' ? 'Sí' : null];
  }),
];
const motivos = (t: unknown[][], hoy = HOY) => { const r = leerTabla(t, hoy); return r.ok ? [] : r.problemas.map((p) => `${p.fila ?? '-'}: ${p.motivo}`); };

describe('[PU.22] el Excel del estimado', () => {
  it('un archivo completo: los días, la parte baja y los inhábiles', () => {
    const r = leerTabla(archivo(), HOY);
    expect(r).toMatchObject({ ok: true, desde: '2027-01-01', hasta: '2027-01-10', inhabiles: ['2027-01-01'], avisos: [] });
    if (!r.ok) return;
    expect(r.dias).toHaveLength(10);
    expect(r.dias[3]).toEqual({ fecha: '2027-01-04', inhabil: false, estimado: { bancos: 1003, caja_general: 200 }, tope: { bancos: 953, caja_general: 150 } });
  });

  it('un día repetido dice en qué renglones está', () => {
    const t = archivo(); t.push([d('2027-01-05'), '', 1, 1, 1, 1, null]);
    expect(motivos(t)).toEqual(['14: el 5-ene-2027 está repetido (también en el renglón 8)']);
  });

  it('un día que falta dice cuál, aunque sea domingo', () => {
    const t = archivo(); t.splice(3 + 2, 1); // quita el 3-ene, domingo
    expect(motivos(t)).toEqual(['-: Falta 1 día: 3-ene-2027. Van todos, también sábados y domingos']);
  });

  it('un monto con texto, vacío o negativo: cada uno con su renglón, y todos a la vez', () => {
    const t = archivo();
    t[4][2] = 'pendiente'; t[5][3] = null; t[6][2] = -5;
    expect(motivos(t)).toEqual([
      '5: «Bancos» dice «pendiente» y tiene que ser un número',
      '6: «Caja general» está vacío. Si ese día no entra nada, escribe 0',
      '7: «Bancos» es negativo',
    ]);
  });

  it('un monto con pesos y comas sí se lee: es la forma, no el significado', () => {
    const t = archivo(); t[4][2] = '$1,234.50';
    const r = leerTabla(t, HOY);
    expect(r.ok && r.dias[1].estimado.bancos).toBe(1234.5);
  });

  it('⛔ una fecha que puede ser dos no se adivina', () => {
    const t = archivo(); t[4][0] = '02/01/2027';
    expect(motivos(t)[0]).toContain('Falta 1 día: 2-ene-2027');
    expect(motivos(t)[1]).toBe('5: «02/01/2027» no es una fecha. Tiene que ser una fecha de Excel o AAAA-MM-DD');
  });

  it('los días que ya pasaron se rechazan; hoy todavía se puede', () => {
    expect(motivos(archivo(), '2027-01-03')).toEqual(['4: trae 2 días que ya pasaron (desde el 1-ene-2027). Se estima de hoy en adelante: borra esos renglones']);
    expect(motivos(archivo(), '2027-01-01')).toEqual([]);
  });

  it('⛔ un inhábil bancario sin marcar no pasa', () => {
    const t = archivo(); t[3][6] = null;
    expect(motivos(t)).toEqual(['4: el 1-ene-2027 el banco no abre (Año Nuevo): marca «Inhábil» con Sí']);
  });

  it('un inhábil de más se acepta y se avisa', () => {
    const t = archivo(); t[6][6] = 'x';
    expect(leerTabla(t, HOY)).toMatchObject({ ok: true, inhabiles: ['2027-01-01', '2027-01-04'], avisos: ['El 4-ene-2027 viene como inhábil y no está en la lista de la CNBV: ese día no tendrá tope de pago'] });
  });

  it('⛔ la parte baja no puede ser mayor que el estimado', () => {
    const t = archivo(); t[6][4] = 5000;
    expect(motivos(t)).toEqual(['7: «Tope bancos» (5,000.00) es mayor que «Bancos» (1,003.00)']);
  });

  it('el renglón Total es un control: si no da lo mismo, se rechaza', () => {
    const bien = archivo(); bien.push(['Total: 10 días', null, 10045, 2000, 9545, 1500]);
    expect(motivos(bien)).toEqual([]);
    const mal = archivo(); mal.push(['Total', null, 99999, 2000, 9545, 1500]);
    expect(motivos(mal)).toEqual(['14: el total de «Bancos» dice 99,999.00 y los días suman 10,045.00']);
  });

  it('sin las seis columnas no es el archivo, y lo dice', () => {
    expect(motivos([['Fecha', 'Bancos', 'Caja general']])).toEqual([expect.stringContaining('Fecha, Bancos, Caja general, Tope bancos, Tope caja general, Inhábil')]);
  });

  it('un año mal escrito no genera miles de «falta»', () => {
    const t = archivo(); t[12][0] = d('2030-01-10');
    expect(motivos(t)).toEqual([expect.stringMatching(/^-: Va del 1-ene-2027 al 10-ene-2030: son \d+ días y el máximo es 400/)]);
  });
});

describe('[PU.22] el libro de Excel', () => {
  const libro = async (hojas: Record<string, unknown[][]>) => {
    const wb = new ExcelJS.Workbook();
    for (const [n, filas] of Object.entries(hojas)) { const ws = wb.addWorksheet(n); filas.forEach((f) => ws.addRow(f)); }
    return Buffer.from(await wb.xlsx.writeBuffer());
  };

  it('toma la hoja que trae las columnas y no las demás, y lee el resultado de las fórmulas', async () => {
    const t = archivo(); t[3][2] = { formula: '500*2', result: 1000 };
    const r = await leerLibro(await libro({ Supuestos: [['Fecha', 'Bancos']], 'Para subir': t }), HOY);
    expect(r).toMatchObject({ ok: true, desde: '2027-01-01', hasta: '2027-01-10' });
    expect(r.ok && r.dias[0].estimado.bancos).toBe(1000);
  });

  it('⛔ una fórmula que da 0 (la caja de un domingo) es un 0, no una fórmula sin calcular', async () => {
    const t = archivo(); t[3][3] = { formula: '5-5', result: 0 }; t[3][5] = { formula: '5-5', result: 0 };
    const r = await leerLibro(await libro({ A: t }), HOY);
    expect(r.ok && [r.dias[0].estimado.caja_general, r.dias[0].tope.caja_general]).toEqual([0, 0]);
  });

  it('⛔ una fórmula que nadie calculó no se lee como cero', async () => {
    const t = archivo(); t[3][2] = { formula: '500*2' };
    const r = await leerLibro(await libro({ A: t }), HOY);
    expect(!r.ok && r.problemas[0].motivo).toBe('«Bancos» es una fórmula sin resultado: abre el archivo en Excel y guárdalo');
  });

  it('un renglón sin ningún monto es un error, no cuatro', () => {
    const t = archivo(); t[3][2] = t[3][3] = t[3][4] = t[3][5] = null;
    const r = leerTabla(t, HOY);
    expect(!r.ok && r.problemas).toEqual([{ fila: 4, motivo: 'el 1-ene-2027 no trae montos. Si ese día no entra nada, escribe 0' }]);
  });

  it('dos hojas con la tabla: no se elige una', async () => {
    const r = await leerLibro(await libro({ A: archivo(), B: archivo() }), HOY);
    expect(!r.ok && r.problemas[0].motivo).toContain('Hay 2 hojas con esas columnas (A, B)');
  });

  it('lo que no es un Excel lo dice', async () => {
    const r = await leerLibro(Buffer.from('%PDF-1.4'), HOY);
    expect(!r.ok && r.problemas[0].motivo).toContain('Tiene que ser un archivo de Excel');
  });
});

describe('[PU.22] contra la versión vigente', () => {
  const base = { desde: '2026-10-11', hasta: '2026-12-31' };
  it('pegado o encimado, bien; con un hueco, no', () => {
    expect(huecoContraLaVigente('2027-01-01', '2027-04-30', base)).toBeNull();
    expect(huecoContraLaVigente('2026-12-20', '2027-04-30', base)).toBeNull();
    expect(huecoContraLaVigente('2027-01-04', '2027-04-30', base)).toBe('El estimado vigente llega al 31-dic-2026 y el archivo empieza el 4-ene-2027: falta del 1-ene-2027 al 3-ene-2027');
    expect(huecoContraLaVigente('2027-01-04', '2027-04-30', null)).toBeNull();
  });

  it('el nombre dice el periodo del archivo', () => {
    expect(periodo('2027-01-01', '2027-04-30')).toBe('ene–abr 2027');
    expect(periodo('2026-12-01', '2027-01-31')).toBe('dic 2026–ene 2027');
    expect(periodo('2027-02-01', '2027-02-28')).toBe('feb 2027');
  });

  it('el tope usa la parte baja y deja lo real como está', () => {
    const fila = { fecha: '2027-01-04', dia_semana: 1, semana: 1, semana_anio: 2027, est: { bancos: 100, caja_general: 50 }, tope: { bancos: 95, caja_general: 40 }, real: { bancos: 120, caja_general: null } };
    expect(paraElTope([fila])).toEqual([{ fecha: '2027-01-04', dia_semana: 1, semana: 1, semana_anio: 2027, est: { bancos: 95, caja_general: 40 }, real: { bancos: 120, caja_general: null } }]);
  });
});
