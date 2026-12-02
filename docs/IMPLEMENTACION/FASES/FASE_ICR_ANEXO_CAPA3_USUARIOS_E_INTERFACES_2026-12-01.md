<!-- INDICE-AUTO:INICIO -->

> **Índice navegable** — 62 KB, 707 líneas, 10 secciones.
> ⛔ **No intentes leer este archivo entero: no cabe en una ventana de contexto.**
> Buscá tu tema acá y leé sólo ese tramo: `sed -n 'DESDE,HASTAp' docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_CAPA3_USUARIOS_E_INTERFACES_2026-12-01.md`.
> Lo genera `npm run docs:indices` — no lo edites a mano.

| Desde | Hasta | KB | Sección |
|---:|---:|---:|---|
| 22 | 65 | 3 | Fase ICR — Capa 3: usuarios e interfaces, etapa por etapa |
| 66 | 104 | 3 | 0. Lo principal, en diez líneas |
| 105 | 242 | 12 | 1. Los usuarios |
| 243 | 336 | 6 | 2. Matriz etapa × usuario |
| 337 | 595 | 25 | 3. Las interfaces, una por una |
| 596 | 615 | 1 | 4. Las interfaces por usuario (vista inversa) |
| 616 | 670 | 5 | 5. Separación de funciones aplicada a las interfaces |
| 671 | 698 | 4 | 6. Qué hace el sistema solo, etapa por etapa |
| 699 | 723 | 3 | 7. Lo que no se sabe, y quién lo contesta |
| 724 | 729 | 1 | Bitácora |

<!-- INDICE-AUTO:FIN -->
# Fase ICR — Capa 3: usuarios e interfaces, etapa por etapa

> **Anexo de la Fase ICR · capa 3 del [plan](FASE_ICR_PLAN_CUADRE_A_CERO.md).** Escrito por un agente analista el 2026-12-01 por encargo del PM, en sólo lectura sobre `origin/main` y los documentos de la fase. Sin pantalla viva: los clics de «hoy» son estimados leyendo el código. Sin nombres de personas.

<!-- INDICE-AUTO:INICIO -->
<!-- INDICE-AUTO:FIN -->

> **Qué es este documento.** La **tercera capa** del [plan de cuadre a cero](FASE_ICR_PLAN_CUADRE_A_CERO.md)
> (§11): por cada etapa del inventario físico total trimestral, **qué persona actúa, qué tiene que
> ver y hacer, en qué interfaz, y qué decide**. Se apoya en la capa 1 (qué se busca), en la capa 2
> (§14, qué existe y qué falta) y en cómo se evalúa una interfaz (§13). No diseña pantallas: eso es
> la capa 4.
>
> **Escrito el 2026-12-01** por un agente analista, en sólo lectura, para el PM.
>
> **Dos reglas del PM (Edgar) atraviesan todo el documento:**
> 1. **La menor cantidad de clics.** Cada interfaz declara los clics o toques de su tarea **con N
>    registros** (hoy, si existe, y la meta) y **el siguiente paso que deja preparado**.
> 2. **El sistema hace solo todo lo que puede generar.** Cada tarea humana se marca como
>    **DECISIÓN** (se queda en la persona) o **CAPTURA/CONFIRMACIÓN** (candidata a automatizar). La
>    persona sólo decide la excepción. La §6 lo reúne etapa por etapa.
>
> **De dónde sale cada cosa.**
>
> | Marca | Fuente | Fecha del dato |
> |---|---|---|
> | **[M]** | [`MATRIZ_ACCESOS.md`](../../MATRIZ_ACCESOS.md), generada desde prod | 2026-11-19 (⚠️ no ve los 1,121 permisos por persona) |
> | **[6c]** | [Anexo del conteo trimestral](FASE_ICR_ANEXO_CONTEO_TRIMESTRAL_2026-11-27.md) §6c y §7, medido contra prod | 2026-11-27 / 11-28 |
> | **[P]** | [Brecha de pantallas](FASE_ICR_ANEXO_BRECHA_PANTALLAS_2026-12-01.md) (P1–P10, F1–F8, V1–V17) | 2026-12-01 |
> | **[S]** | [Anexo del supervisor](FASE_ICR_ANEXO_SUPERVISOR_2026-12-01.md) | 2026-12-01 |
> | **[B]** / **[D]** | Brecha de [backend](FASE_ICR_ANEXO_BRECHA_BACKEND_2026-12-01.md) / de [decisiones](FASE_ICR_ANEXO_BRECHA_DECISIONES_2026-12-01.md) (K1–K14) | 2026-12-01 |
> | **[F]** | [`inventario-flujo-completo.md`](../../MODULOS/inventario-flujo-completo.md) | 2026-12-01 |
> | **[C]** | Código en `origin/main` `d0755555d` (`libs/contracts/src/authz/*`, `inventory-count.controller.ts`, `almacen-tabs.ts`, `app.routes.ts`, migraciones de permisos). Sin diferencias contra el árbol local en esos archivos | 2026-12-01 |
> | **[R]** | Recomendación de este análisis, sin fuente directa | — |
>
> **Nivel de evidencia: C (fuente y documentos).** Nada visual está medido. **Los clics de «hoy»
> se cuentan leyendo el fuente, no en pantalla viva**: son estimados y se marcan *(est.)*. Lo que
> no se pudo saber se escribe **NO VERIFICADO** o **NO MEDIDO**.
>
> ⛔ **Nombres de personas:** este documento **no nombra a nadie**. El repo es público y la
> matriz sólo publica conteos. Quién ocupa cada papel lo decide Edgar (§7).

---

## 0. Lo principal, en diez líneas

1. **El plan tiene diez papeles y el sistema sólo conoce tres.** Contador (`CONTAR`), supervisor
   (`SUPERVISAR`) y quien cierra (`RECONCILIAR`) tienen llave. **Coordinador, capitán, mesa de
   control, equipo de recuento, encargado como testigo, investigador, aprobador por monto y Fiscal no
   tienen llave propia** [C].
2. ⛔ **`SUPERVISAR` es una llave de cinco oficios:** abrir el folio, vigilar el piso, **ver el
   teórico renglón por renglón**, resolver diferencias y avanzar de fase con `forzar` [C]. Por eso
   hoy el supervisor de piso, la mesa de control y quien investiga son la misma persona. El plan los
   separa, y hacerlo exige **partir la llave**, no sólo la pantalla.
3. ⛔ **`RECONCILIAR` junta aprobar, exportar y acusar** [C]. La regla del GAO «aprueba quien no
   contó; **captura un tercero**» no se puede expresar hoy.
4. **No existe el puesto.** El catálogo no tiene «Contraloría» ni «Fiscal»; el «Encargado de
   Contabilidad» no tiene personas ni rol, y el «Supervisor de inventarios» es **una sola persona**
   [M]. Varios papeles se cubren por evento, con permiso **por persona** (el mecanismo que ya usó el
   piloto, [6c]).
5. ⛔ **La separación de funciones hoy no se cumple en doce puntos** (§5.2). Los tres más caros:
   el **encargado** —el custodio— tiene `ASIGNAR` **sin alcance por sucursal** y arma el equipo que
   cuenta su tienda; el encargado puede **editar el mapa**, que con cuadre a cero es el universo de lo
   que se borra; y el **almacenista**, otro custodio, trae `CONTAR` por rol.
6. **Interfaces: 23 renglones** contando los modos del contador (§3.0). Se **conservan** 5, se
   **mejoran** 4, se **reconstruye** 1 (el folio, partido en cuatro), se **retira** 1, queda 1 por
   **decidir** (los expedientes de Prevención) y son **nuevas** 11: el evento, el mapa contra la
   cuenta física, la preparación, el preconteo, el acta de corte, el recuento dirigido, la
   compuerta, la investigación, la aprobación, la exportación con acuse y el expediente fiscal.
7. ⭐ **La pantalla que más importa es la compuerta de cobertura (F4) de la mesa de control.** Sin
   ella no hay cero; y hoy no existe ni su usuario ni su llave.
8. **Lo que más clics quita es que el sistema genere solo** la foto y los folios del corte, el
   reparto de racks, las listas de la compuerta, la sospecha de causa y la exportación. Bien hecho,
   el humano queda en **11 decisiones** por evento más las excepciones (§6).
9. **Tres procesos hoy no se pueden terminar desde la pantalla**: liberar o reasignar un rack (el
   supervisor), exportar a Kepler con su acuse (el backend existe y nadie lo llama) y aprobar por
   monto [P]. Sus clics de hoy son **∞**.
10. **Hay un tercer catálogo de causas** que la capa 2 no menciona: los expedientes de Prevención
    (`/almacen/prevencion`, `ROOT_CAUSES` de 9 códigos) [C]. La investigación (F5) tiene que usar
    **uno solo** (ADR-056).

---

## 1. Los usuarios

### 1.1 Las llaves que existen hoy

Lo que la Suite ya sabe conceder en el inventario físico y sus alrededores [C], y quién lo tiene
[M] [6c]. ⚠️ La matriz es del 2026-11-19 y no ve los permisos por persona.

