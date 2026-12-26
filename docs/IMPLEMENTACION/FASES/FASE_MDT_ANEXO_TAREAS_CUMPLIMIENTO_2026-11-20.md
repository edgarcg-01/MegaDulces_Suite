# Fase MDT — Anexo: Tareas por puesto, cumplimiento que se puede creer

> **Anexo de [`FASE_MDT_MIGRACION_MDTASK.md`](FASE_MDT_MIGRACION_MDTASK.md)**, no plan rival. El plan
> principal migra el manual de MDTask y lo deja entregable (`MDT.1`–`MDT.3`); este anexo cubre lo que
> falta para que **la entrega diga la verdad y se pueda dar seguimiento por persona**: evidencia del
> momento, asistencia, horarios, historial y expediente. Items nuevos con prefijo `MDT.5.*`.
> Escrito para revisión del PM. Nada de esto está implementado.

> ⭐ **Plan maestro.** Este archivo es el plan maestro del frente: todo lo que se actualice, cree o
> mida se anexa **aquí**, dirigido al PM. Su tarjeta es el issue **#100** del repo privado del PM
> («[MDT] Anexo tareas por puesto y cumplimiento — revisión del PM»). El **Registro para el PM**
> (abajo) dice qué cambió en cada vuelta; el **Plan maestro por sesión** (§13) dice qué hace cada
> sesión y cuándo está terminada.

---

## Registro para el PM

