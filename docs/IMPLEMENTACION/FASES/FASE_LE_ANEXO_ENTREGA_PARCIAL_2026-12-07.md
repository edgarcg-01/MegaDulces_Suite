# LE · Anexo · El documento se SALDA, no se consume — entregas parciales de un mismo cobro

> **Pedido de Edgar, 2026-12-07**, con la pantalla del Cuadre 3 vías a la vista:
> *«tengo un ejemplo de una situación. A este movimiento le falta por ligar más dinero, pero se va
> entregando poco a poco; debemos dejarlo habilitado para que se le puedan ligar varios
> movimientos.»*
>
> Anexo del [plan v4 · entregables](FASE_LE_PLAN_V4_ENTREGABLES_2026-12-06.md), del que toma el
> formato (Entrega · Toca · Migración · Reglas · Pruebas · Criterio). Agrega **E11**.
>
> Todas las cifras de este documento se midieron el **2026-12-07** contra `pg-prod`
> (`192.168.0.222:5434`), en **sólo lectura**. Lo que no se midió está en §8.

---

## 1. El caso, medido

Un depósito de Morelia, de $550,000.00 con impuestos incluidos (es una entrega de efectivo, no una
venta: el importe es el dinero físico). Kepler lo tiene como un solo documento:

| | |
|---|---|
| Documento | `08 \| U-A-5 \| 0000670 \| 0011` |
| Fecha valor | 2026-12-02 |
| Importe | **$550,000.00** |
| Concepto | `DEPOSITO EFECTIVO CAJA GENERAL 1604 M.A VTA 28, 29 Y 30/11/2` |
| Beneficiario | `CONTADO` |

En el libro de Captura (`finance.cash_ledger`) hay **un solo movimiento** ligado a ese documento:

| | |
|---|---|
| Folio | `CI-2026-00709` |
| Estado | `registrado` |
| Monto | **$115,000.00** |
| Capturó | `carmen_rodriguez` |

⭐ **Y ese movimiento trae su desglose de billetes**, contado pieza por pieza:

| Denominación | Piezas | Importe |
|---:|---:|---:|
| $500 | 109 | $54,500 |
| $200 | 161 | $32,200 |
| $100 | 161 | $16,100 |
| $50 | 218 | $10,900 |
| $20 | 65 | $1,300 |
| | | **$115,000** |

Eso es lo que hace que este caso no sea un error de captura. **La entrega parcial se contó bien y
se registró bien.** Entró por el camino correcto —la captura anclada, que es el único que acepta un
importe distinto al del documento porque nace del desglose (`[CG.48]`)— y el dinero físico cuadra al
peso con lo que la persona tecleó. Lo único que falla es lo que pasa **después**: el sistema cierra
el documento y los $435,000 que faltan por entregar dejan de existir para todo el módulo.

---

## 2. Lo que la pantalla dice, y lo que realmente pasa

El Cuadre 3 vías rotula ese renglón así:

```
Sale · libro
U-A-5 0000670 · CONTADO   $115,000.00   $550,000.00   igual, por el documento · entró $435,000.00 menos
```

«Entró $435,000.00 menos» se lee como un **faltante**: alguien no entregó lo que debía, o alguien
tecleó mal. La realidad es otra — **se entregó $115,000 de $550,000 y el resto viene en camino**—,
y es una situación normal del negocio, no una irregularidad.

Pero lo grave está debajo del rótulo, y no se ve en ninguna pantalla:

⛔ **Los $435,000 que faltan no se pueden capturar.** Medido: el documento **ya no está en la
bandeja de captura**. `finance.v_caja_movimientos_pendientes` lo excluye con un `NOT EXISTS` que
pregunta si existe un movimiento vivo con esa llave — **no pregunta por cuánto**. Y si alguien lo
intentara de todos modos, el índice único de la base lo rechaza.

⛔ **Y nadie lo está mirando.** La diferencia de $435,000 **no generó ningún hallazgo**: medido en
`finance.findings`, las clases `caja_entrega_difiere` y `caja_egreso_difiere` tienen **cero filas en
toda la historia de la tabla**. El único renglón que menciona el folio `0000670` es una póliza de
ContPAQi de agosto, sin relación. El mecanismo que debía levantar la diferencia
(`empujarDescuadre`) es un **no-op cuando el puerto de hallazgos no está ligado**, y así está.