| Llave | Qué abre o permite | Quién la tiene hoy |
|---|---|---|
| `COMMERCIAL_INVENTORY_CONTAR` | Capturar en un folio (`/almacen/inventory/count`); también entra **quien esté asignado sin la llave** (`ContarOAsignadoGuard`) | `almacenista` por rol [M §5.1]; por persona, los capturistas del piloto si se aplicó el reparto [6c] (**NO VERIFICADO** si se aplicó) |
| `COMMERCIAL_INVENTORY_SUPERVISAR` | Abrir folios, ver avance, **ver el teórico** (`:id/items`), resolver, calcular, avanzar (con `forzar`), tablero de racks, IRA, Programa | `compras`, `gerente_compras`, `marketing`, `supervisor` [M §5.2] |
| `COMMERCIAL_INVENTORY_RECONCILIAR` | Cerrar el folio (mueve existencia), bajar el archivo para Kepler y **registrar el acuse**; cancelar | `compras`, `gerente_compras`, `supervisor`; **12 personas**, todas de oficina o compras [6c A3] |
| `COMMERCIAL_INVENTORY_ASIGNAR` | Armar el equipo (contadores **y supervisores**), ver el avance agregado, pestaña «Pasillos» | `superadmin`, `admin`, `supervisor` (migración `20260615160000`); `encargado_tienda` (migración `20261006200000`, **sin alcance por sucursal**) [C] |
| `COMMERCIAL_INVENTORY_CANCELAR_CONTEO` | Cancelar un folio sin aplicarlo | Por migración, fuera de todo grupo; a quién: **NO VERIFICADO** |
| `COMMERCIAL_INVENTORY_VER` | Existencia; «Diferencias» del trimestral de Kepler (P5) | 10 roles, incluidos `direccion` y `prevencion` (comentario en `almacen-tabs.ts`) [C] |
| `COMMERCIAL_INVENTORY_AJUSTAR` | Ajustes de existencia **fuera del folio** | Entre otros, `encargado_tienda` y `supervisor` [M, columna «Ajustes de stock»] |
| `ALMACEN_UBICACIONES_VER` · `_ACOMODAR` · `_GESTIONAR` | El mapa: consultar · mover mercancía · **dar de alta, bloquear, dar de baja y recodificar** | Con «G» (acomodar o gestionar; la matriz no distingue): `almacenista`, `auxiliar_tienda`, `encargado_bodega`, `encargado_tienda`, `piso_tienda`, `supervisor` [M] |
| `COMMERCIAL_ROUTE_COUNT_REGISTRAR` | Contar un camión de ruta (`/almacen/rutas/contar`); **manda a cero lo que no lista** | La matriz del 11-19 no trae la columna: **NO VERIFICADO** |
| `COMMERCIAL_PREVENTION_VER` · `_GESTIONAR` | Expedientes de investigación de diferencias (`/almacen/prevencion`) | `prevencion` G, `prevencion_auxiliar` V [M] |

### 1.2 Los diez papeles del plan

Por cada papel: el puesto real que lo puede ocupar según la matriz, cómo trabaja, qué sabe y qué no,
y la llave que necesita. **«Por crear»** significa que la llave no existe: su nombre lo fija el PM
en la spec, no este documento.

#### U1 · Coordinador del evento (uno para la red)

| | |
|---|---|
| **Qué hace** | Calendario de la red, instructivo, mapa aprobado como condición, dimensiona la cuadrilla, arbitra excepciones. **No cuenta** |
| **Puesto real** | ⚠️ **Ninguno lo nombra.** Candidatos por la matriz: el **Supervisor de inventarios** (rol `supervisor`, 1 persona) o la **Coordinación de Operaciones de Zona** (`compras_operaciones`, 2). No Prevención: audita, no opera [M §5.1 regla 2] |
| **Dispositivo y contexto** | Escritorio, de 4 a 2 semanas antes; vuelve el día del evento para arbitrar (laptop o tableta) |
| **Sabe** | Las tiendas, sus fechas, quién está disponible, el instructivo |
| **No necesita** | El teórico por producto. Necesita **tamaños** (ubicaciones del mapa, renglones esperados, lista probable de «pasan a cero» [A3]) |
| **Llave** | **Por crear** (planear el evento). Hoy lo más cercano es `SUPERVISAR`, que además abre el teórico: sobra |

#### U2 · Capitán (uno por evento, de otra sucursal u oficina)

| | |
|---|---|
| **Qué hace** | Dirige el evento en la tienda; **cuenta las ubicaciones físicas** para tener contra qué comparar el mapa; firma el acta de inicio (corte) y el acta de cobertura. **No escanea** |
| **Puesto real** | Un papel por evento, no un puesto. Candidatos: **Encargado(a) de Sucursal de otra tienda** (`encargado_tienda`, 9), **Gerencia de Zona** (3) o el Supervisor de inventarios [M]. ⚠️ Si es el Supervisor de inventarios, no puede ser a la vez coordinador y capitán en el mismo evento sin perder un testigo [R] |
| **Dispositivo y contexto** | Tableta o teléfono, de pie, recorriendo la tienda; laptop para firmar las actas |
| **Sabe** | El instructivo, el mapa, la hora de corte |
| **No necesita** | Capturar conteos ni ver el teórico por renglón durante el conteo |
| **Llave** | **Por crear** (firmar actas de inicio y de cobertura). La cuenta física del mapa cabe en `ALMACEN_UBICACIONES_VER` + la acción nueva |

#### U3 · Supervisor de zona (1 por cada 8 contadores)

| | |
|---|---|
| **Qué hace** | Ve qué rack tiene cada contador y desde hace cuánto no captura; libera o reasigna; recorre el piso y verifica que cada ubicación quede marcada. **No cuenta su propia zona** |
| **Puesto real** | El **Supervisor de inventarios** (1). En el piloto, **dos líderes de oficina** con `SUPERVISAR` + `ASIGNAR` por persona, de roles `finanzas_operativo` y `prevencion_auxiliar` [6c]. ⚠️ La segunda choca con «quien audita no opera» [M §5.1] |
| **Dispositivo y contexto** | **Tableta** (o laptop en una mesa del piso) [§13.2]; mira entre recorridos, no fijo |
| **Sabe** | El mapa y la cuadrilla; quién está en qué rack |
| **No necesita** | ⭐ **El teórico ni las diferencias mientras se cuenta**: antes de la reconciliación no existen [S §3] |
| **Llave** | `SUPERVISAR` **existe**, pero sobra: le abre el teórico y el resolver. Recomendación: que su pantalla lea sólo el tablero de racks y el avance (`:id/rack/board`, `:id/progress`), y que la llave se parta (§5.3) |

#### U4 · Contador

| | |
|---|---|
| **Qué hace** | Cuenta, a ciegas, la ubicación que el sistema le entrega, y la cierra, **aunque esté vacía** |
| **Puesto real** | En el piloto: **personal de oficina** de varios roles (`finanzas_operativo`, `prevencion_auxiliar`, `contabilidad`, `auxiliar_compras`, `administrativo`) con `CONTAR` por persona [6c]. Con K7: personal de **la tienda sólo en pareja con alguien de fuera**; **el encargado nunca** [D] |
| **Dispositivo y contexto** | **Teléfono con escáner**, de pie, con un producto en la mano y **el teclado abierto: ~420 px útiles**; a veces sin red [6c §3.2f] |
| **Sabe** | Reconocer el producto, la presentación (caja, display, pieza), usar el escáner |
| **No ve (nunca)** | El teórico, la diferencia, lo que contó otro [F §0] |
| **Llave** | `CONTAR` **existe** (o estar asignado al folio) |

#### U5 · Equipo de recuento

| | |
|---|---|
| **Qué hace** | Recuenta la lista de «pasan a cero» y la de sobrantes, **producto por producto en todas sus ubicaciones posibles**; recuenta la zona que falló la muestra |
| **Puesto real** | Personal **ajeno a la tienda** y **distinto de quien contó esa ubicación** [plan K7]. Mismo origen que los contadores |
| **Dispositivo y contexto** | Teléfono con escáner, caminando entre ubicaciones (no un rack fijo) |
| **Sabe** | Qué producto buscar y **dónde podría estar** (de la asignación P9 y la bitácora) |
| **No ve** | ⛔ La cantidad teórica ni el primer conteo. **Sí sabe que el producto «debería estar»**: es inevitable y se declara [B riesgo 7] |
| **Llave** | `CONTAR` **existe** para capturar. **No existe** el grupo «recuento» en el folio: `inventory_count_assignments.assignment_role` sólo admite `counter` y `supervisor` [C]. Es la decisión **K13** (tres grupos al abrir) |

#### U6 · Mesa de control

| | |
|---|---|
| **Qué hace** | Lleva las ubicaciones emitidas, cerradas y anuladas; arma y vigila las listas de la compuerta; **prepara el acta de cobertura**. **No cuenta ni aprueba** |
| **Puesto real** | ⚠️ Ninguno. Candidato natural: **Auxiliar de Auditoría y Prevención** (`prevencion_auxiliar`, 2) o la Coordinación de Prevención (1) [M]: es control, no operación. ⚠️ Si Prevención es la mesa, **no puede ser también líder-supervisor** (como en el piloto) |
| **Dispositivo y contexto** | **Laptop**, sentada, en la tienda o en una sala, del fin del conteo al acta |
| **Sabe** | Leer listas largas, cruzar contra el mapa |
| **Ve** | Qué productos tenían existencia en la foto (lo necesita para la lista de «pasan a cero»). No cuenta, así que no rompe la ceguera |
| **Llave** | **Por crear.** Hoy las listas quedarían detrás de `SUPERVISAR` [B riesgo 7], que además deja **resolver** y **forzar**: la mesa podría mover lo que controla |

#### U7 · Encargado de la tienda (custodio)

