#!/bin/sh
# ─────────────────────────────────────────────────────────────────────────────
# `[CONTEO.ABIERTO]` ¿HAY GENTE CONTANDO AHORA MISMO?
#
#   compuerta-conteo.sh            # pregunta a prod y decide
#   compuerta-conteo.sh --estados  # imprime qué estados frenan y cuáles no
#
# Sale con:
#   0  SIN_CONTEO  — nadie está contando. Seguí.
#   20 FRENADO     — hay un folio con gente en el piso. NO despliegues.
#
# ⛔⛔ NO EXISTE EL CÓDIGO 30 «NO MEDIDO, SEGUÍ» DE `compuerta-ci.sh`, Y ES A PROPÓSITO.
# Si no se puede preguntar (base caída, red, permisos), esta compuerta devuelve 20 y FRENA.
# Es la decisión opuesta a la de CI, así que hay que decir por qué no se contradice con el
# ADR-056: ese ADR dice que no haber medido no justifica **actuar** —por eso la auto-reversión
# no revierte con la red caída—. Frenar no es actuar: es la ausencia de la acción. Y el daño es
# asimétrico: un despliegue frenado de más se ve en el log, dura 5 minutos y no cuesta nada;
# un reinicio de la API con una cuadrilla capturando le tira el trabajo a gente que está parada
# en un pasillo. Entre un falso FRENADO y un falso SIGUE, el barato es el primero.
#
# ── POR QUÉ FRENA TODO Y NO SÓLO LO DEL INVENTARIO ──────────────────────────
# Porque no existe el commit barato. Medido el 2026-12-28: `29e4fdb55` toca UN archivo,
# `.claude/skills/entrega/SKILL.md`, que `.dockerignore:81` excluye del contexto de build —
# el daemon no lo ve nunca y no entra en ninguna imagen. Reinició la API igual, 15 min después
# del push. El carril no mira el diff, mira si selló. Entonces no hay categoría de archivo a
# salvo y filtrar por ruta sería dibujar una seguridad que no existe.
#
# ── QUÉ ESTADO FRENA, Y POR QUÉ NO ES «SIN CERRAR» ──────────────────────────
# Medido en prod el 2026-12-28 sobre los 28 conteos que existen desde que el módulo vive:
# **26 terminaron `cancelled`, con 130.6 h abiertos de promedio** (5.4 días). Una compuerta
# que frenara con `closed_at IS NULL` habría bloqueado los despliegues semanas enteras del
# último mes, y una compuerta que estorba se apaga: sería peor que no tenerla.
# Frenan los tres estados en que hay gente operando — `open`, `counting`, `review` — y no los
# tres de escritorio: `ready_to_reconcile` (ya se contó, falta cuadrar), `reconciled`, `cancelled`.
# *Testigo del corte: el 2026-12-28 a las 00:03, 8 Esquinas llevaba 9.6 h en `ready_to_reconcile`
# con el conteo terminado la noche anterior; frenar ahí habría sido frenar sin nadie en el piso.*
#
# ── DE DÓNDE SALE LA LEY ────────────────────────────────────────────────────
# Ley 15 de `CLAUDE.md` y «Nunca» 10: el día del evento no sale a prod nada, de ningún módulo.
# Es el candado (1) de los cuatro que `docs/METODO_DE_TRABAJO.md` §5b dejó propuestos y sin
# construir — «hasta que existan, estas reglas son una intención».
# *Cifra que lo motiva: cada push reinicia la API, y el 8-dic se reinició con gente contando.*
# ─────────────────────────────────────────────────────────────────────────────
set -u

PSQL="${CONTEO_PSQL:-$HOME/ops/prod/pgprod.sh}"

# Los estados en que hay gente parada en un pasillo con un lector.
ESTADOS_QUE_FRENAN="'open','counting','review'"

if [ "${1:-}" = "--estados" ]; then
  echo "frenan:    open, counting, review      (gente operando)"
  echo "no frenan: ready_to_reconcile, reconciled, cancelled   (trabajo de escritorio)"
  exit 0
fi

[ -f "$PSQL" ] || { echo "FRENADO (NO MEDIDO): no existe $PSQL — no puedo preguntar si hay conteo"; exit 20; }

SQL="SELECT c.folio||' | '||coalesce(w.code,'??')||' '||coalesce(w.name,'(sucursal desconocida)')||' | '||c.status||' | '||round(EXTRACT(epoch FROM (now()-c.started_at))/3600,1)||' h'
       FROM commercial.inventory_counts c
       LEFT JOIN commercial.warehouses w ON w.id = c.warehouse_id
      WHERE c.status IN ($ESTADOS_QUE_FRENAN)
      ORDER BY c.started_at"

ABIERTOS=$(sh "$PSQL" -At -c "$SQL" 2>&1); RC=$?

if [ "$RC" -ne 0 ]; then
  echo "FRENADO (NO MEDIDO): la consulta falló (rc=$RC) — $(echo "$ABIERTOS" | head -1 | cut -c1-90)"
  exit 20
fi

# Una respuesta vacía es la respuesta correcta cuando no hay nada contando; pero también es lo
# que devuelve una consulta que no corrió y salió con 0. El `psql -At` de una fila contada da
# siempre al menos un carácter, así que acá vacío == cero filas, y eso ya lo probó el RC de arriba.
if [ -z "$ABIERTOS" ]; then
  echo "SIN_CONTEO: ningún folio en open/counting/review"
  exit 0
fi

CUANTOS=$(echo "$ABIERTOS" | wc -l | tr -d ' ')
echo "FRENADO: $CUANTOS folio(s) con gente contando — un despliegue reinicia la API y les tira el trabajo"
echo "$ABIERTOS" | sed 's/^/    /'
exit 20
