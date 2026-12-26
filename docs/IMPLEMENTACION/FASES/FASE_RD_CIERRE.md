# Fase RD · Cierre — que la quincena se pague desde la Suite

> El método que la gobierna: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).
> Nace del pedido de Edgar del **2026-11-27** (*«resolvámoslo… documentemos un plan en el que
> arreglemos los 3, empezando por nivel de estructura»*) sobre la auditoría
> [`FASE_RD_ANEXO_AUDITORIA_COMISIONES_2026-11-27`](FASE_RD_ANEXO_AUDITORIA_COMISIONES_2026-11-27.md).
>
> **Los tres frentes están acá, ordenados por capa, no por urgencia.** Una capa no sube hasta que
> la de abajo está verificada. El dato primero porque es la causa del 89 % de la diferencia; la
> pantalla al final porque simplificar lo que nadie firma no sirve de nada.
>
> Hermanas (anteriores, con el decode y el motor): [`FASE_RD_COMISIONES_MOTOR`](FASE_RD_COMISIONES_MOTOR.md)
> · [`FASE_RD_CICLO_QUINCENAL`](FASE_RD_CICLO_QUINCENAL.md) · [`FASE_RD_COMISIONES_REFUNDACION`](FASE_RD_COMISIONES_REFUNDACION.md).

```
OBJETIVO: que la comisión quincenal de Ruta Directa se calcule, se firme y se entregue
          desde la Suite, y que el Excel deje de ser el que paga.
MÉTRICA:  quincenas cerradas aprobadas y entregadas desde la Suite
          HOY: 0 de 23 (0 %), medido 2026-11-27 → META: 100 % desde Q1-2027 (cierra 13-ene-2027)
MÉTRICA 2: delta del motor contra el libro SIN clasificar
          HOY: $30,721.89 en 65 filas, medido 2026-11-27 → META: $0 sin clasificar
CAPA TOPE: C3
ÁREA:      Comercial
DUEÑO:     Claude (asignado por Edgar el 2026-12-19)
CIERRE:    2027-01-01 (Edgar, 2026-12-19)
ESTADO:    🔨 desde el 2026-11-27
```

✅ **Abierta por Edgar el 2026-11-27** («ábrela»), **por encima del cupo**: es la **9ª fase 🔨
contra el cupo de 4** (§3 del método). Fila puesta en el roadmap de `CLAUDE.md` el mismo día.

### 0.1 Ficha de la reestructuración de la pantalla — firmada por Edgar el 2026-12-19

Pedido: *«necesito una re-estructuración total de /comercial/comisiones»*. **Tamaño: grande**
(§A.5: tres papeles —Comercial calcula, Dirección aprueba, Finanzas paga— y maneja dinero).

| Campo | Contenido |
|---|---|
| Acto | Decir cuánto se le paga a cada chofer y supervisor en la quincena, y firmarlo. Configurar las reglas es **otro** acto |
| Quién | Comercial (calcula y configura) · Dirección (aprueba) · Finanzas (paga) |
| Decisiones | **D2 ✅ partir** · alcance **pantalla + capturas C1** (C1.1 deducción de supervisor, C1.2 persona de cada ruta) · **no se toca el motor ni la fórmula** · **D3 fuera de alcance** (el entregable C2.1 no entra en esta reestructuración) |
| Estructura | `/comercial/comisiones` = la quincena (estado, neto una vez y «Aprobar» sobre el pliegue; quién cobra; «no cobró» agrupado por motivo; desglose al clic) · `/comercial/comisiones/reglas` = quién cobra, deducciones, bonos y tabulador (`GESTIONAR`) · `/comercial/comisiones/objetivo` = el bono mensual · «Libro vs motor» = evidencia, carga al abrirse · las rutas viejas siguen llegando a su vista con el mismo permiso |
| Rebanadas | **R1** el corte: un componente por acto, mismo comportamiento, `check:pantalla` antes→después · **R2** la quincena (RD.UI.16–19, RD.C3.2–C3.10) · **R3** reglas con la captura de C1.1 y C1.2 |
| Fechas | Veda de inventarios: del **26 al 29-dic no sale nada a prod**. R1 y R2 salen antes del 25; R3 el 30–31, fuera del horario en que se usa |
| Pruebas | specs de cada lógica partida; pantalla viva en prod con la cuenta de cada papel; instrumento de la skill `auditoria-diseno` (`marco_pct` ≤ 50 %, filas visibles sin scroll ≥ 5) |

---

## 1. Qué problema resuelve

Medido contra prod el **2026-11-27** (sólo lectura, `system_identifier 7688376744939610156`):

- **0 corridas aprobadas en toda la historia del módulo.** `approved_at` nulo en las 23;
  `approve`/`pay`/`void`: **0 llamadas en 59 días**. Las 20 corridas en estado `pagado` tienen
  `origen = 'libro'` y se cargaron todas el 2026-10-08: son la copia del Excel, no cálculo propio.
- **El motor paga $74,980.66 menos que el libro** sobre $937,781.87 (**−8.0 %**), con **65 filas**
  que el propio sistema clasifica `sin_explicar` por −$30,721.89.
- **22 de 23 corridas con `total_neto` NULL**, por **4 deducciones de supervisor sin cargar**.
- **Cero exportación**: aprobar no produce nada que entregar a nómina.
- El trabajo se hace dos veces: el Excel `INDICADORES RD 2026.xlsx` tiene **14,331 celdas tecleadas
  (94.5 % manual)** sólo en la hoja CONCENTRADO (medido el 2026-10-07).

**Lo que no es el problema** (medido, para que nadie lo persiga): el permiso está repartido
(22 personas alcanzan VER, 14 APROBAR, por las tres vías), la pantalla no es lenta (todas las
lecturas < 25 ms) y el cálculo ya es automático (`CommissionAutoRunService` creó solas Q21, Q22 y
Q23 al cerrar cada periodo).

### 1.1 ⭐⭐ La causa del 89 %, ya localizada

Las 65 filas `sin_explicar` **no son 65 investigaciones**. Descompuesto el delta pieza por pieza,
64 de 65 tienen **la base distinta**: el motor ve menos venta, no calcula distinto. Y la base cuadra
**al centavo** en 136 de 233 filas (Q1, Q3, Q8 y Q9: ratio 1.0000 exacto), lo que prueba que la
fórmula del motor es correcta.