| | |
|---|---|
| **Qué hace** | Da acceso, separa lo que no es venta normal, resuelve dudas de producto («¿dónde está el X?»), **atestigua** y firma las actas, **explica** diferencias. **No cuenta, no captura el ajuste, no aprueba** |
| **Puesto real** | **Encargado(a) de Sucursal** (`encargado_tienda`, 9 personas) [M]. ⚠️ En Yurécuaro: la migración del 10-06 dice que **no había encargado**; el padrón del 11-28 cuenta **1** [6c]. Gana la fecha más nueva |
| **Dispositivo y contexto** | Teléfono o la PC de la tienda; está presente el día del evento |
| **Sabe** | Dónde está cada cosa, qué está apartado, qué llegó tarde |
| **No debe ver durante el conteo** | El teórico: si lo ve, puede dirigir el conteo hacia lo que «debe» dar [R] |
| **Llave** | Para atestiguar: **por crear** (la misma firma de actas, como testigo, sin poder aprobar). ⛔ Hoy tiene **de más**: `ASIGNAR`, `AJUSTAR` y la gestión del mapa (§5.2) |

#### U8 · Contraloría (dos personas: quien investiga y quien aprueba)

El plan dice «Contraloría investiga y aprueba». El código ya impone que **quien resolvió un renglón
no puede reconciliar** (`inventory-count.service.ts`, segregación al reconciliar) [C] [B]. Así que
son **dos personas**:

| | **U8a · Investigador** | **U8b · Aprobador (por monto)** |
|---|---|---|
| **Qué hace** | Investiga cada diferencia, le pone causa y evidencia, en 24 h | Aprueba el ajuste; por monto, sube de nivel |
| **Puesto real** | ⚠️ No hay «Contraloría». Candidatos: **Analista Contable** (`contabilidad`, 3) o **Auxiliar de finanzas** (`finanzas_operativo`, 5) [M]. No quien contó | ⚠️ Candidatos: **Gerencia Administrativa y Financiera** (`finanzas`, 2) y, por monto, **Dirección General** [M]. Hoy `RECONCILIAR` lo tiene **Compras**, no Finanzas |
| **Dispositivo y contexto** | **Escritorio**, con tiempo, el mismo día o al siguiente | Escritorio, día +1 a +10 |
| **Sabe** | Leer movimientos, documentos de Kepler, costos | Leer un resumen con montos y excepciones |
| **Llave** | Hoy `SUPERVISAR` (resolver). **Por crear** una que investigue sin abrir folios ni forzar | `RECONCILIAR` **existe** para un nivel; el **segundo nivel por monto no existe** |

#### U9 · Fiscal

| | |
|---|---|
| **Qué hace** | Arma el **expediente fiscal** (instructivo, actas, capturas, bitácora del corte, reconteos, aprobaciones; 5 años, CFF art. 30); avisos de donación o destrucción (RLISR 107–109); acta ante el MP en caso de robo; vigila el 3 % del CFF art. 55 |
| **Puesto real** | ⚠️ **No existe un puesto Fiscal.** Lo más cercano: **Analista Contable** (`contabilidad`), que ya gestiona en `/contabilidad` el «Expediente de materialidad» y la «Conciliación fiscal» [M] |
| **Dispositivo y contexto** | Escritorio, después del ajuste |
| **Llave** | **Por crear** o reusar una de `/contabilidad` — **decisión del PM**. Hoy `contabilidad` **no tiene ninguna llave del inventario físico** [M, tabla Almacén] |

#### U10 · Edgar / Dirección

| | |
|---|---|
| **Qué hace** | Firma las reglas madre, las tolerancias, la fecha y el capitán; lee si el inventario sirvió |
| **Puesto real** | **Dirección General** (`direccion` + `superadmin`) [M] |
| **Dispositivo y contexto** | Cualquiera; lectura breve |
| **Sabe** | Las reglas del negocio; no el detalle de captura |
| **Llave** | Lectura de indicadores. ⚠️ **Hoy la IRA exige `SUPERVISAR`** y `direccion` no la tiene [C] [M]: sólo la ve por `superadmin`. Hace falta abrirle F8 sin darle supervisión |

---

## 2. Matriz etapa × usuario

**Tipo de tarea:** **DEC** = decisión (se queda en la persona) · **CAP** = captura o confirmación
(candidata a automatizar) · **TEST** = captura que **es el testigo** del control: no se automatiza,
porque automatizarla borra el control.

### Etapa 0 · Reglas madre

| Quién | Tarea | Interfaz | Tipo | Decide |
|---|---|---|---|---|
| Edgar | Firmar las seis reglas y el instructivo | Documento (fuera de la Suite); la versión vigente queda ligada al evento en **F1** | DEC | Qué reglas rigen (la 1.ª ya la firmó) |
| Coordinador | Publicar el instructivo a la cuadrilla | **F1** (adjunto del evento) | CAP | — |

### Etapa 1 · Planeación (T-4 a T-2 semanas)

| Quién | Tarea | Interfaz | Tipo | Decide |
|---|---|---|---|---|
| Coordinador | Crear el evento: tienda, domingo, hora de corte | **F1 · NUEVA** | DEC (fecha y tienda) | El sistema **propone** el domingo y la tienda siguiente del calendario |
| Coordinador | Nombrar capitán (de otra sucursal) | **F1** | DEC | Quién; el sistema **rechaza** a alguien de la misma sucursal |
| Coordinador | Dimensionar la cuadrilla | **F1** | CAP | El sistema calcula personas = ubicaciones del mapa ÷ ritmo medido; la persona sólo acepta o corrige |
| Coordinador | Declarar los tres grupos: contadores, recuento, mesa (K13) | **F1** | DEC (quién) | El sistema **rechaza** custodios en contar sin pareja y a quien contó en recuento de la misma zona |
| Edgar | Firmar tolerancias por clase | **F1** | DEC | Las tolerancias son de Edgar [D C7] |
| Capitán | Contar las ubicaciones físicas por zona | **F2 · NUEVA** | **TEST** | — |
| Capitán | Aprobar el mapa (y congelarlo para el evento) | **F2** | DEC | Si el mapa coincide con lo contado |
| Quien gestiona ubicaciones | Corregir el mapa (altas, duplicados, zonas especiales) | **P8 `/almacen/ubicaciones` · MEJORAR** | CAP | — |

### Etapa 2 · Preparación física (T-2 semanas a T-1 día)

| Quién | Tarea | Interfaz | Tipo | Decide |
|---|---|---|---|---|
| Quien gestiona ubicaciones | Imprimir etiquetas de cada ubicación | **P8** (ya imprime carteles) | CAP | — |
| Encargado | Separar dañado, caduco, devoluciones, consignación, terceros | **F3a · NUEVA** (lista) + P8 (ubicaciones especiales) | CAP (física) | — |
| Contador | Preconteo de cajas cerradas, con sello | **P1 modo preconteo · NUEVA** | **TEST** | — |
| Capitán | Verificar la tabla de presentaciones abriendo una caja por familia | **F3a** | **TEST** | Si el factor del sistema es correcto |
| Encargado | Capturar recepciones, traspasos y devoluciones pendientes | Kepler (fuera de la Suite); **F3a** los lista desde el ODS | CAP | — |
| Capitán | Revisar los negativos (191–794 por tienda) | **F3a** | DEC (por excepción) | Cuáles investigar antes |
| Capitán | Confirmar «tienda lista» | **F3a** | DEC | Si el evento sigue |

### Etapa 3 · Corte (hora cero)

| Quién | Tarea | Interfaz | Tipo | Decide |
|---|---|---|---|---|
| Sistema | Foto del teórico **con negativos**, último y primer folio por tipo, tránsito | Automático a la hora del evento; se ve en **F3b · NUEVA** | — | — |
| Capitán + encargado | Firmar el acta de inicio | **F3b** | DEC (capitán) · testigo (encargado) | Que el corte es válido |
| Encargado | Apartar lo recibido después, sin abrir | Físico; registrado en **F3b** | CAP | — |

### Etapa 4 · Conteo

| Quién | Tarea | Interfaz | Tipo | Decide |
|---|---|---|---|---|
| Contador | Contar la ubicación que le entregan y cerrarla (también vacía) | **P1 `/almacen/inventory/count` · MEJORAR** | **TEST** | Sólo lo que ve |
| Supervisor | Saber quién está detenido y liberar o reasignar | **P3a Supervisión en vivo · MEJORAR** (sale de P3) | DEC (excepción) | Liberar, reasignar, mandar refuerzo |
| Supervisor | Avanzar a la 2.ª vuelta | **P3a** | DEC | El sistema la **propone** al llegar al 100 % [S §5] |
| Encargado | Contestar dudas de producto | Presencial | — | — |

### Etapa 5 · Cobertura y auditoría

| Quién | Tarea | Interfaz | Tipo | Decide |
|---|---|---|---|---|
| Sistema | Generar las listas: ubicaciones abiertas, «pasan a cero», sobrantes, muestra en dos sentidos | Automático; se ve en **F4 · NUEVA** | — | — |
| Mesa de control | Repartir la lista al equipo de recuento | **F4** | CAP | El sistema reparte; la mesa sólo atiende excepciones |
| Equipo de recuento | Recontar cada producto en todas sus ubicaciones | **P1 modo recuento · NUEVA** | **TEST** | — |
| Mesa de control | Declarar lo que está fuera del recorrido (tránsito, terceros, camionetas) | **F4**; camionetas con `/almacen/rutas/contar` (existe) | DEC | Qué queda fuera y por qué |
| Mesa de control | Mandar a recontar entera la zona que falló la muestra | **F4** | DEC | — |
| Capitán | Firmar el acta de cobertura | **F4** | DEC | **Sin acta no hay cero** |