Entonces hoy, de los $550,000, **$115,000 están en el libro y $435,000 no están en ninguna parte**:
ni en el libro, ni en la bandeja, ni en la bandeja de hallazgos. Sólo en un rótulo del Cuadre que
dice lo contrario de lo que pasa.

---

## 3. Las cuatro capas que lo impiden

El bloqueo no está en un lugar: está en cuatro, y cada una por su cuenta alcanza para cerrar el
documento.

| | Capa | Qué hace | Dónde vive |
|---|---|---|---|
| **1** | **Base de datos** | `ux_cash_ledger_origen_vivo` es UNIQUE sobre `(tenant_id, origen_tipo, origen_ref)` filtrando lo vivo: **un documento, un movimiento**, físicamente | `database/migrations-newdb/20260921170000_finance_caja_ingreso_anclado.js` |
| **2** | **Bandeja de captura** | `NOT EXISTS (… l.origen_ref = k.…)` — el documento desaparece de la cola apenas existe **una** fila, sin mirar el importe. En las dos piernas de la vista | `finance.v_caja_movimientos_pendientes` |
| **3** | **Motor de emparejamiento** | `usados.add(k.key)`: el documento se **consume** con el primer movimiento. Su propio comentario lo dice: *«un documento de Kepler … que ya casó por llave no puede volver a casar … se consume»* | `libs/finance/src/lib/caja/caja-kepler-libro.engine.ts` |
| **4** | **El rótulo** | `kepler_delta = libro − kepler` se pinta como «entró $X menos»: describe un defecto, no una entrega pendiente | `apps/view/src/app/modules/finanzas/pages/caja-general/finanzas-caja-cuadre.component.ts` |

Y una quinta, que no bloquea pero conviene tener presente: `[LE.6.12]` («un documento entra a UN
solo libro») cruza Captura con la Ventanilla del libro nuevo. Esa regla **no cambia** —sigue
valiendo que el mismo documento no viva en los dos libros—, pero su función
`finance.caja_documento_en_captura` pasa a devolver *uno de varios* y hay que leerla con eso en
mente.

---

## 4. El tamaño: cuántas veces pasa

Movimientos vivos del libro ligados a un documento de Kepler, del 2026-09-25 al 2026-12-10:

| | Pares | |
|---|---:|---|
| Total | **1,412** | |
| Cuadran al centavo | 1,393 | 98.7 % |
| Difieren ≤ $5 | 16 | centavos y redondeo |
| **Difieren > $5** | **3** | los de abajo |

| Folio | Fecha | Libro | Documento | Diferencia | Qué es |
|---|---|---:|---:|---:|---|
| `CI-2026-00709` | 2026-12-02 | $115,000.00 | $550,000.00 | **−$435,000.00** | el caso de Edgar: una entrega parcial |
| `CI-2026-00029` | 2026-10-07 | $48,934.40 | $24,516.40 | **+$24,418.00** | el caso **inverso**: un movimiento que cubre más de un documento |
| `CG-2026-00283` | 2026-10-15 | $44,473.00 | $44,433.00 | +$40.00 | ruido, probablemente morralla |

⚠️ **Ese «3» es un piso, no una frecuencia.** El sistema prohíbe registrar el segundo abono, así que
las veces que esto ocurrió y alguien no pudo capturarlo **no dejaron rastro medible**. Cuántas veces
pasa de verdad lo sabe la operación, no la base. Lo que sí dice la base es que la relación es
**N:M en los dos sentidos**: un documento puede recibir varias entregas (`CI-2026-00709`) y un
movimiento puede cubrir más de un documento (`CI-2026-00029`).

Para dimensionar el riesgo del cambio: el módulo captura **35.4 movimientos por día** (956 en 27
días con movimiento, últimos 30 días).

---

## 5. Por qué el candado existe, y por qué quitarlo sin reponerlo sería el peor arreglo posible

El índice único no es un descuido. Su propia migración dice para qué nació:

> *«nada impedía registrar el mismo cobro dos veces y sumarlo dos veces al esperado»*

Y es, además, de lo que cuelga la idempotencia del **autollenado**, dicho en su código:

