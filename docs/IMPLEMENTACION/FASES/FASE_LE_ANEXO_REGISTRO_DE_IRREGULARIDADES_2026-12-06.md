<!-- INDICE-AUTO:INICIO -->

> **Índice navegable** — 47 KB, 728 líneas, 29 secciones.
> ⛔ **No intentes leer este archivo entero: no cabe en una ventana de contexto.**
> Buscá tu tema acá y leé sólo ese tramo: `sed -n 'DESDE,HASTAp' docs/IMPLEMENTACION/FASES/FASE_LE_ANEXO_REGISTRO_DE_IRREGULARIDADES_2026-12-06.md`.
> Lo genera `npm run docs:indices` — no lo edites a mano.

| Desde | Hasta | KB | Sección |
|---:|---:|---:|---|
| 41 | 94 | 3 | LE · Anexo — el registro único de irregularidades (pasadas, actuales y futuras) |
| 95 | 116 | 1 | 1. Lo primero: el problema se agranda mientras espera |
| 117 | 134 | 1 | 2. Qué es una «irregularidad», con precisión |
| 135 | 138 | 1 | 3. El catálogo de irregularidades, clasificado por tiempo |
| 139 | 150 | 1 | 3.1 🔴 PASADAS — ya ocurrieron; se acotan, no se previenen |
| 151 | 169 | 2 | 3.2 🔴 ACTUALES — están pasando hoy |
| 170 | 194 | 2 | 3.3 🟡 FUTURAS — volverán a ocurrir si la estructura no cambia |
| 195 | 196 | 1 | 4. ⭐ La ingeniería detrás |
| 197 | 224 | 1 | 4.1 La decisión de fondo: ¿invariante o hallazgo? |
| 225 | 263 | 2 | 4.2 La bandeja única: una tabla, no ocho |
| 264 | 281 | 1 | 4.3 El dueño se deriva, no se asigna |
| 282 | 311 | 1 | 4.4 Detección por evento, nunca por barrido |
| 312 | 329 | 1 | 4.5 La tasa, no sólo el saldo |
| 330 | 366 | 2 | 4.6 El catálogo de operaciones: lo que frena el crecimiento del código |
| 367 | 421 | 3 | 4.7 ⭐⭐ El supervisor automático ya existe: es el hardware |
| 422 | 445 | 1 | 4.8 El Suspenso ya está explicado: es la bóveda sin aplicar |
| 446 | 594 | 10 | 4.9 ⭐⭐ ¿Puede NINGÚN egreso de CAOS salir sin que el sistema lo permita? |
| 595 | 613 | 1 | 4.10 Cómo se prueba que esto funciona |
| 614 | 615 | 1 | 5. Los items |
| 616 | 622 | 1 | C0 · Dato |
| 623 | 629 | 1 | C1 · Dominio |
| 630 | 645 | 1 | C2 · API y base |
| 646 | 666 | 1 | 6. El orden, y por qué |
| 667 | 680 | 1 | 7. Qué NO incluye |
| 681 | 699 | 4 | 8. Decisiones que necesitan firma del PM |
| 700 | 714 | 1 | 9. Riesgos y bloqueos |
| 715 | 743 | 2 | 10. Lo que NO se midió |
| 744 | 755 | 1 | 11. Definición de Terminado |
| 756 | 769 | 2 | 12. Bitácora |

<!-- INDICE-AUTO:FIN -->
# LE · Anexo — el registro único de irregularidades (pasadas, actuales y futuras)

> **Pedido de Edgar, 2026-12-06:** *«analicemos todas las documentaciones generadas en esta sesión y
> generemos un sistema adecuado y profesional para cubrir todas las irregularidades actuales,
> pasadas y futuras… analices cuáles son estas y además me expliques la ingeniería que va llevar
> este proceso por detrás»*.
>
> **Qué agrega sobre lo que ya existe.** No reemplaza al
> [plan v3](FASE_LE_PLAN_V3_EL_MOTOR_SE_SUPERVISA_SOLO_2026-12-04.md) —lo **respeta entero**,
> incluida la derogación del supervisor humano (D42)— y no repite su tabla F1–F17. Aporta tres cosas
> que v3 no tiene: **(1)** el catálogo de irregularidades **clasificado por tiempo**, porque pasado,
> presente y futuro **se cubren con mecanismos distintos**; **(2)** el alcance de la bandeja de
> hallazgos a los **dos libros**, no sólo al nuevo; **(3)** el **catálogo de operaciones**, que es lo
> que hoy hace crecer el código sin techo.
>
> **Fuentes de esta sesión:** [`REFERENCIA_VENTANILLA_BANCARIA.md`](../../REFERENCIA_VENTANILLA_BANCARIA.md)
> (la lente bancaria, con fuentes) · [`INGENIERIA_INVERSA_CAJA_GENERAL_2026-12-06.md`](../../INGENIERIA_INVERSA_CAJA_GENERAL_2026-12-06.md)
> (el sistema medido hoy) · [`AUDITORIA_CAJA_LENTE_BANCARIA_2026-12-04.md`](../../AUDITORIA_CAJA_LENTE_BANCARIA_2026-12-04.md)
> (la seguridad del dinero en el libro viejo) · [`CAOS_CASH_SYSTEM.md`](../../CAOS_CASH_SYSTEM.md)
> (qué es la bóveda).
>
> ⛔⛔ **Dos consideraciones de Edgar del 2026-12-06 que gobiernan este anexo:**
> **(1) el «banco» con el que se cuenta es CAOS** — la caja fuerte inteligente `AST700`, que es la
> bóveda real del modelo (§4.7); **(2) no hay supervisor de esta caja y no lo va a haber**: todo lo
> que se proponga acá tiene que **supervisarse solo**. Ninguna pieza de este anexo pide que alguien
> mire algo todos los días.

```
OBJETIVO: que toda irregularidad de caja tenga UN lugar donde nace, un dueño derivado y un
          cierre con su asiento — y que la que se puede hacer imposible, se vuelva imposible.

MÉTRICA (medida el 2026-12-06 contra pg-prod sólo lectura, system_identifier 7688376744939610156)
  (a) irregularidades con registro formal      HOY 25 de ~40 detectables (sólo tipo «permiso»,
                                               sólo del libro nuevo)            META 100 %
  (b) hallazgos con dueño                      HOY 0 de 25                      META 100 %
  (c) libros cubiertos por la bandeja          HOY 1 de 2 (cashbook sí, cash_ledger no)  META 2
  (d) irregularidades PASADAS con horizonte    HOY 0 declaradas                 META todas, con
      declarado                                                                  monto y fecha de corte
  (e) operaciones de caja en catálogo          HOY 0 (cada una cableada)        META las de C0
  (f) retiros de bóveda con aprobación         HOY 0 de 565 ($24.6 M; el mayor  META 100 %
                                                   $1,014,000.00, sin tope)
  (g) el testigo (caos-live) sin latir         HOY 23.5 h, sin destinatario     META alarma < 2 h

CAPA TOPE: C2 (el motor y la base). ⛔ Ninguna pantalla nueva — regla heredada de v3 §5.4.
ÁREA:      Finanzas
DUEÑO:     ⛔ sin asignar — del PM (hereda D41 de v3)
ESTADO:    ⬜ propuesto. Ninguna pieza existe.
```

> **Unidad de todas las cifras de dinero:** efectivo movido, **impuestos incluidos**. Es dinero que
> entró o salió de una caja, nunca una base gravable.

---

