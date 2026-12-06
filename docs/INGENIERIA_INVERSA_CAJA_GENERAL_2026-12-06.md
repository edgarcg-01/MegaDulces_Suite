# Caja General por dentro — ingeniería inversa de `/finanzas/caja-general`

> **Pedido de Edgar, 2026-12-06:** *«investiga nuestro sistema actual: /finanzas/caja-general»*,
> *«aplicando investigación e ingeniería inversa»*.
>
> **Nivel de evidencia: B (base de datos) + C (fuente).** Todo lo numérico sale de consultas de
> **sólo lectura** contra `pg-prod` el 2026-12-06: host `192.168.0.222:5434`, base `railway`,
> **`system_identifier 7688376744939610156`** (prod VIVA, no Railway), conectado como el usuario
> `edgar` —**no** como `postgres`—, así que el RLS estaba aplicando. Lo estructural, de leer el
> código del repo.
>
> ⛔ **No se midió en la pantalla viva (nivel A).** Nada de este documento afirma cómo se ve la
> interfaz, cuánto tarda ni qué entiende quien la usa.
>
> **La lente con la que se juzga** está documentada aparte, con sus fuentes:
> [`REFERENCIA_VENTANILLA_BANCARIA.md`](REFERENCIA_VENTANILLA_BANCARIA.md). El veredicto sobre la
> seguridad del dinero en el libro viejo lo dio [`AUDITORIA_CAJA_LENTE_BANCARIA_2026-12-04.md`](AUDITORIA_CAJA_LENTE_BANCARIA_2026-12-04.md);
> **este documento no lo repite**: agrega lo que esa auditoría no vio, que es el sistema completo.
>
> ⭐ **Qué se hizo con esto:** las irregularidades medidas acá quedaron catalogadas, clasificadas por
> tiempo y con su mecanismo en [el registro único de irregularidades](IMPLEMENTACION/FASES/FASE_LE_ANEXO_REGISTRO_DE_IRREGULARIDADES_2026-12-06.md),
> anexo del plan v3 de LE.

---

## Índice

| § | Sección |
|---|---|
| 1 | El veredicto, en una línea |
| 2 | ⭐⭐ El hallazgo central: hay DOS libros en prod |
| 3 | Lo que ya está bien, y es más de lo esperado |
| 4 | Lo que falta, por orden de gravedad |
| 5 | La estructura del código |
| 6 | Contraste contra la lente bancaria |
| 7 | Qué haría falta, en orden de lo que más protege |
| 8 | Lo que NO se midió |
| 9 | Cómo reproducir estas cifras |

---

## 1. El veredicto, en una línea

**No hay que construir el sistema bancario: ya está construido, cuadra, y está apagado.**
El motor de partida doble (`cashbook`) tiene 960 asientos con **descuadre cero**, pero su jornada
lleva **40 días abierta**, sus tablas de control están **vacías** y la cuenta de la caja real
(`CAJA_MXN`) **nunca recibió un asiento**. Mientras tanto, el libro viejo —de partida simple— sigue
recibiendo **246 movimientos por semana**.

---

## 2. ⭐⭐ El hallazgo central: hay DOS libros en prod

Conviven dos implementaciones del mismo dominio, en dos schemas distintos:

| | `finance.cash_ledger` (viejo) | `cashbook.*` (nuevo, LE) |
|---|---|---|
| **Modelo** | Partida **simple** | Partida **doble** |
| **Volumen** | 1,876 movimientos | 960 asientos · 1,906 renglones · 1,851 piezas |
| **Signo del dinero** | `CHECK (monto > 0)` + `tipo` de texto | `amount_minor bigint` con signo (centavos enteros) |
| **Reversa** | cancelación sobre la misma fila | `reverses_entry_id` → **apunta al original** |
| **Lote del día** | `cash_ledger_cuts` (47 cortes) | `business_days` (1 jornada) |
| **Cuentas** | `kepler_cuenta` / `kepler_concepto` (texto) | `accounts`: 26, con `class` y `holder_kind` |
| **Actividad** | **246 movimientos en 7 días** | **detenido desde el 27-oct** |
| **Último dato** | 2026-12-05 13:52 | jornada del 2026-10-27, sin cerrar |