| Fecha | Qué cambió en este documento | Por qué | Dónde |
|---|---|---|---|
| 2026-11-20 | Versión inicial: auditoría, medición en prod, plan por entregas, diseño revisado | Pedido del dev, decisiones de negocio D1–D4 | todo |
| 2026-11-20 | **Respuesta a la revisión del PM (#100):** items renumerados `MDT.4.*` → **`MDT.5.*`** · 6 observaciones de diseño (`MDT.5.UI.11`–`.16`) y 6 de ingeniería (`ING.1`–`.6`) agregadas · cupo corregido a **9 🔨** · el piloto pasa a **compuerta dura** · `ING.3` **verificado**: no hace falta puerto · plan maestro por sesión | Revisión del PM, 2026-11-20 | §14, §8, §6, §13, observaciones al final |
| 2026-11-20 | **S1 · `MDT.5.0` en código (🔨, local, sin commit):** la evidencia se guarda sin EXIF; HEIC, PNG, WebP y GIF se rechazan; la pantalla re-codifica toda foto a JPEG. **Hallazgo nuevo:** había un tercer camino del EXIF que el plan no tenía: toda foto de 1600 px o menos viajaba **tal cual**. Se empezó por S1 con la compuerta del piloto vigente porque es privacidad (D12, propuesta; **falta tu firma**) | Decisión del dev, 2026-11-20 | §9 `MDT.5.0` · §12 · §13 S1 |
| 2026-11-23 | **S1 · prueba local:** `/tareas` ya corre en el entorno local del dev con el catálogo real del manual y un usuario ficticio de rol piloto (sin tocar prod ni el registro de migraciones). **Hallazgo nuevo `ING.7`:** el endpoint de evidencia promete 10 MB pero acepta 2 MB, así que un PDF de más de ~1.4 MB daría error; las fotos no se ven afectadas. Te propongo que vaya como item aparte, no dentro de S1 | Hallazgo del dev, 2026-11-23 | Observaciones de ingeniería `ING.7` · §12 |
| 2026-11-23 | **S1 · subida de evidencia probada de punta a punta en local (4 de 4):** una foto JPEG **con GPS** entra (201) y lo que queda guardado, en la base y en el bucket, es la versión limpia: sin Exif ni GPS. Una foto HEIC, una PNG y un JPEG dañado se rechazan (400) con su mensaje, y no dejan ninguna fila. Se probó con un usuario de rol piloto, no superadmin. Para cerrar S1 falta la prueba en el CI (`pruebas-db`) y prod | Prueba del dev, 2026-11-23 | §12 · §13 S1 |

---

## Para el PM — en una página

**Qué te pido (tres cosas):**

1. **Que el piloto arranque.** Las llaves están repartidas desde el 2026-11-14 (Dirección, RH y
   superadmin), pero en 30 días **nadie ha entregado una tarea**: 2 aperturas, 0 fotos, 0 entregas,
   y RH nunca entró (`analytics.ui_usage`, medido 2026-11-20). Es el paso 0 del corte de MDT. Sin
   entregas no hay nada que verificar ni que medir. No es código: es que Dirección y RH entreguen
   sus tareas una semana y corrijan la hora límite. **Desde la revisión del PM es compuerta dura**
   (`ING.2`): la Entrega A no arranca hasta que haya entregas limpias en prod (cuántas: D11), y el
   corte no se agenda hasta que una entrega complete el flujo de punta a punta.
   ⚠️ **Con una excepción que hay que decidir (D12):** si el piloto empieza a subir fotos antes de
   `MDT.5.0`, esas fotos se guardan **con su EXIF** (GPS incluido). Recomiendo que `MDT.5.0` —sólo
   limpiar metadatos, una pieza chica— vaya **antes** que las primeras fotos del piloto.
2. **Aprobar la Entrega A antes del corte `MDT.C1`** (§0, §8). Hoy, cuando el manual se reparta a
   todos, el sistema diría «entregada a tiempo, 100 % con evidencia» aunque:
   - la foto sea de la galería de la semana pasada (la hora la pone el teléfono);
   - la persona estuviera de descanso (aparece «sin entregar»);
   - la tarea venza a las 23:00 (todas las 51), así que «0 vencidas» toda la tarde.

   Y las fotos se guardan **con sus metadatos**: un HEIC de iPhone conserva el GPS (privacidad).
3. **Firmar o reasignar las decisiones abiertas** (§6): D2b · D6 · D7 · D8 · D9 · D10 · D11 · D12
   · y D5, si entra ya con el cupo excedido (**9 fases 🔨 contra 4** según el tablero del PM; la
   tabla de `CLAUDE.md` cuenta 8 porque no tiene fila de **MSP** — hay que agregarla).

**Lo que negocio ya decidió** (comunicado el 2026-11-20): la ubicación se adjunta al tomar la foto
(condicionada al aviso de privacidad) · la galería se prohíbe · no hay ranking, sí un expediente por
persona · el jefe ve asistencia y horarios sólo de su gente o de su sucursal.

**Cuánto cuesta (estimación, la corrige el dueño):**

| Entrega | Qué contesta | Esfuerzo estimado | Cuándo |
|---|---|---|---|
| A | ¿Lo que dice «entregada» es cierto? | 2–3 semanas (8 items, C0→C3) | Antes del corte |
| B | ¿Quién falla, en qué y desde cuándo? (expediente por persona) | ~2 semanas | Después del corte, con 2 semanas de entregas |
| C | ¿Cómo se entrega más fácil y a tiempo? (avisos, menos toques) | 1–2 semanas | Con lo medido en A y B |

**El dinero en juego** es indirecto y NO MEDIDO: aquí no se paga ni se cobra. El riesgo es que
**un jefe decida sobre una persona con una cifra falsa**, y guardar un dato personal (ubicación)
sin aviso.

**Si no se hace:** el corte saca a la gente de MDTask hacia un sistema que no distingue una foto de
hoy de una de la galería, ni un descanso de una falta. El primer reporte de cumplimiento sería
inservible, y corregirlo después cuesta más (con datos ya publicados).

**Dependencias que no son de esta fase:** el expediente por persona y `esDeMiGente` son el trabajo
RH.16, que está **sin PR** (D10). El volumen dentro de `platform` no se pudo medir: el rol de
lectura no tiene acceso (D9).

**Cómo leer el resto:** §0 cómo encaja en las fases · §1 auditoría de hoy (12 hallazgos) · §4 lo
medido · §6 decisiones · §8 el orden · §9 los items con criterios Dado/Cuando/Entonces · §9b y
«Observaciones de diseño» al final: el diseño de las pantallas nuevas, revisado antes de construir.

---

```
OBJETIVO: Que «entregó su tarea» signifique que la hizo ese día, en su lugar de trabajo, en un día que
          trabajó — y que el jefe y RH puedan ver el cumplimiento de cada persona en el tiempo, en su
          expediente, sin un ranking.
MÉTRICA:  Entregas cuya evidencia se puede verificar (foto tomada en el momento + hora del servidor +
          ubicación adjunta + día trabajado según el checador)
          HOY: 0 de 0 — en 30 días la API registra 2 aperturas (`POST /checklists/runs`), 0 fotos
               subidas y 0 entregas, en 2 días, sólo de Dirección y superadmin (`analytics.ui_usage`,
               2026-10-21 → 2026-11-20, medido 2026-11-20). Y aunque las hubiera, 0 % sería
               verificable POR CONSTRUCCIÓN: el modelo no guarda origen de la foto ni ubicación
               (columnas de `platform.checklist_run_files` leídas en prod) y no cruza asistencia
          → META: 100 % de las entregas nuevas, desde el corte MDT.C1
          Guarda: entregas por persona y día NO bajan por la fricción de la cámara (línea base: la
                  del piloto, cuando arranque — HOY no hay con qué comparar)
CAPA TOPE: C3
ÁREA:      Plataforma (toca RH: asistencia, horarios y expediente)
DUEÑO:     lead de MDT firma · dueño técnico: el de MDT (por asignar en el plan principal)
ESTADO:    ⬜ revisado por el PM el 2026-11-20 (issue #100: «sólido, no necesita reescritura»).
           MDT está 🔨 y hay 9 fases 🔨 contra un tope de 4 (tablero del PM; `tablero.js` cuenta 8
           porque `CLAUDE.md` no tiene la fila de MSP): este anexo NO abre fase, agrega items a MDT
```

**Con qué se midió:** código de `main` y del árbol local (nivel C) + consultas de sólo lectura a
`pg-prod` (`BEGIN READ ONLY`, `system_identifier` verificado en cada consulta, tenant `mega_dulces`,
2026-11-20). La pantalla viva (nivel A): **NO MEDIDA**. Los scripts de medición no se versionan
(usan el rol de lectura del `.env`); las consultas van transcritas en §4.

---

## 0. Cómo encaja en las fases (método §1–§5)

- **No es fase nueva.** MDT ya tiene fila en el roadmap y está 🔨; estos items se suman a ella. Hay
  **9 fases 🔨 contra un tope de 4** (tablero del PM, 2026-11-20; `tablero.js` cuenta 8 porque la
  tabla de `CLAUDE.md` no tiene a MSP): meterlos ahora es decisión del PM, y queda escrita (§6, D5).
- **Ciclo de vida:** este anexo está en el paso 2 (**Plan**, ⬜). Pasa a 🔨 cuando el PM lo acepte
  **y** el «HOY» esté medido (método §2). Hoy lo está a medias: el uso sí (§4, E7), el volumen
  dentro de `platform` no (E5).
- **⭐ El hallazgo que manda sobre el orden:** el piloto **no ha arrancado** (0 entregas en 30 días,
  E7). El paso 0 del corte del plan principal —«el piloto revisa en prod y corrige la hora límite»—
  no ha ocurrido. Construir el monitoreo antes de que alguien entregue sería medir un universo vacío.
  Por eso el orden de §8 empieza por **destrabar el piloto**, y desde la revisión del PM (`ING.2`)
  es **compuerta dura**: la Entrega A no arranca hasta que el piloto produzca entregas limpias
  (D11), salvo `MDT.5.0` (privacidad, D12).
- **Las capas secuencian** (método §1): en cada entrega, C0 → C1 → C2 → C3, y una capa no sube
  hasta que la de abajo está verificada. Lo que no se pudo verificar se declara.
- **Tres entregas, cada una cierra con su DoD** (§11), en vez de una sola al final:

| Entrega | Qué contesta | Items | Cuándo |
|---|---|---|---|
| **A · Que el verde sea verdad** | «¿Lo que dice “entregada” es cierto?» | 5.0 · 5.1 · 5.2a · 5.3 · 5.2b · 5.4 · 5.5 · 5.6 | **Antes del corte `MDT.C1`** |
| **B · Seguimiento por persona** | «¿Quién falla, en qué y desde cuándo?» | 5.7 · 5.9 · 5.10 · 5.8 | Después del corte, con 2 semanas de entregas reales |
| **C · Menos fricción y avisos** | «¿Cómo se entrega más fácil y a tiempo?» | 5.12 · 5.11 · 5.13 · 5.14 | Con lo medido en A y B (toques, atrasos) |

---

## 1. En una pantalla

| Qué hay hoy | Evidencia |
|---|---|
| 4 pantallas: `/tareas/hoy`, `/tareas/entrega/:id`, `/tareas/equipo`, `/tareas/manual` (+ editor de la norma) | `app.routes.ts:1177-1210` |
| API `/checklists` (10 endpoints), motor en `libs/platform-core` | `checklists.controller.ts`, `checklists.service.ts` |
| 20 manuales · 51 tareas · 391 puntos (383 piden foto, 4 texto, 4 renglones); **45 puntos aceptan documento (PDF)** | siembra `20261113175536_mdt_manual_por_puesto.js:64`, contada con node |
| **Las 51 tareas vencen a las 23:00** | misma siembra (`due_time`) |
| Piloto: las 3 llaves sólo en **Dirección, RH y superadmin** | `identity.role_permissions`, valor `true`, prod 2026-11-20 |
| Usuarios internos activos | **260** (prod 2026-11-20). Cuántos tienen manual: NO MEDIDO |
| Lo no hecho no se guarda: la entrega nace al abrirla | ADR-118 D3 |
| `/team` contesta **un solo día** | `checklists.service.ts:278-316` |

### Lo que está mal hoy (auditoría, la más cara primero)

| # | Sev | Qué pasa, visto por quien lo usa | Evidencia |
|---|---|---|---|
| H1 | 🔴 | **Una foto de galería de la semana pasada se entrega como evidencia de hoy.** `capture="environment"` es una sugerencia (muchos Android ofrecen la galería) y la hora de la foto la manda el teléfono (`captured_at` ← `archivo.lastModified`). El jefe ve «Entregada a tiempo, 100 % con evidencia» | `tareas-entrega.component.ts:112-113, 369` · `checklists.service.ts:192` |
| H2 | 🔴 | **Privacidad: las fotos se guardan con sus metadatos.** El servidor no limpia EXIF y la pantalla manda HEIC y PDF tal cual; un HEIC de iPhone conserva el GPS de donde se tomó | `tareas-entrega.component.ts:501-509`; `checklists.service.ts` no usa `quitarMetadatosJpeg` |
| H3 | 🔴 | **Quien descansó o faltó aparece «sin entregar»** (y a las 23:00, «vencida»). RH ya calcula el estado del día; tareas no lo lee | `HR_ESTADOS_DIA`, `hr-attendance.contract.ts:47` · `checklists.service.ts:284-287` |
| H4 | 🔴 | **«Vencidas: 0» toda la tarde**: todo vence a las 23:00 | siembra; observación `MDT.UI.1` |
| H5 | 🟠 | **Sin historial**: no se puede contestar «¿quién falla y desde cuándo?» | `/team` de un día; lo no hecho no existe como fila |
| H6 | 🟠 | **El jefe no revisa la evidencia**: cualquier nota, de un carácter, justifica un punto | 10 endpoints, ninguno de revisión |
| H7 | 🟠 | **La pantalla recalcula indicadores** y el «% de puntos con evidencia» del equipo suma puntos de todos (pesa más quien tiene más puntos: mezcla unidades) | `tareas-equipo.component.ts:164-202` |
| H8 | 🟠 | **Sin «dónde»**: no se sabe si la foto se tomó en la sucursal | 0 columnas de ubicación |
| H9 | 🟡 | **Nadie avisa** antes de la hora límite ni al jefe | sin avisos en `checklists` |
| H10 | 🟡 | **Sin señal no funciona**: `/tareas` vive en `apps/view` (sin Dexie); una foto que no subió vive en memoria | `tareas-entrega.component.ts` (`fallidas`) |
| H11 | 🟡 | `check:pantalla -- tareas`: las 4 pantallas pasan; `tareas-norma-editor` marca **3 fallas nuevas** (el plan decía 0) — probablemente la compuerta lo lee como pantalla siendo un panel; sin verificar | corrida 2026-11-20 |
| H12 | 🟡 | La tarea por evento (entrega de unidad) no tiene puerta | `MDT.UI.11`, espera D11 del plan principal |

---

## 2. Cómo cambió el pedido

| # | Lo que se pidió (cita) | Efecto |
|---|---|---|
| 1 | «audites todo y me generes una propuesta para que sea eficiente y un uso más amigable … monitoreo de tareas, cumplimiento, cuándo fallan, en dónde fallan, si llegaron a trabajar, su área de trabajo, si son eficientes» | Auditoría + propuesta (v1, chat) |
| 2 | «vuelve a hacer el plan … ahora que puedes usar las skills» | v2: se cayó la tabla «cierre del día» (§5), aparecieron H2 y H7 |
| 3 | Decisiones de negocio comunicadas por el dev (2026-11-20): ubicación adjunta al tomar la foto · galería prohibida · sin ranking pero **expediente por persona** · el jefe ve asistencia y horarios **sólo de su gente o su sucursal** | §6 |
| 4 | «un plan completo, no sólo de esa sección, en un .md para que [el PM] lo revise» | Este documento |

## 3. Universo y trabajo

- **Universo:** 260 usuarios internos activos; de ellos, con puesto que tiene manual: **NO MEDIDO**
  (el plan principal cita 87 personas en 22 puestos, sin fecha de medición en prod).
- **Trabajo de este anexo:** las entregas nuevas desde el corte `MDT.C1`. **El historial de MDTask
  (`eajd`) no entra**: su carga es `MDT.C1` del plan principal, y no trae ni origen de la foto ni
  ubicación, así que se declara «evidencia no verificable» (nunca «verificada»).

## 4. Lo medido hoy (2026-11-20, prod, sólo lectura)

| # | Pregunta | Resultado | Consulta |
|---|---|---|---|
| E1 | ¿Quién tiene las llaves? | Dirección, RH, superadmin. ⚠️ Instrumento corregido: `permissions -> 'K' IS NOT NULL` daba **44 roles** porque el JSONB guarda la llave en `false`; el control (`sin_acceso` con la llave) lo delató | `permissions ->> 'TAREAS_PUESTO_*' = 'true'` |
| E2 | ¿`sharp` corre en prod (lo necesita la huella de la foto)? | Huella `phash` en fotos de Horus: jun 0/238 · jul 92/316 · ago 112/112 · sep 229/229 · oct 54/54 (último análisis 2026-10-21). **Inferencia:** corre en la imagen de k3s; no se verificó en qué proceso corrió el análisis de octubre | `commercial.capture_vision` por mes de `analyzed_at` |
| E3 | ¿Los sitios de checado tienen sucursal? | 10 de 11 activos; falta `reloj-196` (RD) | `hr.attendance_sites` |
| E4 | ¿Las sucursales tienen coordenadas? | 8 de 9 `central`; **falta la 00 (CEDIS)**; 13 camiones sin coordenada (correcto: se mueven) | `commercial.warehouses` |
| E5 | Entregas, archivos, peso de las fotos, personas con manual, hora límite en prod | **NO MEDIDO**: el rol de lectura no tiene `USAGE` sobre `platform` | `has_schema_privilege('platform','USAGE') = false` |
| E6 | Personas con manual ligadas al checador (`hr.device_enrollments.user_id`) | **NO MEDIDO** (depende de E5) | — |
| E7 | ¿Alguien usa `/tareas`? | 30 días: `GET mine` 22 llamadas · `GET team` 9 · `GET norms` 7 · `GET runs/:id` 3 · **`POST runs` 2 · subir foto 0 · entregar 0**; 2 días con uso (último: 2026-11-19); roles: **Dirección y superadmin — RH nunca entró**; 0 errores. Control: la tabla está viva (2,729 rutas ayer y hoy) | `analytics.ui_usage`, ruta `%checklists%`, la consulta de `.claude/skills/pm/uso.js` |

**Para cerrar E5/E6** hace falta `USAGE` + `SELECT` de sólo lectura sobre `platform.checklist_*` para el
rol de lectura de desarrollo, o que quien tiene acceso corra las consultas. Es decisión de quien
administra prod (D9).

## 5. Lo que creíamos y cayó

| # | Lo que se decía | Lo que hay |
|---|---|---|
| 1 | «No hay historia de puesto»: hacía falta una tabla «cierre del día» | **Existe** `identity.v_position_history` (OR.6), alimentada por trigger, con `desde_origen` (`cambio` · `registro_sistema` · `estimado_alta`). El historial **se deriva**; una tabla de cierre duplicaría lo registrado (regla 2) y congelaría la asistencia que RH corrige días después |
| 2 | «La migración de tareas no está en prod» (plan principal, MDT.1.2) | El tracker la da **aplicada el 2026-11-14** (`01_TRACKER_PROGRESO.md:248`); las llaves en prod lo confirman (E1). Corregir el plan principal |
| 3 | «`esDeMiGente` ya vive en `libs/`» | Vive en el árbol local del trabajo RH.16, **sin commit** (`git ls-files`, 2026-11-20). `main` sólo tiene `checklists.service.ts#miGente` |
| 4 | «El editor de la norma: 0 fallas nuevas en el barrido» | Hoy marca 3 nuevas (H11) |
| 5 | «El dHash de Horus no sirve si `sharp` no está» | Probablemente sí está (E2) |
| 6 | «El piloto está en marcha desde el 2026-11-14» | Las llaves sí están repartidas (E1), pero **nadie ha entregado una tarea** (E7). El piloto existe en permisos, no en uso |

---

## 6. Decisiones

### Firmadas por negocio (comunicadas el 2026-11-20)

| # | Decisión | Lo firmado | Condición que pone este plan |
|---|---|---|---|
| D1 | ¿Se adjunta la ubicación al tomar la foto? | **Sí** | ⛔ No se enciende sin (a) el **aviso de privacidad** que cubra la ubicación al trabajar y (b) quién ve la coordenada. Propuesta: se guarda coordenada + precisión, el jefe ve **sólo la distancia a su sucursal** («en la sucursal · a 1.2 km · sin ubicación»), la coordenada cruda la ve sólo RH. Se pide **sólo al tomar la foto**, nunca en segundo plano |
| D2 | ¿Galería? | **Prohibida** | La foto sale de la cámara dentro de la página (`getUserMedia`), sin selector de archivos. Sin permiso de cámara **no se cae a la galería**: la pantalla explica cómo dar el permiso y el punto puede entregarse **justificado** («No pude usar la cámara»), visible así para el jefe. Ver D2b para los 45 puntos de documento |
| D3 | ¿Ranking? | **No ranking; sí expediente por persona** con su cumplimiento | Ver `MDT.5.8`. Se cuida el choque de nombres: RH ya llama «Cumplimiento» al cumplimiento **legal** de la plaza (`attendance-cumplimiento`, local). Esta sección se llama **«Tareas del puesto»** dentro del expediente |
| D4 | ¿El jefe ve asistencia y horarios? | **Sí, sólo de su gente o de su sucursal** | Hoy la asistencia es **global por sitio** (`attendance-report.service.ts:32-46` no filtra por usuario) y sólo RH la ve (`MATRIZ_ACCESOS.md` §/rh). Dar `HR_ATTENDANCE_VER` a un jefe le abriría **todas** las plazas: hace falta el alcance por cadena de mando en `libs/hr` (`MDT.5.4`) |
| D5 | ¿Antes del corte? | El PM pide el plan completo para revisarlo | Este documento. Orden propuesto en §8 |

### Abiertas

| # | Decisión | Opciones | Recomendación | Firma |
|---|---|---|---|---|
| D2b | Los **45 puntos que aceptan documento** (expediente vehicular 10, entrada de proveedor 5, carpetas de prevención, liberación de ruta, cierre de caja…) | a) también foto en vivo del documento · b) PDF subido, marcado «documento», sin pedir ubicación · c) según el punto | **b**: un PDF del sistema (factura, carta porte) no es «foto del momento»; prohibir el archivo obligaría a fotografiar una pantalla, que es peor evidencia. Se marca «documento adjunto» y no cuenta como «verificable» | Lead de MDT |
| D6 | ¿De qué depende la **hora límite**? | a) una hora fija por tarea (editor actual) · b) **relativa al horario de la persona**: apertura = su entrada + N min, cierre = su salida, operación = mitad de turno · c) por sucursal | **b**: no existe catálogo de apertura/cierre por sucursal (grep de `opens_at`/`hora_apertura`/… sin resultados) y sí existe el horario de cada persona (`hr.person_schedules`, `hr.work_schedules`). Quien no tenga horario confirmado cae a la hora fija, declarada | RH + lead de MDT |
| D7 | ¿El jefe **revisa** la evidencia? | a) todo · b) sólo lo marcado (galería imposible, fuera de la sucursal, foto repetida) + una muestra al azar · c) nada | **b**: revisar todo le cuesta al jefe más que hacer la tarea; nada deja la nota de un carácter como verdad | PM / RH |
| D8 | Definición de **cumplimiento** (lo que muestra el expediente) | — | «Tareas entregadas a tiempo con toda su evidencia ÷ tareas que le tocaban **en días que trabajó**». Unidad: **tarea-día**. Los puntos son detalle, no se suman entre personas. Duración apertura→entrega sólo como señal, nunca como «eficiencia» | RH / Dirección |
| D9 | Acceso de lectura a `platform` para medir (E5) | dar `USAGE`+`SELECT` al rol de lectura · que lo mida quien tiene acceso | Cualquiera; sin eso el «HOY» de la fase sigue NO MEDIDO | Quien administra prod |
| D10 | ¿Dependemos del expediente RH.16 (local, sin PR)? | a) esperar a que RH.16 entre a `main` · b) arrancar con `/tareas/equipo` y mudar al expediente después | **a** para `MDT.5.8`. Por `ING.6`, mientras RH.16 no tenga PR, `MDT.5.8` y `MDT.5.13` se declaran **⚠️ bloqueados con dueño (el dev de RH.16) y fecha** (la pone el dev), no «pendientes». ⚠️ `MDT.5.4` también usa `esDeMiGente`: o espera a RH.16, o usa el `miGente` que ya está en `main` y se muda después | PM |
| D11 | ¿Cuántas entregas limpias abren la compuerta del piloto (`ING.2`)? | — | **Al menos 20 entregas en prod de al menos 2 puestos distintos, en 5 días hábiles, y una que haya completado el flujo de punta a punta** (abrir → foto → entregar → verla el jefe). Es una propuesta: el número lo fija el PM | PM |
| D12 | ¿`MDT.5.0` (limpiar metadatos) va antes que las primeras fotos del piloto? | a) sí, queda fuera de la compuerta · b) no, todo espera al piloto | **a**: si el piloto sube fotos antes, se guardan con su GPS, que es justo lo que `MDT.5.0` evita. Es una pieza chica (S–M) | PM |

