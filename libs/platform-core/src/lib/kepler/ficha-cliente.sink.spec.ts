import {
  CASILLAS_ESCRIBIBLES,
  CASILLAS_IDENTIDAD,
  escribirCasillasEnBase,
  limpiar,
  revisarCasillas,
  type ClienteSqlKepler,
} from './ficha-cliente.sink';

/** Un cliente de Postgres de mentira: anota el SQL real y devuelve la fila que se le fije. */
function clienteFalso(fila: Record<string, unknown> | null) {
  const sql: { texto: string; valores: unknown[] }[] = [];
  const c: ClienteSqlKepler = {
    async query(texto, valores = []) {
      sql.push({ texto, valores });
      if (/^SELECT /.test(texto)) return { rows: fila ? [fila] : [] };
      return { rows: [], rowCount: 1 };
    },
  };
  return { c, sql };
}

describe('[ALC.7.1] el primitivo de escritura de ficha', () => {
  describe('la lista blanca', () => {
    it('no deja escribir la CLAVE: cambiarla no es editar, es inventar otro cliente', () => {
      expect(CASILLAS_ESCRIBIBLES.has('c2')).toBe(false);
      const r = revisarCasillas([{ columna: 'c2', valor: '30172' }]);
      expect(r.ok).toBe(false);
      expect(r.ok === false && r.motivo).toMatch(/no escribe c2/);
    });

    it('rechaza un nombre de columna que no es c<n> (va interpolado en el SQL)', () => {
      for (const malo of ['c3; DROP TABLE md.kdud', 'nombre', '', 'c', 'c999']) {
        expect(revisarCasillas([{ columna: malo, valor: 'x' }]).ok).toBe(false);
      }
    });

    it('rechaza la misma casilla dos veces y el lote vacío', () => {
      expect(revisarCasillas([{ columna: 'c3', valor: 'A' }, { columna: 'c3', valor: 'B' }]).ok).toBe(false);
      expect(revisarCasillas([]).ok).toBe(false);
    });

    it('acepta las casillas de la ficha', () => {
      expect(revisarCasillas([{ columna: 'c3', valor: 'ABARROTES' }, { columna: 'c10', valor: 'XAXX010101000' }]).ok).toBe(true);
    });
  });

  describe('limpiar', () => {
    it('quita el retorno de carro, que btrim() a secas deja', () => {
      expect(limpiar('ABARROTES\r')).toBe('ABARROTES');
      expect(limpiar('  ABARROTES \t\r\n')).toBe('ABARROTES');
      expect(limpiar(null)).toBe('');
    });
  });

  describe('la escritura en una base', () => {
    it('la clave que no vive en esa base queda `no_esta` y NO escribe', async () => {
      const { c, sql } = clienteFalso(null);
      const r = await escribirCasillasEnBase(c, '05', '30172', [{ columna: 'c3', valor: 'NUEVO' }]);
      expect(r.estado).toBe('no_esta');
      expect(sql.some((s) => /^UPDATE|^INSERT/.test(s.texto))).toBe(false);
    });

    it('bloquea la fila antes de leerla', async () => {
      const { c, sql } = clienteFalso({ c3: 'VIEJO' });
      await escribirCasillasEnBase(c, '05', '30172', [{ columna: 'c3', valor: 'NUEVO' }]);
      expect(sql[0].texto).toMatch(/FOR UPDATE/);
    });

    it('escribe sólo lo que cambia, y lo igual queda `ya_estaba`', async () => {
      const { c, sql } = clienteFalso({ c3: 'ABARROTES LOPEZ', c10: 'XAXX010101000' });
      const r = await escribirCasillasEnBase(c, '05', '30172', [
        { columna: 'c3', valor: 'ABARROTES LOPEZ' },
        { columna: 'c10', valor: 'LOL950101ABC' },
      ]);
      expect(r.estado).toBe('parcial');
      expect(r.casillas.find((x) => x.columna === 'c3')?.estado).toBe('ya_estaba');
      expect(r.casillas.find((x) => x.columna === 'c10')?.estado).toBe('escrita');
      const update = sql.find((s) => /^UPDATE/.test(s.texto));
      expect(update?.texto).toMatch(/c10 = \$2/);
      expect(update?.texto).not.toMatch(/c3 =/);
    });

    it('repetir el mismo cambio NO vuelve a escribir: `ya_estaba` y cero UPDATE', async () => {
      const { c, sql } = clienteFalso({ c3: 'ABARROTES LOPEZ' });
      const r = await escribirCasillasEnBase(c, '05', '30172', [{ columna: 'c3', valor: 'ABARROTES LOPEZ' }]);
      expect(r.estado).toBe('ya_estaba');
      expect(sql.some((s) => /^UPDATE|^INSERT/.test(s.texto))).toBe(false);
    });

    it('compara con el valor LIMPIO: un retorno de carro guardado no cuenta como diferencia', async () => {
      const { c, sql } = clienteFalso({ c3: 'ABARROTES LOPEZ\r' });
      const r = await escribirCasillasEnBase(c, '05', '30172', [{ columna: 'c3', valor: 'ABARROTES LOPEZ' }]);
      expect(r.estado).toBe('ya_estaba');
      expect(sql.some((s) => /^UPDATE/.test(s.texto))).toBe(false);
    });

    it('deja UN renglón de kdlogmov por casilla, con la columna sin la «c» y el valor anterior', async () => {
      const { c, sql } = clienteFalso({ c3: 'VIEJO', c7: '3511111111' });
      await escribirCasillasEnBase(c, '05', '30172', [
        { columna: 'c3', valor: 'NUEVO' },
        { columna: 'c7', valor: '3512222222' },
      ]);
      const logs = sql.filter((s) => /kdlogmov/.test(s.texto));
      expect(logs).toHaveLength(2);
      expect(logs[0].texto).toContain("'3', $2, $3, 'kdud', $4");
      expect(logs[0].valores).toEqual(['SUITE', 'NUEVO', 'VIEJO', `'30172'`]);
      expect(logs[1].texto).toContain("'7', $2, $3, 'kdud', $4");
      expect(logs[1].valores).toEqual(['SUITE', '3512222222', '3511111111', `'30172'`]);
    });

    it('un UPDATE solo para todas las casillas: la fila no pasa por estados intermedios', async () => {
      const { c, sql } = clienteFalso({ c3: 'VIEJO', c10: 'VIEJO', c11: 'a@b.c' });
      await escribirCasillasEnBase(c, '05', '30172', [
        { columna: 'c3', valor: 'N1' }, { columna: 'c10', valor: 'N2' }, { columna: 'c11', valor: 'n@3.c' },
      ]);
      expect(sql.filter((s) => /^UPDATE/.test(s.texto))).toHaveLength(1);
    });

    it('acepta un comparador propio: el teléfono compara por dígitos', async () => {
      const { c, sql } = clienteFalso({ c7: '(351) 111-1111' });
      const porDigitos = (a: string, b: string) => a.replace(/\D/g, '') === b.replace(/\D/g, '');
      const r = await escribirCasillasEnBase(c, '05', '30172', [{ columna: 'c7', valor: '3511111111' }], porDigitos);
      expect(r.estado).toBe('ya_estaba');
      expect(sql.some((s) => /^UPDATE/.test(s.texto))).toBe(false);
    });

    it('la clave se busca con btrim(c2), el SQL que [CXC.48] ya habia fijado', async () => {
      const { c, sql } = clienteFalso({ c3: 'VIEJO' });
      await escribirCasillasEnBase(c, '05', '30172', [{ columna: 'c3', valor: 'NUEVO' }]);
      expect(sql[0].texto).toMatch(/WHERE btrim\(c2\) = \$1 FOR UPDATE/);
    });

    it('una casilla prohibida ABORTA antes de tocar la base', async () => {
      const { c, sql } = clienteFalso({ c2: '30172' });
      await expect(escribirCasillasEnBase(c, '05', '30172', [{ columna: 'c2', valor: 'otra' }])).rejects.toThrow(/no escribe c2/);
      expect(sql).toHaveLength(0);
    });
  });
});