## 1. Lo primero: el problema se agranda mientras espera

El plan v3 se midió el 2026-12-04. Volví a medir **lo mismo** el 2026-12-06, con dos días de
diferencia:

| Métrica | v3 (4-dic) | Hoy (6-dic) | Δ en 2 días |
|---|---:|---:|---|
| **Saldo en Suspenso** | $5,453,170.00 | **$5,601,320.00** | **+$148,150.00** |
| Asientos en el libro nuevo | 834 | **960** | +126 |
| Cortes cerrados | 45 | **47** | +2 |
| Cortes **autorizados** | 0 | **0** | — |
| Días del libro nuevo cerrados | 0 | **0** | — |
| Días que lleva abierta la jornada | 38 | **40** | +2 |
| Hallazgos abiertos sin dueño | 25 | **25** | — |
| `CAJA_MXN` | $0.00 | **$0.00** | — |

⭐⭐ **Lo único que se mueve es lo que no debería.** El motor sigue escribiendo (+126 asientos) y el
Suspenso **crece a ≈$74,000 por día**, mientras los cinco indicadores que deberían moverse llevan
40 días clavados. Un plan ⬜ sin dueño no es neutral: **cuesta medido**.

---

## 2. Qué es una «irregularidad», con precisión

Hoy la palabra tapa cuatro cosas distintas que **se arreglan de forma distinta**. Separarlas es la
mitad del diseño:

| Clase | Qué es | Cómo se cubre | Ejemplo medido |
|---|---|---|---|
| **Imposible** | No debería poder ocurrir nunca | **Invariante en la base**: constraint o trigger. No se detecta: se impide | `monto > 0`; `authorized_by <> closed_by` |
| **Detectable** | Puede ocurrir y el sistema puede verla sola, contra un testigo | **Hallazgo**: nace por evento, con dueño y monto | Suspenso con saldo al cierre |
| **Declarable** | No se puede probar con lo que hay | **Se declara** (ADR-056): `unknown`, `measured:false` | Lo anterior al 21-oct |
| **Heredada** | Ya ocurrió y no se puede deshacer | **Saneamiento con horizonte**: se acota, se cuantifica y se cierra con fecha | Los 47 cortes sin autorizar |

⛔ **El error de diseño que hay que evitar** es tratar las cuatro igual. Un constraint sobre algo
heredado **bloquea la operación** (la fila vieja ya viola la regla). Un hallazgo sobre algo
imposible es ruido. Y declarar lo que sí se podía medir es rendirse antes de tiempo.

---

## 3. El catálogo de irregularidades, clasificado por tiempo

Todo lo que sigue está **medido**, con su fuente. La columna «clase» usa §2.

### 3.1 🔴 PASADAS — ya ocurrieron; se acotan, no se previenen

| # | Irregularidad | Medida | Clase | Qué se puede hacer |
|---|---|---|---|---|
| P1 | **47 cortes cerrados, 0 autorizados**, nunca | 0 de 47 | Heredada | Horizonte: se declaran «cerrados sin veredicto» y el veredicto del motor (v3 `LE.S.3`) arranca **desde una fecha**, no hacia atrás |
| P2 | **La bóveda nunca se contó** | `caos_conteos_fisicos` = **0 filas** en toda su historia | Heredada | Un primer conteo **fija el punto de partida**; lo anterior no es auditable y se dice |
| P3 | **Lo anterior al 21-oct no es auditable** | 225 movimientos · $3,108,326.25 | Declarable | Ya declarado en v3 (F17). **No se arregla** |
| P4 | **5 movimientos fuera de todo cierre** | $156,285.00, del 25-sep al 10-dic | Heredada | Entran a la jornada abierta con marca de regularización |
| P5 | **0 de 665 ingresos con firma**; 112 de 1,211 gastos (9.2 %) | medido hoy | Heredada | Horizonte: la firma se exige **desde** una fecha; lo viejo queda declarado |
| P6 | **25 hallazgos de permiso abiertos**, del 27-oct al 1-dic, ninguno con dueño | $0.00 | Heredada + Actual | Se reparten (v3 D47) y se cierran uno por uno |
| P7 | **$5.6 M en Suspenso** | $5,601,320.00 | Heredada + **creciendo** | Es consecuencia de P4/F11/F13; **hay que explicarlo renglón por renglón**, no sólo frenarlo |

### 3.2 🔴 ACTUALES — están pasando hoy

| # | Irregularidad | Medida | Clase | Mecanismo |
|---|---|---|---|---|
| A1 | **La jornada lleva 40 días abierta**; `closing_hash` sin estrenar | 1 fila en `business_days` | Detectable | v3 `LE.S.1` + `LE.S.8` |
| A2 | **`CAJA_MXN` nunca recibió un asiento** | `last_seq = 0` | Detectable | v3 tramo 1 |
| A3 | **Las tablas de control están vacías** | `drawer_limits` 0 · `authorization_rules` 0 · `withdrawal_orders` 0 · `counts` 0 | Detectable | **Nuevo: `LE.R.5`** — una regla sin filas es una regla apagada, y hoy nada lo dice |
| A4 | **ADR-112 exige «ninguna salida sin orden» y hay 0 órdenes** | 0 filas | Detectable | `LE.R.5` |
| A5 | **45 personas con `GESTIONAR` y 45 con `AUTORIZAR`**, para un trabajo que hacen **2** (95 % de 1,876 movimientos) | incluye **12 surtidores** y **3 de marketing** | Detectable | **Nuevo: `LE.R.6`** |
| A6 | **`FINANCE_CAJA_VENTANILLA` en 0 roles**: la Ventanilla está desplegada e inalcanzable | 87 KB de componente | Detectable | regla 20 del repo; v3 D34/D40 |
| A7 | **La cola externa trabada** por 3 cobros con fecha futura de Kepler | desde el 5-dic | Detectable | ya tiene razón escrita; falta dueño (`LE.S.7`) |
| A8 | **1 movimiento con fecha futura** en el libro viejo (10-dic) | 1 | Detectable | el `scan` de fecha futura existe como endpoint |
| A9 | **Suspenso crece ≈$74,000/día** | +$148,150 en 2 días | Detectable | **Nuevo: `LE.R.3`** — hoy nadie mide la *tasa*, sólo el saldo |
| A10 | ⭐⭐ **El control de retiro de CAOS existe y está APAGADO**: el grupo GERENTE (los 3 que retiran) tiene `dailyLimit = 0` y `requestAuthIfReqExceedsPeriodLimit = 0` | **sin tope y sin autorización**; la mayor dispensación medida es de **$1,014,000.00** | Imposible (debe serlo) | **Nuevo: `LE.R.8`** — la Suite aprueba |
| A11 | **El testigo dejó de latir y nadie se enteró**: el demonio `caos-live` lleva **23.5 h sin tomar foto** | última 5-dic 12:56; 2 fotos en 24 h | Detectable | **Nuevo: `LE.R.9`** |
| A12 | **El libro nuevo se desvió $100.00 de la máquina** | `BOVEDA_CAOS` $21,160.00 vs máquina $21,060.00 | Detectable | `LE.R.9` |
| A13 | **La atribución del ingreso de CAOS lleva 41 días muerta** | `caos_ingreso_atribucion`: última fila **2026-10-26** | Detectable | `LE.R.9` |
| A14 | **La clave de fábrica `admin` de CAOS sigue activa**, sobre HTTP plano, sin largo mínimo ni bloqueo por intentos | verificado 2026-10-20 | Imposible (debe serlo) | **D53** |