---

## 7. Qué NO incluye

- **Ranking, puntaje o calificación de personas** (D3).
- GPS continuo o en segundo plano: sólo al tomar la foto (D1).
- Trabajo sin señal (H10): `/tareas` sigue en `apps/view`. Si se necesita, es otro anexo (llevarlo a la app con Dexie).
- WhatsApp: el plan principal lo excluyó (D3 de MDT); un aviso por WhatsApp pide ADR.
- Cargar el historial de MDTask (`eajd`): es `MDT.C1`.
- Pagos de servicios, promociones, flotilla y vale de servicio: otros dominios del plan principal.
- Tocar Caja General, CORS o credenciales.

---

## 8. El orden (criterios del PM: seguridad primero, después la cifra falsa)

El dinero en juego es **indirecto y NO MEDIDO** (aquí no se paga ni se cobra). Lo que pesa es la
clase: hoy se publicaría «cumplió» sin poder saberlo, y un jefe decidiría con eso sobre una persona.
**Esfuerzo = estimación**, la corrige el dueño.

| Orden | Entrega | Frente | Items | Por qué ahí | Esfuerzo | Depende de |
|---|---|---|---|---|---|---|
| −1 | (plan principal) | **Destrabar el piloto** — ⛔ **compuerta dura** (`ING.2`): Dirección y RH entregan sus tareas en prod y corrigen la hora límite (paso 0 del corte de MDT). La Entrega A no arranca hasta cumplir D11; el corte no se agenda sin una entrega de punta a punta | — | Sin entregas no hay qué verificar ni qué medir (E7), y `5.2b`, `5.3`, `5.10`, `5.12` no se validan sin fotos reales | — | Lead de MDT + RH |
| 0 | A (fuera de la compuerta, D12) | **Privacidad de la evidencia** | 5.0 | Dato personal guardado sin aviso: va antes que todo, y antes de las primeras fotos del piloto | S–M | — |
| 1 | A | **Medir el HOY** | 5.1 | Sin «HOY» el método no deja avanzar | S | D9 |
| 2 | A | **La foto es del momento y del lugar** | 5.2a → 5.3 → 5.2b | Es donde nace la cifra falsa (H1, H8). C0 → C1 → C3 en ese orden | M | D1 (aviso), D2b |
| 3 | A | **El universo correcto: asistencia y horario** | 5.4, 5.5 | Sin esto el jefe acusa a quien descansó (H3, H4) | M | D4, D6, `esDeMiGente` en `main` |
| 4 | A | **Una sola regla de cumplimiento, en el servidor** | 5.6 | La pantalla no decide (H7) | S | D8 |
| 5 | B | **Historial por rango** | 5.7 | «¿Desde cuándo falla?» (H5) | M | 5.4, 5.6 |
| 6 | B | **Revisión del jefe + señales** | 5.9, 5.10 | Cierra H6 | M | D7, 5.3 |
| 7 | B | **Expediente por persona** | 5.8 | La forma que pidió negocio (D3) | M | RH.16 en `main` (D10), 5.7 |
| 8 | C | **Más amigable para quien entrega** | 5.12 | Fricción de la cámara en vivo, medida en A | M | 5.2b |
| 9 | C | **Avisos** | 5.11 | Ayuda, no corrige una cifra | M | 5.5 |
| — | C | Deuda | 5.13, 5.14 | `miGente` duplicado; editor y compuerta | S | — |