### Etapa 6 · Conciliación

| Quién | Tarea | Interfaz | Tipo | Decide |
|---|---|---|---|---|
| Sistema | Sospecha de causa por renglón en el orden del plan; ecuación por producto | Automático; se ve en **F5 · NUEVA** | — | — |
| Investigador | Aceptar en lote las causas que el sistema **probó** (corte, mal ubicado ya encontrado, par confirmado) | **F5** | CAP | — |
| Investigador | Poner causa y evidencia a lo que el sistema **sólo sospecha** | **F5** | DEC | La causa |
| Investigador | Declarar la merma desconocida | **F5** | DEC | Monto y nombre |
| Encargado | Explicar diferencias de su tienda | **F5** (comentario, sin poder clasificar) | — | — |

### Etapa 7 · Ajuste y cierre

| Quién | Tarea | Interfaz | Tipo | Decide |
|---|---|---|---|---|
| Aprobador | Aprobar el ajuste (nivel 1; nivel 2 si pasa el monto) | **F6 · NUEVA** | DEC | Aprobar o regresar |
| Sistema | Generar el documento para Kepler al aprobar | Automático; **F7a · NUEVA** | — | — |
| Tercero (no aprueba) | Capturar en Kepler y dejar el acuse | **F7a** | CAP (el acuse puede leerse del ODS, §6) | — |
| Fiscal | Completar el expediente; avisos de donación o destrucción; acta ante el MP | **F7b · NUEVA** | DEC (avisos, MP) | — |

### Etapa 8 · Indicadores y lecciones

| Quién | Tarea | Interfaz | Tipo | Decide |
|---|---|---|---|---|
| Sistema | Correr el análisis del evento contra la línea base | Automático al acusar; **F8 · NUEVA** (evolución de P4) | — | — |
| Capitán / Edgar | Leer si mejoró; reunión de lecciones | **F8** | DEC | Cambios al instructivo, dueño de cada acción |

---

## 3. Las interfaces, una por una

Cada ficha: usuario, la tarea en una frase (prueba de la frase del estándar §4.0b), las cinco
preguntas, los clics con N registros, el siguiente paso preparado, el criterio de éxito medible
(§13.2–13.3) y el veredicto. Clics de «hoy» estimados del fuente *(est.)*.

### 3.0 Resumen

| # | Interfaz | Ruta | Usuario | Etapa | Veredicto |
|---|---|---|---|---|---|
| F1 | Evento trimestral | NUEVA | Coordinador | 0–1 | **NUEVA** |
| F2 | Mapa contra cuenta física | NUEVA (junto a P8) | Capitán | 1 | **NUEVA** |
| P8 | Mapa de ubicaciones | `/almacen/ubicaciones` | Quien gestiona ubicaciones | 1–2 | **MEJORAR** |
| P9 | Asignación producto → ubicación | `/almacen/ubicaciones/asignacion` | Quien acomoda | 1, 5 (insumo) | **CONSERVAR** |
| F3a | Preparación de la tienda | NUEVA | Capitán, encargado | 2 | **NUEVA** |
| P1-pre | Preconteo de cajas selladas | modo de P1 | Contador | 2 | **NUEVA** (modo) |
| F3b | Acta de corte | NUEVA | Capitán, encargado | 3 | **NUEVA** |
| P2 | Lista de folios | `/almacen/inventory/sessions` | Coordinador, supervisor | 1, 4 | **CONSERVAR** la lista; «Abrir folio» pasa a ser el último paso de F1 |
| P1 | Contar | `/almacen/inventory/count` | Contador | 4 | **MEJORAR** |
| P3a | Supervisión en vivo | sale de `/almacen/inventory/sessions/:id` | Supervisor | 4 | **MEJORAR** (se separa de P3) |
| P3 | Folio (hoy cuatro pantallas en una) | `/almacen/inventory/sessions/:id` | — | 4–7 | **RECONSTRUIR** partiéndolo en P3a, F4, F5 y F6 |
| P1-rec | Recuento dirigido | modo de P1 | Equipo de recuento | 5 | **NUEVA** (modo) |
| F4 | Compuerta de cobertura | NUEVA | Mesa de control, capitán | 5 | **NUEVA** ⭐ |
| — | Contar camión | `/almacen/rutas/contar` | Quien cuenta la ruta | 5 | **CONSERVAR**, a verificar (§7) |
| F5 | Investigación por causa | NUEVA | Investigador | 6 | **NUEVA** |
| P5 | Diferencias del trimestral de Kepler | `/almacen/inventory/diferencias` | Contraloría, Dirección | 6, 8 | **CONSERVAR** y reusar su ecuación en F5 |
| — | Expedientes de Prevención | `/almacen/prevencion` | Prevención | 6 | **DECIDIR** si F5 los absorbe (ADR-056) |
| F6 | Aprobación por monto | NUEVA | Aprobador | 7 | **NUEVA** |
| F7a | Exportación a Kepler y acuse | NUEVA | Tercero que captura | 7 | **NUEVA** (el backend existe) |
| F7b | Expediente fiscal | NUEVA | Fiscal | 7 | **NUEVA** |
| F8 | Indicadores del evento | evolución de `/almacen/inventory/ira` | Capitán, Edgar | 8 | **MEJORAR** (P4) |
| P6 | Programa ABC | `/almacen/inventory/abc` | Supervisor | cíclico | **CONSERVAR**, fuera del trimestral |
| P7 | Pasillos y equipos | `/almacen/inventory/aisles`, `:id/teams` | — | — | **RETIRAR** (catálogo de 0 filas en Yurécuaro) |

---

### F1 · Evento trimestral — NUEVA

- **Usuario:** coordinador (escritorio). Firma: Edgar (tolerancias).
- **La frase:** *«¿Qué tienda se cuenta qué domingo, y qué le falta a ese evento para poder abrirse?»* — una pregunta (lo que falta es el estado del evento).
- **Cinco preguntas.**
  1. *Qué ve y en qué orden:* el veredicto del evento («Yurécuaro · dom 28-feb · faltan 2: mapa sin aprobar, tolerancias sin firmar»); fecha y hora de corte; capitán; los tres grupos con su tamaño contra el calculado; tolerancias por clase; instructivo vigente.
  2. *Qué no:* productos, teórico, avance de conteo (eso es P3a). El calendario de la red va en una vista aparte del mismo módulo.
  3. *Accesibilidad:* cada «falta» con texto e icono, no sólo color; teclado completo (escritorio).
  4. *Ligada a:* P8/F2 (mapa aprobado es condición), P2 (abrir el folio es el último paso), F8 (el ritmo medido alimenta el dimensionamiento del siguiente).
  5. *¿La debe ver este proceso?* Sí: sin ella el folio se abre sin capitán, sin corte y sin tolerancias, que es lo que pasó en los 14 folios [A6].
- **Clics con N tiendas.** Hoy: **no existe** (la planeación vive fuera de la Suite). Meta: el sistema propone el calendario de la red (piloto primero, una tras otra) → por evento **≈5**: aceptar fecha, elegir capitán, aceptar cuadrilla calculada, confirmar los tres grupos, publicar. Tolerancias: **1 firma** de Edgar por trimestre, no por tienda.
- **Siguiente paso preparado:** al quedar completo, el evento abre **F2** del capitán con el mapa de esa tienda, y a la hora de corte **abre el folio solo** (F3b).
- **Criterio de éxito:** 0 eventos abiertos sin capitán, sin mapa aprobado o sin tolerancias; tiempo de alta < 10 min; 0 cambios de fecha después de publicar *(NO MEDIDO, se mide en la piloto)*.

### F2 · Mapa contra cuenta física — NUEVA

- **Usuario:** capitán (tableta, recorriendo la tienda).
- **La frase:** *«¿Las ubicaciones del mapa son las que hay en la tienda?»*
- **Cinco preguntas.**
  1. *Qué ve:* por zona (tienda, bodega, andén, dañado, devolución, consignación, terceros, camionetas): «en el mapa N · contaste M · difieren K», y la lista de las que difieren. Arriba, el veredicto («faltan 2 zonas por contar»).
  2. *Qué no:* productos, existencias, croquis detallado (eso es P8).
  3. *Accesibilidad:* tableta en movimiento: objetivos de 44 px, captura de un número por zona con teclado numérico.
  4. *Ligada a:* P8 (donde se corrige), F1 (aprobar el mapa es condición del evento), F4 (el mapa aprobado es el universo de la cobertura).
  5. *Sí:* con cuadre a cero, una ubicación que no está en el mapa **no se cuenta y se borra**. Hoy 6 de 8 tiendas no tienen mapa [A5].
- **Clics con N zonas.** Hoy: **no existe**. Meta: **N capturas** (un número por zona, TEST) + **1 aprobar**. Si todo coincide, la aprobación es el único clic de decisión.
- **Siguiente paso preparado:** si difiere, el botón lleva a **P8 con la zona filtrada**; si coincide, la aprobación **congela el mapa** para el evento y lo marca en F1.
- **Criterio de éxito:** mapa = cuenta física en el 100 % de las zonas antes de T-1; 0 ubicaciones dadas de alta o de baja después de aprobar *(NO MEDIDO)*.

### P8 · Mapa de ubicaciones — MEJORAR