> *«la idempotencia ya está (`ux_cash_ledger_origen_vivo` sobre `origen_ref`): si una persona y el
> cron confirman el mismo documento, el segundo recibe `23505` y se reporta duplicado — el dinero no
> entra dos veces»*

⛔⛔ **Entonces la frase «quitemos el índice» es, tal cual, «volvamos a permitir la doble captura».**
No hay versión suave de eso. El trabajo de este anexo es, en buena medida, **reponer esa protección
con otro mecanismo antes de soltar el índice**, y probar el reemplazo en rojo antes de darlo por
bueno (regla 12).

---

## 6. El modelo: una entrega APLICA un importe; el documento vive mientras le quede saldo

El cambio conceptual cabe en una línea:

> **Hoy el documento se consume. Mañana se salda.**

Tres consecuencias, y ninguna más:

1. **Varios movimientos pueden nombrar el mismo documento.** La llave `origen_ref` deja de ser
   única y pasa a ser una liga de muchos a uno.
2. **El documento tiene un saldo**: `importe del documento − Σ de lo aplicado vivo`. Está **abierto**
   mientras el saldo sea mayor que la tolerancia, y **saldado** cuando llega a cero.
3. **Lo que se pinta deja de ser una resta y pasa a ser una cobertura**: *«lleva $115,000 de
   $550,000 · faltan $435,000 por entregar»*.

### Y dos piezas que NO cambian, a propósito

⭐ **La bandeja de captura sigue excluyendo todo documento que ya tenga un movimiento vivo.** Esto es
deliberado y es lo que vuelve el cambio seguro: si la bandeja ofreciera el saldo, el **autollenado**
confirmaría solo los $435,000 restantes **como si hubieran llegado**, y no han llegado. Un documento
con entrega parcial sale de la cola automática y entra a una lista **nueva y aparte** que **sólo una
persona** puede tocar.

⭐ **El importe lo sigue poniendo el desglose de billetes, no el documento.** `[CG.48]` se respeta
íntegro: el lote espeja al ERP y no acepta montos contados; una entrega parcial va por la captura
anclada, donde el monto nace de contar. Es exactamente por donde entró el caso de Edgar.

### Qué repone la protección contra la doble captura

| | Mecanismo | Contra qué | Estado |
|---|---|---|---|
| **a** | `ux_cash_ledger_client_uuid` | el doble clic del mismo navegador | **ya existe** |
| **b** | `finance.caja_documento_lock(tenant, ref)` — candado de transacción por documento | dos personas capturando el mismo documento al mismo tiempo | **ya existe** (lo creó `[LE.6.12]`) |
| **c** | **`saldo_visto`**: quien captura manda el saldo que tenía en pantalla; el servidor relee y rechaza con **409** si se movió | capturar contra una pantalla vieja | **nuevo** |
| **d** | Si ya hay un movimiento vivo para ese documento, `saldo_visto` es **obligatorio** | un cliente viejo que no lo manda | **nuevo** |

⭐ Las piezas **b** y **a** ya están construidas y probadas. Lo nuevo es **c** y **d**, y es poco
código.

### La cobertura MARCA, no bloquea

⛔ Este punto es el que más fácil se decide mal. La regla «Σ aplicado ≤ importe del documento» **no
puede rechazar el movimiento**, porque chocaría de frente con una decisión que Edgar ya tomó y que
está escrita en el motor:

> *«⭐ Nunca rechaza efectivo (decisión de Edgar): el movimiento se guarda con lo CONTADO y la
> diferencia se levanta como hallazgo. Lo que queda fuera del libro es peor que lo que queda
> marcado.»*

Así que la cobertura se mide, se guarda y **se pinta** —incluido el caso de `CI-2026-00029`, que
cubre $24,418 más que su documento—, pero el efectivo entra igual. El candado contra la doble
captura es **c + d**, no la cobertura. Son dos protecciones distintas y conviene no confundirlas.

---

## 7. La ingeniería — E11, en cuatro capas

### E11.1 (C0) · La base: el candado cambia de pregunta

| | |
|---|---|
| **Entrega** | «Un documento de Kepler puede recibir varias entregas, y la base sabe cuánto lleva.» |
| **Toca** | una migración nueva (generada con `node scripts/nueva-migracion.js`) |
| **Migración** | sí |