### 2.1 El motor nuevo cuadra — verificado de forma independiente

No se tomó la palabra del sistema. Se sumó `amount_minor` por asiento sobre los 960:

```
asientos_revisados = 960
asientos_DESCUADRADOS = 0
descuadre_total_centavos = 0
```

Y, por separado, la vista que el propio motor publica (`cashbook.v_descuadre_interno`) devuelve
**cero filas**. **Dos testigos que coinciden.** La partida doble de `cashbook` es real, no declarativa.

⭐ Esto es exactamente lo que la auditoría del 2026-12-04 encontró **ausente** en `cash_ledger`
(«1,812 montos positivos, 0 negativos, cero contrapartida»). La conclusión de aquel documento sigue
siendo correcta para el libro que audita; lo que faltaba saber es que **el libro correcto ya existe
al lado**.

### 2.2 Las 26 cuentas, y la que falta

Clases presentes: `sistema`, `fisica`, `contrapartida`, `por_rendir`, `puente`, `transito`.

| Cuenta | Saldo | Lectura |
|---|---:|---|
| `SUSPENSO_MXN` | **$5,601,320.00** | 🔴 dinero sin destino conocido |
| `COBRANZA_KEPLER` | −$8,324,099.37 | contrapartida del reconocimiento |
| `POR_RENDIR:RUTA:503` | $927,085.03 | la mayor de las rutas |
| `POR_RENDIR:PLAZA:CANINDO` | −$878,740.00 | 🟡 **negativo**: rindió más de lo cargado, o falta el cargo |
| `POR_RENDIR:VECINAL` | −$410,810.00 | 🟡 mismo caso |
| `BOVEDA_CAOS` | $21,160.00 | 491 renglones: es la cuenta más movida |
| **`CAJA_MXN`** | **$0.00**, `last_seq = 0` | 🔴 **la caja real nunca recibió un asiento** |
| `CAJA_USD`, `CAJA_DOC`, `PUENTE_*`, `TRANSITO_BANCO`, `APERTURA_*` | $0.00 | sin estrenar |

⭐⭐ **`CAJA_MXN` en `last_seq = 0` es el dato que lo explica todo**: los 960 asientos mueven rutas,
bóveda y suspenso — **no el cajón**. El motor está encendido y conectado a la cobranza de rutas,
pero **no a Caja General**. Por eso puede cuadrar perfecto y no servir todavía para lo que nombra.

---

## 3. Lo que ya está bien, y es más de lo esperado

La defensa vive **en la base de datos**, no en el service. Es la forma correcta: no depende de que
la aplicación se porte bien, ni de que el próximo endpoint se acuerde.

Sobre `finance.cash_ledger`: **7 triggers**, **12 CHECK**, **11 índices**, y **RLS activo y forzado
con política** en las cinco tablas de caja (`cash_ledger`, `cash_ledger_cuts`, `cash_arqueos`,
`cash_ledger_cut_denominations`, `caos_retiro_custodia`).

