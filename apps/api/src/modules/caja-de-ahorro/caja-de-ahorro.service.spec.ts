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
} = {}) {
  const llamadas: LlamadaSql[] = [];
  let siguienteId = 0;
  const trx = {
    raw(sql: string, bind: unknown[] = []) {
      llamadas.push({ sql, bind });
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