| Grupo | Filas | Delta | Causa real, medida |
|---|---:|---:|---|
| **Q4** | 11 | **−$23,431.91 (76 %)** | el **lunes 23-feb-2026**: Wincaja cargó **7 de 17 sucursales** (6,269 líneas, 1,137 tickets). En la venta por ruta quedaron **2 rutas de 13** y **$2,263** contra los ~$240,000 de un lunes normal |
| **Q7** | 3 | −$3,863.66 (13 %) | **3 y 4 de abril**: Wincaja cargó **6 y 9 de 17** sucursales |
| **Q16** | 8 | −$2,594.08 (8 %) | días completos (14–16 rutas los 12 días). **Sin diagnosticar**, ~$324 por ruta |
| resto (9 quincenas) | 43 | −$832.24 (3 %) | ruido de ±$100 por quincena |

Barrido del año completo (279 días con dato, mediana de 15 rutas por día hábil): **sólo 4 días
sospechosos**, y tres de ellos son feriados legítimos (3 y 4 de abril, 16 de septiembre). **El único
hueco de ingesta real es el 23 de febrero.**

### 1.2 ⛔⛔ El defecto de instrumento que lo escondió nueve meses

`analytics.v_rd_commission_contrast` clasifica la causa así:

```sql
WHEN mot.dias_con_venta < mot.dias_esperados THEN 'faltan_dias_en_la_fuente'
ELSE 'sin_explicar'
```

…y **`dias_esperados` se deriva de la misma fuente que `dias_con_venta`**. Si la ingesta trae 11
días, el motor espera 11 y declara cobertura completa. **Un denominador sacado del numerador no
puede ver nunca un día que la fuente perdió.** Por eso el 23-feb salió como `sin_explicar` en vez de
`faltan_dias_en_la_fuente`, y por eso el hueco sobrevivió a dos auditorías.

⭐ **El instrumento correcto ya existe en la misma casa**: el gate `cobertura_dias` compara cada
ruta contra **sus hermanas de plaza** (*«505 3 de 11»*). Hay dos criterios para la misma pregunta y
el contraste usa el malo.

> *Memoria que lo nombra:* «un denominador derivado del numerador infla la cobertura» ·
> «los defectos viven en la frontera entre piezas».

---

## 2. Qué NO incluye

- ⛔ **No recalcula Q4 ni Q7.** Decisión de Edgar del 2026-11-27: esas quincenas se **declaran**, el
  pago del libro queda como definitivo y nadie cobra de menos. No se intenta re-ingestar febrero ni
  abril desde los carriles de Wincaja de `.249`.
- ⛔ **No toca el cálculo de la comisión.** La fórmula cuadra al centavo cuando la fuente está
  completa (136 de 233 filas). Cambiarla sería arreglar lo que no está roto.
- ⛔ **No reescribe el motor ni el auto-run.** Funcionan: las tres últimas corridas se crearon solas.
- No incluye que el chofer vea lo suyo (pantalla propia, otro permiso, otra fase).
- No incluye el bono por objetivo mensual más allá de devolverle su vista.
- No incluye retirar el Excel como **fórmula**: sigue siendo el testigo contra el que se arbitra.

---

## 3. Las capas

### C0 · Dato — *que el número diga por qué difiere*

| # | Item | Estado | Verificado contra |
|---|---|---|---|
| RD.C0.1 | 🚀 **EN PROD el 2026-11-27** (mig `20261127095946`, batch 1282, 0.2 s). `dias_esperados` del contraste deja de derivarse de la propia fila: pasa a ser la **mediana de los días que tuvieron las rutas hermanas de la misma plaza en ese periodo**, que es el criterio que el gate `cobertura_dias` ya usa. Vista `derive-no-copy`, sin tabla nueva | ⬜ | las 14 filas de Q4 y Q7 tienen que **cambiar** de `sin_explicar` a `faltan_dias_en_la_fuente`; las 136 que cuadran al centavo **no se mueven** (control negativo) |
| RD.C0.2 | 🚀 **EN PROD** (misma migración, más `20261127103604` batch 1283). Causa nueva **`carga_truncada`**: el día existe, pero las rutas que aparecen traen **una fracción de los tickets que traen siempre**. Distinta de `faltan_dias_en_la_fuente` (no llegó el día) y de un feriado (operaron pocas rutas, pero las que salieron operaron normal) — las tres se arreglan distinto | 🔨 | **instrumento validado el 2026-11-27**, ver §3.0b |
| RD.C0.3 | Q4 y Q7 quedan **declaradas no recalculables**, con el motivo escrito en la fila, no en un `.md`: *«la fuente perdió N sucursales el DD-MMM; el pago del libro es definitivo»* | ⬜ | `recalculate-from` sobre esos periodos tiene que **negarse** y decir por qué (prueba negativa) |
| RD.C0.4 | Compuerta `check:ingesta-dia-flaco`: un día hábil con menos de la mitad de las sucursales de Wincaja **se ve el mismo día**, no nueve meses después | ⬜ | ⛔ rota a propósito una vez: inyectar un día flaco simulado y verificar el rojo |
| RD.C0.5 | ~~Diagnosticar las 8 filas de **Q16**~~ — **hecho el 2026-11-27**, ver §3.0 abajo. Queda su consecuencia: **declarar** que una diferencia de base con días completos **no es diagnosticable** contra lo que la Suite guarda | 🧪 | el libro no tiene grano diario en la Suite: para cerrar esas filas haría falta el workbook |
| RD.C0.6 | El contraste publica **cuándo se calculó**. Hoy está congelado del 2026-11-04 y se lee como si fuera de hoy | ⬜ | `computed_at` visible; si tiene más de una quincena, se declara añejo |

⛔ Sin importer: todo sale de `kepler_ods` / `wincaja` por vista. Lo que no se pueda verificar se
declara, nunca se dibuja como 0.

#### 3.0 · Q16, cerrada el 2026-11-27 (RD.C0.5)

De las 8 filas, **una pesa el 77 %**: la ruta **504**, con **12 de 12 días completos**, trae una base
$20,186.17 menor que el libro y por eso **no alcanza el primer escalón** — `motor_pct` queda nulo y
cobra **$0** contra los $1,994.24 del libro. La 505 (−$1,663.83) **ya estaba bien clasificada**:
tiene 11 de 12 días, así que cae en `faltan_dias_en_la_fuente`, no en `sin_explicar`. Las 6
restantes suman ±$250 y van en los dos sentidos (tres rutas con base **mayor** que el libro).