| Defensa | Qué impone | Por qué es buena |
|---|---|---|
| `cash_ledger_congelado` | Con el corte fuera de borrador, congela **sólo** los campos que mueven el número (importe, tipo, cuenta, fecha, corte) | Deja pasar firma, documento y glosa **porque pueden llegar tarde**. Es criterio fino, no un candado bruto |
| `cash_ledger_folio_no_desaparece` | Formato `C[GID]-AAAA-NNNNN`; no se borra, no cambia de número; para apartarlo **primero se cancela con motivo** | Serie íntegra. **Medido: 0 huecos** |
| `cash_ledger_no_entra_a_corte_firmado` | Un corte cerrado no recibe movimientos: *«Lo que llega tarde va al día abierto»* | Idéntico al banco |
| `cash_ledger_un_solo_libro` | Toma `finance.caja_documento_lock(...)` por documento antes de decidir | **Defensa de concurrencia real**, no un `SELECT` previo. Lleva `SET search_path TO 'pg_catalog'` (blindaje contra search-path hijacking) |
| `caja_exige_llave` | Valida el permiso **en la base**; textual: *«en la caja el superadmin no cuenta (D23)»* | Más estricto que lo habitual: el admin no se salta la llave |
| `cut_doble_llave_chk` | `authorized_by <> closed_by` | ⭐ **Segregación de funciones impuesta como constraint** |
| `cut_observa_ajeno_chk` | `observed_by <> closed_by` | Quien observa no es quien cerró |
| `cut_aritmetica_chk` | `diferencia = contado - esperado` | La aritmética del arqueo no se puede falsear |
| `cut_cerrado_completo_chk` | O trae esperado+contado+diferencia, **o** declara `sin_medir_motivo` (≥10 car.) | ⭐ «Lo que no se midió se DECLARA», como CHECK |
| `cash_cut_fondo_coherente_chk` | El fondo inicial debe decir **de dónde salió**: `cierre_anterior`, `contado` o `sin_medir` | ⭐ Procedencia del dato en un constraint |
| `ux_cash_cut_abierto` | Índice único parcial `(tenant, sucursal) WHERE estado='borrador'` | ⭐ **Un solo corte abierto por sucursal**: es el *teller batch* del banco |
| `ux_cash_cut_sucursal_fecha` | `UNIQUE (tenant, sucursal, fecha)` | *«only once for the posting date»*, cumplido |
| `ux_cash_ledger_client_uuid` | Único por uuid que manda el cliente | **Idempotencia**: mata el doble submit |
| `ux_cash_ledger_origen_vivo` | Único `(origen_tipo, origen_ref)` entre los vivos | Un documento de origen **no entra dos veces** |
| `cash_ledger_clasificacion_chk` | O clasificás cuenta y concepto, **o** escribís el motivo (≥5 car.) | La misma regla de declarar, aplicada al dato |

**Denominaciones:** `cash_ledger_denominations` tiene 7,853 filas que cubren **1,608 de 1,876
movimientos (85.7 %)**. El sistema sí guarda el vector por denominación, no sólo el total.

---

## 4. Lo que falta, por orden de gravedad

### 4.1 🔴 Las tablas de control de `cashbook` están VACÍAS

El esqueleto bancario está construido; **las reglas nunca se cargaron**:

| Tabla | Filas | Para qué existe |
|---|---:|---|
| `drawer_limits` | **0** | Límites del cajón |
| `authorization_rules` | **0** | Maker-checker: qué exige aprobación |
| `withdrawal_orders` | **0** | ⛔ ADR-112: *«ninguna salida sin orden»* |
| `counts` / `count_pieces` | **0** | Conteos |
| `machine_users` | **0** | Usuarios de máquina |
| `denominations` | 19 | ✔ lo único cargado |

**ADR-112 exige que ninguna salida ocurra sin orden, y hay cero órdenes.** La regla está escrita en
un ADR y su tabla está vacía: hoy no la impone nada.

### 4.2 🔴 La jornada lleva 40 días abierta

Una sola fila en `cashbook.business_days`:

```
business_date = 2026-10-27   state = abierta
opened_at     = 2026-10-27 13:44:56
closed_at = NULL   closed_by = NULL   authorized_by = NULL
closing_seq = NULL   closing_hash = NULL
```

El sello de cierre (`closing_seq`, `closing_hash`) **nunca se ejerció**. En un banco, un lote sin
cerrar 40 días es hallazgo de examen por sí solo: mientras el lote está abierto, nada queda firme.

### 4.3 🔴 $5,601,320.00 en SUSPENSO

`SUSPENSO_MXN` acumula **$5.6 M** en 228 renglones. Una cuenta de suspenso es, por definición,
dinero que entró **sin saber a dónde va**. En banca su saldo se mira diario y se vacía; acá crece
sin destinatario. No es un error de cuadre —el libro cuadra— es dinero **sin explicación asignada**.

### 4.4 🔴 45 personas pueden autorizar un corte; cero lo han hecho