**Recomendación al PM:** (1) que el piloto **arranque ya** (orden −1) como compuerta dura, con
`MDT.5.0` antes de sus primeras fotos (D12); (2) la **Entrega A antes del corte `MDT.C1`**: cuando el manual se reparta a todos los puestos,
cada foto de galería y cada descanso marcado «sin entregar» se leería como dato; (3) B y C después
del corte, con entregas reales para calibrar (umbral de foto repetida, toques, atrasos).

---

## 9. Items por capa

> Formato del tracker. Cada item lleva sus cinco caminos donde aplica. Ninguno pasa a 🔨 sin la
> Definition of Ready (`pm/references/items.md` §4).

### C0 · Dato

- [ ] **[MDT.5.0]** 🔨 **Ninguna foto de evidencia guarda dónde ni con qué teléfono se tomó** — 2026-11-20.
  **Estado (2026-11-20, local, sin commit):**
  - **C1:** regla pura `libs/platform-core/src/lib/checklists/evidencia-limpia.ts`, con 9 pruebas en `evidencia-limpia.spec.ts`. Verde. **Prueba negativa vista en rojo:** guardar sin limpiar → 2 de 9 en rojo; restaurado → 9 de 9.
  - **C2:** `subirEvidencia` aplica la regla antes de tocar el bucket, y la fila guarda el tamaño del limpio. Typecheck de `platform-core`: 0 errores en lo tocado (el único error, en `tenant-cache.service.ts`, es anterior y ajeno).
  - **C3:** `preparar()` re-codifica **toda** foto a JPEG, aunque mida ≤ 1600 px. Era el tercer camino del EXIF: antes una foto chica viajaba tal cual. Un 400 ya no se ofrece a «Reintentar». `check:pantalla -- tareas` antes y después: 4 → 4 fallas, 0 nuevas por este cambio (las 3 del editor son de antes). `check:templates` verde.
  - **Prueba contra base real:** `test-newdb-mdt-checklists.js` §4b — EXIF fuera byte por byte, tamaño del limpio, y HEIC, PNG y JPEG sin escaneo → 400 sin tocar el bucket. **NO MEDIDA en local** (el Postgres local está apagado): la corre `pruebas-db` en el CI. Sus archivos de prueba se pasaron por el validador y la limpieza reales como control.
  - **Falta:** commit, CI (`pruebas-db`) y prod. Sin migración y sin llaves nuevas.
  **Para:** todo puesto con manual · **Por qué:** H2 (privacidad) · **Capa:** C2+C0 · **Depende de:** —
  **Criterios:**
  - Dado un JPEG con GPS en su EXIF, cuando se sube a un punto, entonces el archivo guardado no trae APP1 (se lee de vuelta del almacenamiento y se comprueba).
  - Dado un HEIC, entonces se rechaza con «Esta foto viene en un formato que no podemos limpiar; tómala con la cámara de la Suite» — nunca se guarda tal cual. (Con D2 la cámara en vivo produce JPEG; el HEIC sólo llega por archivo.)
  - Dado un archivo que no se puede recorrer, entonces 400; no se guarda «por si acaso».
  - Dado un PDF (D2b), entonces se guarda y se declara «documento» (sus metadatos: NO MEDIDO, se declara).
  **Reusa:** `quitarMetadatosJpeg` (`libs/platform-core/src/lib/storage/jpeg-metadata.ts:22`).
  **¿Escribe?** sí → `test-newdb-mdt-checklists.js` con el payload de `tareas.service.ts#subir`.
  **No incluye:** limpiar las fotos ya guardadas (se mide primero cuántas hay: E5).

- [ ] **[MDT.5.1]** ⬜ **El «HOY» de la fase medido** — 2026-11-20.
  **Capa:** C0 (sólo lectura) · **Depende de:** D9
  **Criterios:** entregas por estado y por día del piloto · archivos y peso promedio/p95 · personas con manual · de ésas, ligadas al checador y con horario confirmado · hora límite por tarea en prod. Cada cifra con consulta y fecha en la bitácora.

- [ ] **[MDT.5.2a]** ⬜ **Cada foto dice cómo y dónde se tomó** — 2026-11-20.
  **Capa:** C0 · migración nueva (no se toca `20261113175536`), columnas **nullables** en `platform.checklist_run_files`: `source` (`live` | `document`), `received_at` ya existe como `created_at` (la hora que vale es la del servidor), `latitude`, `longitude`, `accuracy_m`, `warehouse_distance_m`, `phash`.
  **Criterios:**
  - Dado un archivo anterior a la migración, entonces `source` es NULL y la pantalla dice «sin dato de origen» — nunca «en vivo».
  - ❌ Dado un `source` fuera del dominio, entonces el CHECK de la base lo rechaza (prueba negativa).
  - Regla 14: el único camino que inserta es `ChecklistsService` (verificar con grep al hacerlo).

### C1 · Dominio

- [ ] **[MDT.5.6]** ⬜ **Una sola regla de cumplimiento, pura y con prueba** — 2026-11-20.
  **Capa:** C1 · `libs/contracts/src/work/checklist.contract.ts` (donde ya viven `avanceDe` y `estadoPunto`) · **Depende de:** D8
  **Criterios (casos con números):**
  - Dado un anaquelista con 5 tareas diarias, una semana con 6 días trabajados y 1 de descanso, 26 entregadas a tiempo con toda su evidencia, entonces cumplimiento = 26 ÷ 30 = **86.7 %** (el descanso no cuenta).
  - Dado un día sin dato de asistencia (persona no ligada al checador), entonces ese día es `sin_dato` y **no entra ni como trabajado ni como descanso**; el resultado dice cuántos días quedaron sin dato.
  - Dado 0 días trabajados, entonces `—` con motivo, nunca 0 % (ADR-056).
  - Dado una entrega con evidencia «documento» (D2b), entonces cuenta como entregada **pero no como verificable**.
  - **Tres cifras, nunca sumadas** (`MDT.5.UI.11`): *entregada*, *verificable* y *justificada sin cámara*. Dado 30 tareas con 26 entregadas de las cuales 4 justificadas «No pude usar la cámara», entonces «26 entregadas · 22 verificables · 4 justificadas sin cámara» — nunca «26 cumplidas».
  - **«Verificable» con su propio denominador** (`MDT.5.UI.12`): sólo sobre los puntos que **pueden** ser foto del momento. Dado 14 puntos de los cuales 6 son documento, entonces «8 de 8 puntos verificables · 6 son documento», no «8 de 14».
  - ❌ Caso que debe fallar: una fecha fuera de la vigencia de la versión de la norma → error explícito.
  **Además:** la pantalla deja de sumar puntos entre personas (H7); recibe la cifra del servidor.