- **Usuario:** quien gestiona ubicaciones (hoy, un rol con `ALMACEN_UBICACIONES_GESTIONAR`; en la piloto, la supervisora de inventarios dio de alta 286 ubicaciones en una hora [6c]).
- **La frase:** *«¿Cómo está dada de alta cada ubicación de esta tienda?»*
- **Cinco preguntas** (lo nuevo): (1) declarar «esta tienda no puede abrir un cuadre a cero» cuando no hay mapa; (2) no cambia; (3) sin cambios; (4) F2 y F4; (5) sí.
- **Lo que le falta** [P]: zonas que no existen (devolución, consignación, terceros, camionetas); estado **aprobado/congelado por evento**; durante un evento, dar de baja o bloquear **se niega** (o exige el mismo capitán).
- **Clics con N ubicaciones.** Hoy: captura masiva por rango o Excel *(est.: ≈4 por rango, independiente de N)*. Meta: igual; lo que se agrega no cuesta clics.
- **Siguiente paso preparado:** «volver a F2» con la zona corregida.
- **Criterio de éxito:** 0 ubicaciones duplicadas; 8 de 8 tiendas con mapa antes de su evento.

### P9 · Asignación — CONSERVAR

Alimenta «dónde vive este producto», que el **recuento** necesita para buscar en todas las
ubicaciones posibles. Sin cambios de interfaz. ⭐ La bitácora del conteo tiene que alimentarla para
el siguiente evento [D C5].

### F3a · Preparación de la tienda — NUEVA

- **Usuarios:** capitán (decide), encargado (ejecuta lo físico).
- **La frase:** *«¿Está lista la tienda para contarse el domingo?»*
- **Cinco preguntas.**
  1. *Qué ve:* el veredicto («lista» / «faltan 3»); después, una lista de verificación con su estado **calculado**: etiquetas = mapa = cuenta física; preconteos sellados (N de M); zonas especiales con ubicación; negativos revisados (de 191–794); pendientes de captura en Kepler (del ODS); traspasos congelados; tabla de presentaciones verificada por familia; granel con peso promedio.
  2. *Qué no:* existencias por producto, salvo en el desglose de negativos.
  3. *Accesibilidad:* cada punto dice «hecho» o «falta» con palabra e icono.
  4. *Ligada a:* F2, P1-pre, Kepler (pendientes), F3b (el corte no se dispara con «falta» sin decisión del capitán).
  5. *Sí:* es la etapa que no existe en la Suite [§14.2].
- **Clics con N puntos.** Hoy: **no existe**. Meta: los puntos que el sistema puede comprobar (pendientes del ODS, negativos, preconteos, mapa) **se marcan solos**: la persona toca sólo los que son físicos (**≈3–4**: zonas separadas, tabla de presentaciones verificada, granel pesado) + **1** «tienda lista».
- **Siguiente paso preparado:** cada «falta» lleva a su lugar de arreglo con el filtro puesto (estándar §3.4); con todo hecho, deja listo el **acta de corte** para la hora del evento.
- **Criterio de éxito:** 0 recepciones o traspasos anteriores al corte que aparezcan después (se mide en F5 por la causa «corte»).

### P1-pre · Preconteo de cajas selladas — NUEVA (modo de P1)

- **Usuario:** contador (teléfono y escáner), días antes.
- **La frase:** *«¿Cuántas cajas cerradas de este producto hay en esta ubicación?»*
- **Diferencia con P1:** la cantidad queda **ligada al sello** (número escrito en la cinta) y el día del conteo la ubicación ya trae el preconteo; si el sello está roto, se recuenta.
- **Clics con N cajas.** Meta: igual que P1: escanear + cantidad + Enter por producto.
- **Siguiente paso preparado:** el día del conteo, P1 muestra «preconteo sellado: confirma el sello» en esa ubicación (1 toque si está intacto).
- **Criterio de éxito:** % de preconteos confirmados sin recuento; 0 preconteos de cajas abiertas.

### F3b · Acta de corte — NUEVA

- **Usuarios:** capitán (firma), encargado (atestigua).
- **La frase:** *«¿Contra qué cifra se compara lo contado y qué documentos quedan fuera?»*
- **Cinco preguntas.**
  1. *Qué ve:* hora de corte; por tipo de documento, el último antes y el primero después; tránsito entre tiendas por folio; resumen de la foto (renglones, **cuántos negativos**, valor a costo **sin IVA**); lo recibido tarde y apartado.
  2. *Qué no:* el teórico por producto (no hace falta para firmar; está en la foto guardada).
  3. *Accesibilidad:* montos con su base (estándar §1.7); cantidades con su unidad.
  4. *Ligada a:* F5 (la causa «corte» se calcula con estos folios), F7a (el ajuste se calcula contra esta foto).
  5. *Sí:* sin esto, «ajuste contra la foto» (K2) no tiene foto.
- **Clics.** Hoy: el folio toma la foto al abrir, sin acta *(est. 1 clic «Abrir folio» + el diálogo de cinco decisiones)*. Meta: **0 para generar** (sale sola a la hora del evento) + **1 firma del capitán** + **1 del encargado como testigo**.
- **Siguiente paso preparado:** al firmarse, **abre la cola de racks** y los contadores del grupo reciben su primer rack al entrar.
- **Criterio de éxito:** 0 documentos del otro lado del corte sin listar; tiempo de la hora de corte al primer rack entregado *(NO MEDIDO)*.

### P2 · Lista de folios — CONSERVAR (y «Abrir folio» cambia de lugar)

- **La lista se conserva** tal cual: declara el tope de 200, «Sin snapshot», el avance y las alertas de abandono [P].
- ⚠️ **«Abrir folio» para el trimestral deja de ser un diálogo libre**: el folio `full` de cuadre a cero lo abre **el evento** (F1 → F3b). El diálogo queda para los cíclicos.
- ⚠️ **«Avance»** cuenta productos × vueltas [P V11]. En folios de cuadre a cero tiene que contar **ubicaciones cerradas / ubicaciones del mapa**, o cambiar de rótulo.
- **Clics hoy para abrir un trimestral** *(est.)*: abrir diálogo, almacén, tipo, doble ciego, umbral, contadores, supervisores, guardar ≈ **8–10**. Meta: **0** (lo abre el evento).

### P1 · Contar — MEJORAR

- **Usuario:** contador (teléfono y escáner, de pie, teclado abierto, a veces sin red).
- **La frase:** *«¿Qué cuento ahora, y quedó guardado?»* — dos preguntas acopladas, aceptadas [P].
- **Cinco preguntas** (vigentes desde `[ICR.M12]`, [6c §3.2f]): (1) dónde estoy parado → qué tengo en la mano → unidad y cuánto → confirmar; (2) no el título, no el avance del folio, «Terminar» lejos de lo que se toca cien veces; (3) todo arriba del teclado, 44 px, rack pegado; (4) cola de racks y tablero del supervisor; (5) «llevas N», no el avance del folio.
- **Lo que se agrega para el cuadre a cero** [P]: cerrar **«está vacía» a propósito** (distinto de «Terminé»); «borrar» deja de guardarse como «contado en 0»; varias unidades en una captura («3 cajas + 2 displays + 7 piezas»); identidad por **nivel**; escanear el **cartel del rack** al empezar y al terminar; el aviso de rack incompleto **no es un toast de 8 s**; la unidad junto a cada cifra del feed; el feed sobrevive a recargar; corregir el rótulo falso «sin unidad» (V1) y el «0/0» cuando falla la consulta (V2); los 4xx que no se reintentan para siempre (V13).
- **Clics con N capturas en un rack.**
  - Hoy *(est.)*: por captura, escanear (gatillo, 0 toques) + teclear cantidad + Registrar (o Enter) = **2**; +1 si la unidad no es la que viene; por rack, **1** «Terminé». Total ≈ **2N + 1**. Rack vacío: **1**, indistinguible de uno saltado.
  - Meta: **2N** por captura (cantidad + Enter; varias unidades en la misma pantalla sin volver a escanear) y **0 toques para cerrar**: escanear el cartel del rack cierra. Rack vacío: escanear el cartel + **1** «está vacía». Ambiguos y duplicados: **1** toque para elegir o sumar.
- **Siguiente paso preparado:** al cerrar, **el siguiente rack ya está entregado** en la misma respuesta (existe, `[ICR.M8b]`); al acabarse los racks, «cerrar jornada» con lo pendiente de subir a la vista.
- **Criterio de éxito** [§13.2]: segundos por captura y por ubicación (requiere `client_ts` al servidor [P §5]); **% de capturas corregidas o pisadas: hoy 11 de 24 (46 %)**, meta a fijar con la piloto; 0 rechazos que se queden sólo en el teléfono; cola sin subir = 0 al terminar; facilidad ≥ 5.5 de 7 con 3–5 contadores observados [§13.4].

### P1-rec · Recuento dirigido — NUEVA (modo de P1)

- **Usuario:** equipo de recuento (teléfono y escáner, caminando).
- **La frase:** *«¿Está este producto en alguna de estas ubicaciones?»*
- **Cinco preguntas.**
  1. *Qué ve:* el producto a buscar (nombre, presentación, foto si hay) y la lista de **ubicaciones posibles**, en orden de recorrido; al final, «no está en ninguna».
  2. *Qué no:* ⛔ la cantidad teórica y el primer conteo.
  3. *Accesibilidad:* igual que P1.
  4. *Ligada a:* F4 (de donde sale la tarea y adonde vuelve el resultado).
  5. *Sí:* es lo que impide borrar mercancía que sí estaba.