- **47 cortes, los 47 en estado `cerrado`. `autorizados = 0`.** Nunca, ni una vez.
- `observados = 0`. `recontados = 2`. `sin_medir = 2`. Cierran **2 personas distintas**.
- El endpoint existe (`POST cortes/:id/autorizar`) y **jamás se llamó**.

Y el reparto de llaves no guarda relación con el oficio:

| Llave | Roles | Personas |
|---|---:|---:|
| `FINANCE_CAJA_VER` | 12 | **48** |
| `FINANCE_CAJA_GESTIONAR` | 11 | **45** |
| `FINANCE_CAJA_AUTORIZAR` | 11 | **45** |
| `FINANCE_CAJA_VENTANILLA` | **0** | **0** |

Entre los 45 que pueden **registrar y cancelar** movimientos de Caja General hay **12 surtidores**
(`angel_cisneros`, `felix_herrera`, `jose_rendon`, `martin_tapia`…) y **3 de marketing**
(`edgar_luna`, `fer_zambrano`, `rodrigo_ortiz`). Los mismos pueden **autorizar**.

⭐⭐ Contra eso, **2 personas hacen el 95 % del trabajo**: `carmen_rodriguez` (1,336 movimientos) y
`mayra_gutierrez` (437), de 1,876. **45 llaves repartidas, 2 en uso.** La superficie de riesgo es
veintidós veces la que el trabajo necesita, y `cut_doble_llave_chk` —que es buena— no sirve de nada
si el segundo par de ojos puede ser un surtidor.

### 4.5 🟡 La Ventanilla existe, está desplegada y no la ve nadie

`FINANCE_CAJA_VENTANILLA` está en **0 roles**. La ruta la selecciona así
([`app.routes.ts:775`](../apps/view/src/app/app.routes.ts)):

```ts
path: 'caja-general',
canMatch: [trabajaEnVentanilla],      // sin la llave, la ruta NO coincide
loadComponent: () => import('./.../finanzas-caja-ventanilla.component')
```

Como es `canMatch` y no `canActivate`, sin la llave **la ruta no coincide y todos caen a Captura**
— sin error, sin aviso, sin rastro. Son **86 KB de componente** (y 40 KB de spec) desplegados e
inalcanzables. Es la **regla 20** del repo en vivo: el permiso está en el enum, no repartido.

### 4.6 🟡 Los 25 hallazgos abiertos son todos de PERMISO

```
source = permiso   state = abierto   cuantos = 25   pesos = $0.00
desde 2026-10-27   hasta 2026-12-01
```

El motor viene levantando hallazgos **de permiso** desde el día que se abrió la jornada, **ninguno
cerrado**, todos en cero pesos. Concuerda con §4.1 y §4.5: las reglas de autorización están vacías y
la llave de ventanilla no está repartida. **El motor está pidiendo permisos que nadie le dio.**

### 4.7 🟡 La cola externa está trabada por 3 cobros con fecha futura

```
source = kepler   state = pendiente   cuantos = 3
reason = "el cobro viene con fecha en el futuro: se corrige en el origen (la ruta),
          no en el libro"
```

El diagnóstico del propio sistema es correcto y está bien escrito — pero lleva **desde el 5-dic**
sin que nadie lo atienda, y el carril no avanza por tres renglones mal tecleados en una ruta.

### 4.8 🟡 Detalles que invitan a lo contrario de lo que el sistema quiere

- **`cash_ledger_corte_fk` es `ON DELETE SET NULL`**: borrar un corte **desata sus movimientos** en
  lugar de impedirlo. Los triggers lo cubren por otro lado, pero la FK sola dice lo opuesto.
  Debería ser `RESTRICT`.
- **5 movimientos fuera de todo cierre**, por **$156,285.00**, del 25-sep al 10-dic.
- **1 movimiento con fecha futura** (2026-12-10), de `superoot`.
- **Firmas:** 112 de 1,211 gastos firmados (**9.2 %**); de los 665 ingresos, **0**.
- **Bóveda sin contar**: `caos_conteos_fisicos` = **0 filas** en toda su historia;
  `caos_retiro_custodia` = 0.

---

## 5. La estructura del código