```sql
-- 1. Cuánto lleva aplicado un documento, en pesos (sólo lo vivo).
CREATE OR REPLACE FUNCTION finance.caja_documento_aplicado(p_tenant uuid, p_ref text)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $fn$
  SELECT coalesce(sum(l.monto), 0)::numeric
    FROM finance.cash_ledger l
   WHERE l.tenant_id = p_tenant AND l.origen_ref = p_ref
     AND l.deleted_at IS NULL AND l.estado <> 'cancelado'
$fn$;

-- 2. El importe del documento, resolviendo LAS DOS piernas de la bandeja
--    (analytics.mv_caja_movimientos y analytics.route_collections, que agrega por folio y día).
--    Devuelve NULL cuando el documento no se puede leer: eso NO es cero.
CREATE OR REPLACE FUNCTION finance.caja_documento_importe(p_tenant uuid, p_ref text)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $fn$ … $fn$;

-- 3. El saldo. NULL si el importe es NULL — se DECLARA, no se dibuja como cero (regla 11).
CREATE OR REPLACE FUNCTION finance.caja_documento_saldo(p_tenant uuid, p_ref text)
RETURNS numeric LANGUAGE sql STABLE AS $fn$
  SELECT finance.caja_documento_importe(p_tenant, p_ref)
       - finance.caja_documento_aplicado(p_tenant, p_ref)
$fn$;

-- 4. Y recién entonces, en la MISMA migración para que no haya ventana:
DROP INDEX IF EXISTS finance.ux_cash_ledger_origen_vivo;
```

**Reglas**

- La liga `origen_ref` deja de ser única por documento vivo.
- `finance.caja_documento_importe` devuelve **NULL**, no cero, cuando el documento no se puede leer
  (vista materializada rancia, documento fuera del alcance). Un saldo que no se pudo medir se
  declara `NULL` y la pantalla lo dice; nunca se pinta como «saldado».
- `[LE.6.12]` no se toca. `finance.caja_documento_en_captura` sigue devolviendo **un** folio (el más
  viejo) y eso sigue siendo correcto para su pregunta: «¿este documento ya vive en el libro viejo?».

⚠️ **Compatibilidad con la API desplegada** (memoria: *una migración nunca exige lo que la API
desplegada no manda*): esta migración sólo **relaja** y **agrega**. No pide ninguna columna ni
ningún campo nuevo. La API que hoy corre sigue funcionando igual, porque la bandeja sigue
escondiendo los documentos con entrega parcial y por ese camino nunca intenta un segundo
movimiento.

**Pruebas**

- Positiva: dos movimientos vivos sobre el mismo `origen_ref` **entran**, y `caja_documento_aplicado`
  devuelve su suma.
- ⛔ **Negativa, la que importa**: con el índice ya caído y **sin** E11.2 desplegado, dos capturas
  simultáneas del mismo documento **pasan las dos**. Hay que verla en rojo, porque es exactamente la
  regresión que E11.2 viene a cerrar, y es la prueba de que el índice hacía falta.
- Negativa: un documento ilegible devuelve saldo `NULL`, y **ninguna** pantalla lo rotula como
  saldado.

**Criterio** · `SELECT count(*) FROM (SELECT origen_ref FROM finance.cash_ledger WHERE … GROUP BY 1
HAVING count(*) > 1)` pasa de **0** (imposible hoy) a **≥ 1** en la base de pruebas, y sigue en 0 en
prod hasta que E11.4 lo habilite en pantalla.

---

### E11.2 (C1) · El saldo, y la carrera

| | |
|---|---|
| **Entrega** | «Dos personas no pueden ligar el mismo dinero dos veces, aunque el índice ya no esté.» |
| **Toca** | `libs/finance/src/lib/caja/cash-ledger.service.ts` · `libs/contracts/src/finance/*.contract.ts` |
| **Migración** | ninguna |

El alta anclada, dentro de su transacción y en este orden:

```
1.  SELECT finance.caja_documento_lock(tenant, origen_ref)      ← el candado que YA existe
2.  importe  := finance.caja_documento_importe(tenant, ref)
    aplicado := finance.caja_documento_aplicado(tenant, ref)
    saldo    := importe - aplicado                               (NULL si importe es NULL)
3.  si aplicado > 0 y saldo_visto es NULL          → 409  «ese documento ya tiene una entrega:
                                                            recargá la pantalla»
4.  si saldo_visto no es NULL y <> saldo           → 409  «alguien ligó dinero mientras
                                                            capturabas: quedan $X»
5.  si saldo no es NULL y monto > saldo + TOL      → se GUARDA y se marca cobertura excedida
6.  INSERT
```

**Reglas**

- El **409** es un conflicto, no un dato inválido: es la misma familia que `CONFLICTO` en
  `libs/finance/src/lib/cashbook/errores.ts`, y se traduce igual.
- El paso 5 **nunca rechaza**: guarda y marca. Ver §6.
- `TOL` es la tolerancia de saldado (D55).
- El mensaje del 409 **trae el saldo nuevo**, para que la persona no tenga que ir a buscarlo.

**Pruebas**

- ⛔ **Negativa de concurrencia, obligatoria**: dos transacciones contra base real, las dos con el
  mismo `saldo_visto`; la segunda **tiene que** salir 409. Es el reemplazo del `23505` que daba el
  índice y, sin esta prueba en verde, **el índice no se suelta**.
- Negativa: un cliente que no manda `saldo_visto` sobre un documento que ya tiene una entrega → 409.
- Positiva: entrega 1 de $115,000 y entrega 2 de $435,000 sobre el documento de Morelia; el saldo
  queda en $0 y el documento sale de la lista de parciales.
- Positiva: `CI-2026-00029` (+$24,418) se guarda y queda marcado, no rechazado.

⚠️ Estas pruebas son de **escritura contra base real con el payload de la pantalla**: van en el CI
(`database/tests/`) o en un `*.servicio-real.spec.ts`, **nunca desde esta laptop contra prod**.

**Criterio** · la prueba de concurrencia pasa de **no existir** a verde, y su versión rota a rojo.

---

### E11.3 (C2) · La bandeja y el Cuadre dejan de contar documentos y empiezan a contar pesos

| | |
|---|---|
| **Entrega** | «Un documento al que le falta dinero se ve, con cuánto le falta y desde cuándo.» |
| **Toca** | migración de vista · `libs/finance/src/lib/caja/caja-kepler-libro.engine.ts` · `libs/finance/src/lib/caja/caja-general.service.ts` |
| **Migración** | sí (la vista nueva) |

```sql
-- NUEVA. La bandeja de siempre NO se toca: el autollenado sigue viendo sólo lo virgen.
CREATE OR REPLACE VIEW finance.v_caja_documentos_parciales AS
SELECT …, k.importe AS importe_documento, a.aplicado, (k.importe - a.aplicado) AS saldo,
       p.primera_entrega, p.ultima_entrega, p.entregas
  FROM … WHERE a.aplicado > 0 AND (k.importe - a.aplicado) > <TOL>;
```

**Reglas**

- `casarLibroConKepler` **deja de consumir**: `usados.add(k.key)` se reemplaza por un agrupamiento
  por documento. Varios movimientos del libro con la misma llave forman **un** par con su documento,
  y el delta se calcula contra la **suma**, no contra cada fila.
- ⛔ Lo que `usados` protegía **sigue protegido**: un documento ya emparejado **por llave** no puede
  volver a casar **por importe** con otro movimiento. Esa parte del consumo se conserva — es lo que
  evita que el emparejamiento invente ligas. Lo que se levanta es sólo el consumo frente a otro
  movimiento que trae **la misma llave explícita**.
- El Cuadre publica tres estados por documento, y no un delta crudo (regla Q.2 de diseño: explicar
  el número, no sólo mostrarlo):

| Estado | Cuándo | Rótulo |
|---|---|---|
| **saldado** | `\|saldo\| ≤ TOL` | «igual, por el documento» |
| **parcial** | `saldo > TOL` | «lleva $115,000 de $550,000 · faltan $435,000 por entregar» |
| **de más** | `saldo < −TOL` | «cubre $24,418 más que su documento» |

**Pruebas**

- El motor: dos movimientos con la misma llave producen **un** par y un delta por la suma
  (`caja-kepler-libro.engine.spec.ts`).
