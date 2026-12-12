import type { PoolClient } from 'pg';

import { DOCTIPOS, coordenada, type KeplerDoctipo } from './kepler-doctipo';
import { MARCA_SUITE, type Resolucion } from './kepler-servidores';

/**
 * `[PQ.134]` **El molde del traspaso tiene que estar VIVO, y si no lo está se usa otro.**
 *
 * El sink no construye el documento: clona uno real de Kepler (las 200 columnas de `md.kdm1` son
 * `NOT NULL`) y pisa sólo lo de negocio. Ese molde se elige en el secreto (`KEPLER_PED_TEMPLATE_FOLIO_NN`)
 * y es un documento VIVO del ERP: alguien lo puede cancelar mañana.
 *
 * ⛔ **Medido el 2026-12-12 en prod (sólo lectura):** el molde de la 08, `U-D-40 1/0001597`, estaba
 * cancelado (`c43='C'`, `SURTIDO`, total 0) y **sin un solo renglón** —al cancelar, Kepler lo deja
 * vacío—. El sink rechazaba con «no tiene renglones de los que copiar», que no dice «cancelado», y
 * **180 traspasos rebotaron del 24-nov al 12-dic sin que nadie lo viera**. La Suite no había escrito
 * nunca un traspaso en Kepler.
 *
 * D1 (propuesta de Francisco, 2026-12-12; espera el «sí» de Edgar en el PR): si el molde configurado
 * está muerto, se copia el documento sano **más reciente** del mismo servidor y la misma serie, elegido
 * con el criterio con que se eligió el molde a mano (runbook §8.3, `[PQ.134]`):
 *   - mismo carril (`c27`, `SUCURSAL`) y nacido en el estado del tipo (`c11`, `AUTORIZADO`);
 *   - a una SUCURSAL (`c10` = `TI###`, como el que escribe el sink): medido el 2026-12-12, hay pedidos
 *     `SUCURSAL` abiertos a destinos que no son sucursal (`RUTA 27`, `RD 505`): 2 de 10 en la 08 y
 *     14 de 21 en la 05. Sin este filtro, el sustituto de la 01 habría sido un pedido a `RUTA 27`;
 *     con él, la 01 no tiene sustituto y rechaza con el motivo claro;
 *   - abierto (`c43='N'`): ni cancelado ni ya convertido;
 *   - sin responsables (las columnas `limpiar`: surtió, checó, embarcó), igual que el molde a mano;
 *   - con renglones (es de donde se copia el renglón molde);
 *   - sin la marca de la Suite (`RQ-` en `c24`): el molde es algo que Kepler escribió, no nosotros.
 * Es el mismo patrón del ticket de preventa (`[MCP.40]`), que elige solo «el último ticket vivo».
 *
 * La serie NO cambia: el folio nuevo sale del contador de esa serie, y un molde de otra serie lo
 * movería en silencio.
 *
 * ⛔ Sólo el tipo que lo declara (`DOCTIPOS[tipo].moldeSustituto`): la compra se queda como estaba.
 */
export interface Molde { serie: string; folio: string }

export interface MoldeElegido extends Molde {
  /** Sólo si se usó un sustituto: el folio configurado y por qué no servía. */
  sustituye?: { folio: string; porque: string };
}

/** El destino de un traspaso: `TI###` (`md.pv_suc_ip.c7`), el que el sink escribe en `c10`. */
export const DESTINO_SUCURSAL = 'TI%';

/** Por qué el molde configurado no sirve, o `null` si está vivo. */
export function porQueMuerto(fila: { c43?: unknown; renglones?: unknown } | undefined): string | null {
  if (!fila) return 'no existe en Kepler';
  if (String(fila.c43 ?? '').trim().toUpperCase() === 'C') return 'está cancelada';
  if (!(Number(fila.renglones) > 0)) return 'no tiene renglones';
  return null;
}

/**
 * El estado del molde configurado: `c43` y cuántos renglones tiene. La misma llave (`c1..c6`) y las
 * mismas comparaciones con que el sink lo clona después, para que «vivo» hable del MISMO documento.
 */