- **Clics con N productos.** Hoy: **no existe** (P1 no tiene modo recuento [P]). Meta: el sistema **entrega** el siguiente producto (como la cola de racks): por producto, escanear + cantidad + Enter (**2**) en cada ubicación donde aparece, o **1** «no está en ninguna» con la confirmación de haber escaneado los carteles. ≈ **2N** en el caso común.
- **Siguiente paso preparado:** el siguiente producto de su lista, ordenado por recorrido para no cruzar la tienda.
- **Criterio de éxito:** % de «pasan a cero» que el recuento **encontró** (hoy NO MEDIDO; es el dato que dice si la compuerta sirve); tiempo de la lista completa; 0 recuentos hechos por quien contó esa ubicación.

### P3a · Supervisión en vivo — MEJORAR (se separa del folio)

- **Usuario:** supervisor de zona (tableta).
- **La frase:** *«¿Va a tiempo, y quién está detenido?»* [S §1]
- **Cinco preguntas** [S §3–4].
  1. *Qué ve:* (1) el veredicto de la fase («Fase 1: faltan 58 productos en 3 racks. No se puede avanzar»); (2) dónde está lo que falta, por rack; (3) quién cuenta qué rack y **hace cuánto que no captura**; (4) el ritmo de la última media hora y cuánto falta a ese ritmo.
  2. *Qué no:* editar el equipo; «Equipos por pasillo»; «Calcular discrepancias»; «Cancelar» en la barra; jornadas e interrupciones a primer nivel; «Reconciliar»; **el teórico y las diferencias**.
  3. *Accesibilidad:* tableta; «detenido» con palabra, no sólo color.
  4. *Ligada a:* P1 (el contador), F4 (al terminar la vuelta), F1 (si hay más de un supervisor, el reparto de racks entre supervisores sale del evento).
  5. *Sí.*
- **Lo que le falta** [P] [S]: liberar y reasignar un rack; ver **todos** los racks, no sólo «en curso»; distinguir «terminado vacío» de «terminado con capturas»; ver los racks que quedaron fuera de la cola.
- **Clics con N racks detenidos.** Hoy: liberar o reasignar **no se puede (∞)**; avanzar fase *(est.)* 1 + confirmación, y «avanzar igual» manda `forzar` **sin motivo** (V8). Meta: por rack detenido, **2** (tocar el rack → «liberar» o «reasignar a X», con la persona libre ya propuesta); avanzar fase: **1**, propuesto por el sistema al llegar al 100 %; «avanzar igual» exige motivo y **no salta la compuerta**.
- **Siguiente paso preparado:** al cerrar la última vuelta, la pantalla **lleva a F4** (o avisa a la mesa) en vez de quedarse en un 100 %.
- **Criterio de éxito** [§13.2]: tiempo desde que abre la pantalla hasta liberar o reasignar; racks tomados más de 15 min sin capturas; liberados por el supervisor = abandono.

### F4 · Compuerta de cobertura y auditoría — NUEVA ⭐

- **Usuarios:** mesa de control (laptop, prepara); capitán (firma).
- **La frase:** *«¿Se puede aplicar el cero, y si no, qué falta?»*
- **Cinco preguntas.**
  1. *Qué ve:* el veredicto («No se puede aplicar el cero: 3 de 4 condiciones») y las cuatro condiciones, **cada una con su número y su lista sin buscar**: (1) ubicaciones del mapa cerradas, contando las vacías a propósito; (2) «pasan a cero» —con existencia en la foto y sin captura, o capturado en 0, o `faltan_del_catalogo`— con su estado de recuento, priorizada por «sin venta desde el último conteo» [A3]; (3) sobrantes revisados; (4) fuera de recorrido declarado. Abajo, la muestra en dos sentidos.
  2. *Qué no:* montos de diferencia (son de F5); el resolver.
  3. *Accesibilidad:* laptop, teclado; listas largas con su total declarado (estándar §1.2): 48–550 renglones por tienda esperados.
  4. *Ligada a:* P3a (de donde llega), P1-rec (a donde manda), `/almacen/rutas/contar` (camionetas), F5 (a donde sigue).
  5. *Sí:* es **la** pantalla del cuadre a cero.
- **Clics con N productos a recontar.** Hoy: **no existe**; lo más cercano son los bloqueos de P3. Meta: las cuatro listas se arman **solas** (0); el reparto al equipo de recuento es **automático** (0), la mesa sólo reasigna excepciones (2 por excepción); declarar fuera de recorrido: **1 por concepto** (tránsito, terceros, camionetas) con su motivo; **1** «generar acta» cuando las cuatro están en verde + **1 firma** del capitán.
- **Siguiente paso preparado:** con el acta firmada, la acción en bloque que lleva a 0 lo recontado (K4) queda disponible **para F6**, y F5 se abre con las diferencias ya calculadas.
- **Criterio de éxito:** tiempo del fin del conteo al acta [§13.2]; % de «pasan a cero» confirmados por el recuento; 0 ceros aplicados sin acta (la compuerta **rota a propósito** una vez, §12.3).

### F5 · Investigación por causa — NUEVA

- **Usuario:** investigador (escritorio).
- **La frase:** *«¿Por qué difiere cada renglón?»*
- **Cinco preguntas.**
  1. *Qué ve:* el veredicto («de $X de diferencia bruta a costo sin IVA, explicado $Y; faltan N renglones; vence en 14 h»); los renglones **agrupados por sospecha**, en el orden del plan (corte → producto parecido → mal ubicado → unidad o costo → captura → merma conocida → desconocida), ordenados por **cuánto cuesta cada uno** [S §3 nivel 2]; por renglón, la ecuación de P5 (había + entró − salió = debía quedar, contra lo contado).
  2. *Qué no:* el resolver de cantidades «a mano» sin causa; la aprobación.
  3. *Accesibilidad:* montos con base, cantidades con unidad, neta **y** bruta juntas.
  4. *Ligada a:* P5 (la ecuación), F3b (folios del corte), P9 (dónde vive), F6 (a donde sigue).
  5. *Sí:* hoy el motivo es **opcional** («Clasificar (opcional)», V6) y hay **tres** catálogos de causa (dos del conteo [§14.2] y el de Prevención [C]).
- **Clics con N renglones.** Hoy *(est.)*: «Resolver» por renglón = abrir + cantidad + motivo opcional + guardar ≈ **4N**. Meta: las causas que el sistema **prueba** (documento del otro lado del corte; encontrado por el recuento en otra ubicación; par faltante-sobrante de la misma familia confirmado) se aceptan **en lote: 1 por grupo**; las que sólo sospecha, **2 por renglón** (elegir causa + evidencia); la merma desconocida, **1** al final con el monto calculado.
- **Siguiente paso preparado:** cuando «Σ causas + merma desconocida = bruta», el documento **pasa solo a F6** con su resumen.
- **Criterio de éxito** [§13.2]: renglones investigados por hora; **% aprobados sin causa = 0**; investigación cerrada en 24 h.

### P5 · Diferencias (Kepler) — CONSERVAR

Ya publica bruta y neta, cobertura y la ecuación por producto [P]. Se conserva como línea base y su
ecuación se **reusa** en F5 (no se reinventa). Pendiente: «a costo, sin IVA» en cada monto (V5).

### `/almacen/prevencion` · Expedientes de investigación — DECIDIR

Existe con su propio catálogo de causa raíz (`EC, ER, EA, DC, DP, TR, UB, MR, PNI`) y endpoints
`from-count` y `from-kepler` [C]. Si F5 se construye aparte, son **dos investigaciones del mismo
renglón** (ADR-056). Decisión del PM: F5 abre el expediente de Prevención sólo para la merma
desconocida grande, o lo absorbe.

### F6 · Aprobación por monto — NUEVA

- **Usuario:** aprobador (escritorio); segundo nivel si el monto lo pide.
- **La frase:** *«¿Apruebo este ajuste?»*
- **Cinco preguntas.**
  1. *Qué ve:* el veredicto («Ajuste de Yurécuaro: faltante $A, sobrante $B, neto $C, a costo sin IVA; 0 renglones sin causa; N sin costo coherente, declarados»); quién contó, quién investigó y quién aprueba (tres nombres distintos, verificados por el sistema); el faltante sin explicar contra el **3 % del costo del inventario** (CFF art. 55); las excepciones por nombre.
  2. *Qué no:* el detalle de captura; editar cantidades.
  3. *Accesibilidad:* desglose de cada total a sus renglones (estándar §2.5).
  4. *Ligada a:* F5 (de donde llega; «regresar» vuelve ahí con la razón), F7a (a donde sigue).
  5. *Sí:* hoy «Reconciliar» está en P3, verde, a la vista durante el conteo [S §4], y no tiene niveles.
- **Clics.** Hoy *(est.)*: «Reconciliar» + confirmación = **2**, un solo nivel. Meta: **2 por aprobador** (revisar + aprobar) sobre el documento entero, no por renglón; «regresar» con motivo = 2. Lo aprobado no se edita: contraajuste ligado.
- **Siguiente paso preparado:** al aprobar, el **documento para Kepler se genera solo** y aparece en F7a; la póliza queda armada para Contabilidad.
- **Criterio de éxito:** 0 aprobaciones por quien contó o investigó (la regla ya existe en el código para contar y resolver [C]); 0 ajustes editados después de aprobar; tiempo del acta al ajuste.

### F7a · Exportación a Kepler y acuse — NUEVA