⛔ **Y acá hay un límite que se declara, no se resuelve:** el libro cargado en la Suite guarda **el
total de la quincena, no el día**. Una diferencia de base con los días completos **no es
diagnosticable contra lo que la Suite tiene** — haría falta el workbook `INDICADORES RD 2026.xlsx`
renglón por renglón. Decir «sin explicar» ahí es honesto; lo que no se vale es dejar que se lea como
si fuera lo mismo que el hueco del 23-feb, que sí está explicado.

#### 3.0b · El instrumento de RD.C0.2, validado el 2026-11-27

⛔⛔ **La primera versión se tiró, y el caso vale contarlo.** Definí «día flaco» como *menos del
60 % de las sucursales que Wincaja carga en la mediana del año*. Pasó su control puntual (23-feb: 7
contra 17) y **devolvió 74 días**. No eran huecos: **Wincaja se fue apagando** —17 sucursales hasta
junio, 8 en julio, 2 en agosto, **1 en septiembre**— porque las rutas migraron a otra fuente. Una
mediana anual sobre una fuente que cambió de forma **mide la migración, no el hueco**. El
instrumento se tira, no la medición (`auditoria-diseno` §4).

**La versión que queda** compara cada día contra **su propia vecindad** (±5 días hábiles) y cuenta
**rutas**, no sucursales:

```
dia atipico  ⇔  rutas con venta < 60 % de la mediana de rutas de los ±5 días hábiles vecinos
```

Da **4 días en todo 2026** y pasa sus cuatro controles: 23-feb presente ✅ · 24-feb ausente ✅ ·
15-ago ausente ✅ · 1-sep ausente ✅ (los dos últimos son la migración de la fuente, no un hueco).

| Día | | Rutas | Tickets | Mediana local | % | **Tickets por ruta** |
|---|---|---:|---:|---:|---:|---:|
| 2026-02-23 | lun | 2 | 2 | 13 | 15 % | **1.0** |
| 2026-04-03 | vie | 6 | 141 | 13 | 46 % | 23.5 |
| 2026-04-04 | sáb | 6 | 141 | 13 | 46 % | 23.5 |
| 2026-09-16 | mié | 5 | 120 | 17 | 29 % | 24.0 |

⭐⭐ **Y la última columna es la que separa las dos cosas, sin adivinar.** El 3 y 4 de abril y el 16
de septiembre son feriados: operaron pocas rutas, pero **las que salieron operaron normal** (~24
tickets cada una). El 23 de febrero las dos rutas que aparecen traen **un ticket cada una**: eso no
es un camión que no salió, es **una carga que se cortó a la mitad**.

> ⛔ Por eso la causa se llama `carga_truncada` y **no** «la fuente perdió el día»: lo que se puede
> medir es que el día vino truncado. Que el camión saliera o no, el motor no lo sabe — y el gate
> `cobertura_dias` ya lo dice con todas las letras. **Es el único día así en 2026.**

⭐ **El patrón que las 4 filas grandes comparten** (Q4: 321 y 22; Q16: 504 y 505): la diferencia de
base no las hace cobrar *un poco menos* — las hace cobrar **cero**, porque el tabulador es un
acantilado. Un 10 % de base perdida cuesta el **100 %** del pago de esa ruta. Por eso un hueco de
ingesta en este módulo no es un error de redondeo.

**Qué desbloquea C0:** que el contraste deje de decir «no sé» sobre $30,721.89 y pase a decir «la
fuente perdió el 23 de febrero». Sin eso, nadie puede firmar el número del motor.

### C1 · Dominio — *que el neto exista y tenga dueño*

