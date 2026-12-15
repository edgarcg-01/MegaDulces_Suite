import 'reflect-metadata';
import { CajaDeAhorroService } from './caja-de-ahorro.service';

/**
 * `[CAH.1.2]` C2 — El orquestador de la semana de caja de ahorro, con un doble del libro.
 *
 * ── Qué prueba esto, y qué NO ──────────────────────────────────────────────────────────────
 * Prueba lo que este servicio DECIDE: qué ventana lee, que la semana se nombra por su sábado,
 * que un conflicto frena la semana entera **antes** de escribir una sola línea, qué llega a
 * `post_entry` y cómo se cuenta lo nuevo contra lo que ya estaba.
 *
 * ⛔ **NO** prueba la idempotencia de la base: ésa la impone el índice único de
 * `cashbook.entries` y se ejerce contra Postgres real en
 * `libs/finance/src/lib/cashbook/caja-de-ahorro-semana.libro-real.spec.ts`, que corre en el CI.
 * Un doble que "devuelve el mismo id" se pondría verde con el índice borrado: eso es un
 * instrumento ciego, y acá se declara en vez de fingirlo.
 */

interface LlamadaSql { sql: string; bind: unknown[] }

/** Un doble de la transacción: responde a las tres consultas del servicio y graba todo. */
function dobleDelLibro(opciones: {
  renglones?: Record<string, unknown>[];
  refsExistentes?: string[];
  recibidoEl?: string;
} = {}) {
  const llamadas: LlamadaSql[] = [];
  let siguienteId = 0;
  const trx = {
    raw(sql: string, bind: unknown[] = []) {
      llamadas.push({ sql, bind });
      if (sql.includes('max(d.period_from)')) {
        const rs = opciones.renglones ?? [];
        const ultimo = rs.length ? rs.map((r) => String((r as Record<string, string>)['period_from'])).sort().at(-1) : null;
        return Promise.resolve({ rows: [{ ultimo, recibido: opciones.recibidoEl ?? null }] });
      }
      if (sql.includes('v_nomina_detalle_concepto') && !sql.includes('period_from <')) {
        // La lectura de la BANDEJA: sólo borde de abajo.
        const desde = String(bind[2]);
        const rows = (opciones.renglones ?? []).filter((r) => String((r as Record<string, string>)['period_from']) >= desde);
        return Promise.resolve({ rows });
      }
      if (sql.includes('v_nomina_detalle_concepto')) {
        // ⭐ El doble APLICA la ventana que el SQL pide, leyendo la columna del propio SQL y las
        // fechas de los bindings. Sin esto, cambiar `period_from` por `period_to` sólo tumbaría
        // la prueba que mira el texto del SQL, y las que miran el RESULTADO seguirían verdes —
        // o sea, el doble absolvería a la consulta en vez de ejercerla.
        const col = /d\.(period_from|period_to) >= \?::date/.exec(sql)?.[1];
        if (!col) throw new Error('el SQL no filtra por una ventana de fechas: ' + sql);
        const desde = String(bind[2]);
        const hasta = new Date(Date.parse(desde + 'T00:00:00Z') + 7 * 86400000).toISOString().slice(0, 10);
        const rows = (opciones.renglones ?? []).filter((r) => {
          const d = String((r as Record<string, string>)[col]);
          return d >= desde && d < hasta;
        });
        return Promise.resolve({ rows });
      }
      if (sql.includes('hr.savings_members')) {
        // `[CAH.1.2b]` Estas pruebas son de la semana, no del padrón: todos los del recibo son socios
        // desde siempre. El freno a quien no lo es se prueba en `caja-de-ahorro.sin-inscribir.spec.ts`.
        const codigos = [...new Set((opciones.renglones ?? []).map((r) => String((r as Record<string, string>)['employee_code'])))];
        return Promise.resolve({ rows: codigos.map((employee_code) => ({
          employee_code, member_no: 1, joined_on: '2000-01-01', left_on: null, left_reason: null, authority: 'prueba',
        })) });
      }
      if (sql.includes('cashbook.entries')) {
        return Promise.resolve({ rows: (opciones.refsExistentes ?? []).map((event_ref) => ({ event_ref })) });
      }
      if (sql.includes('open_account')) return Promise.resolve({ rows: [{}] });
      if (sql.includes('post_entry')) {
        siguienteId += 1;
        return Promise.resolve({ rows: [{ id: `entry-${siguienteId}` }] });
      }
      throw new Error('consulta no prevista por el doble: ' + sql);
    },
  };
  const svc = new CajaDeAhorroService(
    { run: (_c: unknown, f: () => unknown) => f(), requireTenantId: () => undefined } as never,
    { run: (f: (t: unknown) => unknown) => f(trx) } as never,
  );
  const de = (aguja: string) => llamadas.filter((l) => l.sql.includes(aguja));
  return { svc, llamadas, de };
}