- **Usuario:** un **tercero** que captura en Kepler (no aprobó, no contó).
- **La frase:** *«¿Ya quedó el ajuste en Kepler?»*
- **Cinco preguntas.**
  1. *Qué ve:* el estado (sin emitir / exportado / capturado), el documento `N-A-30` / `N-D-30` con fecha del corte, y el folio de Kepler una vez capturado.
  2. *Qué no:* la investigación.
  3. *Accesibilidad:* el archivo se descarga con nombre que dice tienda, fecha y folio.
  4. *Ligada a:* F6, Kepler, F8 (el análisis corre al acusar).
  5. *Sí:* ⭐ **el backend ya existe** (`GET :id/kepler-export`, `POST :id/kepler-export/ack`, `GET :id/kepler-export/status`) y **ningún componente lo llama** [P]: un folio reconciliado hoy no mueve el ERP.
- **Clics.** Hoy: **imposible desde la pantalla (∞)**. Meta con captura manual: **1** descargar + **2** acuse (folio de Kepler + confirmar). Meta con lectura del ODS: **0** (el sistema reconoce el documento en `kepler_ods` y acusa solo, §6). Con escritura de la Suite en Kepler (K2, decisión de Edgar): **0**.
- **Siguiente paso preparado:** al acusar, **F8 se genera solo** y F7b recibe la evidencia.
- **Criterio de éxito:** 100 % de folios aprobados con acuse; días del aprobado al acuse; 0 acuses sin documento en Kepler.

### F7b · Expediente fiscal — NUEVA

- **Usuario:** Fiscal (escritorio).
- **La frase:** *«¿Está completo el expediente de este inventario para el SAT?»*
- **Qué ve:** lista de evidencia **armada por el sistema** (instructivo vigente, actas de inicio, cobertura y cierre, capturas, bitácora del corte, reconteos, aprobaciones, acuse); lo que falta; avisos pendientes (donación, destrucción con 30 días, convenio); robo → acta ante el MP; faltante sin explicar contra el 3 %.
- **Clics.** Hoy: **no existe**. Meta: **0** para armar; **1 por aviso** que sí es decisión (donar, destruir, levantar acta).
- **Siguiente paso preparado:** marca el evento como cerrado en F1 y en el calendario de la red.
- **Criterio de éxito:** 100 % de expedientes completos a día +10; conservación 5 años.

### F8 · Indicadores del evento — MEJORAR (evoluciona P4)

- **Usuarios:** capitán y Edgar/Dirección (lectura).
- **La frase:** *«¿El inventario mejoró el registro, y por qué?»*
- **Qué ve:** los 12 indicadores de la etapa 8, **cada uno con su línea base A1–A9 al lado**; bruta y neta; pasan a cero y sobrantes confirmados; merma conocida y desconocida por separado; ritmo; horas del corte al ajuste; % de renglones que cambian entre vueltas.
- **Lo que le falta a P4** [P]: bruta, línea base, % explicado, merma por separado, 3 %, ritmo y tiempos; montos con su base.
- **Clics.** Hoy: P4 se abre con `SUPERVISAR` (Dirección no entra salvo por `superadmin`). Meta: **0** para generar (sale al acusar); lectura sin clics; desglose a un clic.
- **Siguiente paso preparado:** la lista de lecciones con dueño, y el ritmo medido **cargado en F1** para dimensionar la siguiente tienda.
- **Criterio de éxito:** la pantalla y el análisis dan **la misma cifra** [§13.2].

### P6, P7 — sin trabajo en esta fase

- **P6 Programa ABC:** se queda para el cíclico; no es el calendario del trimestral.
- **P7 Pasillos y equipos:** se **retira** de la pestaña y de las rutas: lee un catálogo de 0 filas en Yurécuaro y repite un reparto que ya hace la cola de racks [S].

---

## 4. Las interfaces por usuario (vista inversa)

| Usuario | Sus interfaces, en el orden en que las usa |
|---|---|
| Coordinador | F1 → P2 (lectura) → F8 |
| Capitán | F2 → F3a → F3b (firma) → P3a (lectura) → F4 (firma) → F8 |
| Supervisor | P3a |
| Contador | P1-pre → P1 |
| Recuento | P1-rec |
| Mesa de control | F4 |
| Encargado | F3a → F3b (testigo) → F4 (testigo) → F5 (comentario) |
| Investigador | F5 (con P5 y P9 de consulta) |
| Aprobador | F6 |
| Tercero que captura | F7a |
| Fiscal | F7b |
| Edgar / Dirección | F1 (firma de tolerancias) → F8 |
| Quien gestiona ubicaciones | P8 → P9 |

---

## 5. Separación de funciones aplicada a las interfaces

### 5.1 Qué no puede ver ni hacer cada usuario

| Usuario | No ve | No hace |
|---|---|---|
| Contador | Teórico, diferencia, lo que contó otro, las listas de la compuerta | Supervisar el folio donde cuenta; recontar su propia ubicación; contar la 2.ª vuelta del producto que contó en la 1.ª |
| Recuento | Cantidad teórica, primer conteo | Recontar una ubicación que contó |
| Supervisor | ⭐ El teórico y las diferencias **mientras se cuenta** | Resolver diferencias; aprobar; avanzar sin motivo; cancelar desde la barra |
| Mesa de control | — | Contar, resolver, aprobar |
| Encargado (custodio) | El teórico durante el conteo | **Contar su tienda, armar el equipo, editar el mapa durante el evento, ajustar existencia fuera del folio, capturar el ajuste, aprobar** |
| Capitán | — | Escanear; ser de la misma sucursal |
| Investigador | — | Aprobar el ajuste que investigó |
| Aprobador | — | Haber contado o investigado ese folio; editar lo aprobado |
| Tercero que captura | — | Aprobar |
| Prevención (si es observador) | — | Operar lo que audita (supervisar, contar) |

### 5.2 Dónde hoy no se cumple

| # | Qué pasa hoy | Evidencia | Qué regla rompe | Dónde se corrige |
|---|---|---|---|---|
| S1 | ⛔ **El encargado arma el equipo que cuenta su tienda**, contadores **y supervisores**, y en **cualquier** sucursal: `ASIGNAR` no tiene alcance | Migración `20261006200000` (IC.23); `POST :id/assignments` con `role: counter\|supervisor` [C] | Quien custodia no cuenta ni elige quién cuenta | F1: en folios de cuadre a cero, los grupos los arma el coordinador; el encargado queda fuera. **Si el encargado puede asignarse a sí mismo: NO VERIFICADO** |
| S2 | ⛔ **El encargado puede dar de baja o bloquear ubicaciones**, que con cuadre a cero es sacar mercancía del universo y borrarla | Matriz: `encargado_tienda` con «G» en Ubicaciones [M] | Custodio no toca el control | F2 congela el mapa por evento; P8 niega cambios durante el evento |
| S3 | **El encargado y el supervisor pueden ajustar existencia fuera del folio** | `COMMERCIAL_INVENTORY_AJUSTAR` [M]; qué tabla mueve hoy ese ajuste: **NO VERIFICADO** | El ajuste lo captura un tercero | Bloquear durante el evento (congelar movimientos de la Suite) |
| S4 | **El almacenista trae `CONTAR` por rol**: puede contar su propia sucursal | [M §5.1 regla 3] | Custodio no cuenta | En folios de cuadre a cero, P1 rechaza a personal de la tienda **sin pareja** de fuera (K7) |
| S5 | ⛔ **`SUPERVISAR` hace cinco oficios** (abrir, vigilar, ver teórico, resolver, forzar). La mesa o el supervisor que la reciba puede **resolver** y **forzar** | [C] | La mesa no aprueba; el supervisor no investiga | Partir la llave: vigilar (P3a) · controlar (F4) · investigar (F5). Nombres por crear |
| S6 | ⛔ **`RECONCILIAR` aprueba, exporta y acusa**; no hay segundo nivel por monto | `kepler-export` y `ack` con `RECONCILIAR` [C] | «Aprueba quien no contó; captura un tercero»; escalonado por monto | F6 con niveles; F7a con llave propia del acuse |
| S7 | **«Avanzar igual» y «Cancelar» sin motivo**; `forzar` salta cobertura | V8 [P]; `advance-pass {forzar:true}` [B] | Nada se salta sin motivo | P3a: motivo obligatorio; **`forzar` nunca salta F4** |
| S8 | **La ceguera se esquiva quitándose del equipo**, no protege folios sin contadores asignados, y `superadmin` pasa todo | [B §2 punto 8] | Conteo ciego | En folios de cuadre a cero: equipo obligatorio y congelado (contadores); god-mode **no** cuenta |
| S9 | **Prevención fue líder-supervisor en el piloto** | [6c] reparto: líderes `finanzas_operativo` y `prevencion_auxiliar` con `SUPERVISAR` | Quien audita no opera [M §5.1 regla 2] | Prevención como mesa de control u observador, no como supervisor |
| S10 | **Compras aprueba** (tiene `RECONCILIAR`); el plan dice Contraloría | [M §5.2] | Aprobación independiente | **Decisión de Edgar** (§7) |
| S11 | **Quien sólo está asignado entra a contar sin llave**, y no hay otra puerta visible | V17 [P] | — (alcance, no separación) | Verificar en la piloto |
| S12 | **Las listas de recuento revelan el teórico** | [B riesgo 7] | Ceguera del recuento | P1-rec entrega producto y ubicaciones, **nunca** la cantidad |

### 5.3 Llaves: qué existe y qué hay que crear

