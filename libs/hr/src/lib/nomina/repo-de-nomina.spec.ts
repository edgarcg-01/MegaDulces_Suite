/**
 * `[CAH.0.1c]` El candado del repositorio vigente de nómina.
 *
 * Lo que fija: **uno solo manda**, los otros dos están nombrados con su motivo, y el ayudante de
 * knex pone el filtro donde va. Los casos negativos son los que importan: un catálogo con dos
 * vigentes, o con uno solo y sin motivo, tiene que ponerse rojo — es el modo en que esta regla se
 * degrada sin que nadie lo note.
 *
 * Sin nombres ni importes: este repositorio es público.
 */
import {
  REPO_NOMINA_VIGENTE,
  REPO_NOMINA_VIGENTE_DESDE,
  REPOS_DE_NOMINA,
  SQL_REPO_VIGENTE,
  esRepoVigente,
  whereRepoVigente,
} from './repo-de-nomina';

describe('repo vigente de nómina', () => {
  it('manda exactamente uno', () => {
    expect(REPOS_DE_NOMINA.filter((r) => r.vigente)).toHaveLength(1);
    expect(REPOS_DE_NOMINA.find((r) => r.vigente)?.repo).toBe(REPO_NOMINA_VIGENTE);
  });

  it('los tres repos medidos están nombrados, cada uno con su motivo', () => {
    expect(REPOS_DE_NOMINA.map((r) => r.repo).sort()).toEqual(['12677b5d', '1c7bf869', 'd112b0ed']);
    for (const r of REPOS_DE_NOMINA) expect(r.que.length).toBeGreaterThan(20);
  });

  it('dice desde cuándo existe, porque antes el dato NO está', () => {
    expect(REPO_NOMINA_VIGENTE_DESDE).toBe('2017-12-29');
  });

  // ── negativas: lo que tiene que dar falso ────────────────────────────────────
  it('ninguna copia pasa por vigente', () => {
    expect(esRepoVigente('1c7bf869')).toBe(false);
    expect(esRepoVigente('d112b0ed')).toBe(false);
  });

  it('ni el vacío, ni el nulo, ni el indefinido cuentan como vigentes', () => {
    expect(esRepoVigente('')).toBe(false);
    expect(esRepoVigente(null)).toBe(false);
    expect(esRepoVigente(undefined)).toBe(false);
  });

  it('el vigente sí', () => {
    expect(esRepoVigente(REPO_NOMINA_VIGENTE)).toBe(true);
  });

  it('el predicado de SQL va parametrizado, nunca con el valor pegado', () => {
    expect(SQL_REPO_VIGENTE).toBe('source_repo = ?');
    expect(SQL_REPO_VIGENTE).not.toContain(REPO_NOMINA_VIGENTE);
  });

  it('whereRepoVigente pone la columna, con alias y sin alias', () => {
    const vistos: Array<[string, string]> = [];
    const qb = { where(col: string, val: string) { vistos.push([col, val]); return this; } };
    whereRepoVigente(qb);
    whereRepoVigente(qb, 'd');
    expect(vistos).toEqual([
      ['source_repo', REPO_NOMINA_VIGENTE],
      ['d.source_repo', REPO_NOMINA_VIGENTE],
    ]);
  });
});
