import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ESTADOS_GENERACION, comentarioDeComision, folioDeRecibo, idClienteDe, planDeGeneracion, porQueNoSeGenera,
  sePuedeReintentar, type DestinoParaGenerar,
} from './commission-generacion.logic';
import { reciboDeComisionPdf, textoSeguro } from './commission-recibo.pdf';

/**
 * `[RD.C1.7]` Qué genera la Suite al autorizar la catorcena. El candado de la bandeja (sin DELETE, «creada» exige
 * su vale, otra empresa no ve nada) lo ejerció el ensayo en prod con ROLLBACK; acá, lo que no necesita base.
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const RUN = '95dabea1-70d9-498e-a035-25139e0a5654';
const PH: DestinoParaGenerar = { sucursal: '04', project_code: '1-11-27-01', department_code: '1-01-10-15' };
const encendida = () => true;

// La forma de las líneas de la Q25: choferes de dos zonas, una vecinal, un supervisor, una ruta sin chofer y una fuera.
const LINEAS = [
  { route_code: '410', zona: 'Padre Hidalgo', beneficiario: 'chofer', beneficiario_nombre: 'Ana Pérez', a_pagar: '3200.50', motivo_no_pago: null },
  { route_code: '402', zona: 'Padre Hidalgo', beneficiario: 'chofer', beneficiario_nombre: 'Luis Ruiz', a_pagar: '2100.10', motivo_no_pago: null },
  { route_code: '505', zona: 'Padre Hidalgo', beneficiario: 'chofer', beneficiario_nombre: null, a_pagar: '1500', motivo_no_pago: null },
  { route_code: '1V002', zona: 'Padre Hidalgo', beneficiario: 'chofer', beneficiario_nombre: 'Rosa Gil', a_pagar: '800', motivo_no_pago: null },
  { route_code: '410', zona: 'Padre Hidalgo', beneficiario: 'supervisor', beneficiario_nombre: 'Jefe Uno', a_pagar: '900', motivo_no_pago: null },
  { route_code: '321', zona: 'Canindo', beneficiario: 'chofer', beneficiario_nombre: 'Otro', a_pagar: '0', motivo_no_pago: 'fuera_de_universo' },
  { route_code: '22', zona: 'Canindo', beneficiario: 'chofer', beneficiario_nombre: 'Juan Sol', a_pagar: '0', motivo_no_pago: null },
];

describe('[RD.C1.7] la lista de estados es la de la migración', () => {
  it('cruza ESTADOS_GENERACION con el CHECK de la bandeja', () => {
    const mig = readFileSync(join(__dirname, '../../../../../database/migrations-newdb/20261221083523_rd_commission_genera_solicitudes_al_autorizar.js'), 'utf8');
    const m = mig.match(/const ESTADOS = \[([^\]]+)\]/);
    expect(m).not.toBeNull();
    const enMigracion = [...(m as RegExpMatchArray)[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]);
    expect(enMigracion).toEqual([...ESTADOS_GENERACION]);
  });
});

describe('[RD.C1.7] el plan de la corrida', () => {
  const plan = planDeGeneracion(LINEAS, new Map([['Padre Hidalgo|ruta_directa', PH]]), encendida, '2027-01-02');
  const rd = plan.find((g) => g.group_key === 'Padre Hidalgo|ruta_directa');

  it('una solicitud por zona y tipo; el supervisor y la ruta fuera no generan nada', () => {
    expect(plan.map((g) => g.group_key).sort()).toEqual(['Canindo|ruta_directa', 'Padre Hidalgo|ruta_directa', 'Padre Hidalgo|vecinal']);
    expect(plan.flatMap((g) => g.detalle.map((d) => d.persona))).not.toContain('Jefe Uno');
  });

  it('un renglón por chofer con algo que cobrar, y el total en centavos exactos', () => {
    expect(rd?.detalle.map((d) => d.route_code)).toEqual(['402', '410']);
    expect(rd?.total).toBe(5300.6);
    expect(rd?.renglones).toBe(2);
    expect(rd?.status).toBe('pendiente');
    expect(rd).toMatchObject({ sucursal: '04', project_code: '1-11-27-01', department_code: '1-01-10-15', motivo: null });
  });

  it('sin destino: no se genera y lo dice (se autoriza igual)', () => {
    const v = plan.find((g) => g.group_key === 'Padre Hidalgo|vecinal');
    expect(v?.status).toBe('no_generada');
    expect(v?.motivo).toMatch(/a dónde va/);
  });

  it('una zona sin nadie que cobre no pide una solicitud en cero', () => {
    expect(plan.find((g) => g.group_key === 'Canindo|ruta_directa')?.motivo).toMatch(/No hay a quién pagarle/);
  });
});

describe('[RD.C1.7] por qué no se genera', () => {
  const s = { generados: 3, total: 100 };
  it('control: con todo en orden se genera', () => {
    expect(porQueNoSeGenera(s, PH, encendida, '2027-01-02')).toBeNull();
  });
  it('el interruptor apagado en la sucursal', () => {
    expect(porQueNoSeGenera(s, PH, (x) => x !== '04', '2027-01-02')).toMatch(/apagada en la sucursal 04/);
  });
  it('un presupuesto de 2026 pedido en 2027 (la regla de Finanzas, contra el día en que se pide)', () => {
    const d = { ...PH, project_code: '1-11-26-02' };
    expect(porQueNoSeGenera(s, d, encendida, '2027-01-02')).toMatch(/2026.*Kepler la rechazaría/);
    expect(porQueNoSeGenera(s, d, encendida, '2026-12-31')).toBeNull();
  });
  it('más renglones de los que caben en una solicitud', () => {
    expect(porQueNoSeGenera({ generados: 32, total: 100 }, PH, encendida, '2027-01-02')).toMatch(/32 renglones/);
  });
});

describe('[RD.C1.7] repetir no duplica', () => {
  it('el id del vale es el mismo para la misma corrida y grupo, y otro para otro grupo', () => {
    const a = idClienteDe(TENANT, RUN, 'Padre Hidalgo|ruta_directa');
    expect(a).toBe(idClienteDe(TENANT, RUN, 'Padre Hidalgo|ruta_directa'));
    expect(a).not.toBe(idClienteDe(TENANT, RUN, 'Padre Hidalgo|vecinal'));
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
  it('se reintenta lo pendiente, lo fallido y lo que se quedó procesando sin dueño; nunca lo creado', () => {
    expect(sePuedeReintentar('fallo', 0)).toBe(true);
    expect(sePuedeReintentar('procesando', 2)).toBe(false);
    expect(sePuedeReintentar('procesando', 15)).toBe(true);
    expect(sePuedeReintentar('creada', 999)).toBe(false);
    expect(sePuedeReintentar('no_generada', 999)).toBe(false);
  });
});

describe('[RD.C1.7] lo que cabe en Kepler', () => {
  it('el comentario, en 60 y sin acentos, como lo teclea Prevención', () => {
    const c = comentarioDeComision(26, 'Morelia Abastos con un nombre larguísimo de zona', 'vecinal');
    expect(c.length).toBeLessThanOrEqual(60);
    expect(c.startsWith('COMISIONES VECINAL MORELIA ABASTOS')).toBe(true);
  });
  it('el folio del recibo, en 20', () => {
    expect(folioDeRecibo(2026, 26, 'Padre Hidalgo', 'vecinal')).toBe('RD2026-26-PADRE-V');
    expect(folioDeRecibo(2026, 26, 'Padre Hidalgo', 'ruta_directa').length).toBeLessThanOrEqual(20);
  });
});

describe('[RD.C1.7] el recibo en PDF', () => {
  it('se arma con acentos y signos que la fuente no dibuja, sin reventar', async () => {
    expect(textoSeguro('Peña — “ok” ✓')).toBe('Peña - "ok" ?');
    const pdf = await reciboDeComisionPdf({
      folio: 'RD2026-26-PADRE', zona: 'Padre Hidalgo', tipo: 'Ruta directa', periodo: '26', del: '17/12/2026', al: '30/12/2026',
      pago: '02/01/2027', renglones: Array.from({ length: 40 }, (_, i) => ({ route_code: String(400 + i), persona: 'José Núñez', importe: 1234.5 })),
      total: 49380, reviso: 'Alejandra', autorizo: 'Guillermo', autorizado_el: '30/12/2026',
    });
    expect(pdf.startsWith('data:application/pdf;base64,')).toBe(true);
    expect(Buffer.from(pdf.split(',')[1], 'base64').subarray(0, 5).toString()).toBe('%PDF-');
  });
});