### 3.3 🟡 FUTURAS — volverán a ocurrir si la estructura no cambia

| # | Irregularidad que volverá | Por qué | Clase | Mecanismo |
|---|---|---|---|---|
| U1 | Un corte se borra y **desata sus movimientos** | `cash_ledger_corte_fk` es **`ON DELETE SET NULL`** | Imposible (debe serlo) | **Nuevo: `LE.R.1`** → `RESTRICT` |
| U2 | Una regla se «aplica» con su tabla vacía | nada verifica que un catálogo de control tenga filas | Detectable | `LE.R.5` |
| U3 | Una llave se reparte a un puesto que no opera | el permiso se declara en el enum y se reparte a mano | Detectable | `LE.R.6` |
| U4 | **Una operación nueva multiplica el código** | cada operación cableada: componente de **9,976 líneas**, service de 274 KB | Estructural | **Nuevo: `LE.R.7`** → catálogo de operaciones |
| U5 | Una fase futura **inventa su propia bandeja** de hallazgos | ADR-056 lo midió: ocho fases lo hicieron | Estructural | **Nuevo: `LE.R.2`** → bandeja única |
| U6 | Un hallazgo nace sin dueño y nadie lo cierra | hoy 25 de 25 | Imposible (debe serlo) | `LE.S.7` + `NOT NULL` |
| U7 | Un movimiento entra sin pasar por el libro nuevo | hoy 100 % del libro viejo | Detectable | v3 `LE.S.10` |
| U8 | **Un retiro de cualquier monto sale sin que nadie lo haya ordenado** | el equipo no pide autorización y la Suite no aprueba | Imposible (debe serlo) | `LE.R.8` |
| U9 | **Las dos piernas caen en jornadas distintas y fabrican un faltante** | el corte filtra el libro por la fecha del documento de Kepler (mediana **3 días** de rezago) y a CAOS por el día físico | Detectable | **Nuevo: `LE.R.10`** |

**Total: 30 irregularidades medidas.** 7 pasadas · 14 actuales · 9 futuras. De ellas, **v3 ya cubre
12**; este anexo agrega **10 piezas** (`LE.R.1`–`LE.R.10`) y clasifica el resto como declarable o
heredada sin remedio.

⭐⭐ **La más grave de todas es A10**, y no estaba en ninguna lista previa: **el control de retiro de
la bóveda existe de fábrica y está apagado.** 565 dispensaciones por $24.6 M salieron sin tope y sin
autorización; la mayor, de **$1,014,000.00**. Es la única irregularidad de esta lista que puede
vaciar la caja en un solo acto.

---

## 4. ⭐ La ingeniería detrás

### 4.1 La decisión de fondo: ¿invariante o hallazgo?

Es **la** decisión de diseño, y tiene una regla simple:

```
¿Puede el sistema impedirlo sin frenar una operación legítima?
   SÍ  → INVARIANTE (constraint/trigger). No se detecta: no ocurre.
   NO  → HALLAZGO. Ocurre, queda marcado, tiene dueño y monto.
```

**Por qué importa:** un invariante es gratis para siempre (lo evalúa Postgres dentro de la
transacción) pero **no admite excepciones**; un hallazgo admite la realidad pero **cuesta un
destinatario**. Elegir mal el mecanismo es el error que deja 25 hallazgos sin dueño o un sistema que
no deja trabajar.

⚠️ **Y el filo que hay que ver:** un invariante nuevo sobre datos viejos **rompe la operación**,
porque las filas heredadas ya lo violan. Por eso §3 separa pasado de futuro: **todo invariante nuevo
nace con su horizonte** —`WHERE created_at >= :fecha_corte` o `NOT VALID` y validado aparte—, y lo
anterior se acota como saneamiento.

```sql
-- Patrón: el invariante muerde hacia adelante y declara su horizonte.
ALTER TABLE finance.cash_ledger
  ADD CONSTRAINT cash_ledger_firma_desde_chk
  CHECK (fecha < DATE '2026-12-15' OR firma_estado <> 'sin_firma')
  NOT VALID;   -- lo viejo queda registrado como heredado, no bloquea
```

### 4.2 La bandeja única: una tabla, no ocho

`cashbook.findings` **ya existe** y tiene la forma correcta:

```
id · tenant_id · source · account_id · count_id · business_date · amount_minor
detail · owner_user · state · opened_at · closed_at · closed_by
closing_entry_id · closing_note · closing_authorized_by · + audit
```

⭐ **`closing_entry_id` es la pieza más valiosa y nadie la está usando:** liga el cierre del hallazgo
**a un asiento contable**. Es decir: *un hallazgo no se cierra con una opinión, se cierra con un
movimiento de dinero*. Eso es exactamente lo que un banco exige y lo que hoy falta en el libro viejo,
donde la evidencia del 90 % de las salidas es una cadena de texto.

**Lo que falta para que cubra los dos libros** (hoy sólo recibe `source='permiso'` del libro nuevo):

```sql
-- LE.R.2 — la bandeja deja de ser de un libro y pasa a ser del dominio
ALTER TABLE cashbook.findings
  ADD COLUMN scope text NOT NULL DEFAULT 'cashbook'
    CHECK (scope IN ('cashbook','cash_ledger','permisos','catalogo')),
  ADD COLUMN subject_ref text,          -- folio, uuid del movimiento, clave de permiso
  ADD COLUMN horizon date;              -- NULL = actual; con fecha = heredada acotada

-- el dueño deja de ser opcional: un hallazgo sin destinatario no existe
ALTER TABLE cashbook.findings
  ALTER COLUMN owner_user SET NOT NULL;   -- requiere repartir los 25 primero (D47)

-- idempotencia del detector: el mismo hecho no abre dos hallazgos
CREATE UNIQUE INDEX ux_findings_hecho_vivo
  ON cashbook.findings (tenant_id, scope, source, subject_ref)
  WHERE state = 'abierto';
```

⚠️ **El índice único parcial es lo que hace al detector seguro de correr dos veces.** Sin él, cada
evento vuelve a abrir el mismo hallazgo y la bandeja se vuelve ruido — que es la forma más común de
matar un sistema de alertas.

### 4.3 El dueño se deriva, no se asigna

v3 ya lo pide (`LE.S.7`). La ingeniería es una **tabla de ruteo**, no un `switch`:

```sql
CREATE TABLE cashbook.finding_routing (
  scope       text NOT NULL,
  source      text NOT NULL,
  owner_role  text NOT NULL,     -- un ROL, no una persona: la gente rota
  sla_days    int  NOT NULL DEFAULT 3,
  PRIMARY KEY (scope, source)
);
```

**Rol y no persona** porque las personas cambian de puesto y un hallazgo huérfano por una baja es
exactamente el fallo que se quiere evitar. El dueño concreto se resuelve al leer, contra
`identity.users`, con la misma lógica que ya usa `caja_exige_llave`.

### 4.4 Detección por evento, nunca por barrido

Ley 1 de v3, y **hay prueba de que hace falta**: `expire_requests()` y `expire_orders()` existen en
la base y **ningún código las llama** — por eso una solicitud vencida hace 35 días sigue diciendo
«pendiente».

El patrón correcto es que el control viaje **dentro de la transacción del hecho**:

```sql
CREATE OR REPLACE FUNCTION cashbook.detecta_al_asentar() RETURNS trigger AS $$
BEGIN
  -- Suspenso con saldo al cerrar el día → hallazgo, en el mismo acto
  IF NEW.state = 'cerrada' THEN
    INSERT INTO cashbook.findings (tenant_id, scope, source, subject_ref,
                                   business_date, amount_minor, owner_user, state)
    SELECT NEW.tenant_id, 'cashbook', 'suspenso_con_saldo', s.code,
           NEW.business_date, s.balance_minor,
           cashbook.dueno_de('cashbook','suspenso_con_saldo', NEW.tenant_id), 'abierto'
      FROM cashbook.v_saldos s
     WHERE s.code LIKE 'SUSPENSO%' AND s.balance_minor <> 0
    ON CONFLICT DO NOTHING;      -- ← la idempotencia de §4.2, en acción
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
```

**Por qué dentro de la transacción y no después:** un vigilante que pasa cada hora deja 59 minutos
de hueco; una invariante evaluada en el `COMMIT` no deja ninguno. Y además **no hay cron que
mantener** — regla dura del repo.

### 4.5 La tasa, no sólo el saldo

Hoy se mide «Suspenso = $5.6 M». Eso no distingue **un problema que se resolvió y dejó residuo** de
**uno que se está agravando**. La diferencia la da la derivada, y hoy nadie la calcula:

```sql
CREATE VIEW cashbook.v_deterioro AS
SELECT a.code,
       s.balance_minor AS saldo_hoy,
       s.balance_minor - LAG(s.balance_minor) OVER (PARTITION BY a.code ORDER BY d.business_date)
         AS delta_dia
  FROM ...;
```

⭐ Medido entre el 4 y el 6 de diciembre, el Suspenso creció **$148,150 en 2 días**. Ese número
—**no el saldo**— es el que debería disparar el hallazgo, porque es el que dice que el agujero sigue
abierto.

### 4.6 El catálogo de operaciones: lo que frena el crecimiento del código

**El síntoma medido:** `finanzas-caja-general.component.ts` tiene **9,976 líneas en un archivo**
(132 signals, ~157 métodos) y `cash-ledger.service.ts`, 274 KB. Crecen porque **cada operación de
negocio abrió su propio camino**.

**Cómo lo resuelve un core bancario** ([referencia §13.6](../../REFERENCIA_VENTANILLA_BANCARIA.md)):
el *function code* no es un `enum` en el código, es **una fila de configuración** que decide qué
asiento genera la operación, si admite reversa, cuántos días, si exige aprobación y si genera aviso.
El motor es genérico; **la operación es dato**.

```sql
-- LE.R.7 — el asentador es el primitivo (ADR-056); cada operación, una fila
CREATE TABLE cashbook.operation (
  code             text PRIMARY KEY,         -- 'GASTO_EFECTIVO','REPOSICION','RETIRO_CUSTODIA'
  label            text    NOT NULL,
  reversal_allowed boolean NOT NULL DEFAULT false,
  reversal_days    int     NOT NULL DEFAULT 0,
  needs_order      boolean NOT NULL DEFAULT false,   -- ADR-112: salida sin orden
  requires_count   boolean NOT NULL DEFAULT false,
  requires_doc     boolean NOT NULL DEFAULT true
);

CREATE TABLE cashbook.operation_posting (
  code      text NOT NULL REFERENCES cashbook.operation(code),
  seq       int  NOT NULL,
  side      text NOT NULL CHECK (side IN ('Dr','Cr')),
  account_role text NOT NULL,   -- 'CAJA','SUSPENSO','POR_RENDIR','CONTRAPARTIDA'
  amount_of text NOT NULL CHECK (amount_of IN ('neto','cargos','impuesto','bruto')),
  PRIMARY KEY (code, seq)
);
```

⭐⭐ **Esto es lo que convierte «agregar una operación» de un sprint en una fila.** Y de paso hace
que `needs_order` (ADR-112) **deje de ser una frase en un ADR** y pase a ser una columna que el
motor consulta antes de asentar.

### 4.7 ⭐⭐ El supervisor automático ya existe: es el hardware

**La consideración de Edgar —no hay supervisor y tiene que supervisarse solo— tiene una respuesta
que no habíamos usado: CAOS puede pedir permiso antes de soltar el billete.**

CAOS es una caja fuerte inteligente `AST700` (lo que la banca llama un *teller cash recycler*: la
[referencia §12](../../REFERENCIA_VENTANILLA_BANCARIA.md)). Y trae de fábrica el mecanismo que el
modelo bancario pide:

- Cuando una solicitud de retiro **excede el límite del grupo**, el equipo la deja **esperando
  aprobación** en vez de entregar.
- La bandeja se consulta con `GET /Authorizations/PendingRequests/getPendingRequests` y se resuelve
  con `POST /Authorizations/PendingRequests/setApproval {requestID, approved}`.
- La reserva **caduca sola** a los 15 minutos (`reservationPermanence`): lo no atendido no se
  entrega.

⛔ **Hoy está apagado, y se midió:** el grupo GERENTE —los tres usuarios que retiran— tiene
`dailyLimit = 0` y `requestAuthIfReqExceedsPeriodLimit = 0`. **Sin tope y sin autorización.** La
mayor dispensación registrada es de **$1,014,000.00**, y hay **565 dispensaciones por $24.6 M**.

⭐⭐ **Por eso el supervisor automático no es una pantalla ni una persona: es un endpoint.** Si se
baja el límite de GERENTE y se prende «pedir autorización al exceder», **todo** retiro cae a la
bandeja — y quien contesta puede ser **la Suite**, con una regla:

```
aprobar(solicitud) =
      existe una orden de retiro vigente que la cubra      (cashbook.withdrawal_orders)
  Y   el monto cabe en el límite de esa orden
  Y   la jornada contable está abierta
  Y   quien la pide tiene la llave                         (finance.caja_llave)
  Y   la bóveda tiene saldo para entregarla                (v_saldos)
  → si falla cualquiera: rechazar, y el hallazgo nace con la causa
```

**Esto cambia la naturaleza del control de tres maneras:**

| | Conciliación posterior (hoy) | Aprobación previa (`LE.R.8`) |
|---|---|---|
| Cuándo actúa | después, contra un saldo ya movido | **antes de que el billete salga** |
| Qué puede hacer | levantar un hallazgo | **no entregar** |
| Quién decide | una persona que mire | **una regla, en milisegundos** |

⭐ **Y resuelve ADR-112 de verdad.** Hoy `withdrawal_orders` tiene **0 filas** y la regla «ninguna
salida sin orden» no la impone nadie. Con esto, la orden **deja de ser un registro y pasa a ser la
condición física de que la puerta se abra**.

⚠️ **Lo que falta antes de poder hacerlo, y es de seguridad, no de código:** la clave de fábrica
`admin` de CAOS sigue activa y el login es **replayable sobre HTTP plano** (A14). Poner a la Suite
a aprobar retiros sobre ese canal sería montar el control más importante sobre la credencial más
débil. **Rotar la clave y cifrar el canal son requisito previo (D53)**, no una mejora posterior.

⚠️ **NO MEDIDO:** la bandeja se vio **vacía**; no se conoce el formato de `getPendingRequests` con
una solicitud viva, ni si `setApproval` exige algo más que la cookie. Ninguno de los dos endpoints
se ejerció. Antes de construir `LE.R.8` hay que verlos funcionar una vez.

### 4.8 El Suspenso ya está explicado: es la bóveda sin aplicar

La cifra que parecía un misterio tiene mecanismo, y se confirmó **al peso**:

| Fecha | Qué midió la máquina | Qué hizo el Suspenso |
|---|---|---|
| 2026-12-04 16:17 | saldo $169,210.00 | — |
| **2026-12-05** | **4 dispensaciones por $148,150.00** | — |
| 2026-12-05 12:56 | saldo **$21,060.00** | — |
| 2026-12-04 → 12-06 | **−$148,150.00** | **+$148,150.00** |

⭐⭐ **El mismo número, al peso.** Cada retiro de la bóveda que no se puede atribuir a un destino
entra al libro nuevo contra `SUSPENSO_MXN`. Entonces **los $5,601,320.00 no son dinero perdido:
son el acumulado de dispensaciones sin aplicar** — y la pregunta deja de ser «¿dónde está el
dinero?» para ser **«¿a qué se destinaron las 565 dispensaciones por $24.6 M?»**, que es una
pregunta con respuesta: la referencia de cada retiro es obligatoria en el equipo
(`transactionRefEnabled`), y `finance.caos_cash_links` ya liga 519 movimientos.

⚠️ **El cruce no es 1:1 y está medido que no lo es.** Una dispensación **no es** un ingreso de Caja
General: lo que llega al cajón es **la diferencia**, porque la máquina sólo mueve billetes y la
morralla la pone el cajón. El matcher 1:1 y el árbitro por totales quedaron **refutados** el
2026-09-25. Lo que sí se puede hacer es **atribuir por referencia y por par de piernas**, no cuadrar
por monto.

### 4.9 ⭐⭐ ¿Puede NINGÚN egreso de CAOS salir sin que el sistema lo permita?

> **Pregunta de Edgar, 2026-12-06:** *«revisa si podemos hacer que todo egreso de CAOS se pueda
> hacer únicamente si el sistema lo permite»* — el sistema nuevo, `cashbook`.

**Respuesta corta: para lo que el equipo trata como retiro —$24.6 M, el 89 % del dinero que sale—
sí, y la plomería ya existe. Pero hay cuatro puertas, una de ellas invalida todo lo demás si se
deja abierta, y la segunda ya se midió: `Vaciar Stocks` ($2.98 M) **queda fuera del carril y este
control no lo alcanza** (§4.9b).**

#### Lo que ya está construido

El adapter de CAOS (`database/importers/caos/caos-adapter.js`) **ya hace POST autenticado**: abre
sesión contra `/adminlogin` cifrando la clave con la llave pública RSA que lee del propio sitio,
guarda la cookie, **re-loguea solo** cuando la sesión expira y reintenta. Hoy lo usa sólo para leer
reportes.

⭐ **Llamar a `setApproval` es el mismo patrón, con otra ruta.** No hay que construir un canal: hay
que usar el que ya está. Esa es la buena noticia.

#### Las cuatro puertas, en orden de gravedad

| # | Puerta | Por qué importa | Qué la cierra |
|---|---|---|---|
| **P1** | ⛔⛔ **El controlado puede apagar el control.** El grupo GERENTE tiene, además de Dispensar, **«Config. de dispositivo» y «Gestión de Usuarios»** entre sus `allowedFunctions` | Las 3 personas que retiran **pueden cambiar su propio límite o quitarse la autorización**. Con esta puerta abierta, todo lo demás es decorativo | Quitarle a GERENTE la configuración del equipo y la gestión de usuarios, y dejarlas en un grupo que **no dispensa** |
| **P2** | ✅ **MEDIDO el 2026-12-06: «Vaciar Stocks» NO viaja por el carril de retiro.** 16 movimientos, **$2,978,250.00**, el mayor de **$709,230.00** (17-jun); los 16, de la misma persona | El equipo **exige referencia en lo que trata como retiro** y no la pide acá: **565 de 565** `Dispensar` y **1,037 de 1,037** `Depósito` traen referencia; `Vaciar Stocks`, **0 de 16**, y `Dotar`, **0 de 18**. El propio fabricante lista *withdrawal*, *empty rolls* y *move to bag* como operaciones **distintas** | ⛔ **`LE.R.8` no cubre esta puerta — hay que decirlo así.** Se cubre por otra vía (**D55**) o preguntándole al fabricante si el tope se puede configurar también ahí |
| **P3** | **La credencial compartida.** La clave de fábrica `admin`/`caos` sigue activa, sobre HTTP plano y replayable | Cualquiera con esa clave **aprueba desde la consola**, saltándose a la Suite. El control más fuerte montado sobre la credencial más débil | **D53**: rotar y cifrar el canal. Es requisito, no mejora |
| **P4** | **El usuario INGENIERO del proveedor** (`950210`) y **la llave física** del equipo | Son caminos fuera del software. No se cierran con código | Se **declaran** como riesgo residual aceptado (ADR-056), no se fingen cubiertos |

#### El modo de falla que hay que decidir a propósito

Si la Suite no contesta, la reserva **caduca sola a los 15 minutos y el efectivo no se entrega**.
Eso es *fail closed*: lo correcto para el dinero, y **deja a la operación sin efectivo** si el
sistema se cae.

| | Fail closed (no entrega) | Fail open (entrega) |
|---|---|---|
| Protege el dinero | ✅ | ❌ |
| La caja sigue operando | ❌ | ✅ |
| Qué pasa en un corte de red | nadie retira hasta que vuelva | el control desaparece sin aviso |

**Recomendación: *fail closed*, con una vía de excepción que deje más rastro que la normal** — un
retiro aprobado a mano en la consola **nace como hallazgo abierto** con su causa, no como silencio.
Lo que no se puede tener es un camino de emergencia que no se distinga del camino normal.

#### Qué quedaría cubierto, dicho sin exagerar

| Operación | Monto medido | ¿Lo cubre `LE.R.8`? |
|---|---:|---|
| **Dispensar** | 565 movimientos · $24.6 M | ✅ **Sí**, si se cierra P1 y se baja el límite |
| **Vaciar Stocks** | 16 · $2,978,250.00 | ⛔ **No** — medido: fuera del carril de retiro (0 de 16 con referencia) |
| Depósito / Dotar | 1,037 y 18 | No aplica: **meten** dinero |

⚠️ **Y la incógnita que hay que resolver antes de configurar nada:** hoy GERENTE tiene
`dailyLimit = 0` y en la práctica **no hay tope**, mientras otros grupos tienen `-1`. La semántica
exacta del `0` (¿ilimitado o cero?) **no está verificada**. Si `0` significara «cero», bajar el
límite a 0 **no** mandaría todo a la bandeja: lo bloquearía todo. Se mide en el equipo, con una
solicitud real, antes de tocar la configuración.


#### 4.9b ⭐ La medición de «Vaciar Stocks» (2026-12-06)

> **Pedido de Edgar:** *«mide si Vaciar Stocks cae a la bandeja»*.

**Resultado: no cae.** El carril de autorización de CAOS gobierna la clase de operaciones
*depósito / retiro*, y «Vaciar Stocks» **no pertenece a esa clase**.

**Cómo se midió, sin tocar el equipo.** La configuración del equipo marca la referencia como
obligatoria **para las operaciones `deposit` y `withdrawal`** (`transactionRefEnabled`). Esa
obligación es un **testigo observable** de a qué clase pertenece cada operación, porque el equipo la
graba en el payload de cada movimiento y la Suite ya lo guarda **verbatim** en
`analytics.caos_cash_movements.raw`. Medido sobre los **1,647 movimientos** ingeridos
(27-may a 5-dic):