| # | Item | Estado | Prueba que lo ejerce |
|---|---|---|---|
| RD.C1.0 | ✅ **CONTESTADO el 2026-11-27 — C1 queda destrabada.** La sospecha era que `nomina_banco` fuera la nómina **del supervisor** puesta en la fila del chofer. **No lo es.** El testigo es **el libro** (`commission_run_lines`, lo que el Excel pagó): descuenta en **266 de 304 líneas de chofer** y en **0 de 39 de supervisor**, con el monto coincidiendo **ruta por ruta** con la config. La atribución del motor es la del libro | 🧪 | control 343 líneas / 23 corridas ✅. ⚠️ **Dos límites declarados**: (1) cada supervisor tiene **una sola** plaza, así que «varía con el supervisor» y «varía con la plaza» son **colineales** — el dato dice a quién se le resta, **no qué ES** el número; (2) libro y config salen los dos del Excel: no son independientes en su **origen**, pero el libro agrega que la deducción **se aplicó quincena por quincena a la línea del chofer**, que una config no puede decir |
| RD.C1.0b | ⚠️ **El libro pone piso en cero y el motor no.** Las 48 líneas del libro donde la aritmética no cerraba son el mismo caso: `comisión 0 + bonos 0 − nómina → a_pagar 0`. La regla del libro es `max(0, comisión + bonos − nómina)`; el motor resta sin piso | 🧪 2026-11-27 | ✅ **Hecho.** `commission-piso-pago.logic.ts` + 6 pruebas, **dos de ellas negativas verificadas en rojo** (`expected -3800 to be +0` al quitar el piso; `expected 'aplicada' to be 'tope_piso'` al callar la declaración). ⭐ **Medición antes/después (regla 15): no mueve ningún peso publicado** — 0 negativos de 721 líneas del motor, y a la más cerca del piso le sobran **$244.83** (ruta 501). Deuda latente, cerrada. ⛔ Y lo que el piso no deja descontar **se declara**: estado `tope_piso` + etiqueta visible con el monto (no sólo un `title`), y el pie suma lo **aplicado**, no lo mandado |
| RD.C1.0c | ⚠️ **`1V002` lleva 3,903.20 configurados sin un solo precedente**: en el libro la ruta tiene 3 líneas, las tres en cero — **nunca cobró**, así que esa deducción jamás se ejerció | ⬜ | se confirma con la persona **antes** de la primera quincena en que esa ruta pague, no después |
| RD.C1.0d | **Deuda con nombre (ADR-056), salida de C1.0b:** la nómina se resta **por línea de ruta**, igual que el libro. Hoy coincide con «por persona» porque **ningún chofer activo tiene más de una ruta** —medido el 2026-11-27—, pero el día que uno maneje dos, se le restaría **la nómina completa dos veces** | ⬜ | ⛔ No se «arregla» por las dudas: el libro no tiene esa regla y inventarla sería materializar un valor que nadie pagó. Criterio: una **compuerta** que se ponga roja si aparece un chofer activo con 2 rutas y nómina > 0, para que la decisión la tome una persona **antes** de la quincena |
| RD.C1.1 | ⛔⛔ **CORREGIDO el 2026-11-27.** Este renglón decía que los 4 supervisores «sí tienen monto» y era **falso**: esos cuatro números son los cuatro valores distintos de `commission_route_config.nomina_banco` **agrupados por supervisor** — lectura circular, porque supervisor y plaza son uno a uno. La consulta real de `GET /commissions/supervisors` devuelve **`NULL` en los 5**. Lo que falta sigue siendo `commission_beneficiary_config` — la deducción **por persona** — con **0 filas desde siempre**; las 39 líneas de supervisor salen con `nomina_banco = 0.00` y `deduccion_status = 'sin_configurar'` | ⬜ | control del instrumento: la tabla tiene 0 filas, así que **NULL es el único resultado posible** y un monto habría delatado la lectura. ⭐ *Un segundo número no confirma al primero si sale de la misma columna.* `total_neto` deja de ser NULL en Q22 y Q23; el camino de escritura **ya existe** (`POST /commissions/supervisors`) y nunca se usó |
| RD.C1.2 | El beneficiario deja de ser texto: poblar `chofer_user_id` y `supervisor_user_id` — hoy **0 de 31** pares ruta-papel los tienen. ⛔⛔ **Medido el 2026-11-27: NO se puede derivar, y la prueba es una sola fila.** `Daniel Padilla Rojano` (ruta 502) tiene **dos** coincidencias **perfectas** en el padrón: `Padilla Rojano Daniel` (inactivo, `sin_acceso`) y `Daniel Rojaño Padilla` (`vendedor_ruta`, activo). **Empatan en 1.00**, así que el umbral más estricto posible ya es una **moneda al aire sobre a quién se le paga** | ⬜ | ⭐ Por eso C1.2 es **un acto humano, no un algoritmo**: 16 rutas × 2 papeles, elegidos una vez en pantalla y escritos con su autor. Criterio: `user_id` en los 31 pares o el par **declarado sin dueño** (nunca adivinado), y ninguna comisión apunta a una **cuenta de ruta** (`RVPH01`, `RVPH02`, `RUTA 505` son usuarios, no personas) |
| RD.C1.2b | La evidencia que sostiene a C1.2, para no volver a discutirla: por **nombre exacto** casan **23 de 31**; los 8 restantes **sí existen**, escritos distinto (`Olivarez`/`Olivares` · `Enrique Fuentes Montes`/`Enrique Fuentes` · `GUILLERMO HERNANDEZ ALMANZA`/`Hernandez Almanza Guillermo`), salvo **`EDUARDO LOPEZ SAINZ`, que no está en el padrón**. Por `identity.users.route_id` (→ `trade.catalogs`) hay 28 usuarios ligados a 19 rutas, pero **sólo 7 caen en rutas que comisionan**, una ruta puede tener **3 usuarios** y las rutas **camión** —el corazón de RD— **no tienen `erp_vendor_code`**, así que por ahí no se unen | 🧪 | ⚠️ Y el umbral no salva: a 0.50 entra `Victorino` (correcto) **y también** `PATRICIA CHEVERRIA` → un usuario llamado sólo `Patricia`, inactivo; a 0.40 entra `MARIA GUADALUPE DEL VALLE RUEDA` → **`Maria Guadalupe Bedolla`, otra persona**. ⛔ No hay umbral sin un enlace equivocado |
| RD.C1.3 | Regla explícita: **una corrida sin neto medido no se puede aprobar**. Hoy el gate sólo «advierte» y el neto NULL llegaría a la firma | 🧪 2026-11-27 | ✅ **Hecho** en `setStatus` + `commission-firma-neto.spec.ts` (6 pruebas). ⛔ **La negativa que importa es el caso Q21**: al «simplificar» el candado a `total_neto IS NULL` el test se pone rojo (`promise resolved … instead of rejecting`) — verificado. ⭐ La consulta del candado se **ejerció con knex real contra prod** (sólo lectura, los dobles no ejecutan SQL): bloquea **3 de 23** corridas y **0 de las 20 `origen = 'libro'`**, nombrando a las personas (Q21: 2 · Q22 y Q23: 4). ⚠️ Corrección a lo que escribí antes: Q21 tiene **11 líneas** de supervisor sin configurar, pero son **2 personas** — el candado es `DISTINCT` y cuenta personas. | ⛔⛔ **El criterio se corrigió el 2026-11-27, antes de construirlo.** Decía «sin neto medido» y eso se leería como `total_neto IS NULL` — y **así Q21 pasa**, porque su neto no es NULL: es **incorrecto** (ver C1.3b). El candado se cierra sobre las **líneas** (`deduccion_status = 'sin_configurar'`), no sobre el NULL del total, que es justo la lección de `[RD.91]`. ⭐ Medido antes de ponerlo: hoy bloquearía **3 de 3** corridas del motor y **ninguna** de las 20 `origen = 'libro'` — no es un candado que nadie pueda abrir, pero **no se abre hasta que C1.1 cargue las 4 deducciones**: ese es el orden. ⛔ prueba negativa: corrida con deducción faltante → `approve` rechaza con el motivo |
| RD.C1.3b | ⛔⛔ **Q21 publica un cero REDONDO con la compuerta en VERDE.** La corrida del 8→21-oct (creada el 23-oct, `origen = manual`) tiene `total_deduccion = 0.00` y `total_neto = 51,522.93` —**idéntico al bruto**— mientras sus **11 líneas de supervisor** están todas en `sin_configurar`; y su compuerta guardada dice `deduccion_configurada = pasa · «todas las deducciones resueltas»`. Es **el defecto de `[RD.91]` congelado en una fila**: el arreglo llegó después (Q22, creada el 5-nov, ya declara `NULL` y `advierte`), pero **la fila vieja nunca se recalculó** y es lo que la pantalla sirve hoy | ⬜ | ⭐ Un cero redondo con un verde encima es peor que un hueco: el hueco se ve. ⛔ **No se corrige con un `UPDATE`**: se **recalcula** la corrida (está en `borrador`, es recalculable) y se verifica que pase a `NULL` + `advierte`, **fuera de horario hábil**. Control: Q22 y Q23 ya salen bien, así que el recálculo tiene con qué compararse |
| RD.C1.4 | Las 41 líneas con el costo sin resolver (**32 `sin_costo` + 9 nulas**) declaran su efecto: de ahí cuelga el markup y del markup el bono del supervisor | ⬜ | ninguna línea publica bono sobre un costo que no existe |
| RD.C1.5 | **Lo que la Suite pondría en las solicitudes de gasto** (pedido de Edgar el 2026-12-20: «arranca con la vista previa de solicitudes en ensayo»). Una solicitud por zona y tipo (ruta directa o vecinal), un renglón por chofer; los supervisores aparte y sin solicitud, porque no se sabe por dónde se les paga. La ruta sin chofer en el padrón y la que no cobra se listan sin sumar. Para comparar, cada renglón tecleado se pone frente a una ruta: primero los que coinciden al centavo, el resto por orden de captura. ⛔ Sólo por orden fallaba: el Excel de una zona captura primero la ruta sin chofer y recorría a todas las demás | 🧪 2026-12-20 | `comisiones-solicitudes.logic.spec.ts` (8 pruebas), con el caso de la ruta capturada primero |
| RD.C1.6 | **La revisión de Prevención antes de que Dirección autorice** (pedido de Edgar el 2026-12-21: «sigue con el paso de revisión de Prevención»). Libro que sólo agrega, `commercial.commission_run_reviews`: por corrida, «visto bueno» o «devuelta» con su motivo (obligatorio, 5 letras o más), quién, cuándo y el total que se revisó. Sin llave foránea a la corrida, a propósito: recalcular borra la corrida y crea otra, y la revisión vieja queda en la historia sin valer para la nueva. ⛔ El candado vive en la base: el disparador `tg_commission_run_requiere_visto_bueno` rechaza el paso a `aprobado` si la última revisión de esa corrida no es un visto bueno, o si aprueba quien revisó; ningún camino que escriba el estado lo salta, ni el superadmin. Migración `20261221075833`, llave nueva `COMMERCIAL_COMMISSIONS_REVISAR` a prevencion y prevencion_auxiliar (no a dirección: quien autoriza no revisa su propia autorización) | 🧪 2026-12-21 | sí | ✅ ensayada en prod con ROLLBACK y el rol de la app: sin revisión se rechaza; devolver sin motivo viola el CHECK; repetir no duplica; aprueba quien revisó, se rechaza; aprueba Dirección, pasa; devuelta después del visto bueno, se rechaza; la app no edita ni borra; otro tenant ve 0 |
| RD.C1.7 | **Autorizar la catorcena genera y firma sus solicitudes de gasto** (pedido de Edgar el 2026-12-21: «sigue con que la autorización de Dirección genere las solicitudes»; decisiones del mismo día: «autorizar ya es firmar», «encendida desde la Q26», «se autoriza igual»). Bandeja `commercial.commission_request_generations`, escrita en la MISMA transacción que aprueba (ley 6): una fila por zona y tipo, `pendiente` o `no_generada` con su motivo (sin destino, presupuesto de otro año que el día en que se pide, más de 31 renglones, interruptor apagado, nadie a quién pagarle). `commission_periods.genera_solicitudes` (ley 5): falso en las catorcenas pagadas antes del 2027-01-02, que ya tecleó Prevención. Interruptor `comisiones_solicitudes` por sucursal en `kepler_push_switch` (ley 15), encendido en las 9. Disparador `tg_commission_run_anula_solicitudes`: con una solicitud ya pedida la corrida no se anula; lo no pedido pasa a «no generada» (ley 3). La app no borra la bandeja. Ensayado en prod con ROLLBACK como `app_runtime`. | 🧪 2026-12-21 |