- [ ] **[MDT.5.3]** ⬜ **La huella y la distancia de la foto se calculan en el servidor** — 2026-11-20.
  **Capa:** C1 · **Depende de:** 5.2a, D1
  - Sube a `libs/platform-core` la función dHash + Hamming que hoy vive en `libs/trade/src/lib/supervisor-ai/photo-audit.service.ts:55, 286-295` (ADR-056: un primitivo no se copia; Horus pasa a importarla).
  - ⛔ **La mudanza (`ING.1`) va en un solo commit** con su export del index, y antes de empujar se tipan **todos** los consumidores (Horus). **Aserción de regresión:** el `phash` de una muestra de fotos de Horus es idéntico antes y después de la mudanza.
  - ⛔ **`sharp` en prod (`ING.5`)**: antes de planear la Entrega B se verifica **en el pod**, no por inferencia: `kubectl -n prod exec deploy/api -- node -e "require('sharp')"` (y en `deploy/worker` si Horus corre ahí). Lo corre quien tiene acceso a `kubectl`.
  - Distancia con Haversine contra `commercial.warehouses.latitude/longitude` de la sucursal de la persona.
  **Criterios:**
  - Dado `sharp` ausente, entonces `phash` = NULL **y la señal «foto repetida» dice «no medida»** — nunca «sin repetidas».
  - Dado la sucursal 00 (CEDIS) sin coordenada (E4), entonces `warehouse_distance_m` = NULL con motivo «sucursal sin coordenada».
  - Dado una persona sin sucursal (o del sitio `reloj-196`, E3), entonces «sin sucursal», no «fuera».
  - Umbral de «repetida»: Hamming ≤ 8 (el de Horus), contra las fotos de la misma persona en los últimos 30 días; se ajusta con la muestra real antes de mostrarlo.

### C2 · API

- [ ] **[MDT.5.4]** ⬜ **El jefe ve la asistencia y el horario sólo de su gente o de su sucursal** — 2026-11-20.
  **Capa:** C2 (en `libs/hr`) · **Depende de:** D4, `esDeMiGente` en `main` (D10)
  - Una lectura nueva en `libs/hr`: estado del día por **`user_id` y rango**, reusando `calcularAsistencia` (`logic/asistencia-persona.ts:206`) y el puente `hr.device_enrollments.user_id`. Hoy todo trabaja por `site_code`.
  - **Dirección de dependencias — VERIFICADA el 2026-11-20 (`ING.3`):** `eslint.config.js` declara `scope:platform` como «infra leaf: sin deps de dominio» (`onlyDependOnLibsWithTags: ['scope:platform','scope:shared']`), así que `checklists` (en `platform-core`) **no puede** importar `libs/hr`: lo frena `@nx/enforce-module-boundaries`. Al revés sí: `scope:hr` puede depender de `scope:platform`, y `libs/hr` ya importa `@megadulces/platform-core` en 43 archivos. **El cambio fácil: componer en `libs/hr`** (la lectura de asistencia por persona vive en `libs/hr` y, para el cruce con tareas, llama al servicio de checklists de `platform-core`). **Sin puerto**: el puerto que proponía la versión anterior era complejidad que no hacía falta.
  **Criterios:**
  - Dado un jefe y una persona de su cadena de mando, cuando pide su asistencia de 7 días, entonces recibe el estado por día y el horario confirmado.
  - ❌ Dado un jefe y una persona de **otra** sucursal fuera de su cadena, entonces 403 — y la prueba lo intenta.
  - Dado una persona no ligada al checador, entonces `sin_dato` con motivo «sin enrolamiento», nunca `falta`.
  - Dado RH, entonces ve a todos (como hoy).
  **¿Escribe?** no. **Permiso:** decidir si es una llave nueva o `TAREAS_PUESTO_EQUIPO_VER` con alcance; ⛔ **no** repartir `HR_ATTENDANCE_VER` a jefes (abre todas las plazas, D4).

- [ ] **[MDT.5.5]** ⬜ **La hora límite sale del horario de cada persona** — 2026-11-20.
  **Capa:** C1+C2 · **Depende de:** D6, 5.4
  **Criterios:**
  - Dado una cajera con entrada 08:00 y salida 16:00, entonces su apertura vence a las 09:00 (N = 60, a confirmar) y su cierre a las 16:00.
  - Dado alguien sin horario confirmado, entonces la hora fija de la norma, y la pantalla dice «hora general: tu horario no está confirmado en RH».
  - Dado un día de descanso según su horario, entonces la tarea no le toca ese día (resuelve H3 aunque el checador no haya cerrado).

- [ ] **[MDT.5.7]** ⬜ **Mi equipo por rango, derivado** — 2026-11-20.
  **Capa:** C2 · `GET /checklists/team?date_from&date_to` (máx. 31 días) · **Depende de:** 5.4, 5.6
  - Deriva: norma × `tocaEnFecha` × versión vigente cada día × **puesto de ese día** (`identity.v_position_history`, con su `desde_origen` declarado) × asistencia en vivo − entregas. Sin tabla nueva.
  - ⛔ **Spike C0 antes de comprometerlo (`ING.4`):** medir la forma de la consulta con el volumen real (la gente de un jefe grande × 31 días). Si no llega a < 500 ms, la palanca es **acotar el rango** y declararlo — no materializar (regla principal). Por la dirección de dependencias (`ING.3`), el cruce con asistencia vive en `libs/hr`.
  **Criterios:**
  - Dado 31 días y la gente de un jefe, entonces responde en **< 500 ms medidos** con la base de prod (o se declara el tope que sí cumple).
  - Dado un tramo de puesto `estimado_alta`, entonces esos días llevan la marca «puesto estimado».
  - Dado un rango > 31 días, entonces 400 con el tope.
  - ❌ Sin la llave, 403.

- [ ] **[MDT.5.9]** ⬜ **El jefe acepta o devuelve una entrega marcada** — 2026-11-20.
  **Capa:** C0+C2 · **Depende de:** D7
  - Tabla nueva `platform.checklist_reviews` (`tenant_id` UUID NOT NULL + auditoría, RLS): entrega, quien revisa, `accepted` | `returned`, motivo obligatorio al devolver.
  **Criterios:**
  - Dado una entrega de su gente, cuando la devuelve con motivo, entonces la persona la ve como «devuelta: <motivo>» y puede corregirla dentro de los 7 días de entrega tardía (`DIAS_ENTREGA_TARDIA`).
  - ❌ Dado que alguien revisa su propia entrega, entonces 403.
  - ❌ Dado una entrega fuera de su cadena, entonces 403.
  **¿Escribe?** sí → prueba contra base real con el payload de la pantalla, leyendo la fila, con rol mínimo.

### C3 · Interfaz

- [ ] **[MDT.5.2b]** ⬜ **La foto se toma dentro de la página, sin galería** — 2026-11-20.
  **Capa:** C3 · **Depende de:** 5.2a, D2, D2b
  - **Reusa** `captura-en-vivo.component.ts` (GX.14: `getUserMedia` → canvas → JPEG, sin input de archivo, sin caída a galería). Hoy vive en `apps/view/.../finanzas/components/`: **se sube a `libs/ui-web`** y finanzas pasa a importarlo (ADR-056).
  - Ubicación con `geolocation.service.ts` (una lectura, al disparar).
  **Criterios:**
  - Dado permiso de cámara, cuando se toma la foto, entonces llega con `source='live'` y la hora que se muestra es la del servidor.
  - Dado que la persona niega la cámara, entonces la pantalla explica cómo darla y ofrece «No pude usar la cámara» como justificación del punto — nunca abre la galería.
  - Dado que niega la ubicación, entonces la foto se acepta y el jefe ve «sin ubicación» (no «fuera»).
  - Dado un punto que acepta documento (D2b), entonces aparece además «Adjuntar documento (PDF)».
  - `check:pantalla -- tareas` sin fallas nuevas; validación en Android **e** iPhone (nivel A).

- [ ] **[MDT.5.12]** ⬜ **Entregar cuesta menos toques** — 2026-11-20.
  **Capa:** C3 · **Depende de:** 5.2b
  - **«Lo siguiente» primero** en `/tareas/hoy`: la próxima tarea que vence, grande; la lista debajo.
  - **Cámara en ráfaga** en la entrega: la cámara queda abierta y cada disparo llena el punto y pasa al siguiente (383 de 391 puntos piden foto).
  **Criterios:** contar los toques de una tarea de 8 puntos de foto **antes y después** en un celular (hoy NO MEDIDO); que baje sin perder ninguna foto si falla la red a la mitad.

