# Anexo ALC — «Ahora nosotros seremos el concentrador» (Edgar, 2026-12-03)

> **Pedido literal, registrado sin interpretar:** *«ahora nosotros seremos el concentrador»*,
> después de preguntar *«¿ya podemos ser un concentrador de clientes?»*.
>
> **Cómo lo acota Claude:** la Suite pasa a ser el **maestro del catálogo de clientes** — el lugar
> donde la ficha nace **y donde cambia** — y escribe en las 10 bases de Kepler. Hoy la fase sólo
> contempla el **alta**; el cambio de una ficha ya existente no está construido, y es justo lo que
> produce la divergencia medida acá abajo.
>
> Anexo de [`FASE_ALC_ALTA_DE_CLIENTES.md`](FASE_ALC_ALTA_DE_CLIENTES.md). No lo reemplaza: el §13
> de esa fase sigue siendo la lista de encendido de D1-b.

---

## 1. Qué es hoy el concentrador (medido el 2026-12-03, sólo lectura, `pg-prod`)

`kepler_ods.pv_suc_ip` lo nombra: clave **`SC`**, «Sistema Concentrador», marcado con `c6 = 'SC'`.
Es un **décimo servidor Kepler**, no una sucursal. La forma `md_cat_cli.kpl` corrida ahí repite la
escritura en las nueve con la librería del cliente `pv_sc_lib`; **la base no replica nada** (§4.1).

**Y sigue funcionando.** Testigo independiente de la bitácora: las claves más nuevas de cinco
dígitos (tramo `21000`–`21150`, las altas recientes) viven en **8.93 bases en promedio, y 145 de
151 en las nueve**. El concentrador propaga.

| Universo | Cifra |
|---|---:|
| Claves distintas en `kepler_ods.kdud` | **3,091** |
| Filas (clave × base) | 24,118 |
| Bases que el ODS trae | **9 de 10** — `SC` **no está ingestado**: cero filas |

---

## 2. El problema no es el alta: es el CAMBIO

El alta propaga. Lo que **no** propaga es editar una ficha ya existente en la base de una sucursal.
Medido directamente sobre el dato (no sobre la bitácora), entre las **2,476 claves que viven en las
nueve bases**:

| Lo que diverge | Claves |
|---|---:|
| El **nombre** no es el mismo en todas | **104** |
| El **RFC** no es el mismo en todas | **147** |
| ⛔ La misma clave es **dos clientes distintos** según la base (RFC propio, no genérico) | **74 de 1,116** (6.6 %) |

Control del instrumento: la misma consulta con un valor fijo en lugar del RFC devuelve **0**
colisiones, como debe.

**Las 381 claves que viven en una sola base no son el problema**: 333 están en la sucursal `02` y
son claves de **dos y tres dígitos**, mientras el catálogo real usa cinco. Es herencia vieja de esa
base, no altas locales de hoy.

### ⚠️ Una medición que NO sobrevivió su control, y por eso no se usa

La bitácora `kdlogmov` parecía decir que el concentrador **dejó de propagar en enero de 2026**:
2,358 movimientos sobre `KDUD` repetidos en las nueve bases hasta dic-2025, y **cero** desde
ene-2026 — el mismo corte, en bloque, en **todas** las tablas (`KDFEDIR`, `KDCO`, `KDT1`, `KDMM`…).

Es falso como conclusión. El testigo independiente del §1 (las claves nuevas sí llegan a las nueve)
la refuta, y el volumen de la propia bitácora cae de **20,268 renglones en oct-2025 a ~1,000 al
mes** en 2026. Lo que cambió es **qué registra Kepler**, no qué propaga.

**NO MEDIDO:** por qué la bitácora dejó de registrar la propagación en ene-2026. Hasta saberlo,
`kdlogmov` no sirve para afirmar que algo se escribió en las nueve.

---

## 3. Las capas (C0 → C3)

### C0 · Dato — *el maestro que no leemos*
- **`SC` entra a la ingesta como décima base.** Hoy el ODS trae nueve: no podemos ser el maestro de
  algo que no leemos, y la reserva de clave cuenta la serie en las 10 bases **vivas**, no en el ODS.
  Métrica de salida: `kepler_ods.kdud` con 10 valores de `sucursal`.

### C1 · Dominio — *construido, menos el cambio*
- Hecho: el armador (30 columnas de `kdud`, 19 de `kdfedir`), la serie por zona, la reserva de clave
  antes de escribir, la idempotencia por RFC.
- **Falta: el plan de CAMBIO de una ficha** (`UPDATE` casilla por casilla, no `INSERT`), con la
  misma disciplina: qué casilla cambia, en qué bases estaba distinta, y qué queda después.

### C2 · API — *el candado que falta es de configuración, no de código*
- La conexión `KEPLER_PUSH_URL_SC` y los `GRANT` en las 10 (§13 de la fase, puntos 2 y 3).
- El **ensayo** `[ALC.2.9]` desde `md` contra las 10 (escribe y hace ROLLBACK). **Nunca se corrió.**
- Endpoint de cambio de ficha, detrás del mismo `kepler_push_switch` y su tope diario.

### C3 · UI
- La pantalla de alta existe. **Falta la de corregir una ficha** y ver, antes de escribir, en qué
  bases dice otra cosa — que es donde se vuelven visibles las 104 y las 147.

---

## 4. Decisiones

| # | Decisión | Recomendación de Claude | ✅ firma |
|---|---|---|---|
| **D10** | ¿La Suite sólo da de alta, o también **cambia** la ficha? | **También cambia.** El alta ya propaga sola; lo único que cierra la divergencia (104 nombres, 147 RFC) es que el cambio salga de un solo lugar. Sin esto, «ser el concentrador» no mejora nada medible | ⬜ |
| **D11** | ¿Se cierra la forma `md_cat_cli.kpl` en Kepler para que no haya **dos** maestros? | **Todavía no.** Primero el canario de una sucursal con tope de 1/día; cerrarla recién cuando la Suite haya escrito en las 10 sin incidente. Cerrarla es trabajo de Sistemas, no nuestro | ⬜ |
| **D12** | Las **74 claves que hoy son dos clientes distintos**, ¿qué se hace con ellas? | **No fusionar en automático.** La Suite las **declara** en una lista para que Crédito y Cobranza dictamine una por una. Un merge automático mezcla saldos de dos personas | ⬜ |
| **D13** | ¿`SC` entra a la ingesta como décima base? | **Sí.** Es C0 y bloquea todo lo demás. Pide a Sistemas la réplica, como las nueve | ⬜ |

---

## 5. Lo que este anexo NO incluye

- Limpiar el maestro viejo (sigue fuera, §6 de la fase): se **declara**, no se fusiona.
- Retirar el Sistema Concentrador de Kepler. Mientras exista y alguien pueda dar de alta ahí, la
  Suite **escribe también en él** — si no, la siguiente clave dada en `SC` choca con la nuestra.
- Clientes del portal B2B y prospectos (`kdudp`).

---

## 6. Bitácora

- **2026-12-03** · Edgar: *«ahora nosotros seremos el concentrador»*. Medido el estado del maestro en
  prod (sólo lectura) y escrito este anexo. Una medición intermedia (la bitácora `kdlogmov`) se
  **descartó por fallar su control** y queda registrada en §2 para que nadie la repita.