| Pieza | Medida |
|---|---|
| `finanzas-caja-general.component.ts` | **9,976 líneas · 628 KB · un archivo**, 132 signals, ~157 métodos, template inline |
| su `.spec.ts` | 384 KB |
| `finanzas-caja-ventanilla.component.ts` | 87 KB (inalcanzable, §4.5) |
| `cash-ledger.service.ts` | 274 KB |
| `cash-cut.service.ts` | 167 KB |
| `caja-general.service.ts` | 115 KB |
| `libs/finance/src/lib/caja/` | **134 archivos** |
| Endpoints de escritura | 25 `@Post/@Patch/@Delete` |

⚠️ **Un componente de 10 mil líneas no es un problema de estilo: es el síntoma del §6.** El motor de
ventanilla de un core bancario es genérico y cada operación es **una fila de catálogo**
(`function_code`, con su plantilla de asiento y sus banderas). Acá cada operación de negocio abrió
su propio camino en el componente y en el service, y por eso crecen juntos y sin techo.

---

## 6. Contraste contra la lente bancaria

Punto por punto contra [`REFERENCIA_VENTANILLA_BANCARIA.md`](REFERENCIA_VENTANILLA_BANCARIA.md) §13:

| Patrón bancario | `cash_ledger` (opera) | `cashbook` (apagado) |
|---|---|---|
| Libro append-only, saldo derivado | 🟡 inmutable por trigger, pero el saldo se arrastra en el corte | ✅ `v_saldos` sobre `entry_lines` |
| Partida doble con suma cero | ❌ `monto > 0` + tipo de texto | ✅ **verificado: 0 descuadre en 960** |
| Custodia como entidad con cuenta propia | ❌ `sucursal` de texto | ✅ `accounts` con `class` y `holder_kind` |
| Lote por `posting date`, uno por día | ✅ `ux_cash_cut_sucursal_fecha` + `ux_cash_cut_abierto` | 🔴 existe y lleva 40 días sin cerrar |
| Sello del período cerrado | ✅ `cash_ledger_congelado` | 🔴 `closing_hash` sin estrenar |
| Reversa que apunta al original | 🟡 cancelación con motivo, no contra-asiento | ✅ `reverses_entry_id` |
| GL puente para lo prometido-no-entregado | ❌ no existe | 🟡 `PUENTE_*` y `TRANSITO_BANCO` en $0.00 |
| Descuadre asentado a cuenta de faltantes | ❌ `diferencia` es un campo del corte | 🟡 `findings` existe; 25 abiertos, todos de permiso |
| Límites de cajón | ❌ | 🔴 `drawer_limits` **vacía** |
| Maker-checker | 🟡 `cut_doble_llave_chk` ✔ pero **0 de 47 autorizados** | 🔴 `authorization_rules` **vacía** |
| Denominaciones como vector | ✅ 85.7 % de cobertura | ✅ 19 denominaciones + `entry_pieces` |
| Idempotencia / anti doble cobro | ✅ dos índices únicos + lock por documento | ✅ `seq_counters` |
| Catálogo de operaciones (`function_code`) | ❌ cada operación su camino | ❌ |
| Conteo sorpresa por un tercero | ❌ 0 de 23 arqueos; bóveda nunca contada | 🔴 `counts` **vacía** |

**Dos columnas, y ninguna completa.** Lo bueno está repartido entre un libro que opera sin partida
doble y uno con partida doble que no opera.

---

## 7. Qué haría falta, en orden de lo que más protege

1. **Recortar las llaves a quien opera.** 45 personas con `GESTIONAR` y `AUTORIZAR` —incluidos 12
   surtidores y 3 de marketing— para un trabajo que hacen 2. Es el cambio más barato y el que más
   reduce la superficie. Sin esto, `cut_doble_llave_chk` es decorativo.
2. **Hacer que alguien autorice.** 0 de 47. El endpoint existe. Mientras nadie firme, el segundo par
   de ojos no existe aunque la base lo exija.
3. **Cerrar la jornada del 27-oct** y estrenar `closing_hash`. Un lote abierto 40 días no deja nada
   firme detrás.