- [ ] **[MDT.5.10]** ⬜ **El jefe ve qué tan creíble es cada entrega, sin acusar** — 2026-11-20.
  **Capa:** C3 en `/tareas/equipo` y en la entrega · **Depende de:** 5.3, 5.7, 5.9
  - Por persona y rango: cumplimiento (5.6), días trabajados, días sin dato, y las señales: «fuera de la sucursal», «foto parecida a una anterior», «sin ubicación», «documento».
  - Las señales **detectan, no acusan** (ADR-020, patrón de `libs/trade/src/lib/supervisor-ai/fraud-engine.service.ts`): llevan a la evidencia y a «Aceptar / Devolver», nunca a una sanción automática.
  **Criterios:** cargando ≠ vacío ≠ error ≠ sin permiso ≠ no medido; una señal no medida (sin `sharp`, sin coordenada) se pinta «no medida», nunca en verde.

- [ ] **[MDT.5.8]** ⬜ **El expediente de cada persona tiene su sección «Tareas del puesto»** — 2026-11-20.
  **Capa:** C2+C3 · **Depende de:** RH.16 en `main` (D10), 5.7
  - **Reusa** el expediente de RH.16 (`GET /hr/people/:userId/file`, alcance RH-todo / jefe-su-gente con `esDeMiGente`), que hoy se abre en el panel lateral de `/rh/asistencia` (`rh-asistencia.component.ts:259`). No se crea un expediente nuevo.
  - La sección muestra: cumplimiento de 30 y 90 días con su tendencia, tareas que más le fallan (por tarea y punto, para corregir el manual o capacitar, no para sancionar), entregas devueltas y su motivo, días sin dato.
  **Criterios:**
  - Dado el jefe de la persona, entonces ve la sección; ❌ dado un jefe ajeno, 403 (el mismo alcance del expediente).
  - Dado una persona sin manual, entonces «Su puesto no tiene manual de tareas» — no 0 %.
  - No hay lista ordenada de personas por cumplimiento (D3).

- [ ] **[MDT.5.11]** ⬜ **Avisos antes de la hora límite** — 2026-11-20.
  **Capa:** C2+C4 · **Depende de:** 5.5
  - Campana a la persona 30 min antes de que venza una tarea sin entregar; resumen al jefe al cierre.
  - El servicio de avisos vive en `libs/service-desk/src/lib/notifications.service.ts`: usarlo desde `platform` pide subirlo o exponer un puerto (ADR-056).
  - Cron con la zona horaria de `GOTCHAS.md` §7. ❌ Prueba: un aviso no se manda dos veces (el servicio ya deduplica; verificar).

### Deuda con nombre

- [ ] **[MDT.5.13]** ⬜ `checklists.service.ts#miGente` pasa a usar `esDeMiGente` (`cadena-de-mando.ts:12` lo declara) — al entrar RH.16 a `main`.
- [ ] **[MDT.5.14]** ⬜ `tareas-norma-editor`: o cumple las 3 reglas de `check:pantalla`, o se sella como pieza con su motivo (H11).

---

## 9b. Diseño de las piezas nuevas — las cinco preguntas (`diseno` §0b), antes de maquetar

> Paso 2 de `diseno` §0a (quién entra) **medido**: hoy sólo Dirección y superadmin, 2 días en 30
> (E7). Cuántos entrarán desde el celular: **NO MEDIDO** (no hay uso que medir). Se diseña para
> celular primero porque los puestos con manual son de piso (anaquel, caja, recepción, surtido).

| Pregunta | Entrega con cámara (5.2b, 5.12) | Mi equipo por rango (5.7, 5.10) | «Tareas del puesto» en el expediente (5.8) | Revisión del jefe (5.9) |
|---|---|---|---|---|
| **1 · Qué ve al entrar, y en qué orden** | El siguiente punto sin evidencia, con la cámara ya abierta; arriba «faltan N de M». Lo hecho, abajo | Lo que pide acción: entregas marcadas por revisar; después la gente **en orden alfabético** (no por %, D3) con su fracción del rango | La fracción de 30 días con su universo («26 de 30 tareas en 6 días trabajados · 1 día sin dato»), y la tendencia contra los 30 anteriores | La evidencia del punto marcado y **por qué** se marcó, junto a la foto anterior parecida si aplica |
| **2 · Qué NO ve** | La hora del teléfono; la coordenada (sólo «ubicación adjunta») | Coordenadas crudas (sólo RH); horas de checada (sólo el estado del día y el horario, D4); un puntaje | Ninguna comparación con otras personas | Puntos que no se marcaron (están en la entrega completa, a un clic) |
| **3 · Accesibilidad** | Disparador ≥ 44 px pegado al pulgar con `safe-area`; el estado del punto en palabra, no sólo color; funciona con una mano | Fila → panel lateral (días) → entrega → evidencia, sin salir; búsqueda por nombre, puesto o sucursal **por nombre** | Abre desde el panel lateral de `/rh/asistencia` y desde Mi equipo | «Aceptar» y «Devolver» separados; devolver pide motivo, y el atajo se escribe en pantalla |
| **4 · Ligada a otro proceso** | Mi trabajo (la tarea del día) y la devolución (5.9) regresan aquí con su motivo | Expediente (5.8) y asistencia de RH (5.4) | Asistencia, horario y firmas de RH.16 en el mismo expediente | Mis tareas de la persona («Devuelta: <motivo>», plazo de 7 días) |
| **5 · ¿Le toca a esta pantalla?** | Sí: es la única puerta para entregar | Sí, a jefaturas; RH ve a todos | Sí: el expediente es la vista por persona que pidió negocio (D3); no se crea otra | Sí, dentro de la entrega en sólo lectura; no es una pantalla aparte |

---

## 10. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| Ubicación sin aviso de privacidad | Lead + Legal | Dato personal de empleados (D1) | Aviso firmado antes de encender 5.2b |
| «HOY» no medido | Quien administra prod | El rol de lectura no ve `platform` (E5) | D9 |
| Expediente y `esDeMiGente` sin `main` (`ING.6`) | Dev de RH.16 | Trabajo local sin PR — la misma clase de riesgo que congeló el carril esta semana | PR de RH.16 (D10); fecha: **la pone el dev** (pendiente) |
| El piloto no produce entregas (`ING.2`) | Lead de MDT + RH | Llaves repartidas, uso cero (E7) | Que entreguen en prod hasta cumplir D11 |
| `sharp` en prod sin verificar (`ING.5`) | Quien tiene `kubectl` en `md` | Sólo se infirió por el `phash` de Horus (E2) | Un comando en el pod (ver `MDT.5.3`) |
| Personas no ligadas al checador | RH | El enrolamiento se confirma a mano | Medirlo (5.1) y que RH cierre el padrón; mientras, `sin_dato` |
| CEDIS sin coordenada | Lead | Falta su dato en `commercial.warehouses` | Cargar la 00 (dato del negocio) |
| La cámara en vivo frena la entrega | Dev de MDT | `getUserMedia` exige HTTPS y permiso | Probar en los teléfonos reales del piloto (nivel A) antes del corte |
| La regla de «repetida» marca de más | Dev de MDT | Anaqueles iguales se ven iguales | Calibrar el umbral con la muestra del piloto antes de mostrarlo |

## 11. Definition of Done (método §5)

- [ ] 1. Métrica medida antes y después con la misma consulta (§4 + 5.1)
- [ ] 2. Cada capa verificada de abajo hacia arriba (C0 → C3)
- [ ] 3. Cada endpoint que escribe probado contra base real con el payload de la pantalla
- [ ] 4. Cada compuerta nueva con su prueba negativa vista en rojo
- [ ] 5. Lo no medido declarado en pantalla y en este doc
- [ ] 6. Llaves repartidas en prod a los roles del corte (regla 20) y `MATRIZ_ACCESOS.md` regenerada (hoy dice que `/tareas` sólo la tiene superadmin; prod dice Dirección, RH y superadmin)
- [ ] 7. En prod: `/api/health` con el commit, migraciones aplicadas una por una

## 12. Bitácora