/** Un renglón del ODS tal como lo devuelve la consulta del servicio. */
function renglon(p: Partial<Record<string, string>> = {}): Record<string, string> {
  return {
    source_repo: '12677b5d', employee_code: 'E0117', payroll_doc: 'doc-1', concept_code: '056',
    amount: '500.000000', period_from: '2026-06-13', period_to: '2026-06-19', paid_on: '2026-06-19',
    payroll_type: 'ORDINARIA', periodicity: 'SEMANAL', full_name: 'ALEJO ASCENCIO AARON',
    ...p,
  };
}

describe('[CAH.1.2] CajaDeAhorroService — la semana antes y después del libro', () => {
  describe('la semana se nombra por su SÁBADO', () => {
    it('rechaza un día que no es sábado, y dice cuál lo es', async () => {
      const { svc } = dobleDelLibro();
      // 2026-03-11 es miércoles. Su semana es la del sábado 2026-03-07.
      await expect(svc.verSemana('2026-03-11')).rejects.toMatchObject({
        response: { codigo: 'semana_no_es_sabado' },
      });
    });

    it('rechaza lo que no es una fecha', async () => {
      const { svc } = dobleDelLibro();
      await expect(svc.verSemana('junio')).rejects.toMatchObject({ response: { codigo: 'semana_invalida' } });
    });

    it('acepta el sábado', async () => {
      const { svc } = dobleDelLibro();
      const v = await svc.verSemana('2026-06-13');
      expect(v.semana).toBe('2026-06-13');
    });
  });

  describe('la ventana que lee', () => {
    it('va del sábado a seis días después, y filtra por period_from (no por period_to)', async () => {
      const { svc, de } = dobleDelLibro();
      await svc.verSemana('2026-06-13');
      const [lectura] = de('v_nomina_detalle_concepto');
      // ⭐ period_from y no period_to: la llave sale de period_from, y [s, s+6] es exactamente
      // el conjunto de fechas cuyo sábado es s. Medido: 5 semanas traen DOS period_from.
      expect(lectura.sql).toMatch(/period_from >= \?::date AND d\.period_from < \?::date \+ 7/);
      expect(lectura.sql).not.toMatch(/period_to >=/);
      expect(lectura.bind).toEqual(['12677b5d', ['056', '057'], '2026-06-13', '2026-06-13']);
    });

    it('un period_from a mitad de semana cae en la MISMA semana', async () => {
      // El caso medido en prod: 2026-03-07..03-13 y 2026-03-10..03-13 son la misma semana.
      const { svc } = dobleDelLibro({
        renglones: [
          renglon({ employee_code: 'A', payroll_doc: 'd1', period_from: '2026-03-07', paid_on: '2026-03-13' }),
          renglon({ employee_code: 'B', payroll_doc: 'd2', period_from: '2026-03-10', amount: '200.000000', paid_on: '2026-03-13' }),
        ],
      });
      const v = await svc.verSemana('2026-03-07');
      expect(v.asientos.map((a) => a.semana)).toEqual(['2026-03-07', '2026-03-07']);
      expect(v.totales.ahorro).toBe('70000');
    });
  });

  describe('lo que se asentaría', () => {
    it('cuenta la copia del mismo recibo una sola vez y suma por concepto', async () => {
      const { svc } = dobleDelLibro({
        renglones: [
          renglon({ payroll_doc: 'd1' }),
          renglon({ payroll_doc: 'd2' }),                                   // copia: mismo todo salvo el documento
          renglon({ employee_code: 'E0120', payroll_doc: 'd3', concept_code: '057', amount: '1154.840000' }),
        ],
      });
      const v = await svc.verSemana('2026-06-13');
      expect(v.renglonesLeidos).toBe(3);
      expect(v.copiasDescartadas).toBe(1);
      expect(v.asientos).toHaveLength(2);
      expect(v.totales).toEqual({ ahorro: '50000', prestamo: '115484' });
      expect(v.puedeAsentarse).toBe(true);
    });

    it('trae el nombre de la persona, no sólo su código', async () => {
      const { svc } = dobleDelLibro({ renglones: [renglon()] });
      const v = await svc.verSemana('2026-06-13');
      expect(v.asientos[0].nombre).toBe('ALEJO ASCENCIO AARON');
    });
  });

  describe('un conflicto frena la semana ENTERA', () => {
    const conConflicto = () => dobleDelLibro({
      renglones: [
        renglon({ payroll_doc: 'd1', amount: '500.000000' }),
        renglon({ payroll_doc: 'd2', amount: '600.000000' }),              // dos importes para la misma persona
        renglon({ employee_code: 'E0999', payroll_doc: 'd3' }),            // esta persona está bien
      ],
    });

    it('lo declara al verla', async () => {
      const v = await conConflicto().svc.verSemana('2026-06-13');
      expect(v.puedeAsentarse).toBe(false);
      expect(v.conflictos[0].codigo).toBe('importe_distinto');
    });

    it('al asentar devuelve 422 y NO escribe ni la línea de quien estaba bien', async () => {
      const { svc, de } = conConflicto();
      await expect(svc.asentarSemana('2026-06-13')).rejects.toMatchObject({
        response: { codigo: 'semana_con_conflictos' },
      });
      expect(de('post_entry')).toHaveLength(0);
      expect(de('open_account')).toHaveLength(0);
    });
  });

  describe('la bandeja de semanas', () => {
    const tresSemanas = (refs: string[] = []) => dobleDelLibro({
      refsExistentes: refs,
      recibidoEl: '2026-10-30 09:36:28-06',
      renglones: [
        renglon({ employee_code: 'A', payroll_doc: 'd1', period_from: '2026-10-17', period_to: '2026-10-23', paid_on: '2026-10-23' }),
        renglon({ employee_code: 'B', payroll_doc: 'd2', period_from: '2026-10-17', period_to: '2026-10-23', paid_on: '2026-10-23', amount: '200.000000' }),
        renglon({ employee_code: 'A', payroll_doc: 'd3', period_from: '2026-10-10', period_to: '2026-10-16', paid_on: '2026-10-16', amount: '300.000000' }),
        // la semana detenida: dos importes para la misma persona
        renglon({ employee_code: 'C', payroll_doc: 'd4', period_from: '2026-10-03', period_to: '2026-10-09', paid_on: '2026-10-09', amount: '100.000000' }),
        renglon({ employee_code: 'C', payroll_doc: 'd5', period_from: '2026-10-03', period_to: '2026-10-09', paid_on: '2026-10-09', amount: '150.000000' }),
      ],
    });

    it('trae una semana por renglón, la más reciente arriba', async () => {
      const b = await tresSemanas().svc.verSemanas('2026-09-05');
      expect(b.semanas.map((s) => s.semana)).toEqual(['2026-10-17', '2026-10-10', '2026-10-03']);
    });

    it('cuenta personas y dinero con la MISMA derivación que el detalle', async () => {
      const { svc } = tresSemanas();
      const b = await svc.verSemanas('2026-09-05');
      const uno = b.semanas[0];
      expect(uno).toMatchObject({ personas: 2, ahorro: '70000', prestamo: '0', conflictos: 0 });
      // y el detalle de esa misma semana tiene que decir lo mismo, al centavo
      const d = await svc.verSemana('2026-10-17');
      expect(d.totales.ahorro).toBe(uno.ahorro);
      expect(d.asientos.length).toBe(uno.deberia);
    });

    it('la semana con dos importes sale DETENIDA, no lista', async () => {
      const b = await tresSemanas().svc.verSemanas('2026-09-05');
      const detenida = b.semanas.find((s) => s.semana === '2026-10-03');
      expect(detenida).toMatchObject({ estado: 'detenida', conflictos: 1 });
    });

    it('⛔ una semana DETENIDA sigue detenida aunque todo lo demás ya esté asentado', async () => {
      // El hueco que una mutación destapó: si el estado se decidiera por «asentados === deberia»
      // antes que por el conflicto, esta semana diría «asentada» y el conflicto quedaría tapado.
      const { svc } = dobleDelLibro({
        refsExistentes: ['cah:D:2026-10-03:056'],
        renglones: [
          renglon({ employee_code: 'C', payroll_doc: 'd4', period_from: '2026-10-03', period_to: '2026-10-09', paid_on: '2026-10-09', amount: '100.000000' }),
          renglon({ employee_code: 'C', payroll_doc: 'd5', period_from: '2026-10-03', period_to: '2026-10-09', paid_on: '2026-10-09', amount: '150.000000' }),
          renglon({ employee_code: 'D', payroll_doc: 'd6', period_from: '2026-10-03', period_to: '2026-10-09', paid_on: '2026-10-09', amount: '400.000000' }),
        ],
      });
      const b = await svc.verSemanas('2026-10-03');
      expect(b.semanas[0]).toMatchObject({ estado: 'detenida', conflictos: 1, asentados: 1, deberia: 1 });
    });

    it('distingue lista, parcial y asentada', async () => {
      const b = await tresSemanas(['cah:A:2026-10-17:056']).svc.verSemanas('2026-09-05');
      expect(b.semanas.find((s) => s.semana === '2026-10-17')).toMatchObject({ estado: 'parcial', asentados: 1, deberia: 2 });
      expect(b.semanas.find((s) => s.semana === '2026-10-10')).toMatchObject({ estado: 'lista', asentados: 0, deberia: 1 });
      const todas = await tresSemanas(['cah:A:2026-10-10:056']).svc.verSemanas('2026-10-10');
      expect(todas.semanas.find((s) => s.semana === '2026-10-10')).toMatchObject({ estado: 'asentada' });
    });

    it('⛔ dice hasta dónde llegó el dato, para que una semana vacía no se lea como «nadie ahorró»', async () => {
      const b = await tresSemanas().svc.verSemanas('2026-09-05');
      expect(b.ultimaSemanaConDato).toBe('2026-10-17');
      expect(b.datoRecibidoEl).toBe('2026-10-30 09:36:28-06');
      expect(b.desde).toBe('2026-09-05');
    });

    it('rechaza una ventana que no empieza en sábado', async () => {
      const { svc } = tresSemanas();
      await expect(svc.verSemanas('2026-09-09')).rejects.toMatchObject({ response: { codigo: 'semana_no_es_sabado' } });
    });

    it('no lee nada anterior a la ventana', async () => {
      const { svc, de } = tresSemanas();
      const b = await svc.verSemanas('2026-10-10');
      expect(b.semanas.map((s) => s.semana)).toEqual(['2026-10-17', '2026-10-10']);
      expect(de('v_nomina_detalle_concepto')[0].bind[2]).toBe('2026-10-10');
    });

    it('no escribe una sola línea', async () => {
      const { svc, de } = tresSemanas();
      await svc.verSemanas('2026-09-05');
      expect(de('post_entry')).toHaveLength(0);
      expect(de('open_account')).toHaveLength(0);
    });
  });

  describe('asentar', () => {
    const dosPersonas = (refsExistentes: string[] = []) => dobleDelLibro({
      refsExistentes,
      renglones: [
        renglon({ employee_code: 'E0117', payroll_doc: 'd1' }),
        renglon({ employee_code: 'E0120', payroll_doc: 'd2', concept_code: '057', amount: '1154.840000' }),
      ],
    });

    it('abre las cuentas antes de cada asiento y escribe uno por persona y concepto', async () => {
      const { svc, de } = dosPersonas();
      const r = await svc.asentarSemana('2026-06-13');
      expect(r).toMatchObject({ semana: '2026-06-13', asentados: 2, yaEstaban: 0 });
      expect(de('post_entry')).toHaveLength(2);
      expect(de('open_account')).toHaveLength(4);                           // 2 cuentas por asiento
      expect(r.entradas.map((e) => e.entryId)).toEqual(['entry-1', 'entry-2']);
    });

    it('el asiento lleva la SEMANA en la llave y el día de PAGO en value_at', async () => {
      const { svc, de } = dosPersonas();
      await svc.asentarSemana('2026-06-13');
      const a = JSON.parse(de('post_entry')[0].bind[0] as string);
      expect(a.event_kind).toBe('caja_ahorro_semana');
      expect(a.event_ref).toBe('cah:E0117:2026-06-13:056');                 // la semana, NO period_from
      expect(a.value_at).toBe('2026-06-19T00:00:00.000Z');                  // paid_on
      expect(a.event_hash).toBeTruthy();                                    // sin huella el libro se traga el cambio
      expect(a.actor).toEqual({ kind: 'servicio', service: 'caja-de-ahorro' });
      expect(a.lines.map((l: { account: string; amount_minor: string }) => [l.account, l.amount_minor]))
        .toEqual([['AHORRO:E0117', '50000'], ['FONDO_CAJA_AHORRO', '-50000']]);
    });

    it('el préstamo va a su propia cuenta, no al ahorro', async () => {
      const { svc, de } = dosPersonas();
      await svc.asentarSemana('2026-06-13');
      const a = JSON.parse(de('post_entry')[1].bind[0] as string);
      expect(a.event_ref).toBe('cah:E0120:2026-06-13:057');
      expect(a.lines[0].account).toBe('PRESTAMO_AHORRO:E0120');
    });

    it('lo que YA estaba no se cuenta como nuevo', async () => {
      const { svc } = dosPersonas(['cah:E0117:2026-06-13:056']);
      const r = await svc.asentarSemana('2026-06-13');
      // ⛔ Sin leer los event_ref ANTES de escribir, un segundo intento informaría «2 asentados»
      // otra vez: un contador que no puede dar cero no mide nada.
      expect(r).toMatchObject({ asentados: 1, yaEstaban: 1 });
      expect(r.entradas.map((e) => e.nuevo)).toEqual([false, true]);
    });

    it('una semana sin descuentos no escribe nada y lo dice', async () => {
      const { svc, de } = dobleDelLibro();
      const r = await svc.asentarSemana('2026-06-13');
      expect(r).toEqual({ semana: '2026-06-13', asentados: 0, yaEstaban: 0, entradas: [] });
      expect(de('post_entry')).toHaveLength(0);
    });
  });
});