### C2 · API — *que aprobar sirva de algo*

| # | Item | Estado | ¿Escribe? | Prueba contra base real |
|---|---|---|---|---|
| RD.C2.1 | `GET /commissions/runs/:id/entregable` — la corrida **aprobada** produce el archivo que hoy produce el Excel (el formato que Finanzas/RH recibe hoy; **hay que medir cuál es antes de inventarlo**) | ⬜ | no | contra una corrida real, cuadrando contra el total aprobado |
| RD.C2.2 | Ejercer `approve` y `pay` contra base real con el payload de la pantalla — **nunca se han ejercido** | ⬜ | **sí** | ⛔ obligatoria (regla 13). En CI o entorno de pruebas, **jamás la laptop apuntando a prod** |
| RD.C2.3 | `recalculate-from` se niega sobre un periodo declarado no recalculable (RD.C0.3) | ⬜ | sí | ⛔ prueba negativa |
| RD.C2.4 | `GET /commissions/periods/:id/solicitudes-tecleadas` sobre la vista nueva `analytics.v_rd_commission_solicitudes_tecleadas` (concepto Kepler 110, `security_invoker`): lo que Prevención tecleó para pagar la catorcena, con los renglones en orden. Comercial no importa Finanzas, así que cruza por `analytics`. La catorcena de una solicitud es la del último cierre anterior al día de captura. ⛔ **No empareja**: el renglón tecleado no dice a quién se paga, y el proyecto y el departamento cambiaron de una catorcena a otra para la misma ruta | 🧪 2026-12-20 | no | vista ensayada en prod con `ROLLBACK`, como `app_runtime` y con el tenant: devuelve las solicitudes de la Q23 a la Q25, y **cero** con otro tenant · `commission-solicitudes.spec.ts` (5) · arranque del controlador por metadata (2) |
| RD.C2.5 | **El cotejo se guarda** (pedido de Edgar el 2026-12-20: «sigue con guardar la pareja y el porqué de cada diferencia»). Dos libros que sólo agregan, `commercial.commission_request_pairings` (con qué tecleada se compara cada solicitud de la Suite) y `commercial.commission_request_explanations` (por qué difiere cada renglón, con un motivo de siete y los dos montos con que se explicó); vale la última fila por llave. `GET periods/:id/cotejo` (ver) y `POST …/cotejo/pairings` · `POST …/cotejo/explanations` con la llave nueva `COMMERCIAL_COMMISSIONS_CONCILIAR`, repartida a `prevencion`, `prevencion_auxiliar`, `direccion` y `superadmin`. ⛔ Medido el mismo día: quien teclea las solicitudes (rol `prevencion`) **no tenía ni la llave de ver comisiones**; la migración se la da | 🧪 2026-12-20 | no | ensayado en prod con `ROLLBACK`, como `app_runtime`: el mismo guardado dos veces deja una fila, una tecleada ya usada se detecta, un motivo inventado lo rechaza la base (23514), editar o borrar lo niega (42501), otro tenant ve cero · `commission-cotejo.spec.ts` (7) · `commission-cotejo.it.spec.ts` (7, corre en el CI contra Postgres) · metadata de las tres rutas (4) |
| RD.C2.6 | **A dónde va cada solicitud** (pedido de Edgar el 2026-12-20: «sigue con la regla de sucursal, proyecto y departamento»). Libro que sólo agrega, `commercial.commission_request_destinations`: por zona y tipo, la sucursal de Kepler donde se pide, el proyecto (presupuesto, `kepler_ods.kdcp`) y el departamento (`kdc3`), con vigencia desde la fecha de pago de la catorcena en que se decidió; para cada catorcena manda la más reciente que no pase de su pago. No se deriva (ley 5): medido sobre lo tecleado de las catorcenas 23 a 25, la misma zona y tipo cambió de proyecto de una catorcena a otra y varias se pidieron con el presupuesto o el departamento de otro tipo. El servidor rechaza un código que no esté en el catálogo de esa sucursal y un presupuesto de otro año que el pago (la misma regla `proyectoDeOtroAno` de la solicitud de gasto). `GET periods/:id/destinos` y `…/destinos/catalogo` (ver) y `POST …/destinos` con la llave nueva `COMMERCIAL_COMMISSIONS_IMPUTAR`, repartida a prevencion, prevencion_auxiliar, direccion y superadmin. Migración `20261220213130`, ensayada en prod con ROLLBACK como `app_runtime`. ⛔ **Hallazgo:** Kepler no tiene ningún presupuesto de 2027 en ninguna sucursal, y la catorcena 26 se paga el 2027-01-02 | 🧪 2026-12-20 | specs del servicio y de la metadata; ensayo en prod |
| RD.C2.7 | `GET commissions/runs/:id/revision` (llave de ver: la vigente de esa corrida y el historial de la catorcena) y `POST commissions/runs/:id/revision` (llave de revisar; sólo una corrida en borrador, bloquea la fila con `FOR UPDATE`, llave de idempotencia). `setStatus` traduce el rechazo del disparador a 409 con su texto | 🧪 2026-12-21 | sí | ✅ el disparador, en el ensayo de RD.C1.6; `commission-revision.spec.ts` (el 409 y su control) y `commercial-commissions-revision.metadata.spec.ts` (la llave de cada ruta) |
| RD.C2.8 | Puerto `COMMISSION_EXPENSE_REQUEST_PORT` (ley 7): Comisiones pide por él y Finanzas (`CommissionExpenseRequestAdapter`) crea con `SolicitudGastoService.crear` y firma con `ExpenseProofsService.approve`, con todas sus reglas; la firma la escribe en Kepler por el escritor que ya existe (interruptor `solicitud_gasto`). Se pide a nombre de quien dio el visto bueno y se firma a nombre de quien autorizó; acreedor `GC002`, concepto `110`, sin IVA, efectivo, comprobante «ticket» con el recibo de la corrida en PDF. El id del vale es estable por corrida y grupo: repetir no duplica, y lo ya firmado no se vuelve a firmar. `POST runs/:id/approve` encola y, después del commit, pide sin esperar; `GET runs/:id/solicitudes-generadas` (ver) y `POST …/reintentar` (aprobar: lo fallido y lo que se quedó «procesando» más de 10 min). El enlace vive en `apps/api/src/composition/commission-expense-request.binding.module.ts`. | 🧪 2026-12-21 |