| Fecha | Qué | Evidencia |
|---|---|---|
| 2026-11-19 | Auditoría v1 (nivel C) y propuesta | chat |
| 2026-11-20 | v2 con las skills por capa: se cayó la tabla «cierre del día», aparecieron H2 (EXIF) y H7 | §5 |
| 2026-11-20 | Etapa 0 medida en prod (E1–E4); E5/E6 NO MEDIDAS por permiso | §4 |
| 2026-11-20 | Decisiones de negocio D1–D5 comunicadas; este anexo escrito para revisión del PM | §6 |
| 2026-11-20 | Uso medido (E7): **0 entregas en 30 días**, RH nunca entró → el orden empieza por destrabar el piloto (§0, §8 orden −1). Anexo organizado en Entregas A/B/C; cinco preguntas (§9b) y revisión de diseño del plan (abajo) agregadas antes de cualquier C3 | `analytics.ui_usage` |
| 2026-11-20 | **Revisión del PM (issue #100) incorporada** (§14): renumerado a `MDT.5.*`, 6 observaciones de diseño y 6 de ingeniería, cupo 9 🔨, compuerta dura, D11–D12 nuevas, plan maestro por sesión (§13). `ING.3` verificado en `eslint.config.js`: se compone en `libs/hr`, sin puerto | issue #100 · `eslint.config.js` |
| 2026-11-20 | **S1 (`MDT.5.0`) en código, local:** regla `evidencia-limpia.ts` (9 pruebas, prueba negativa: 2 rojas con el mutante); el servicio limpia antes del bucket; la pantalla re-codifica toda foto (tercer camino del EXIF: las ≤ 1600 px iban tal cual); `test-newdb-mdt-checklists.js` §4b agregada, NO MEDIDA en local. `check:pantalla -- tareas` 4 → 4 | vitest · `check:pantalla` · `check:templates` |
| 2026-11-23 | **S1 · entorno local para probar `/tareas`:** la base local del dev no tenía las tablas (la migración `20261113175536_mdt_manual_por_puesto` depende de la cadena del organigrama, y esa cadena truena en local con una aserción de datos: «46 personas sin tramo vigente», medido en seco con rollback). Decisión del dev: **datos de prueba**. Se crearon sólo la estructura y la siembra real del manual (51 tareas, 391 puntos, 13 puestos, llaves del piloto), **sin** el puesto `kileadora` y **sin** fila en `knex_migrations`, así que la migración real sigue pendiente e idempotente, más un usuario ficticio con rol piloto (no superadmin). `GET /checklists/mine` → 200 con 3 tareas diarias. Hallazgo `ING.7` (límite de 2 MB). La prueba de subida de punta a punta quedó **NO MEDIDA**: dos `nx serve api` peleaban por el puerto 3334 | scripts locales (scratchpad) · API local |
| 2026-11-23 | **S1 · prueba de punta a punta, local, 4/4 ✔** (API local del dev, usuario ficticio de rol piloto, no superadmin; abre la corrida de «Checklist de apertura de sucursal» del día y sube al punto que pide foto). JPEG con GPS → **201**, filas 0→1, fila `image/jpeg` de **34 bytes** (original de 86, igual a lo que da `limpiarEvidencia`); el objeto del bucket mide 34 bytes, **es idéntico al limpio y no trae `Exif` ni `GPSLatitude`**. HEIC → **400** «…formato HEIC (iPhone)…», filas 1→1. PNG → **400** «Sólo se aceptan fotos JPEG o documentos PDF…», filas 1→1. JPEG sin escaneo → **400** «La foto llegó dañada o incompleta…», filas 1→1. Cada caso leyó la fila en `platform.checklist_run_files` después de responder, sin fiarse del 201. **NO MEDIDO:** `pruebas-db` en el CI, prod, foto real de celular, rol sin la llave (403) | `e2e-evidencia-local.js` (scratchpad) · base local · bucket local |

---

## Observaciones de diseño UI — revisión del plan (2026-11-20)

> **Nivel C** (`auditoria-diseno` §9): se leyó el plan, no una pantalla; ninguna de estas piezas
> existe. Cada observación es **un criterio a verificar** cuando se construya, no un defecto medido.
> Severidad: 🔴 la pantalla afirmaría algo falso, escondería lo que importa o perdería trabajo —
> **bloquea pasar su C3 a 🚀** · 🟠 se resuelve dentro de su entrega · 🟡 mejora o deuda con nombre.

**La pregunta de cada pieza (prueba de la frase):** entrega — *¿qué me falta para entregar esta
tarea?* · Mi equipo por rango — *¿a quién de mi gente tengo que atender?* · expediente — *¿cómo va
esta persona con las tareas de su puesto?* · revisión — *¿acepto esta evidencia?* Ninguna necesita «y».

**Jerarquía:** expediente: primario = la fracción con su universo · secundario = la tendencia ·
terciario = las tareas que más le fallan. Mi equipo: primario = lo que pide revisión · secundario =
la gente · terciario = los días.

| # | Sev | Observación (desde la silla de quien la usa) y costo | Ley | Criterio de aceptación |
|---|---|---|---|---|
| MDT.5.UI.1 | 🔴 | **«86 %» sin su universo se lee como completo.** Si una persona tiene 3 días sin dato de asistencia, el porcentaje sale de menos días de los que trabajó y nadie lo sabe | Estándar §1 · ADR-056 | Nunca un % solo: siempre «26 de 30 tareas en 6 días trabajados», y «1 día sin dato de asistencia» visible sin abrir nada. Con 0 días trabajados: «—» y el motivo |
| MDT.5.UI.2 | 🔴 | **Ordenar Mi equipo por porcentaje es un ranking** con otro nombre, y negocio dijo que no (D3) | D3 · Estándar §1 | Orden: lo marcado por revisar, después alfabético. Ninguna columna ordenable por cumplimiento |
| MDT.5.UI.3 | 🔴 | **Sin permiso de cámara la persona queda atorada.** Con la galería prohibida (D2), un «error de cámara» sin salida le impide entregar y lo vería como incumplimiento | DESIGN §10 (poka-yoke) · Estándar §2 | Texto literal de cómo activarla en Android y en iPhone, «Reintentar», y «No pude usar la cámara» como justificación del punto, visible así para el jefe |
| MDT.5.UI.4 | 🟠 | **Una señal en rojo junto a un nombre se lee como acusación.** «Foto repetida» puede ser el mismo anaquel bien acomodado dos días seguidos | ADR-020 · DESIGN §Q.6 | Tono de aviso (no `--bad-*`), texto «Parecida a la del jueves 12 — revisar», las dos fotos lado a lado y «Aceptar / Devolver». Nunca un conteo de «fraudes» |
| MDT.5.UI.5 | 🟠 | **Tres ausencias distintas se pueden pintar igual:** sin ubicación (la negó), fuera de la sucursal, sucursal sin coordenada (CEDIS, E4) | Estándar §1.5 | Tres textos distintos; sólo «a 1.2 km de su sucursal» lleva distancia |
| MDT.5.UI.6 | 🟠 | **En ráfaga, una foto que no subió se pierde si la red cae a la mitad** | DESIGN §10.10 · §10.8 | Contador «3 fotos por subir» con «Reintentar»; «Entregar» espera; cerrar con fotos pendientes pregunta antes (patrón `MDT.UI.5`) |
| MDT.5.UI.7 | 🟠 | **La hora que ve el jefe tiene que ser la del servidor**, o la regla de D2 no protege nada a la vista | Estándar §1 | «Recibida 10:42» (servidor); la hora del teléfono no se muestra |
| MDT.5.UI.8 | 🟡 | **Una entrega devuelta tiene que encontrarse sola**, no esperar a que la persona abra la tarea | Estándar §2 (alcance) | Arriba de «Mis tareas»: «Devuelta: <motivo> · corrígela antes del <fecha>» |
| MDT.5.UI.9 | 🟡 | **Dos «Cumplimiento» en el mismo expediente** (el legal de RH y el de tareas) | Estándar §4 (rótulo) | La sección se llama «Tareas del puesto» |
| MDT.5.UI.10 | 🟡 | **Nada de esto se vio en un celular** | método §4 | Ninguna pieza pasa a 🚀 sin revisión en nivel A en Android y iPhone (390 px, oscuro, `forced-colors`) |

### Segunda pasada — de la revisión del PM (issue #100, 2026-11-20)

> Revisadas con `pm`, `auditoria-diseno` §9 y `plan-eng-review`, nivel C. El PM confirmó que
> `UI.1`–`UI.10` **se sostienen**; éstas cubren lo que aquéllas no.

| # | Sev | Observación y costo | Ley | Criterio de aceptación |
|---|---|---|---|---|
| MDT.5.UI.11 | 🔴 | **«No pude usar la cámara» puede volverse el camino normal**, y entonces «entregada» vuelve a ser lo que la persona dijo. Dos fuerzas empujan hacia ella: `getUserMedia` exige HTTPS y permiso (§10) y no hay trabajo sin señal (H10) | ADR-056 · Tesler | La justificación es **su propia cifra**, nunca sumada a «entregada»: «26 entregadas · 4 justificadas sin cámara», por persona y por punto, y como tercera cifra en `5.6` |
| MDT.5.UI.12 | 🔴 | **Los 45 puntos de documento bajan «verificable» por estructura**: un puesto cuyo manual es mayormente documento saldría bajo sin que nadie haya hecho nada mal | Cruce 5 (mismo universo) | «Verificable» con su denominador propio: «12 de 14 puntos verificables · 6 son documento». El expediente **no** compara verificable entre puestos con manuales de distinta composición |
| MDT.5.UI.13 | 🟠 | **La bandeja del jefe no tiene techo.** D7 elige «lo marcado + muestra», pero `5.10` no acota cuántas llegan por día, y un umbral de «repetida» flojo sobre 383 puntos de foto la inunda | Hick · carga cognitiva | La bandeja dice cuántas hay y de cuándo. Si pasa de N por jefe por día, el umbral se recalibra **antes** de mostrarlo (lo que `5.3` promete) |
| MDT.5.UI.14 | 🟠 | **Las señales como TEXTO con tokens de aviso no pasan AA**: `--warn-fg` da 2.15:1 y `--ok-fg` 3.30:1 sobre blanco | WCAG AA 4.5:1 | Cada chip de señal usa `--warn-soft-fg` / `--ok-soft-fg`, verificado en claro y oscuro |
| MDT.5.UI.15 | 🟡 | **«Entregar» se puede mandar dos veces**: ráfaga (`5.12`) sobre una red mala (H10) es el caso típico | DESIGN §10.11 (idempotencia visual) | El botón se apaga en el **primer** toque y la entrega se lee de vuelta; doble toque rápido = una sola entrega |
| MDT.5.UI.16 | 🟡 | **«Las tareas que más le fallan» puede acusar a la persona de un cambio del manual**: si la norma cambió a mitad del rango, «le falla X» puede ser que X es nueva | Veracidad del universo | La sección marca los tramos donde cambió la versión de la norma, y las tareas nacidas dentro del rango se señalan |

## Observaciones de ingeniería — de la revisión del PM (issue #100, 2026-11-20)

> En la revisión se llaman E1–E6; aquí van como `ING.1`–`ING.6` para no confundirlas con las
> mediciones E1–E7 de §4. Ordenadas por radio de impacto.

| # | Sev | Hallazgo | Recomendación | Estado |
|---|---|---|---|---|
| ING.1 | 🔴 | Dos primitivos **se mudan de dominio** (dHash de `libs/trade` a `platform-core`; `captura-en-vivo` de finanzas a `libs/ui-web`): la clase de falla que esta semana dejó `main` en riesgo (consumidor publicado sin su proveedor) | Cada mudanza en **un solo commit** con su export; typecheck de **todos** los consumidores antes de empujar; aserción de regresión del `phash` de Horus | Incorporado a `MDT.5.3` y `MDT.5.2b` |
| ING.2 | 🔴 | **La Entrega A se construía contra un piloto muerto** (el PM lo verificó en prod por su lado) | El orden −1 es **compuerta dura**; el corte no se agenda sin una entrega de punta a punta | Incorporado: §0, §8, D11; excepción propuesta para `MDT.5.0` (D12) |
| ING.3 | 🟠 | La dirección de dependencias era **inferencia** y sostenía el diseño de `5.4` | Verificar el grafo antes de diseñar | ✅ **Verificado 2026-11-20** (`eslint.config.js`): `platform` no puede depender de `hr`; `hr` sí de `platform`. **Se compone en `libs/hr`, sin puerto** |
| ING.4 | 🟠 | `5.7` promete < 500 ms derivando cinco cosas sin tabla nueva; la salida fácil sería materializar | Spike C0 con el volumen real antes de comprometer | Incorporado a `MDT.5.7`. NO MEDIDO todavía |
| ING.5 | 🟠 | `sharp` sostiene una señal y **sólo está inferido** | Verificarlo en el pod: un comando | Incorporado a `MDT.5.3`. PENDIENTE: quien tiene `kubectl` |
| ING.6 | 🟡 | RH.16 local sin PR es la misma clase de riesgo que congeló el carril | Que entre a `main`, o `5.8`/`5.13` **bloqueados con dueño y fecha** | Incorporado a D10 y §10. Fecha: la pone el dev de RH.16 |
| ING.7 | 🟡 | **Hallazgo nuevo (2026-11-23):** `POST /api/checklists/runs/:id/items/:itemId/files` anuncia «Máx. 10 MB», pero `apps/api/src/main.ts` no le amplía el límite del cuerpo: le aplica el global de **2 MB**. Como la evidencia viaja en base64, un PDF de más de ~1.4 MB daría **413**. Las fotos no se ven afectadas (la pantalla las achica a 1600 px) | Una línea `app.use('/api/checklists/runs', json({ limit: '16mb' }))`, como ya tienen Mesa de Servicio, vales y RH, con su prueba de un PDF de 5 MB | ⬜ Fuera del alcance de S1; leído en el código, **NO MEDIDO** con un PDF real |

---

## 13. Plan maestro — un objetivo por sesión

> Cada sesión tiene **un** objetivo, su entregable y su DoD. No se empieza una sesión cuya
> dependencia no está cumplida. Al cerrar una sesión: su fila de §12 (bitácora), el estado en el
> tracker y una línea en el **Registro para el PM** (arriba). Patrón tomado del plan maestro de CGA.

| Sesión | Objetivo (uno) | Entregable | DoD | Depende de | Quién |
|---|---|---|---|---|---|
| **S0** | El piloto entrega | Entregas reales en prod de Dirección y RH; horas límite corregidas en el manual | Se cumple D11 (medido con la consulta de E7) | Personas, no código | Lead de MDT + RH |
| **S1** 🔨 | `MDT.5.0` · ninguna foto guarda su GPS | EXIF limpio, HEIC rechazado, prueba contra base real | Una foto con GPS subida en la prueba sale sin APP1; HEIC → 400 con su texto. **2026-11-20: código y pruebas unitarias en verde (local). 2026-11-23: punta a punta contra la API y la base locales, 4/4 (§12). Falta `pruebas-db` en el CI y prod** | D12 | Dev + Claude |
| **S2** | Verificar lo inferido | `sharp` en el pod (`ING.5`) · spike de `5.7` (`ING.4`) · `MDT.5.1` (el HOY dentro de `platform`) | Tres resultados con comando, cifra y fecha; lo que no se pueda, con dueño | D9, acceso a `kubectl` | Dev + quien administra prod |
| **S3** | `MDT.5.2a` + `MDT.5.3` · la foto dice cómo y dónde se tomó | Migración (columnas nullables) + dHash en `platform-core` en **un commit** | CHECK con prueba negativa en rojo; `phash` de Horus idéntico antes/después | S0, S2 | Dev + Claude |
| **S4** | `MDT.5.2b` · foto sólo de cámara, con ubicación | `captura-en-vivo` en `libs/ui-web` (un commit) y en la entrega | Nivel A en Android y iPhone; `UI.3` y `UI.11` cumplidos | S3, D1 (aviso firmado), D2b | Dev + Claude |
| **S5** | `MDT.5.4` + `MDT.5.5` · asistencia y horario en el universo | Lectura por `user_id` y rango en `libs/hr`; hora límite por horario | 403 a un jefe ajeno, probado; «sin dato» nunca «falta» | S0, D4, D6, `esDeMiGente` (D10) | Dev + Claude |
| **S6** | `MDT.5.6` · una sola regla de cumplimiento | Función pura con sus casos y las tres cifras | Spec con los casos de §9, incluido uno rojo; la pantalla ya no suma | S5, D8 | Dev + Claude |
| — | **Cierre de la Entrega A** | DoD de §11 para A | Antes/después de la métrica de la cabecera | S1–S6 | — |
| **S7** | `MDT.5.7` · Mi equipo por rango | Endpoint derivado (o el tope que sí cumple) | < 500 ms medido, o tope declarado | A cerrada + 2 semanas de entregas | Dev + Claude |
| **S8** | `MDT.5.9` + `MDT.5.10` · revisión y señales | Tabla de revisiones + bandeja con techo | Escritura probada contra base real; `UI.4`, `UI.13`, `UI.14` | S7, D7 | Dev + Claude |
| **S9** | `MDT.5.8` · «Tareas del puesto» en el expediente | Sección en el expediente de RH.16 | `UI.1`, `UI.2`, `UI.12`, `UI.16` cumplidos | RH.16 en `main`, S7 | Dev + Claude |
| **S10** | Entrega C (`5.12`, `5.11`, `5.13`, `5.14`) | Menos toques medidos, avisos, deuda | Toques antes/después; `UI.15` | B cerrada | Dev + Claude |

---

## 14. Respuesta a la revisión del PM (issue #100, 2026-11-20)

| # | Lo que pidió el PM | Qué se hizo | Dónde |
|---|---|---|---|
| 1 | Resolver el choque de nombres con el issue #98 (el código `MDT.4` era «Solicitudes a un área») | Los items de este anexo pasan a **`MDT.5.*`**. Medido: `MDT.4` lo usan 7 archivos del trabajo de solicitudes (contratos, `llaves-de-la-peticion.ts`, docs); `MDT.5` no lo usa nadie | todo el documento, tracker y plan principal |
| 2 | Agregar las 6 observaciones de diseño | `MDT.5.UI.11`–`.16`; `UI.11` y `UI.12` también como criterios de `MDT.5.6` | Observaciones · §9 |
| 3 | Agregar las 6 de ingeniería | `ING.1`–`ING.6`, cada una con su estado | Observaciones de ingeniería |
| 4 | Corregir el cupo a 9 🔨 | Corregido en la portada, la cabecera y §0. **Hallazgo:** `tablero.js` cuenta 8 porque la tabla de `CLAUDE.md` no tiene la fila de **MSP**; mientras no se agregue, el script y el tablero seguirán sin coincidir | portada · cabecera · §0 |
| 5 | El piloto como compuerta dura | §0, §8 (orden −1) y D11 (el umbral). **Propuesta nueva:** `MDT.5.0` fuera de la compuerta (D12), porque si el piloto sube fotos antes, se guardan con su GPS | §0 · §8 · §6 |
| 6 | `ING.3`: verificar el grafo antes de diseñar | **Verificado**: sin puerto, se compone en `libs/hr` | `MDT.5.4` |
| 7 | Lo que sigue: piloto → aviso de privacidad → Entrega A | Es el orden de §13 (S0 → S1 → … con D1 antes de S4) | §13 |