- ⛔ Negativa: **control de no-invención** — con la llave cambiada, el segundo movimiento **no** casa
  por importe con el documento del primero. Es el control que ya usa este motor y que no se puede
  perder al quitar `usados`.
- La vista: el documento de Morelia aparece con saldo $435,000, y desaparece al aplicar el resto.

**Criterio** · el renglón de Edgar deja de decir «entró $435,000.00 menos» y dice «faltan $435,000
por entregar», verificado en la pantalla viva.

---

### E11.4 (C3) · Las dos pantallas

| | |
|---|---|
| **Entrega** | «Carmen ve lo que falta por entregar y lo captura sin pedirle permiso a nadie.» |
| **Toca** | `finanzas-caja-cuadre.component.ts` · `finanzas-caja-general.component.ts` · `caja-captura.util.ts` |
| **Migración** | ninguna |

**Las cinco preguntas de diseño (`diseno` §0b), contestadas por escrito:**

⛔ **Y aquí va una advertencia sobre lo que sigue.** Las cinco respuestas de abajo son del **pedazo
nuevo** —la lista de entregas parciales—, no de las dos pantallas enteras. Eso **no alcanza** desde
`[EA.2.9]` (Edgar, 2026-12-07): la ficha se contesta sobre **la pantalla completa**, no sobre el
diff. *Cifra: el preconteo del 13+13 pasó su ficha y todas sus compuertas y aun así llegó a
producción con tres afirmaciones falsas en pantalla; sólo las vio un agente nuevo que recorrió la
pantalla entera.* Quien construya E11.4 **vuelve a contestarlas de cero** sobre
`finanzas-caja-cuadre` y `finanzas-caja-general` completas. Lo de abajo es insumo, no la ficha.

1. **¿Qué ve al entrar, y en qué orden?** Primero, cuánto dinero está **comprometido y sin
   entregar** —la suma de los saldos abiertos— y desde cuándo espera el más viejo. Después, la lista
   de documentos parciales, el más viejo arriba: ése es el que duele.
2. **¿Qué NO ve?** Los documentos saldados, que son el 98.7 %. No entran a esta lista: ya están
   cerrados y se consultan donde siempre.
3. **¿Qué accesibilidad necesita?** Cada renglón abre a sus entregas (quién, cuándo, cuánto) sin
   salir de la pantalla, y el botón de capturar **ya trae el saldo** como importe propuesto, que la
   persona corrige con lo que está contando.
4. **¿Está ligada a otro proceso?** Sí: al documento de Kepler (folio y concepto visibles) y al
   corte donde cayó cada entrega. Los dos se abren desde la fila.
5. **¿Este proceso la debe ver?** Sí, es de Caja General: quien captura es quien recibe el dinero.
   No duplica ninguna lista existente — hoy **no existe ninguna**.

**Lo que hay que hacer antes de tocar estas pantallas** (criterio de `[EA.2.8]`/`[EA.2.9]`, en `main`
desde el 2026-12-07):

1. Cargar la skill `diseno` y leer **enteros** [`REGLAS_DE_INTERFAZ.md`](../../REGLAS_DE_INTERFAZ.md),
   [`VOCABULARIO_DE_PANTALLA.md`](../../VOCABULARIO_DE_PANTALLA.md) y
   [`TIPOS_DE_PANTALLA.md`](../../TIPOS_DE_PANTALLA.md) — 13.4 KB entre los tres, medido.
2. Decidir el **tipo** de cada pantalla y armarla con su anatomía. `npm run check:pantalla` ya pide
   la receta del tipo.
3. El estado nuevo —**parcial**— se recorre en **toda** la pantalla: cada sección, la tira de
   cifras, los permisos y cada lista que lo muestre. No basta con pintarlo en el renglón del Cuadre.
4. Cada texto que promete una consecuencia se contrasta **contra el servidor** antes de escribirlo.
   Acá el que más riesgo trae es el del saldo: «faltan $435,000 por entregar» es una afirmación
   sobre dinero y tiene que salir de `finance.caja_documento_saldo`, no de una resta de pantalla.
5. Un solo botón con el color de acción, nunca repetido por renglón. Botones de tres palabras o
   menos. Toda cifra dice su universo y toda cantidad su unidad.