export const SQL_MOLDE_CONFIGURADO = `/* [PQ.134] molde configurado */
SELECT btrim(coalesce(k.c43::text, '')) AS c43,
       (SELECT count(*) FROM md.kdm2 x
         WHERE x.c1 = k.c1 AND x.c2 = k.c2 AND x.c3 = k.c3 AND x.c4 = k.c4 AND x.c5 = k.c5 AND x.c6 = k.c6)::int AS renglones
  FROM md.kdm1 k
 WHERE k.c1 = $1 AND k.c2 = $2 AND k.c3 = $3 AND btrim(k.c4::text) = $4 AND btrim(k.c5::text) = $5 AND k.c6 = $6`;

/** El sustituto: el documento sano más reciente de ese servidor y esa serie (criterio arriba). */
export function sqlMoldeSustituto(tipo: KeplerDoctipo): string {
  const d = DOCTIPOS[tipo];
  // Los nombres de columna salen de una constante del código, nunca de la entrada; aun así se validan.
  const cols = [d.marca, ...d.limpiar];
  for (const col of cols) if (!/^c\d+$/.test(col)) throw new Error(`[PQ.134] columna inválida en DOCTIPOS.${tipo}: ${col}`);
  const sinResponsables = d.limpiar.map((col) => `   AND btrim(coalesce(k.${col}::text, '')) = ''`).join('\n');
  return `/* [PQ.134] molde sustituto */
SELECT btrim(k.c6::text) AS folio
  FROM md.kdm1 k
 WHERE k.c1 = $1 AND k.c2 = $2 AND k.c3 = $3 AND btrim(k.c4::text) = $4 AND btrim(k.c5::text) = $5
   AND upper(btrim(coalesce(k.c27::text, ''))) = $6
   AND upper(btrim(coalesce(k.c11::text, ''))) = $7
   AND btrim(coalesce(k.c43::text, '')) = 'N'
   AND btrim(coalesce(k.${d.marca}::text, '')) NOT LIKE $8
   AND btrim(coalesce(k.c10::text, '')) LIKE $9
${sinResponsables}
   AND EXISTS (SELECT 1 FROM md.kdm2 x
                WHERE x.c1 = k.c1 AND x.c2 = k.c2 AND x.c3 = k.c3 AND x.c4 = k.c4 AND x.c5 = k.c5 AND x.c6 = k.c6)
 ORDER BY k.c9 DESC, k.c6 DESC
 LIMIT 1`;
}

/**
 * El molde con que se clona este documento: el configurado si está vivo; si no, y el tipo lo admite,
 * el sustituto; si no hay ninguno, el rechazo con lo que hay que hacer. Sólo lee; va ANTES de `BEGIN`.
 */
export async function moldeVivo(
  c: Pick<PoolClient, 'query'>, tipo: KeplerDoctipo, sucursal: string, configurado: Molde,
): Promise<Resolucion<MoldeElegido>> {
  const d = DOCTIPOS[tipo];
  if (!d.moldeSustituto) return { ok: true, valor: configurado };

  const llave = [sucursal, d.genero, d.naturaleza, d.grupo, configurado.serie];
  const fila = (await c.query(SQL_MOLDE_CONFIGURADO, [...llave, configurado.folio])).rows[0];
  const porque = porQueMuerto(fila);
  if (!porque) return { ok: true, valor: configurado };

  const s = (await c.query(sqlMoldeSustituto(tipo), [...llave, d.c27 ?? '', d.c11, `${MARCA_SUITE}%`, DESTINO_SUCURSAL])).rows[0] as
    { folio?: string } | undefined;
  const folio = String(s?.folio ?? '').trim();
  if (!folio) {
    return {
      ok: false,
      motivo: `La plantilla ${coordenada(tipo)} ${sucursal}/${configurado.serie}/${configurado.folio} ${porque}, y en el servidor `
        + `${sucursal} no hay otro pedido ${d.c27 ?? ''} ${d.c11} abierto, a una sucursal y con renglones del que copiar: `
        + `hay que elegir otra en ${d.envFolio}_${sucursal}`,
    };
  }
  return { ok: true, valor: { serie: configurado.serie, folio, sustituye: { folio: configurado.folio, porque } } };
}
