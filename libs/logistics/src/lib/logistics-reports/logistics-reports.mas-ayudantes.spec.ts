import knexFactory, { type Knex } from 'knex';
import { LogisticsReportsService, ayudantesExtraDelResumen } from './logistics-reports.service';

/**
 * `[EMB.MAS-AYUDANTES]` Los reportes de Logística con los ayudantes 3 a 6 (`delivery_guides.extra_helpers`,
 * jsonb `[{driver_id, commission}]`). Cada uno cobra igual que Ayudante 1 y 2 (David, 2026-12-30).
 *
 * Lo que decide algo y por eso se prueba:
 *   · KPIs: la suma de comisiones lleva la de los extras, ENVUELTA en coalesce(…, 0): una guía sin
 *     extras (`'[]'`) suma cero filas → NULL → 0, y su cifra no se mueve (regresión);
 *   · el SQL que arma knex no pierde un parámetro: tantos $n como valores (GOTCHAS §5, el `?`);
 *   · PDF del embarque: una guía sin extras sale igual que antes (mismas tablas, ninguna consulta de
 *     más); con extras sale «Más ayudantes», una fila por ayudante con su nombre y su comisión, y el
 *     nombre sale del padrón en UNA consulta sin repetidos (quien no está ahí sale «—», no inventado).
 *
 * El knex es DE VERDAD (cliente pg, sin conexión): compila cada consulta como la recibiría Postgres y
 * una conexión falsa contesta. Un doble no puede equivocarse al escribir SQL, y knex sí. Nombres y
 * montos inventados.
 */

const tablas = vi.hoisted(() => [] as Array<{ head: unknown; body: unknown[][] }>);
vi.mock('jspdf-autotable', async (importOriginal) => {
  const real = await importOriginal<typeof import('jspdf-autotable')>();
  return {
    ...real,
    default: (doc: Parameters<typeof real.default>[0], opts: Parameters<typeof real.default>[1]) => {
      tablas.push({ head: opts.head, body: (opts.body ?? []) as unknown[][] });
      return real.default(doc, opts);
    },
  };
});

interface Consulta { sql: string; bindings: readonly unknown[] }

/** knex pg sin conexión: anota el SQL ya numerado ($1, $2…) y contesta con `responder`. */
function knexGrabador(responder: (sql: string, bindings: readonly unknown[]) => unknown[]) {
  const db = knexFactory({ client: 'pg' });
  const consultas: Consulta[] = [];
  const conexion = {
    query(cfg: { text: string; values?: unknown[] }, listo: (err: Error | null, res?: unknown) => void) {
      const bindings = cfg.values ?? [];
      consultas.push({ sql: cfg.text, bindings });
      listo(null, { command: 'SELECT', rows: responder(cfg.text, bindings), rowCount: 0 });
    },
  };
  Object.assign(db.client, { acquireConnection: async () => conexion, releaseConnection: async () => undefined });
  const tk = { run: <T>(fn: (trx: Knex) => Promise<T>) => fn(db) };
  return { svc: new LogisticsReportsService(tk as never), consultas };
}

/** Los $n de un SQL ya numerado. Si knex se comió un `?` de más o de menos, no cuadran con los valores. */
const marcadores = (sql: string) => (sql.match(/\$\d+/g) ?? []).length;

const SID = 'a1aaaaaa-0000-4000-8000-000000000001';
const A3 = 'a3aaaaaa-0000-4000-8000-000000000003';
const A4 = 'a4aaaaaa-0000-4000-8000-000000000004';
const A5 = 'a5aaaaaa-0000-4000-8000-000000000005';

const EMBARQUE = { id: SID, folio: 'EMB-2026-00001', shipment_date: '2026-12-30', status: 'programado', type: 'entrega' };
const GUIA_SIN_EXTRAS = {
  number: 'GUIA-2026-00001', driver_name: 'CHOFER PRUEBA', helper1_name: 'PERSONA UNO', helper2_name: 'PERSONA DOS',
  driver_commission: '500.00', helper1_commission: '350.00', helper2_commission: '350.00', per_diem_total: '0.00',
  status: 'pendiente', extra_helpers: [],
};
const PADRON = [
  { id: A3, full_name: 'PERSONA TRES' },
  { id: A4, full_name: 'PERSONA CUATRO' },
];
const CABEZA_GUIAS = ['Número', 'Chofer', 'Ayudante 1', 'Ayudante 2', 'Comis. chofer', 'Comis. h1', 'Comis. h2', 'Viáticos', 'Estado'];
const CABEZA_EXTRAS = ['Guía', 'Ayudante', 'Nombre', 'Comisión'];