describe('[ALC.7.2] la frontera entre el código y el GRANT', () => {
  it('CASILLAS_IDENTIDAD es exactamente lo que concede alc72_cambio_ficha_cliente.sql', async () => {
    const fs = await import('node:fs');
    const { join } = await import('node:path');
    // ⛔ La ruta se arma desde ESTE archivo, no desde donde se corra: Nx lanza las pruebas con el directorio de
    // trabajo en `libs/platform-core`, y con una ruta relativa al repo el `readFileSync` daba ENOENT. La prueba
    // quedaba roja cada vez que algo volvía a este proyecto «afectado», y en main no se notaba porque no corría.
    const raiz = join(__dirname, '..', '..', '..', '..', '..');
    const sql = fs.readFileSync(join(raiz, 'ops/prod/kepler-grants/alc72_cambio_ficha_cliente.sql'), 'utf8');
    const concede = [...sql.matchAll(/^GRANT UPDATE \((c\d+)\)/gm)].map((m) => m[1]).sort();
    expect([...CASILLAS_IDENTIDAD].sort()).toEqual(concede);
  });

  it('ninguna casilla de identidad mueve dinero ni es la clave', () => {
    for (const prohibida of ['c1', 'c2', 'c12', 'c13', 'c14', 'c15', 'c16', 'c17']) {
      expect(CASILLAS_IDENTIDAD.has(prohibida)).toBe(false);
    }
  });

  it('identidad es un subconjunto de lo que el primitivo acepta (el alta escribe más)', () => {
    for (const c of CASILLAS_IDENTIDAD) expect(CASILLAS_ESCRIBIBLES.has(c)).toBe(true);
    expect(CASILLAS_IDENTIDAD.size).toBeLessThan(CASILLAS_ESCRIBIBLES.size);
  });
});