| Operación | Movimientos | Con referencia | Lectura |
|---|---:|---:|---|
| **Depósito** | 1,037 | **1,037 (100 %)** | el equipo la exige → es de la clase |
| **Dispensar** | 565 | **565 (100 %)** | el equipo la exige → es de la clase |
| **Vaciar Stocks** | 16 | **0 (0 %)** | el equipo **no** la exige → **fuera de la clase** |
| **Dotar** | 18 | **0 (0 %)** | fuera de la clase (pero **mete** dinero) |
| Cambio · Fin de Día · Contenido Modificado | 11 | 0 | fuera de la clase |

**Dos testigos más, que apuntan igual:**

1. ⭐ **La configuración del equipo, leída el mismo día** (sesión de administrador en sólo lectura,
   autorizada por Edgar): los **únicos** campos de monto que tiene un grupo son el tope diario, el
   tope por operación —explícitamente del modo *free float*, que es dispensar— y el de cambio.
   **No existe campo de límite para «Vaciar Stocks», «Mover a Bolsa» ni «Dotar».** Sin un límite
   que exceder, `requestAuthIfReqExceedsPeriodLimit` **no se puede disparar** para esas operaciones.
   Esto ya no es inferencia: es lectura directa.
2. El fabricante lista, para esta familia de equipos, *withdrawal*, *empty rolls* y *move to bag*
   como **operaciones distintas** — «vaciar» no es un retiro en su propio vocabulario.

**Los 16 movimientos, para que la cifra tenga cara:**

| Fecha | Ext. | Monto |
|---|---:|---:|
| 2026-06-17 | 677 | **$709,230.00** |
| 2026-07-07 | 853 | $650,100.00 |
| 2026-09-08 | 1290 | $501,830.00 |
| 2026-08-18 | 1148 | $418,360.00 |
| 2026-10-15 | 1607 | $279,110.00 |
| 2026-09-30 | 1472 | $167,000.00 |
| 2026-09-30 | 1477 | $86,200.00 |
| 2026-09-08 | 1296 | $65,070.00 |
| (otros 8) | | $101,350.00 |
| **Total** | **16** | **$2,978,250.00** |

⚠️ El `#1478` (30-sep) declara **$20.00** y su desglose suma **$86,220**: ya estaba registrado como el
único movimiento descuadrado de los 1,165 revisados. Sigue sin resolverse.

⭐ **Los 16 los hizo la misma persona** (operador `003`), que además firma **449 de las 565**
dispensaciones, **las 18** dotaciones y **los 7** cambios. No es un reparto de tareas: es **una sola
persona moviendo $27.6 M**, que es exactamente la condición que ADR-112 quiere romper.

⚠️ **CORRECCIÓN del mismo día.** La primera versión de esta sección daba como tercer testigo que el
campo `depWithAmountRequests` estuviera vacío en los 1,647 movimientos, y lo leía como «la bandeja
no se ha ejercido nunca». **Era falso:** al leer la configuración aparece
`depositWithAmountActive: false` — ese campo pertenece a otra función, el depósito con monto declarado, que está apagada.
**El testigo se retira.** La conclusión no cambia, porque descansa en los otros dos, y el primero
pasó de inferencia a lectura directa.

**Qué NO alcanza esta medición, dicho claro.** Es evidencia **derivada de dos testigos**
independientes, no la lectura directa de la configuración. Lo que la cerraría del todo es abrir
*Ajustes › Autorizaciones* en la consola y leer si el tope se declara por operación o por sesión —
eso **requiere sesión de administrador contra un equipo de efectivo vivo**, y esta sesión **no la
abrió**: la compuerta de seguridad la bloqueó y no se buscó una vuelta. Sólo se usaron peticiones
**sin credencial** (que confirman que el equipo responde y sirve 4 archivos públicos) y **lectura de
prod**. Queda como **D55**.

**Por qué importa para el alcance de `LE.R.8`.** Con esto, `LE.R.8` protege **$24.6 M** de
dispensaciones y **deja fuera $2.98 M**. Sigue siendo la pieza más valiosa del anexo —es el 89 % del
dinero que sale— pero **«ningún egreso sin permiso del sistema» es falso mientras Vaciar Stocks siga
así**, y el anexo no lo va a decir.
#### El orden correcto para llegar ahí

1. **D53** — rotar la clave y cifrar el canal (P3). Sin esto, nada de lo demás es seguro.
2. **Medir** la semántica de `dailyLimit` y el formato de `getPendingRequests` con una solicitud viva.
   *(«Vaciar Stocks» ya se midió el 2026-12-06: queda fuera — ver P2 y §4.9b.)*
3. **Cerrar P1** — quitarle a GERENTE la configuración del equipo. *Es la pieza que hace real a las demás.*
4. **Cargar `withdrawal_orders`** (`LE.R.5`): sin órdenes contra qué aprobar, la regla no tiene criterio.
5. **Construir `LE.R.8`** y ejercerlo contra una solicitud real.
6. **Prueba negativa obligatoria:** pedir un retiro sin orden vigente y **verificar que el equipo no
   entrega el billete**. Mientras eso no se vea con los ojos, el control es una intención (regla 12).

⛔ **Lo que NO se hizo en esta revisión:** no se tocó la configuración de CAOS, no se ejerció
`setApproval`, no se abrió sesión contra el equipo. Todo lo anterior sale de leer el código del
adapter, la configuración ya documentada el 2026-10-23 y los movimientos ya ingeridos en
`analytics.caos_cash_movements`.
### 4.10 Cómo se prueba que esto funciona

Regla 12 del repo: **un gate sin prueba negativa es una intención.** Cada pieza nace con su rojo
verificado:

| Pieza | Prueba negativa obligatoria |
|---|---|
| `LE.R.1` FK `RESTRICT` | intentar borrar un corte con movimientos → debe fallar |
| `LE.R.2` bandeja única | abrir dos veces el mismo hallazgo → el índice único lo impide |
| `LE.R.3` tasa de deterioro | inyectar un delta en una copia y ver que dispara |
| `LE.R.5` catálogo vacío | vaciar `withdrawal_orders` y verificar que el hallazgo nace |
| `LE.R.6` llaves de más | dar la llave a un rol que no opera y ver el hallazgo |
| `LE.R.7` operación | operación sin plantilla de asiento → el posteo se niega |

⛔ Y **regla 13**: todo endpoint que escriba se ejerce **contra base real con el payload de la
pantalla**, en CI o entorno de pruebas, nunca la laptop apuntando a prod.

---

## 5. Los items

### C0 · Dato

| Item | Qué entrega | Cómo se verifica |
|---|---|---|
| `LE.R.1` | **La FK del corte pasa a `RESTRICT`** y los 5 movimientos fuera de cierre entran a la jornada abierta con marca | prueba negativa: borrar un corte con movimientos falla. 0 movimientos sin corte |
| `LE.R.2` | **La bandeja cubre los dos libros**: `scope`, `subject_ref`, `horizon`, dueño `NOT NULL`, índice único de hecho vivo | abrir el mismo hallazgo dos veces deja **una** fila |

### C1 · Dominio

| Item | Qué entrega | Cómo se verifica |
|---|---|---|
| `LE.R.3` | **La tasa de deterioro**, no sólo el saldo: `v_deterioro` + hallazgo por delta, no por nivel | con los datos del 4 al 6-dic, el Suspenso dispara |
| `LE.R.4` | **El horizonte de lo heredado**: cada irregularidad pasada de §3.1 queda con monto y fecha de corte escritos | las 7 de §3.1 con horizonte; ninguna «pendiente» sin fecha |