6. `modern-web-guidance` **después** de la hoja y el tipo; si choca con un componente nuestro, gana
   el nuestro.

⚠️ El commit que toque estos archivos necesita su bloque **«Ficha de pantalla»** en el mensaje, o el
hook `commit-msg` lo frena.

⚠️ Y desde `df3798c61` (`[EA.2.7]`, de Edgar) cada pantalla declara su **tipo** —de los siete de
[`docs/TIPOS_DE_PANTALLA.md`](../../TIPOS_DE_PANTALLA.md)— en `scripts/tipos-de-pantalla.json`,
verificable con `npm run check:tipo-pantalla`. Las dos pantallas que E11.4 toca están **las dos** en
`scripts/check-tipo-pantalla.deuda.json`, así que hoy no frenan; al tocarlas conviene declararles el
tipo y borrar su renglón de la deuda.

**Pruebas** · ⛔ Además de las de código: una **auditoría con la skill `auditoria-diseno`, hecha por
un agente NUEVO que no vio construir la pantalla**, sobre la pantalla **entera**. Es el único control
que cazó las tres afirmaciones falsas del 13+13, y es obligatorio antes de commitear.

**Criterio** · un documento con entrega parcial se puede completar desde la pantalla, sin tocar SQL,
y la auditoría del agente nuevo sale sin hallazgos de veracidad.

---

## 8. Lo que NO se midió, y se declara

1. **Cuántas veces ocurre de verdad.** El sistema impide registrar el segundo abono, así que los
   tres casos de §4 son un **piso**. NO MEDIDO: la frecuencia real. Se sabrá preguntando a Caja
   General, o midiendo después de E11.4.
2. ⛔⛔ **~~Por qué `caja_entrega_difiere` tiene cero filas.~~ MEDIDO el 2026-12-09, y ninguna de
   las dos causas que este anexo suponía era la correcta: el emisor es CÓDIGO MUERTO.**
   `empujarDescuadre` está definido en `cash-ledger.service.ts:3994` y **nadie lo llama** —el único
   resultado de buscarlo en todo el repo es su propia definición—, y `evaluarDescuadre` se **importa**
   en la línea 35 del mismo archivo y tampoco se usa. El `findingsSink` no tiene otro consumidor en
   ese servicio. O sea que **aunque Maat estuviera encendido no pasaría nada**: el comentario del
   código («es `@Optional()`: si Maat está apagado esto es un no-op») es cierto y a la vez irrelevante,
   y leerlo desvía del defecto real.
   *Cifra (prod, sólo lectura, 2026-12-09): de **1,476** pares documento–movimiento, **3** difieren por
   más de $5 y suman **$459,458.00 con impuestos** —$435,000 + $24,418 + $40, que cuadra exacto con los
   tres casos de §4— y **ninguno** levantó un hallazgo. `finance.findings` tiene 173,295 filas y **cero**
   de la familia `caja_*_difiere`; la familia sí puede escribir (`caja_conteo_corrido` tiene 3 filas del
   2026-10-20), así que el sink no es el culpable.*
   ⭐ **La prueba en verde no lo tapó, lo disfrazó**: `caja-lote.engine.spec.ts` prueba `evaluarDescuadre`
   como función pura y pasa — prueba la regla, no que alguien la invoque. Se abre **[LE.E11.0]**, que es
   anterior a E11 y no depende de ninguna de sus decisiones.
   ⛔⛔ **Y esto ya estaba escrito.** `FASE_LE_LIBRO_DE_EFECTIVO.md` línea 794 lo dice literal:
   *«Contar distinto de Kepler no levanta hallazgo: `empujarDescuadre` existe y nadie la llama»*. Quedó documentado, nadie lo frenó y
   nadie lo firmó, y entre tanto **$459,458.00 con impuestos** pasaron sin levantar un hallazgo. Es
   **la regla 21 exactamente** —una advertencia FRENA o se FIRMA, «quedó documentado» no existe— y
   **la regla 22**: la lección de su tema estaba escrita y no se heredó al construir encima.