4. **Cargar las tablas que están en cero**: `drawer_limits`, `authorization_rules` y sobre todo
   `withdrawal_orders` — sin ella, *«ninguna salida sin orden»* no lo impone nadie.
5. **Explicar los $5.6 M de SUSPENSO**, renglón por renglón. Es el saldo que un examinador miraría
   primero.
6. **Conectar `CAJA_MXN`.** Mientras su `last_seq` sea 0, el motor no habla de Caja General.
7. **Atender los 3 de la cola y los 25 hallazgos de permiso.** El sistema ya dijo qué le falta, con
   su razón escrita; nadie la está leyendo.
8. **Cambiar la FK del corte a `RESTRICT`** y cerrar los 5 movimientos fuera de cierre.

---

## 8. Lo que NO se midió

Se declara, no se estima.

- **La pantalla viva (nivel A).** No se abrió `/finanzas/caja-general`. Nada acá dice cómo se ve,
  cuánto tarda, ni si se entiende.
- **Dónde corre el proceso de Caja General.** Hay una nota previa que dice «en la laptop con pm2, no
  en `md`»; **no se volvió a verificar hoy** y no debe darse por vigente.
- **El detalle de los 25 hallazgos** más allá de su origen (`permiso`), estado y monto ($0.00).
- **Si los «por rendir» negativos son defecto o cargo faltante**: −$878,740.00 en plaza canindo y
  −$410,810.00 en vecinal quedaron identificados, **no diagnosticados**.
- **El código de los 2 triggers restantes** (`caos_libro_retira_atribucion`, `log_master_data_change`)
  y de las vistas de `cashbook`.
- **Nada de esto prueba que haya ocurrido un faltante.** No se buscó, y no se encontró indicio
  alguno. Lo que se midió es **qué defiende el sistema y qué no**.

---

## 9. Cómo reproducir estas cifras

Sólo lectura, sin tocar nada. El `.env` de la máquina de desarrollo apunta a **prod viva**: antes de
correr algo que lo lea, imprimí el **host** (nunca la URL: lleva credenciales) y el
**`system_identifier`** — las dos bases se llaman `railway`.

```sql
-- ¿Cuadra la partida doble? (debe dar 0 descuadrados, 0 centavos)
SELECT count(*) AS asientos, count(*) FILTER (WHERE suma <> 0) AS descuadrados,
       COALESCE(sum(abs(suma)),0) AS centavos
  FROM (SELECT entry_id, sum(amount_minor) AS suma
          FROM cashbook.entry_lines GROUP BY entry_id) s;

-- ¿La jornada sigue abierta?
SELECT business_date, state, opened_at, closed_at, closing_hash FROM cashbook.business_days;

-- Las tablas de control que deberían tener reglas
SELECT (SELECT count(*) FROM cashbook.drawer_limits)       AS limites,
       (SELECT count(*) FROM cashbook.authorization_rules) AS reglas,
       (SELECT count(*) FROM cashbook.withdrawal_orders)   AS ordenes,
       (SELECT count(*) FROM cashbook.counts)              AS conteos;

-- ¿Alguien autorizó un corte alguna vez?
SELECT count(*) AS cortes, count(authorized_by) AS autorizados FROM finance.cash_ledger_cuts;

-- Personas por llave de caja (lo que importa, no los roles)
SELECT k AS llave, count(DISTINCT u.id) AS personas
  FROM identity.users u JOIN identity.role_permissions rp ON rp.role_name = u.role_name,
       unnest(ARRAY['FINANCE_CAJA_VER','FINANCE_CAJA_GESTIONAR',
                    'FINANCE_CAJA_AUTORIZAR','FINANCE_CAJA_VENTANILLA']) k
 WHERE (rp.permissions -> k) IS NOT NULL GROUP BY k ORDER BY k;
```

⚠️ Nota de método: estas consultas se corrieron como el usuario `edgar`, **no** como `postgres`.
Correrlas como superusuario **absuelve en vez de probar**, porque el RLS deja de aplicar.

---

*Medido y escrito el 2026-12-06 contra prod en sólo lectura, `system_identifier 7688376744939610156`.*