// ═════════════════════════════════════════════════════════════════════════════════════════════
// `[CAH.1.3]` — deshacer una semana asentada.
//
// ⛔ Acá NO se prueba que el reverso cuadre: eso lo hace `cashbook._espejo` dentro de Postgres y
// se ejerce contra base real en el CI. Lo que se prueba es lo que ESTE servicio decide: qué
// manda, con qué llave, a quién deja firmar y qué cuenta. ⭐ Y se prueba expresamente que **no
// manda los importes contrarios**: si algún día alguien "ayuda" calculándolos acá, esto da rojo.
// ═════════════════════════════════════════════════════════════════════════════════════════════

interface AsientoDelDoble {
  id: string; empleado?: string; concepto?: string; nombre?: string; centavos?: string;
  yaRevertido?: boolean; solicitudViva?: string | null; motivo?: string | null;
  pedidaPor?: string | null; intentosMuertos?: number;
}

function dobleDelReverso(asientos: AsientoDelDoble[] = [], opciones: { fallaAlFirmar?: string } = {}) {
  const llamadas: LlamadaSql[] = [];
  const firmadas: string[] = [];
  const fila = (a: AsientoDelDoble) => ({
    id: a.id, empleado: a.empleado ?? '001', concepto: a.concepto ?? '056',
    nombre: a.nombre ?? 'QUIEN SEA', centavos: a.centavos ?? '50000',
    ya_revertido: a.yaRevertido === true,
    solicitud_viva: a.solicitudViva ?? null,
    motivo: a.motivo ?? null,
    pedida_por: a.pedidaPor ?? null,
    intentos_muertos: a.intentosMuertos ?? 0,
  });
  const trx = {
    raw(sql: string, bind: unknown[] = []) {
      llamadas.push({ sql, bind });
      if (sql.includes('AS intentos_muertos')) return Promise.resolve({ rows: asientos.map(fila) });
      if (sql.includes('AS n') && sql.includes('muertas')) {
        return Promise.resolve({ rows: asientos.map((a) => ({ id: a.id, n: a.intentosMuertos ?? 0 })) });
      }
      if (sql.includes('cashbook.create_request')) return Promise.resolve({ rows: [{ id: 'req' }] });
      if (sql.includes('JOIN cashbook.entries e ON e.id')) {
        return Promise.resolve({ rows: asientos.filter((a) => a.solicitudViva).map((a) => ({ id: a.solicitudViva })) });
      }
      if (sql.includes('cashbook.authorize_request')) {
        if (opciones.fallaAlFirmar) return Promise.reject(new Error(opciones.fallaAlFirmar));
        firmadas.push(String(bind[0]));
        return Promise.resolve({ rows: [{}] });
      }
      throw new Error('consulta no prevista por el doble del reverso: ' + sql);
    },
  };
  const svc = new CajaDeAhorroService(
    { run: (_c: unknown, f: () => unknown) => f(), requireTenantId: () => undefined } as never,
    { run: (f: (t: unknown) => unknown) => f(trx) } as never,
  );
  const de = (aguja: string) => llamadas.filter((l) => l.sql.includes(aguja));
  return { svc, llamadas, firmadas, de };
}