/** Contesta las consultas de `shipmentSummaryPdf` con `guias`; el padrón, sólo con los ids que se pidieron. */
function resumenCon(guias: unknown[]) {
  return knexGrabador((sql, bindings) => {
    if (sql.includes('from "logistics"."shipments" as "s"')) return [EMBARQUE];
    if (sql.includes('from "logistics"."delivery_guides" as "g"')) return guias;
    if (sql.includes('from "logistics"."drivers" where "id" in')) return PADRON.filter((p) => bindings.includes(p.id));
    return [];
  });
}

const consultasAlPadron = (consultas: Consulta[]) => consultas.filter((c) => c.sql.includes('from "logistics"."drivers" where'));

beforeEach(() => { tablas.length = 0; });

describe('[EMB.MAS-AYUDANTES] KPIs de Logística: las comisiones suman a los ayudantes 3 a 6', () => {
  const kpis = () => knexGrabador((sql) => {
    if (sql.includes('as "comisiones"') || sql.includes(' as comisiones')) return [{ comisiones: '1750.00', viaticos: '0' }];
    return [{}];
  });

  it('la suma lleva a chofer, 1, 2 y los extras, con los extras envueltos en coalesce(…, 0)', async () => {
    const { svc, consultas } = kpis();
    const k = await svc.kpiSummary('2026-12-01', '2026-12-30');
    const c = consultas.find((x) => x.sql.includes('as comisiones'));
    expect(c, 'la consulta de comisiones').toBeDefined();
    // La expresión completa: si se quita el coalesce, una guía sin extras sumaría NULL y se caería de la suma.
    expect(c!.sql).toContain(
      "sum(g.driver_commission + g.helper1_commission + g.helper2_commission + coalesce((select sum((x->>'commission')::numeric) from jsonb_array_elements(g.extra_helpers) x), 0))",
    );
    // La cifra que regresa la base es la que se publica (string de numeric → número).
    expect(k.financial.comisiones).toBe(1750);
  });

  it('knex no se come ningún parámetro: tantos $n como valores, y sin el operador ? de jsonb', async () => {
    const { svc, consultas } = kpis();
    await svc.kpiSummary('2026-12-01', '2026-12-30');
    const c = consultas.find((x) => x.sql.includes('as comisiones'))!;
    expect(marcadores(c.sql)).toBe(c.bindings.length);
    // Rango, los dos estados realizados y el `limit 1` de first(): la expresión nueva no agrega ninguno.
    expect(c.bindings).toEqual(['2026-12-01', '2026-12-30', 'entregado', 'cerrado', 1]);
    expect(c.sql).not.toMatch(/extra_helpers\s*\?/);
  });
});