### C3 · UI — *que se entienda en un vistazo*

⛔ Cargar la skill [`diseno`](../../../.claude/skills/diseno/SKILL.md) antes de tocar el primer
archivo. Las observaciones de abajo salen de §6.3 del anexo de auditoría y de §4 de esta sección.

| # | Item | Estado | `check:pantalla` antes → después |
|---|---|---|---|
| RD.C3.1 | **El corte**: `/comercial/comisiones` se queda con la quincena; **Quién cobra**, **Bonos**, **Tabulador** y **Bono por objetivo** tienen ruta propia (`/comercial/comisiones/quien-cobra`, `/bonos`, `/tabulador`, `/objetivo`), una por acto, con la tira `COMISIONES_TABS`. Ver sigue con `VER` y editar con `GESTIONAR`, como antes. ⚠️ La ficha decía `/reglas`: se dejó sin ese nivel porque cada catálogo es su pantalla (`TIPOS_DE_PANTALLA`: «varios catálogos en pestañas, no») | 🧪 2026-12-19 | antes: 1 pantalla, 3,752 líneas, 0 fallas · después: 5 pantallas, **0 NUEVAS** (quincena 1,844 líneas) |
| RD.C3.2 | 🔴 El monto de las 27 quincenas sale del `[title]` y se lee como texto: hoy **sin mouse ese dato no existe** | ⬜ | |
| RD.C3.3 | 🔴 El contraste publica su `computed_at` con píldora de frescura (consume RD.C0.6) | ⬜ | |
| RD.C3.4 | 🟠 La tira de **6 KPIs (≈12 cifras) baja a 3**: Bruto · Tras nómina · **Neto** (el que decide, el más grande). Subtotal y comisión se abren en el desglose | ⬜ | |
| RD.C3.5 | 🟠 `.cm-corta` deja `--warn-fg` (**2.15:1**, falla AA) por `--warn-soft-fg` | ⬜ | verificado con el script de contraste y su control |
| RD.C3.6 | 🟠 Las 9 peticiones al abrir bajan a 5: padrón, bonos, tabulador y universo se piden al entrar a su vista | ⬜ | |
| RD.C3.7 | 🟠 Tres niveles tipográficos declarados — hoy **85 % del texto está en 13 px u 11 px** y hay **una sola** declaración `--fs-h2` | ⬜ | |
| RD.C3.8 | 🟠 Los 8 términos del oficio (markup, escalón, acantilado, traslape, multifuente, headroom, arbitrado, libro vs motor) con `app-context-help`, **no con un `title`** | ⬜ | |
| RD.C3.9 | 🟡 `--action` cumple 5 papeles: queda para el botón principal y la selección | ⬜ | |
| RD.C3.10 | 🟡 El neto se dice **una** vez, en grande, con su resta al lado (hoy aparece 3 veces en la primera pantalla) | ⬜ | |
| RD.C3.11 | **Solicitudes · ensayo** (`/comercial/comisiones/solicitudes`, tipo `detalle`, llave de ver): por cada solicitud que armaría la Suite, sus renglones frente a los de la solicitud tecleada que la persona elige; lo tecleado sin pareja (telemarketing queda ahí) y los supervisores sin solicitud. Nada se guarda ni va a Kepler. Falta, para la siguiente rebanada: guardar la pareja y la explicación de cada diferencia, y la regla con dueño que diga a qué sucursal, proyecto y departamento va cada solicitud | 🧪 2026-12-20 | nace en 0 fallas (13 reglas) · ⛔ **sin validación visual**: falta mirarla en prod con la cuenta de Prevención |
| RD.C3.12 | **Solicitudes · el cotejo se guarda**: elegir la pareja la guarda en el acto (y dice quién la eligió y cuándo); cada renglón que difiere tiene «Explicar», que abre un diálogo con el motivo y una nota; la explicación muestra quién y cuándo, y si los montos cambiaron después dice «se explicó con otros montos» y vuelve a contarse por explicar. Quien sólo ve, lee. Falta: la regla con dueño de sucursal, proyecto y departamento por solicitud | 🧪 2026-12-20 | 0 fallas (13 reglas) · ⛔ **sin validación visual**: falta mirarla con la cuenta de Prevención |
| RD.C3.13 | **Solicitudes · a dónde va cada una**: cada solicitud de la Suite dice en qué sucursal se pide y con qué proyecto y departamento, por su nombre del catálogo, desde qué catorcena y quién lo decidió; avisa si el presupuesto es de otro año que el pago y si lo tecleado usó otro destino (sucursal, proyecto o departamento). «Decidir a dónde va» abre un diálogo que prellena con lo tecleado (y dice que se revise), lee el catálogo de Kepler de la sucursal y apaga los presupuestos de otro año. La tira cuenta las solicitudes sin destino | 🧪 2026-12-20 | 0 fallas (13 reglas) · ⛔ **sin validación visual**: falta mirarla con la cuenta de Prevención |
| RD.C3.14 | **La quincena: revisar antes de aprobar.** En «Qué sigue», una corrida en borrador dice «Falta la revisión de Prevención» y ofrece a Prevención «Dar visto bueno» (con confirmación) y «Devolver» (pide el motivo). Con visto bueno pasa a «Falta aprobarla» para Dirección y dice quién lo dio, cuándo y por qué monto sin impuestos; una devuelta dice su motivo entero. Quien dio el visto bueno no ve «Aprobar». Si se volvió a calcular después de revisarla, lo dice. Sin leer la revisión no se ofrece ni revisar ni aprobar | 🧪 2026-12-21 | `check:pantalla comercial-comisiones`: 0 → 0, cumple las 13 reglas; `comisiones-revision.logic.spec.ts` 6 pruebas. ⚠️ Sin validación visual con la cuenta de Prevención ni de Dirección |
| RD.C3.15 | **La quincena: lo que generó la autorización.** El diálogo de aprobar dice que la Suite pedirá y firmará las solicitudes a nombre de quien aprueba. Debajo de «Qué sigue», una tabla por zona y tipo: sucursal por su nombre, renglones, total sin impuestos y qué pasó (en Kepler con su folio, escribiéndose, no generada con su motivo y «la teclea Prevención», falló con su motivo), con «Actualizar» y, para quien aprueba, «Reintentar las que fallaron». Sin validación visual: nadie la ha visto con la cuenta de Dirección. | 🧪 2026-12-21 |