### C2 · API y base

| Item | Qué entrega | Cómo se verifica |
|---|---|---|
| `LE.R.5` | **Un catálogo de control vacío levanta hallazgo**: `drawer_limits`, `authorization_rules`, `withdrawal_orders`, `counts` | hoy nacen 4 hallazgos; al cargarlos, 0 |
| `LE.R.6` | **La llave de más es una irregularidad**: quien tiene `GESTIONAR`/`AUTORIZAR` y no opera en N días, se levanta | hoy: 43 de 45 sin uso. Prueba negativa: dar una llave y ver el hallazgo |
| `LE.R.7` | **El catálogo de operaciones** y el asentador genérico; las operaciones de C0 migran a filas | una operación nueva **no toca el motor**; sin plantilla, el posteo se niega |
| `LE.R.8` | ⭐⭐ **La Suite aprueba los retiros de CAOS** (`setApproval`) contra orden vigente, límite, jornada abierta y llave. **Requiere D53 primero** | prueba negativa: pedir un retiro sin orden y verificar que **no se entrega**; y que la reserva caduca sola a los 15 min |
| `LE.R.9` | **El testigo que deja de latir es una irregularidad**: `caos-live` sin foto, desvío libro↔máquina, atribución detenida | hoy nacen 3 hallazgos (23.5 h sin foto · $100 de desvío · 41 días sin atribuir) |
| `LE.R.10` | **Las dos piernas se emparejan por el par, no por la fecha**: la dispensación y su egreso se cancelan aunque caigan en jornadas distintas | prueba: un par con 3 días de diferencia **no** fabrica faltante |

⛔ **C3: nada.** Heredado de v3 §5.4 — ninguna pantalla de revisión, ningún tablero, ninguna bandeja
diaria. Si el motor necesita que alguien mire todos los días, falló.

---

## 6. El orden, y por qué

| # | Item | Por qué va ahí |
|---|---|---|
| 1 | `LE.R.2` | **Nada tiene dónde vivir hasta que la bandeja exista.** Es la dependencia de todo lo demás |
| 2 | `LE.R.6` | **El más barato y el que más protege**: 45 llaves → las que operan. No necesita motor |
| 3 | `LE.R.4` | Declarar lo heredado **antes** de poner invariantes, o los invariantes bloquean la operación (§4.1) |
| 4 | `LE.R.1` | Con el horizonte escrito, el constraint ya puede morder |
| 5 | `LE.R.5` | Hace visible que ADR-112 está apagado |
| 6 | `LE.R.3` | Mide si el agujero se cierra; sin los anteriores no hay contra qué comparar |
| 7 | **D53 + `LE.R.8`** | ⭐⭐ **El control más fuerte de todos**, y el único que impide la salida en vez de registrarla. Va después de `LE.R.5` porque necesita que `withdrawal_orders` tenga filas contra qué aprobar, y **después de rotar la clave de CAOS**, que es requisito |
| 8 | `LE.R.9` | El testigo que no late se descubre hoy por casualidad; mañana, solo |
| 9 | `LE.R.10` | Deja de fabricar faltantes en el arqueo |
| 10 | `LE.R.7` | El más grande y el único que no urge: frena el crecimiento futuro, no un daño de hoy |

⚠️ **`LE.R.6` antes que todo lo demás del motor.** 45 personas pueden registrar y cancelar
movimientos de Caja General —incluidos 12 surtidores y 3 de marketing— y sólo 2 operan. Es un cambio
de configuración, no de código, y reduce la superficie **veintidós veces**.

---

## 7. Qué NO incluye

- **No toca el libro viejo más de lo mínimo** (D45 de v3): sólo `LE.R.1` y la marca de los 5
  movimientos. El libro viejo se retira.
- **No propone un supervisor humano.** Respeta D42 entero.
- **No crea pantallas.**
- **No resuelve el ingreso no declarado**: si el cobro no se captura en su origen, ningún control de
  caja lo ve. El frente es el cobro.
- **No arregla lo anterior al 21-oct** (P3): se declara.
- **No toca CORS ni credenciales** (regla 7).
- **No propone cron alguno** (regla heredada; Ley 1 de v3).

---

## 8. Decisiones que necesitan firma del PM

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| **D48** | **¿Se recortan las 45 llaves de caja?** | (a) recortar a quienes operan (b) dejar como está | **(a), y primero.** 43 de 45 no registraron un movimiento nunca; entre ellas 12 surtidores y 3 de marketing. Es configuración, no código. **Es dinero y personas: es tuya** |
| **D49** | **Fecha de corte del horizonte** para firma, veredicto y conteo | una fecha | **El primer día que cierre el libro nuevo.** Antes de eso cualquier fecha es inventada |
| **D50** | **¿`owner_user` pasa a `NOT NULL`?** | (a) sí, repartiendo los 25 antes (b) no | **(a).** Un hallazgo sin dueño es un hallazgo que nadie cierra: hoy 25 de 25 lo prueban |
| **D51** | **¿Se construye `LE.R.7` (catálogo de operaciones) ahora o después?** | (a) ahora (b) después de los 5 cierres limpios | **(b).** Es el más grande y no detiene un daño de hoy; pero **si entra el anexo de reposición por 9 sucursales**, sube a primero: sin catálogo, nueve cajas multiplican el código por nueve |
| **D52** | **¿Se atribuyen las 565 dispensaciones por su referencia?** | (a) sí, por referencia y par de piernas (b) dejarlo como está | **(a).** ⚠️ Esta decisión **cambió de naturaleza al medir** (§4.8): ya no hace falta nadie que *investigue* los $5.6 M, porque el mecanismo quedó probado al peso — es el acumulado de retiros de bóveda sin aplicar. Lo que hace falta es **atribuirlos solos**, por la referencia que el equipo ya exige y los 519 enlaces que ya existen. **No es un investigador: es `LE.R.10`** |
| **D53** | ⭐⭐ **Rotar la clave de fábrica de CAOS y cifrar el canal**, y prender el límite + «pedir autorización al exceder» en el grupo GERENTE | (a) sí (b) no | **(a), y es requisito de `LE.R.8`.** Hoy los 3 que retiran no tienen tope ni autorización, la mayor dispensación medida es de **$1,014,000.00**, y la clave `admin` de fábrica sigue activa sobre HTTP plano. ⚠️ Rotarla exige actualizar el secreto `ingest-env` de `caos-live` **en la misma ventana**, o el demonio queda sin sesión. **Toca dinero y un equipo físico: es tuya** |
| **D54** | **¿La Suite aprueba los retiros, o un admin en la consola de CAOS?** | (a) la Suite, por regla (b) una persona en la consola | **(a).** Es la única forma de que `ADR-112` se cumpla sin un supervisor humano: la regla contesta en milisegundos y deja su rastro. (b) reintroduce a la persona que no existe |
| **D55** | ⭐ **¿Cómo se cubre «Vaciar Stocks», que el carril de autorización NO toca?** (medido el 2026-12-06: 0 de 16 con referencia, contra 565 de 565 en `Dispensar`) | (a) preguntarle al fabricante si el tope aplica también ahí (b) cubrirlo del lado de la Suite: todo `Vaciar Stocks` nace como hallazgo abierto y se cierra al casarlo con un depósito en tránsito (c) dejarlo descubierto y declararlo | **(a) y (b), en ese orden.** (a) es un correo y puede cerrar la puerta de raíz; (b) no depende de nadie y **sí se puede construir**: convierte $2.98 M de silencio en 16 hallazgos con dueño. (c) sólo si (a) y (b) fallan, y entonces se escribe en el estándar que el control cubre el **89 %** del egreso, no el 100 % |
| **D56** | **¿Se abre sesión de administrador contra CAOS para leer su configuración de autorizaciones?** | (a) sí, sólo lectura y con vos presente (b) lo lee Sistemas y nos pasa la captura | **(b).** Es lo que falta para cerrar la medición del todo, y no hace falta que lo haga una sesión automática contra un equipo de efectivo vivo |