describe('[EMB.MAS-AYUDANTES] PDF del embarque: «Más ayudantes»', () => {
  it('REGRESIÓN: guía sin extras → las mismas tablas de antes y ninguna consulta al padrón', async () => {
    const { svc, consultas } = resumenCon([GUIA_SIN_EXTRAS]);
    const pdf = await svc.shipmentSummaryPdf(SID);
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(consultasAlPadron(consultas)).toHaveLength(0);
    expect(tablas.map((t) => t.head)).toEqual([[['Campo', 'Valor']], [CABEZA_GUIAS]]);
    // La fila de la guía, columna por columna como siempre.
    expect(tablas[1].body).toEqual([[
      'GUIA-2026-00001', 'CHOFER PRUEBA', 'PERSONA UNO', 'PERSONA DOS', '$500.00', '$350.00', '$350.00', '$0.00', 'pendiente',
    ]]);
  });

  it('REGRESIÓN: una guía de antes sin la columna (extra_helpers ausente) tampoco pinta nada nuevo', async () => {
    const guiaVieja: Record<string, unknown> = { ...GUIA_SIN_EXTRAS };
    delete guiaVieja['extra_helpers'];
    const { svc, consultas } = resumenCon([guiaVieja]);
    await svc.shipmentSummaryPdf(SID);
    expect(consultasAlPadron(consultas)).toHaveLength(0);
    expect(tablas.map((t) => t.head)).toEqual([[['Campo', 'Valor']], [CABEZA_GUIAS]]);
  });

  it('con extras → tabla «Más ayudantes» justo después de las guías, una fila por ayudante con nombre y comisión', async () => {
    const guia = { ...GUIA_SIN_EXTRAS, extra_helpers: [{ driver_id: A3, commission: 350 }, { driver_id: A4, commission: 350 }] };
    const { svc } = resumenCon([guia]);
    await svc.shipmentSummaryPdf(SID);
    expect(tablas.map((t) => t.head)).toEqual([[['Campo', 'Valor']], [CABEZA_GUIAS], [CABEZA_EXTRAS]]);
    expect(tablas[2].body).toEqual([
      ['GUIA-2026-00001', 'Ayudante 3', 'PERSONA TRES', '$350.00'],
      ['GUIA-2026-00001', 'Ayudante 4', 'PERSONA CUATRO', '$350.00'],
    ]);
    // La tabla de las guías no cambia de forma: los extras no se cuelan en sus columnas.
    expect(tablas[1].body[0]).toHaveLength(CABEZA_GUIAS.length);
  });

  it('los nombres salen en UNA consulta al padrón, sin repetidos y sólo con ids de forma uuid', async () => {
    const g1 = { ...GUIA_SIN_EXTRAS, extra_helpers: [{ driver_id: A3, commission: 350 }, { driver_id: A4, commission: 350 }] };
    const g2 = {
      ...GUIA_SIN_EXTRAS, number: 'GUIA-2026-00002',
      extra_helpers: [{ driver_id: A3, commission: 280 }, { driver_id: A5, commission: 280 }, { driver_id: 'no-es-uuid', commission: 280 }],
    };
    const { svc, consultas } = resumenCon([g1, g2]);
    await svc.shipmentSummaryPdf(SID);
    const padron = consultasAlPadron(consultas);
    expect(padron).toHaveLength(1);
    expect(padron[0].sql).toBe('select "id", "full_name" from "logistics"."drivers" where "id" in ($1, $2, $3)');
    expect(padron[0].bindings).toEqual([A3, A4, A5]);
  });

  it('NEGATIVA: quien no aparece en el padrón (o trae un id raro) sale «—»: no se inventa un nombre', async () => {
    const guia = {
      ...GUIA_SIN_EXTRAS,
      extra_helpers: [{ driver_id: A3, commission: 280 }, { driver_id: A5, commission: 280 }, { driver_id: 'no-es-uuid', commission: 280 }],
    };
    const { svc } = resumenCon([guia]);
    await svc.shipmentSummaryPdf(SID);
    expect(tablas[2].body).toEqual([
      ['GUIA-2026-00001', 'Ayudante 3', 'PERSONA TRES', '$280.00'],
      ['GUIA-2026-00001', 'Ayudante 4', '—', '$280.00'],
      ['GUIA-2026-00001', 'Ayudante 5', '—', '$280.00'],
    ]);
  });
});

describe('[EMB.MAS-AYUDANTES] ayudantesExtraDelResumen', () => {
  const nombres = new Map<string, string | null>([[A3, 'PERSONA TRES'], [A4, 'PERSONA CUATRO']]);

  it('deja fuera al 1 y al 2 (ya tienen columna) y numera a los extras desde el 3, en su orden', () => {
    const r = ayudantesExtraDelResumen({
      helper1_id: 'h1', helper1_commission: '350.00', helper2_id: 'h2', helper2_commission: '350.00',
      extra_helpers: [{ driver_id: A4, commission: 350 }, { driver_id: A3, commission: 300 }],
    } as { extra_helpers?: unknown }, nombres);
    expect(r).toEqual([
      { posicion: 3, driver_id: A4, name: 'PERSONA CUATRO', commission: 350 },
      { posicion: 4, driver_id: A3, name: 'PERSONA TRES', commission: 300 },
    ]);
  });

  it('lee el jsonb como texto también, e ignora una entrada sin driver_id', () => {
    const r = ayudantesExtraDelResumen({ extra_helpers: JSON.stringify([{ commission: 99 }, { driver_id: A3, commission: '120.50' }]) }, nombres);
    expect(r).toEqual([{ posicion: 3, driver_id: A3, name: 'PERSONA TRES', commission: 120.5 }]);
  });

  it('sin extras (lista vacía, null o sin la llave) no regresa a nadie', () => {
    expect(ayudantesExtraDelResumen({ extra_helpers: [] }, nombres)).toEqual([]);
    expect(ayudantesExtraDelResumen({ extra_helpers: null }, nombres)).toEqual([]);
    expect(ayudantesExtraDelResumen({}, nombres)).toEqual([]);
  });
});