---

## 4. Decisiones

| # | Decisión | Recomendación | Dueño | Estado |
|---|---|---|---|---|
| **D1** | La fase abre **por encima del cupo** (8 fases 🔨 contra 4), o espera | — | Edgar | ✅ **Abierta el 2026-11-27** («ábrela»). Queda 9ª 🔨 |
| **D2** | ¿Se parte la pantalla en «quincena» + «reglas»? Revierte en parte `[AUD-A6]`, que las fusionó por pedido suyo | Partirla: operar la quincena (24 veces al año) y configurar reglas son dos trabajos con distinta gente y distinta frecuencia. **La fusión resolvió un problema real** y por eso la decisión es suya, no de la auditoría | Edgar | ✅ **Partir — Edgar, 2026-12-19** (ficha §0.1) |
| **D3** | ¿Cuál es el entregable que Finanzas/RH recibe hoy del Excel? | **Medirlo antes de construirlo** (RD.C2.1). Inventar el formato es la forma segura de que nadie lo use | Comercial + Finanzas | ⏸️ **Fuera del alcance de la reestructuración — Edgar, 2026-12-19.** ⚠️ Sin él no se cumple el punto 8 del DoD: la fase no cierra aunque cierre la pantalla |
| **D4** | Q4 y Q7: declarar, no recalcular | ✅ **Decidido por Edgar el 2026-11-27** | Edgar | ✅ |
| **D5** | ¿ADR para «el denominador de una cobertura nunca sale de la misma fuente que el numerador»? | Sí: el defecto ya apareció en más de un módulo | Claude | ⬜ |

---

## 5. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| Las 4 deducciones de supervisor | Edgar / RH | el dato de nómina no está en la Suite | primero intentar derivarlo de `contpaqi_nom` por `md5(CURP)`; si no se puede, pedirlo (RD.C1.1) |
| El formato del entregable | Comercial / Finanzas | nadie midió qué recibe hoy RH | D3 |
| El cupo de fases | Edgar | 8 🔨 contra 4 | D1 |
| Q16 sin diagnosticar | Claude | no son días faltantes; falta mirar fila por fila | RD.C0.5 |
| ⚠️ La frontera móvil de la fuente | Claude | `v_rd_route_daily_rapido` une la matvista (**11-may a 06-dic**, medido hoy) con la vista viva para todo lo anterior, y **esa frontera se corre cada día**. Una corrida vieja pudo calcularse con una fuente y contrastarse hoy con otra | medirlo antes de confiar en un contraste de 2026; hoy **NO MEDIDO** |
| ⚠️ La matvista llega al **2026-12-06** | Claude | tiene filas con fecha futura (hoy es 27-nov) | el motor ya tiene el veredicto `dato_imposible`; verificar que no entre a ninguna corrida |

---

## 6. Definición de Terminado