3. **Qué hace `cashbook` con esto.** `[LE.6.12]` cruza los dos libros por documento. NO MEDIDO si la
   Ventanilla necesita el mismo modelo de saldo; hoy no registra nada (0 roles con
   `FINANCE_CAJA_VENTANILLA`), así que no es urgente, pero **es una pregunta abierta**, no un
   «no aplica».
4. **El caso inverso.** `CI-2026-00029` muestra que un movimiento puede cubrir más de un documento.
   Este anexo lo **marca** pero no lo resuelve: resolverlo requiere una tabla de aplicaciones
   (un movimiento → N documentos, con importe por liga), que es un cambio bastante mayor. Queda
   declarado como deuda con nombre, no como parte de E11.

---

## 9. Riesgos

| | Riesgo | Qué lo contiene |
|---|---|---|
| ⛔⛔ | **Vuelve la doble captura.** El índice es hoy la única protección, y E11.1 lo quita | E11.2 **va en la misma suelta**, con su prueba de concurrencia en verde y su versión rota en rojo. Si E11.2 no está lista, E11.1 **no se aplica** |
| ⛔ | **El autollenado captura solo lo que no ha llegado.** Si la bandeja ofreciera el saldo, el cron confirmaría los $435,000 restantes como si estuvieran en la caja | La bandeja **no se toca**: los parciales viven en una vista nueva que sólo una persona lee. Es la decisión de diseño central de este anexo |
| ⚠️ | **El documento no se puede leer** y el saldo sale `NULL` | Se declara `NULL` y se pinta como «no se pudo medir». Nunca se rotula «saldado» |
| ⚠️ | **Una compuerta nueva sin prueba negativa** | Regla 12: cada una se rompe a propósito una vez |

---

## 10. Lo decidido — D53 … D56, firmadas por Edgar el 2026-12-09

> **Edgar firmó las cuatro el 2026-12-09, como estaban recomendadas.** E11 queda desbloqueada;
> lo que sigue sin firma es el resto de LE (D41–D52).

| | Decisión | Lo firmado (Edgar, 2026-12-09) |
|---|---|---|
| **D53** | **¿Se abre el candado?** Quitar `ux_cash_ledger_origen_vivo` y permitir varias entregas por documento, reponiendo la protección con el candado de transacción + `saldo_visto` | **Sí.** Es la única forma de registrar lo que ya pasa. Pero **no se aplica sin E11.2 probado**: el índice y su reemplazo salen juntos |
| **D54** | **¿Se puede entregar de MÁS que el documento?** (el caso de los $24,418) | **Sí, se permite y se marca.** Rechazar chocaría con «nunca rechaza efectivo», que ya es decisión tuya. Se guarda, se rotula «cubre $X más que su documento» y queda a la vista |
| **D55** | **¿Con cuánta diferencia se da por saldado un documento?** | **$5.** Cubre los 16 casos de centavos y el de $40 queda marcado, que es lo correcto: $40 no son centavos |
| **D56** | **¿Quién puede ligar una entrega parcial?** ¿El mismo permiso de captura, o uno nuevo? | **El mismo.** Quien recibe el dinero es quien lo captura; un permiso nuevo agrega una puerta sin agregar control, y la regla 20 pediría repartirlo |

---

## 11. Bitácora

| Fecha | Qué |
|---|---|
| 2026-12-07 | Edgar reporta el caso desde el Cuadre 3 vías. Se mide contra prod: las cuatro capas, los 1,412 pares, los 3 casos, el desglose de billetes de `CI-2026-00709` y los cero hallazgos. Se escribe este anexo. **Pendiente: D53–D56.** |
| 2026-12-09 | **Edgar firma D53, D54, D55 y D56 como estaban recomendadas** («firmo D53-D56 como recomiendas»). Queda asumido lo que la firma de D53 cuesta: al abrir `ux_cash_ledger_origen_vivo` se retira la protección contra la doble captura, y por eso **el índice no se abre hasta que E11.2 esté probado** — salen en la misma migración. E11 pasa de propuesta a trabajo abierto. |
| 2026-12-09 | **Medido el hueco de los hallazgos, y el diagnóstico de §8.2 era equivocado**: no es el sink, es que `empujarDescuadre` **no lo llama nadie**. $459,458.00 con impuestos en 3 diferencias que nunca levantaron un hallazgo, sobre 1,476 pares. Se abre **[LE.E11.0]**. |