| Papel | Llave hoy | ¿Alcanza? | Qué falta |
|---|---|---|---|
| Contador | `CONTAR` | Sí | Regla de pareja para personal de la tienda |
| Recuento | `CONTAR` | Para capturar, sí | Grupo «recuento» en el folio (hoy sólo `counter`/`supervisor`) |
| Supervisor | `SUPERVISAR` | Sobra | Llave de vigilar sin teórico (**por crear**) |
| Mesa de control | — | No | **Por crear** |
| Capitán / encargado (firmas) | — | No | **Por crear** (firmar actas; el encargado sólo como testigo) |
| Coordinador | `SUPERVISAR` (lo más cercano) | Sobra y falta | **Por crear** (evento) |
| Investigador | `SUPERVISAR` (resolver) | Sobra | **Por crear**, o mover el resolver a una llave propia |
| Aprobador | `RECONCILIAR` | Un nivel | Segundo nivel por monto (**por crear**) |
| Tercero que captura | `RECONCILIAR` | Sobra | Llave del acuse (**por crear**) |
| Fiscal | — | No | **Por crear** o reusar una de `/contabilidad` |
| Dirección | `superadmin` | Por accidente | Lectura de F8 sin supervisión |

⚠️ **Regla 20 del repo:** cada llave nueva se **reparte por migración** en la misma entrega, a
personas con nombre, y cada persona vuelve a entrar (los permisos viajan en la sesión, E6 [6c]).

---

## 6. Qué hace el sistema solo, etapa por etapa

> La persona decide la excepción; el sistema hace lo que ya sabe. **Automatizar no es adivinar**
> (estándar §4.7): lo que hace solo respeta las mismas exclusiones que respetaría la persona, y
> lo que sólo **sospecha** lo propone, no lo aplica.
>
> ⛔ **Lo que no se automatiza nunca:** las capturas que **son el testigo** del control (contar,
> recontar, la cuenta física de ubicaciones del capitán, verificar una caja por familia).
> Automatizarlas borra el control.

| Etapa | Lo hace el sistema solo | Lo que queda en la persona | Clics humanos que quita |
|---|---|---|---|
| **0 · Reglas** | Liga la versión vigente del instructivo a cada evento y avisa si tiene más de 2 años | Firmar las reglas (DEC) | — |
| **1 · Planeación** | Propone el calendario de la red (piloto primero, una tienda tras otra, domingos); calcula la cuadrilla con el ritmo medido en el evento anterior; calcula el tamaño esperado de «pasan a cero» [A3]; rechaza un capitán de la misma sucursal y custodios en los grupos; precarga tolerancias por clase | Fecha, tienda, capitán, nombres de los grupos, tolerancias (DEC) · cuenta física del mapa (TEST) · aprobar el mapa (DEC) | El armado del folio (≈8–10 → 0) |
| **2 · Preparación** | Marca solos los puntos comprobables: pendientes de captura en Kepler (del ODS), negativos listados, preconteos firmados, mapa = cuenta física; congela traspasos de la Suite a la hora fijada | Separar zonas, verificar presentaciones, pesar granel (físico/TEST); «tienda lista» (DEC) | La mayoría de la lista de verificación |
| **3 · Corte** | ⭐ A la hora del evento: **toma la foto del teórico con negativos**, guarda último y primer folio por tipo de documento, lista el tránsito por folio, **abre el folio y la cola de racks**, y arma el acta para firmar | Firmar el acta (DEC del capitán; testigo el encargado) | Abrir folio + armar acta (≈10 → 1) |
| **4 · Conteo** | Entrega el siguiente rack (ya existe); detecta silencios > 15 min (ya existe); calcula discrepancias al entrar la captura que completa el renglón (ya existe [F]); propone el avance de fase al 100 %; propone a quién reasignar un rack detenido | Contar (TEST); liberar o reasignar (DEC, excepción); avanzar de fase (DEC) | «Calcular discrepancias» (1 → 0); elegir rack (ya en 0) |
| **5 · Cobertura** | ⭐ Arma las **cuatro listas** (ubicaciones abiertas, pasan a cero, sobrantes, muestra en dos sentidos, mitad al azar y mitad dirigida: clase A, familias parecidas, granel, capturas por nombre K8); **reparte el recuento** a quien no contó esa zona; marca cada condición en verde cuando se cumple; arma el acta | Recontar (TEST); declarar fuera de recorrido (DEC); recontar zona que falló (DEC); firmar el acta (DEC) | Armar y repartir listas (todo) |
| **6 · Conciliación** | ⭐ **Sospecha de causa** por renglón en el orden del plan, y **prueba** las que puede: documento del otro lado del corte (por folio), encontrado por el recuento en otra ubicación (mal ubicado), par faltante-sobrante de la misma familia; calcula la ecuación por producto; valúa a costo **sin IVA** sólo con costo coherente con la unidad y **declara** el resto; suma «Σ causas + desconocida = bruta» | Confirmar en lote lo probado (CONF); causa de lo sospechado (DEC); merma desconocida (DEC) | ≈4N → 1 por grupo + 2 por excepción |
| **7 · Ajuste** | Al aprobar: **genera el documento para Kepler** (`conteo − foto`, con fecha del corte, idempotente); arma la póliza; **acusa solo** si encuentra el documento en el ODS [R; que el ODS replique ese documento a tiempo: **NO VERIFICADO**]; arma el expediente fiscal con toda la evidencia; calcula el faltante sin explicar contra el 3 % | Aprobar por nivel (DEC); avisos de donación o destrucción y acta ante el MP (DEC); capturar en Kepler mientras la Suite no escriba (CAP, K2) | Exportar + acusar (∞ → 0–3) |
| **8 · Indicadores** | **Corre el análisis del evento al acusar** y lo publica contra la línea base; carga el ritmo medido en el siguiente evento | Lecciones y dueños (DEC) | Todo el cálculo |

**Las decisiones que quedan, por evento** (sin contar excepciones): fecha y tienda · capitán ·
grupos · tolerancias · aprobar el mapa · tienda lista · acta de corte · avanzar de fase · fuera de
recorrido · acta de cobertura · aprobar el ajuste. **Once.**

---

## 7. Lo que no se sabe, y quién lo contesta

| # | Pregunta | Por qué importa | Quién contesta |
|---|---|---|---|
| Q1 | **Quién es el coordinador de la red** | Sin él no hay calendario ni dimensionamiento | Edgar |
| Q2 | **Quién es el capitán de cada evento** (de otra sucursal u oficina) | Firma las dos actas; es el testigo de la cuenta física | Edgar |
| Q3 | **Quién es la mesa de control.** ¿Prevención? Si es Prevención, deja de ser líder-supervisor (S9) | Es la compuerta del cero | Edgar |
| Q4 | **Quién investiga y quién aprueba**, y si el aprobador es Finanzas o sigue siendo Compras (S10) | Separación de funciones de la etapa 7 | Edgar |
| Q5 | **Los montos de la aprobación escalonada** (cuándo sube a Dirección) | Sin montos no hay niveles | Edgar (con las tolerancias) |
| Q6 | **Quién hace de Fiscal** y si su llave sale de `/contabilidad` | No existe el puesto | Edgar; la llave, el PM |
| Q7 | **Quién captura en Kepler** mientras la Suite no escriba (K2) | «Captura un tercero» | Edgar |
| Q8 | **Si la gente de la tienda cuenta** y en qué pareja (K7 / A8 [6c]) | Custodio no cuenta solo | Edgar |
| Q9 | **La octava persona** del piloto, que cierra sin haber contado (A7 [6c]) | Sin ella, nadie puede cerrar | Edgar |
| Q10 | Si el encargado puede **asignarse a sí mismo** como contador | S1 | PM: leer `assignableUsers` / `setAssignments` y probarlo en el stack de desarrollo |
| Q11 | Qué tabla mueve hoy `COMMERCIAL_INVENTORY_AJUSTAR` | S3 | PM: leer `commercial-inventory.controller.ts` |
| Q12 | Quién tiene `COMMERCIAL_ROUTE_COUNT_REGISTRAR` y si el conteo de camión sirve para el corte (manda a cero lo no listado) | Camionetas = fuera de recorrido | PM: regenerar la matriz (`npm run docs:matriz-accesos`) |
| Q13 | Quién tiene `COMMERCIAL_INVENTORY_CANCELAR_CONTEO` | Cancelar tiene que estar en pocas manos (11 de 13 folios cancelados) | PM: matriz regenerada |
| Q14 | Si el ODS replica los `N-A-30` / `N-D-30` a tiempo para acusar solo | F7a con 0 clics | PM: medir contra el inventario de septiembre [A1] |
| Q15 | El ritmo propio (renglones por hora-persona) | Dimensiona la cuadrilla en F1 | La piloto [A10] |
| Q16 | Si el escáner, el teléfono y el teclado real dejan los 420 px simulados | Criterio de P1 | La piloto (prueba de los ocho disparos [6c §6b]) |
| Q17 | Si los permisos por persona del piloto (CONTAR, SUPERVISAR, ASIGNAR) se aplicaron y siguen vivos | La matriz no los ve | PM: `identity.user_permissions` en sólo lectura |
| Q18 | Si F5 absorbe los expedientes de Prevención o los llama | Un solo catálogo de causas (ADR-056) | PM |

---

## Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-01 | Capa 3 escrita: diez papeles con su puesto, dispositivo, saber y llave; matriz etapa × usuario con tipo de tarea; 23 interfaces (11 nuevas) con sus cinco preguntas, clics con N registros, siguiente paso y criterio de éxito; doce puntos donde la separación de funciones no se cumple; «qué hace el sistema solo» por etapa (once decisiones humanas por evento); dieciocho preguntas abiertas. Incorpora las dos reglas del PM: menor cantidad de clics y automatizar lo que el sistema pueda generar | Agente analista, para el PM |