const YO = '11111111-1111-1111-1111-111111111111';
const SABADO = '2026-06-13';

describe('[CAH.1.3] deshacer una semana asentada', () => {
  describe('ver en qué estado está el reverso', () => {
    it('todos los asientos vivos: la semana está asentada y todo se puede pedir', async () => {
      const { svc } = dobleDelReverso([{ id: 'e1' }, { id: 'e2', centavos: '25000' }]);
      const r = await svc.verReverso(SABADO);
      expect(r.estado).toBe('asentada');
      expect(r.porPedir).toBe(2);
      expect(r.centavosPorRevertir).toBe('75000');
      expect(r.centavosRevertidos).toBe('0');
    });

    it('⛔ uno revertido y otro no es A MEDIAS, y el dinero se parte en los dos lados', async () => {
      const { svc } = dobleDelReverso([{ id: 'e1', yaRevertido: true }, { id: 'e2' }]);
      const r = await svc.verReverso(SABADO);
      expect(r.estado).toBe('mixta');
      expect(r.centavosRevertidos).toBe('50000');
      expect(r.centavosPorRevertir).toBe('50000');
    });

    it('dice QUIÉN pidió la reversa: sin ese dato la pantalla ofrecería una firma que siempre falla', async () => {
      const { svc } = dobleDelReverso([{ id: 'e1', solicitudViva: 'r1', motivo: 'semana equivocada', pedidaPor: 'tesoreria' }]);
      const r = await svc.verReverso(SABADO);
      expect(r.estado).toBe('reversa_pedida');
      expect(r.motivo).toBe('semana equivocada');
      expect(r.pedidaPor).toBe('tesoreria');
    });

    it('no lee asientos que SON reversas: pediría la reversa de una reversa', async () => {
      const { svc, de } = dobleDelReverso([{ id: 'e1' }]);
      await svc.verReverso(SABADO);
      expect(de('AS intentos_muertos')[0].sql).toContain('e.reverses_entry_id IS NULL');
    });
  });

  describe('pedir la reversa', () => {
    it('sin motivo no se pide: la base lo rechazaría igual', async () => {
      const { svc, llamadas } = dobleDelReverso([{ id: 'e1' }]);
      await expect(svc.pedirReversaDeSemana(SABADO, '   ', { id: YO }))
        .rejects.toMatchObject({ response: { codigo: 'reversa_sin_motivo' } });
      expect(llamadas).toHaveLength(0);
    });

    it('sin usuario identificado no se pide nada', async () => {
      const { svc, llamadas } = dobleDelReverso([{ id: 'e1' }]);
      await expect(svc.pedirReversaDeSemana(SABADO, 'un motivo', { id: undefined }))
        .rejects.toMatchObject({ response: { codigo: 'sin_usuario' } });
      expect(llamadas).toHaveLength(0);
    });

    it('una semana que nunca se asentó no tiene nada que deshacer', async () => {
      const { svc, de } = dobleDelReverso([]);
      await expect(svc.pedirReversaDeSemana(SABADO, 'un motivo', { id: YO }))
        .rejects.toMatchObject({ response: { codigo: 'semana_sin_asentar' } });
      expect(de('create_request')).toHaveLength(0);
    });

    it('⭐ NO manda los importes contrarios: las líneas van vacías porque las arma el libro', async () => {
      const { svc, de } = dobleDelReverso([{ id: 'e1', centavos: '50000' }]);
      await svc.pedirReversaDeSemana(SABADO, 'semana equivocada', { id: YO });
      const p = JSON.parse(String(de('create_request')[0].bind[0]));
      expect(p.lines).toEqual([]);
      expect(p.reverses_entry_id).toBe('e1');
      expect(p.reason).toBe('semana equivocada');
      expect(p.actor).toEqual({ kind: 'persona', user_id: YO });
      expect(JSON.stringify(p)).not.toContain('50000');
      expect(JSON.stringify(p)).not.toContain('-50000');
    });

    it('la llave es la MISMA en dos pedidos seguidos: no se crean dos solicitudes', async () => {
      const uno = dobleDelReverso([{ id: 'e1' }]);
      await uno.svc.pedirReversaDeSemana(SABADO, 'mismo motivo', { id: YO });
      const otro = dobleDelReverso([{ id: 'e1' }]);
      await otro.svc.pedirReversaDeSemana(SABADO, 'mismo motivo', { id: YO });
      const a = JSON.parse(String(uno.de('create_request')[0].bind[0])).request_id;
      const b = JSON.parse(String(otro.de('create_request')[0].bind[0])).request_id;
      expect(a).toBe(b);
    });

    it('⛔ con un intento MUERTO la llave cambia: una solicitud vencida no bloquea el asiento', async () => {
      const vivo = dobleDelReverso([{ id: 'e1', intentosMuertos: 0 }]);
      await vivo.svc.pedirReversaDeSemana(SABADO, 'mismo motivo', { id: YO });
      const muerto = dobleDelReverso([{ id: 'e1', intentosMuertos: 1 }]);
      await muerto.svc.pedirReversaDeSemana(SABADO, 'mismo motivo', { id: YO });
      const a = JSON.parse(String(vivo.de('create_request')[0].bind[0])).request_id;
      const b = JSON.parse(String(muerto.de('create_request')[0].bind[0])).request_id;
      expect(a).not.toBe(b);
    });

    it('cuenta lo nuevo contra lo que ya estaba: un contador que no puede dar cero no mide', async () => {
      const { svc } = dobleDelReverso([{ id: 'e1' }, { id: 'e2', solicitudViva: 'r2' }]);
      const r = await svc.pedirReversaDeSemana(SABADO, 'un motivo', { id: YO });
      expect(r).toMatchObject({ semana: SABADO, pedidas: 1, yaEstaban: 1, autorizadas: 0 });
    });

    it('no vuelve a pedir lo que ya está revertido', async () => {
      const { svc, de } = dobleDelReverso([{ id: 'e1', yaRevertido: true }, { id: 'e2' }]);
      await svc.pedirReversaDeSemana(SABADO, 'un motivo', { id: YO });
      const pedidos = de('create_request').map((l) => JSON.parse(String(l.bind[0])).reverses_entry_id);
      expect(pedidos).toEqual(['e2']);
    });
  });

  describe('firmar la reversa', () => {
    it('sin solicitudes esperando no hay nada que firmar', async () => {
      const { svc, de } = dobleDelReverso([{ id: 'e1' }]);
      await expect(svc.autorizarReversaDeSemana(SABADO, { id: YO }))
        .rejects.toMatchObject({ response: { codigo: 'sin_reversa_pedida' } });
      expect(de('authorize_request')).toHaveLength(0);
    });

    it('firma todas las pedidas de la semana, una por asiento', async () => {
      const { svc, firmadas } = dobleDelReverso([
        { id: 'e1', solicitudViva: 'r1' }, { id: 'e2', solicitudViva: 'r2' },
      ]);
      const r = await svc.autorizarReversaDeSemana(SABADO, { id: YO });
      expect(firmadas).toEqual(['r1', 'r2']);
      expect(r.autorizadas).toBe(2);
    });

    it('⛔ si firma quien pidió, la base lo rechaza y NO se firma ninguna', async () => {
      const { svc, firmadas } = dobleDelReverso(
        [{ id: 'e1', solicitudViva: 'r1' }, { id: 'e2', solicitudViva: 'r2' }],
        { fallaAlFirmar: 'cashbook_autoriza_quien_registra: quien registró no autoriza lo suyo' },
      );
      await expect(svc.autorizarReversaDeSemana(SABADO, { id: YO }))
        .rejects.toMatchObject({ response: { codigo: 'autoriza_quien_registra' } });
      expect(firmadas).toEqual([]);
    });

    it('un error distinto de la base NO se disfraza de «firmó quien pidió»', async () => {
      const { svc } = dobleDelReverso([{ id: 'e1', solicitudViva: 'r1' }], { fallaAlFirmar: 'cashbook_solicitud_vencida: 2026-06-01' });
      await expect(svc.autorizarReversaDeSemana(SABADO, { id: YO })).rejects.toThrow(/cashbook_solicitud_vencida/);
    });

    it('sin usuario identificado no se firma nada', async () => {
      const { svc, llamadas } = dobleDelReverso([{ id: 'e1', solicitudViva: 'r1' }]);
      await expect(svc.autorizarReversaDeSemana(SABADO, {})).rejects.toMatchObject({ response: { codigo: 'sin_usuario' } });
      expect(llamadas).toHaveLength(0);
    });
  });
});