⚠️ **D48 y D52 no esperan al resto del plan.** Las dos se pueden ejecutar esta semana sin una línea
de código nuevo. **D53 sí urge por otra razón:** es seguridad, no control de gestión.

---

## 9. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| Todo el plan v3 y este anexo | **PM** | D41: sin dueño ni cierre comprometido, cae a ⏸️ sola | nombrar dueño y fecha |
| `LE.R.2` dueño `NOT NULL` | **PM** | los 25 hallazgos abiertos no tienen a quién asignarse (D47/D50) | repartirlos |
| El horizonte (`LE.R.4`) | — | depende de que exista **un día cerrado**, que es v3 `LE.S.1` | destrabar la apertura |
| `LE.R.7` | **PM** | depende de si LE cubre 1 caja o 9 (v3 §5.6) | D51 |

**Riesgo propio de este anexo:** agrega 7 items a una fase que ya tiene **67, con 32 🧪 sin
aterrizar**, en un tablero que creció **+15 fases en 90 días con 0 cierres**. Mitigación: **6 de los
7 son de C0–C2 y ninguno agrega pantalla**; y `LE.R.6` (el de mayor protección) **no es código**.

---

## 10. Lo que NO se midió

- **La pantalla viva (nivel A).** Nada acá dice cómo se ve ni cuánto tarda.
- **Si los «por rendir» negativos** (−$878,740.00 plaza canindo, −$410,810.00 vecinal) son defecto o
  cargo faltante: identificados, **no diagnosticados**.
- **El detalle de los 25 hallazgos** más allá de origen (`permiso`), estado y monto ($0.00).
- **Dónde corre hoy el proceso de Caja General** — hay una nota previa que dice «laptop con pm2»,
  **no verificada hoy**.
- **El costo en horas** de cada item: no se estimó.
- **Los dos endpoints de autorización de CAOS NO se ejercieron.** La bandeja se vio **vacía**: no se
  conoce el formato de `getPendingRequests` con una solicitud viva, ni si `setApproval` pide algo más
  que la cookie. **`LE.R.8` no se construye hasta verlos funcionar una vez.**
- ✅ **RESUELTO el mismo día: la configuración SÍ se leyó** (sesión de sólo lectura autorizada por
  Edgar). Lo medido entra en el [plan v4](FASE_LE_PLAN_V4_UNA_CUENTA_POR_CADA_CAJA_2026-12-06.md)
  §2.2. **D56 se retira.** Lo que sigue sin medirse es si el tope diario suma todas las salidas o
  sólo las dispensaciones: probarlo exige **escribir** en la configuración de una caja viva.
- ~~La configuración de autorizaciones NO se leyó en el equipo.~~ Que «Vaciar Stocks» queda fuera
  del carril de retiro está medido **por dos testigos indirectos** (§4.9b: 0 de 16 con referencia
  contra 565 de 565 en `Dispensar`, y el vocabulario del fabricante), **no** leyendo *Ajustes ›
  Autorizaciones*. Esa lectura pide sesión de administrador contra un equipo de efectivo vivo y
  **esta sesión no la abrió**: la compuerta de seguridad la bloqueó y no se buscó una vuelta. **D56**.
- **La semántica exacta de `dailyLimit = 0`** en GERENTE (¿sin límite, o límite cero?) frente al `-1`
  de otros grupos: **no verificada**. Lo que sí está medido es que en la práctica no hay tope.
- **Por qué `caos-live` dejó de latir** 23.5 h: medido el hecho, **no la causa**.
- **El desvío de $100.00** entre el libro nuevo y la máquina: medido, **no diagnosticado**.
- **Ninguna pieza de este anexo existe.** Es un plan.

---

## 11. Definición de Terminado

- [ ] 1. Métricas (a)–(e) **remedidas**, antes/después publicado
- [ ] 2. Cada capa verificada **o declarada NO MEDIDA** (ADR-056)
- [ ] 3. Todo endpoint que escribe **ejercido contra base real** con el payload de la pantalla
- [ ] 4. Cada invariante nuevo **roto a propósito una vez** (§4.7), rojo verificado y anotado
- [ ] 5. Las irregularidades heredadas **con su horizonte escrito**, no borradas
- [ ] 6. Tracker + `03_LOG_REVISIONES.md` + roadmap de `CLAUDE.md` al día
- [ ] 7. **En prod**, o escrito por qué no y qué falta

---

## 12. Bitácora

| Fecha | Qué pasó |
|---|---|
| 2026-12-06 | Anexo escrito sobre la investigación del mismo día (lente bancaria + ingeniería inversa de `/finanzas/caja-general`). Hallazgo que lo ordena: **el Suspenso creció $148,150 en los 2 días desde que se escribió el plan v3**, mientras los cinco indicadores que deberían moverse llevan 40 días clavados. Aporta la clasificación por tiempo (pasado/actual/futuro ⇒ mecanismos distintos), la bandeja única para los dos libros y el catálogo de operaciones |
| 2026-12-06 (2ª vuelta) | Dos consideraciones de Edgar —**el «banco» es CAOS** y **no hay supervisor**— reabren el anexo y cambian su centro. Dos hallazgos nuevos: **(1)** el control de retiro de CAOS **existe de fábrica y está apagado** (el grupo GERENTE, los 3 que retiran, sin tope ni autorización; mayor dispensación **$1,014,000.00**), y la Suite puede ser quien apruebe vía `setApproval` — supervisión automática **previa**, no conciliación posterior; **(2)** el Suspenso quedó **explicado al peso**: el 5-dic hubo 4 dispensaciones por **$148,150.00** en CAOS y el Suspenso subió exactamente eso. Entran `LE.R.8`–`LE.R.10`, D53 y D54 |
| 2026-12-06 (3ª vuelta) | Edgar pide **medir si «Vaciar Stocks» cae a la bandeja de autorización**. **No cae** (§4.9b): el equipo exige referencia en lo que trata como retiro —**565 de 565** `Dispensar` y **1,037 de 1,037** `Depósito`— y **no la exige en `Vaciar Stocks`: 0 de 16**. Medido sobre los 1,647 movimientos ingeridos, con el payload que la Suite guarda verbatim; dos testigos más apuntan igual (el campo `depWithAmountRequests` está **vacío en los 1,647**, o sea que la bandeja **no se ha ejercido nunca**, y el fabricante separa *withdrawal* de *empty rolls*). **Consecuencia: `LE.R.8` cubre $24.6 M y deja fuera $2.98 M** — el anexo deja de decir «todo egreso». Entran **D55** (cómo se cubre esa puerta) y **D56** (quién lee la configuración del equipo) |

---

*Medido y escrito el 2026-12-06 contra `pg-prod` en sólo lectura, `system_identifier`
7688376744939610156, como usuario no-superusuario (el RLS aplicando). Sin nombres de personas
asociados a conducta: el repositorio es público.*