- [ ] 1. Las dos métricas **remedidas**, antes/después publicado
- [ ] 2. Cada capa verificada **o declarada NO MEDIDA** (ADR-056) — incluido el nivel A de la pantalla, que la auditoría del 27-nov **no pudo medir**
- [ ] 3. `approve` y `pay` **ejercidos contra base real** con el payload de la pantalla
- [ ] 4. Las compuertas nuevas (RD.C0.4, RD.C1.3, RD.C2.3) **rotas a propósito**, rojo verificado
- [ ] 5. Todo primitivo genérico en `libs/` **o** deuda con nombre
- [ ] 6. Tracker + `03_LOG_REVISIONES.md` + **fila en el roadmap de `CLAUDE.md`** al día
- [ ] 7. **En prod**, o escrito por qué no y qué falta
- [ ] 8. *(propio de esta fase)* **Una quincena real aprobada y entregada desde la Suite**, con su entregable en manos de quien hoy recibe el del Excel. Sin eso la fase no cerró, por verde que esté todo lo demás

---

## 7. Observaciones de diseño UI — revisión del plan (2026-11-27)

Nivel **C** por definición (`auditoria-diseno` §9): se leyó el plan y la fuente, no la pantalla
viva. Las de C3 arriba ya traen su severidad. Lo que falta decir del plan, no de la pantalla:

> ⭐ **RD.UI.16 a RD.UI.19 se agregaron la misma tarde, ya en nivel A** (pantalla viva sobre prod;
> la medición completa está en [`FASE_RD_ANEXO_AUDITORIA_COMISIONES_2026-11-27.md`](FASE_RD_ANEXO_AUDITORIA_COMISIONES_2026-11-27.md) §4b).

| # | Sev | Observación y costo | Ley | Criterio de aceptación |
|---|---|---|---|---|
| RD.UI.11 | 🔴 | **La prueba de la frase no pasa hoy**: la pantalla contesta cinco preguntas. El plan la corta en dos (RD.C3.1), pero si D2 sale «no se parte», las 9 observaciones restantes **sólo maquillan la conflación** | estándar §4.0b | la pantalla contesta *«¿cuánto se le paga a cada chofer esta quincena, y puedo firmarlo?»* sin la palabra «y» para dos temas distintos |
| RD.UI.12 | 🔴 | El plan agrega una causa nueva (`fuente_incompleta_ese_dia`) y una declaración de «no recalculable». **Si la pantalla los pinta como un estado más**, el usuario los leerá como ruido: son justo lo que explica por qué el motor difiere | ADR-056 · Cruce 2 | cada uno con su texto en palabras de quien paga, no con el nombre de la columna — como ya hace `etiquetaProblema()` |
| RD.UI.13 | 🟠 | El entregable de RD.C2.1 es **el único artefacto que sale de la pantalla hacia otra persona**. Un botón genérico de «Exportar» no dice qué se va a entregar ni a quién | Poka-yoke | el botón nombra el entregable y a quién va; antes de bajarlo, se ve qué contiene |
| RD.UI.14 | 🟠 | Los 95 renglones con `motivo_no_pago` (27.7 % de las líneas) son **la pregunta que más va a recibir el que firma**: *¿por qué este no cobró?* Hoy están en la tabla como un motivo suelto | Jerarquía del dato | los 5 motivos (`bajo_umbral` 66, `fuera_no_es_camion` 18, `config_inactiva` 6, `tipo_sin_declarar` 3, `bajo_piso` 2) se agrupan y se cuentan antes de la tabla |
| RD.UI.15 | 🟡 | El plan no dice qué pasa con `/comercial/comisiones/objetivo` ni con `/comercial/rutas/comisiones`, que **hoy cargan el mismo componente** | — | las rutas viejas siguen funcionando y llegan a la vista correcta (como ya hizo `[AUD-A6]`) |
| **RD.UI.16** | 🔴 **nivel A** | **El trabajo nace debajo del pliegue.** Al abrir se ven **0 de 14 rutas**: la tabla arranca en el px **961** de 962 en monitor grande y en el **1055** de 770 en laptop (137 % de la ventana), detrás de **13 bloques** de antesala. En laptop **tampoco se ve «Aprobar»** — el único acto que la pantalla existe para permitir, con 0 usos en 59 días | Lectura Z/F · Jerarquía del dato | con la ventana en 768 px de alto, **la primera fila de pago y el acto de firmar se ven sin hacer scroll**. Se verifica con el instrumento de la skill: `marco_pct` ≤ 50 % y `filas_visibles_sin_scroll` ≥ 5 |
| **RD.UI.17** | 🔴 **nivel A** | **El texto menos legible de la pantalla es el que explica un pago menor**: los días trabajados (`11 / 12`, clase `cm-corta`) van a **2.15:1**, contra un piso de 4.5. De 311 textos sólo 2 fallan, y el peor es justo ése | WCAG AA 1.4.3 | `cm-corta` usa `--warn-soft-fg` (o equivalente ≥ 4.5:1) en claro y oscuro; se re-mide con el instrumento **sobre el módulo entero**, no sólo sobre la ventana |
| **RD.UI.18** | 🟠 **nivel A** | **96 % del texto (298 de 311) está en 13 px o menos**, repartido en **8 niveles** de tamaño contra los 3 que declara el estándar. Lo primario y lo terciario casi no se distinguen | §Q.5 escala tipográfica | ≤ 4 niveles en la vista de quincena, y el monto que se firma claramente mayor que el resto |
| **RD.UI.19** | 🟠 **nivel A** | **16 peticiones al abrir** (10 de comisiones), varias para vistas que nadie pidió; la última contesta a los **2,726 ms** aunque la base rinde < 25 ms. Y el teclado llega a «Aprobar» en el **tab 65** | Doherty · Keyboard-first | la vista de quincena pide **sólo lo suyo**; el resto carga al abrir su pestaña. Pantalla completa < 1 s, y «Aprobar» alcanzable en menos de 15 tabulaciones |

---

## 8. Bitácora

| Fecha | Qué pasó |
|---|---|
| 2026-11-27 | Auditoría de la pantalla y del proceso (anexo). Localizada la causa del 89 % de la diferencia: el 23-feb Wincaja cargó 7 de 17 sucursales, y `dias_esperados` derivado de la propia fuente lo volvió invisible. Edgar decide **declarar Q4 y Q7, no recalcular**, y pide este plan por capas. |
| 2026-11-27 | **Q16 cerrada** (RD.C0.5): una ruta pesa el 77 % y el límite del grano diario del libro queda declarado. **RD.C1.1 replanteado**: no falta el dato de nómina, falta la fila por persona. Aparece **RD.C1.0**: todos los choferes de una plaza tienen la misma `nomina_banco`, que coincide con la de su supervisor — hay que contrastar qué significa esa columna antes de tocar el neto. |
| 2026-11-27 | **Edgar abre la fase** por encima del cupo. Arranca C0 por `RD.C0.1`. |
