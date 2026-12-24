-- Preparación de datos sintéticos para la edición de catálogos (uat/datos/casos-catalogos.json): Ejércitos, CPV,
-- Grados de clasificación, Órganos de contratación, Oficinas de programa y, al final, Comerciales, Lugares de
-- ejecución, PECAL y RAC (con sus relaciones y sus enlaces a E2E). Solo para la base local con datos de
-- prueba (`ALLOW_DEV_SEED=1 pnpm db:seed`); no se ejecuta nunca contra datos reales. Es idempotente. Se lanza con:
--   docker compose exec -T db psql -U expedientes -d expedientes < uat/datos/preparacion-catalogos.sql
-- La aplican las suites 24 y 25 (UAT) y `tests/entidades-escritura.test.ts` (Vitest): es el fixture único de ambas.
-- Sus expedientes cambiarían los totales del buscador y de las demás partes, por eso no la aplica `global-setup.ts`.
--
-- Fixture primero: cada catálogo (N = 1 ejércitos, 2 CPV, 3 grados, 4 órganos, 5 oficinas) lleva las mismas seis
-- filas, con ids 99N001-99N006, que cubren las reglas de la edición. Los nombres se repiten entre catálogos (la
-- unicidad es por tabla).
--   99N001 «UAT cat libre editar»      con descripción: caso feliz de la edición (nombre y descripción).
--   99N002 «UAT cat libre borrar»      sin descripción: caso feliz de la baja (nadie la usa).
--   99N003 «UAT cat otro»              con descripción: el nombre de «otro id» para duplicados y renombrados.
--   99N004 «UAT cat en uso»            usada por los expedientes 99601 y 99602 (solo por id): la baja se rechaza.
--   99N005 «N/A»                       opción estructural: la baja se rechaza.
--   99N006 «UAT cat sin cambios»      con descripción: la edición sin cambios.
-- Expedientes sintéticos (ids 99601-99603, Nº Exp UAT-CT-01 a UAT-CT-03):
--   99601 usa la fila 004 de los cuatro catálogos de `TbExpedientes` y el CPV 992004, solo por su id (sin nombre
--         copiado en el expediente: el «en uso» del legacy, que compara por nombre, no lo vería);
--   99602 usa el ejército 991004 y el CPV 992004 (con 99601 forman la lista de expedientes del mensaje);
--   99603 no usa ninguna fila de estos catálogos (control: ninguna baja libre debe verse afectada).

INSERT INTO expedientes_legacy.tbejercitos (idejercito, ejercito, descripcion)
SELECT v.id, v.nombre, v.descripcion
FROM (VALUES
  (991001, 'UAT cat libre editar', 'Descripción original'),
  (991002, 'UAT cat libre borrar', NULL),
  (991003, 'UAT cat otro', 'Para duplicados'),
  (991004, 'UAT cat en uso', 'Usada por expedientes'),
  (991005, 'N/A', 'Estructural'),
  (991006, 'UAT cat sin cambios', 'Sin tocar')
) AS v(id, nombre, descripcion)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbejercitos t WHERE t.idejercito = v.id);

INSERT INTO expedientes_legacy.tbcpv (idcpv, cpv, descripcion)
SELECT v.id, v.nombre, v.descripcion
FROM (VALUES
  (992001, 'UAT cat libre editar', 'Descripción original'),
  (992002, 'UAT cat libre borrar', NULL),
  (992003, 'UAT cat otro', 'Para duplicados'),
  (992004, 'UAT cat en uso', 'Usada por expedientes'),
  (992005, 'N/A', 'Estructural'),
  (992006, 'UAT cat sin cambios', 'Sin tocar')
) AS v(id, nombre, descripcion)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbcpv t WHERE t.idcpv = v.id);

INSERT INTO expedientes_legacy.tbgradosclasificacion (idgradoclasificacion, gradoclasificacion, descripcion)
SELECT v.id, v.nombre, v.descripcion
FROM (VALUES
  (993001, 'UAT cat libre editar', 'Descripción original'),
  (993002, 'UAT cat libre borrar', NULL),
  (993003, 'UAT cat otro', 'Para duplicados'),
  (993004, 'UAT cat en uso', 'Usada por expedientes'),
  (993005, 'N/A', 'Estructural'),
  (993006, 'UAT cat sin cambios', 'Sin tocar')
) AS v(id, nombre, descripcion)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbgradosclasificacion t WHERE t.idgradoclasificacion = v.id);

INSERT INTO expedientes_legacy.tborganoscontratacion (idorganocontratacion, organocontratacion, descripcion)
SELECT v.id, v.nombre, v.descripcion
FROM (VALUES
  (994001, 'UAT cat libre editar', 'Descripción original'),
  (994002, 'UAT cat libre borrar', NULL),
  (994003, 'UAT cat otro', 'Para duplicados'),
  (994004, 'UAT cat en uso', 'Usada por expedientes'),
  (994005, 'N/A', 'Estructural'),
  (994006, 'UAT cat sin cambios', 'Sin tocar')
) AS v(id, nombre, descripcion)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tborganoscontratacion t WHERE t.idorganocontratacion = v.id);

INSERT INTO expedientes_legacy.tboficinasprograma (idoficinaprograma, oficinaprograma, descripcion)
SELECT v.id, v.nombre, v.descripcion
FROM (VALUES
  (995001, 'UAT cat libre editar', 'Descripción original'),
  (995002, 'UAT cat libre borrar', NULL),
  (995003, 'UAT cat otro', 'Para duplicados'),
  (995004, 'UAT cat en uso', 'Usada por expedientes'),
  (995005, 'N/A', 'Estructural'),
  (995006, 'UAT cat sin cambios', 'Sin tocar')
) AS v(id, nombre, descripcion)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tboficinasprograma t WHERE t.idoficinaprograma = v.id);

INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, titulo, codexp, codexplargo, nemotecnico, esam, eslote, esbasado, esexpediente,
   idgradoclasificacion, idorganocontratacion, idoficinaprograma, idejercito)
SELECT v.id, v.titulo, v.codexp, v.largo, v.nem, 'No', 'No', 'No', 'Sí', v.grado, v.organo, v.oficina, v.ejercito
FROM (VALUES
  (99601, 'UAT catálogos: usa la fila en uso de todos', 'UAT-CT-01', 'EXP-UAT-CT-01', 'UATCT01', 993004, 994004, 995004, 991004),
  (99602, 'UAT catálogos: usa el ejército y el CPV en uso', 'UAT-CT-02', 'EXP-UAT-CT-02', 'UATCT02', NULL::int, NULL::int, NULL::int, 991004),
  (99603, 'UAT catálogos: no usa ninguna fila', 'UAT-CT-03', 'EXP-UAT-CT-03', 'UATCT03', NULL, NULL, NULL, NULL)
) AS v(id, titulo, codexp, largo, nem, grado, organo, oficina, ejercito)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes t WHERE t.idexpediente = v.id);

INSERT INTO expedientes_legacy.tbexpedientescpvs (idcpvexpediente, idcpv, idexpediente)
SELECT v.id, v.idcpv, v.idexpediente
FROM (VALUES (996001, 992004, 99601), (996002, 992004, 99602)) AS v(id, idcpv, idexpediente)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientescpvs t WHERE t.idcpvexpediente = v.id);

-- ===========================================================================================================
-- Catálogos con relaciones (T5-T7): Comerciales (N = 7), Lugares de ejecución (8), PECAL (9) y RAC (10). Mismas seis
-- filas 99N001-99N006 que los demás (los ids de RAC son 9910001-9910008) y una séptima, más la octava de RAC:
--   99N007 «UAT cat familia»      usada por cuatro expedientes de dos familias E2E y uno sin enlace: el renombrado
--                                  recalcula y avisa una vez por familia (en RAC, con el correo «familia@ejemplo.invalid»).
--   9910008 «UAT cat con correo»  solo RAC, sin uso: el correo («con.correo@ejemplo.invalid») se edita sin avisos.
-- Las filas 99N001-99N006 de RAC no llevan correo, para que las mismas pruebas de cuerpo {nombre, descripción} valgan
-- en los nueve catálogos. Uso (tablas de relación, ids 99N1xx):
--   99N004 «en uso»  → expedientes 99601 y 99602 (cada uno su propia familia E2E, enlazados);
--   99N003 «otro»    → expedientes 99604 (control, enlazado) y 99612;
--   99N007 «familia» → expedientes 99611 (AM) y 99612 (su lote), de la misma familia E2E y enlazados; 99613, de otra
--                      familia y enlazado; y 99614, sin enlace a E2E.
-- Los expedientes llevan en cadenapecal/pecal lo que el legacy les calcularía con sus PECAL (99603 no usa ninguna).
-- ===========================================================================================================

INSERT INTO expedientes_legacy.tbcomerciales (idcomercial, comercial, descripcion)
SELECT v.id, v.nombre, v.descripcion
FROM (VALUES
  (997001, 'UAT cat libre editar', 'Descripción original'),
  (997002, 'UAT cat libre borrar', NULL),
  (997003, 'UAT cat otro', 'Para duplicados'),
  (997004, 'UAT cat en uso', 'Usada por expedientes'),
  (997005, 'N/A', 'Estructural'),
  (997006, 'UAT cat sin cambios', 'Sin tocar'),
  (997007, 'UAT cat familia', 'Usada por una familia enlazada')
) AS v(id, nombre, descripcion)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbcomerciales t WHERE t.idcomercial = v.id);

INSERT INTO expedientes_legacy.tblugaresejecucion (idlugarejecucion, lugarejecucion, descripcion)
SELECT v.id, v.nombre, v.descripcion
FROM (VALUES
  (998001, 'UAT cat libre editar', 'Descripción original'),
  (998002, 'UAT cat libre borrar', NULL),
  (998003, 'UAT cat otro', 'Para duplicados'),
  (998004, 'UAT cat en uso', 'Usada por expedientes'),
  (998005, 'N/A', 'Estructural'),
  (998006, 'UAT cat sin cambios', 'Sin tocar'),
  (998007, 'UAT cat familia', 'Usada por una familia enlazada')
) AS v(id, nombre, descripcion)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tblugaresejecucion t WHERE t.idlugarejecucion = v.id);

INSERT INTO expedientes_legacy.tbpecal (idpecal, pecal, descripcion)
SELECT v.id, v.nombre, v.descripcion
FROM (VALUES
  (999001, 'UAT cat libre editar', 'Descripción original'),
  (999002, 'UAT cat libre borrar', NULL),
  (999003, 'UAT cat otro', 'Para duplicados'),
  (999004, 'UAT cat en uso', 'Usada por expedientes'),
  (999005, 'N/A', 'Estructural'),
  (999006, 'UAT cat sin cambios', 'Sin tocar'),
  (999007, 'UAT cat familia', 'Usada por una familia enlazada')
) AS v(id, nombre, descripcion)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbpecal t WHERE t.idpecal = v.id);

INSERT INTO expedientes_legacy.tbracs (idrac, rac, correo, descripcion)
SELECT v.id, v.nombre, v.correo, v.descripcion
FROM (VALUES
  (9910001, 'UAT cat libre editar', NULL, 'Descripción original'),
  (9910002, 'UAT cat libre borrar', NULL, NULL),
  (9910003, 'UAT cat otro', NULL, 'Para duplicados'),
  (9910004, 'UAT cat en uso', NULL, 'Usada por expedientes'),
  (9910005, 'N/A', NULL, 'Estructural'),
  (9910006, 'UAT cat sin cambios', NULL, 'Sin tocar'),
  (9910007, 'UAT cat familia', 'familia@ejemplo.invalid', 'Usada por una familia enlazada'),
  (9910008, 'UAT cat con correo', 'con.correo@ejemplo.invalid', 'Para el correo')
) AS v(id, nombre, correo, descripcion)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbracs t WHERE t.idrac = v.id);

INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, idexpedientepadre, titulo, codexp, codexplargo, nemotecnico, esam, eslote, esbasado, esexpediente, tipo,
   cadenapecal, pecal)
SELECT v.id, v.padre, v.titulo, v.codexp, v.largo, v.nem, v.esam, v.eslote, 'No', v.esexp, 'Acuerdo Marco', v.cadena, v.pecal
FROM (VALUES
  (99604, NULL::int, 'UAT catálogos: control enlazado a E2E', 'UAT-CT-04', 'EXP-UAT-CT-04', 'UATCT04', 'No', 'No', 'Sí', 'UAT cat otro', 'Sí'),
  (99611, NULL, 'UAT catálogos: AM de la familia enlazada', 'UAT-CT-11', 'EXP-UAT-CT-11', 'UATCT11', 'Sí', 'No', 'No', 'UAT cat familia', 'Sí'),
  (99612, 99611, 'UAT catálogos: lote de la familia enlazada', 'UAT-CT-12', 'EXP-UAT-CT-11-L01', 'UATCT11_L01', 'No', 'Sí', 'No', 'UAT cat familia|UAT cat otro', 'Sí'),
  (99613, NULL, 'UAT catálogos: otra familia enlazada', 'UAT-CT-13', 'EXP-UAT-CT-13', 'UATCT13', 'No', 'No', 'Sí', 'UAT cat familia', 'Sí'),
  (99614, NULL, 'UAT catálogos: sin enlace a E2E', 'UAT-CT-14', 'EXP-UAT-CT-14', 'UATCT14', 'No', 'No', 'Sí', 'UAT cat familia', 'Sí')
) AS v(id, padre, titulo, codexp, largo, nem, esam, eslote, esexp, cadena, pecal)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes t WHERE t.idexpediente = v.id);

UPDATE expedientes_legacy.tbexpedientes SET cadenapecal = 'UAT cat en uso', pecal = 'Sí', tipo = 'Acuerdo Marco'
WHERE idexpediente IN (99601, 99602) AND cadenapecal IS NULL;
UPDATE expedientes_legacy.tbexpedientes SET tipo = 'Acuerdo Marco' WHERE idexpediente = 99603 AND tipo IS NULL;

INSERT INTO expedientes_legacy.tbexpedientescomerciales (idcomercialexpediente, idcomercial, idexpediente)
SELECT v.id, v.cat, v.exp
FROM (VALUES
  (997101, 997004, 99601),
  (997102, 997004, 99602),
  (997103, 997003, 99604),
  (997104, 997003, 99612),
  (997105, 997007, 99611),
  (997106, 997007, 99612),
  (997107, 997007, 99613),
  (997108, 997007, 99614)
) AS v(id, cat, exp)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientescomerciales t WHERE t.idcomercialexpediente = v.id);

INSERT INTO expedientes_legacy.tbexpedienteslugaresejecucion (idexpedientelugarejecucion, idlugarejecucion, idexpediente)
SELECT v.id, v.cat, v.exp
FROM (VALUES
  (998101, 998004, 99601),
  (998102, 998004, 99602),
  (998103, 998003, 99604),
  (998104, 998003, 99612),
  (998105, 998007, 99611),
  (998106, 998007, 99612),
  (998107, 998007, 99613),
  (998108, 998007, 99614)
) AS v(id, cat, exp)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedienteslugaresejecucion t WHERE t.idexpedientelugarejecucion = v.id);

INSERT INTO expedientes_legacy.tbexpedientespecal (idpecalexpediente, idpecal, idexpediente)
SELECT v.id, v.cat, v.exp
FROM (VALUES
  (999101, 999004, 99601),
  (999102, 999004, 99602),
  (999103, 999003, 99604),
  (999104, 999003, 99612),
  (999105, 999007, 99611),
  (999106, 999007, 99612),
  (999107, 999007, 99613),
  (999108, 999007, 99614)
) AS v(id, cat, exp)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientespecal t WHERE t.idpecalexpediente = v.id);

INSERT INTO expedientes_legacy.tbexpedientesracs (idracexpediente, idrac, idexpediente)
SELECT v.id, v.cat, v.exp
FROM (VALUES
  (9910101, 9910004, 99601),
  (9910102, 9910004, 99602),
  (9910103, 9910003, 99604),
  (9910104, 9910003, 99612),
  (9910105, 9910007, 99611),
  (9910106, 9910007, 99612),
  (9910107, 9910007, 99613),
  (9910108, 9910007, 99614)
) AS v(id, cat, exp)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientesracs t WHERE t.idracexpediente = v.id);

-- Enlaces a E2E (id de la Lanzadera 900003 = Tramitadora 01): los expedientes 99601, 99602, 99604, 99611, 99612 y 99613;
-- el 99614 no tiene enlace. Los enlaces no cambian lo que escribe ninguna operación sobre ejércitos, CPV, grados,
-- órganos y oficinas (no avisan a E2E), y permiten ver que sí avisan comerciales, lugares, PECAL y RAC.
UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = v.ord
FROM (VALUES (99601, 5901), (99602, 5902), (99604, 5904), (99611, 5911), (99612, 5912), (99613, 5913)) AS v(id, ord)
WHERE tbexpedientes.idexpediente = v.id AND tbexpedientes.ordinale2e IS NULL;

INSERT INTO expedientes_legacy.tbe2eenlaces (idexpediente, ordinale2e, fechaalta, idusuarioalta)
SELECT v.id, v.ord, '2026-12-14 09:30:00'::timestamp, 900003
FROM (VALUES (99601, 5901), (99602, 5902), (99604, 5904), (99611, 5911), (99612, 5912), (99613, 5913)) AS v(id, ord)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbe2eenlaces t WHERE t.idexpediente = v.id);

-- ===========================================================================================================
-- Alta rápida desde la ficha (T10): el «+» de los combos de General (grado, órgano, ejército, oficina) y de los
-- bloques de Entidades (PECAL, CPV, lugar, comercial, RAC). Expedientes sin ninguna fila de esos catálogos ni
-- vínculos, ids 99621-99628 (Nº Exp UAT-AR-01 a UAT-AR-08); cada caso usa el suyo para no depender del orden:
--   99621 GU37 (grado: elegido en el combo, sin guardar el expediente; «Cancelar» lo deja vacío) y GD21;
--   99622 GU38 (ejército, órgano y oficina: «Registrar» guarda los tres ids);
--   99623 GU39-GU42 y GU48 (rechazos, permisos y «Actuar como»; no se registra nunca);
--   99624 GU43 (comercial), 99625 GU44 (CPV y lugar), 99626 GU45 (PECAL y RAC con correo);
--   99627 GU46-GU47 (rechazos en Entidades: no se enlaza nada);
--   99628 GD20 (comercial nuevo en un expediente enlazado a E2E, ordinal 5928: el enlace avisa como cualquier otro).
-- Llevan lo mínimo que exige «Registrar» (ámbito, «Aplica estado» y AGEDYS) para que GU38 pueda guardarlos.
-- Las filas nuevas de catálogo las crean los propios casos con nombres «UAT AR …»; las «UAT cat otro» (99N003) sirven
-- para los duplicados.
-- ===========================================================================================================

INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, titulo, codexp, codexplargo, nemotecnico, esam, eslote, esbasado, esexpediente, tipo, cadenapecal, pecal,
   ambito, aplicaestado, agedysaplica)
SELECT v.id, v.titulo, v.codexp, v.largo, v.nem, 'No', 'No', 'No', 'Sí', 'Expediente individual', NULL, 'No',
       'DEFENSA', 'No', 'No'
FROM (VALUES
  (99621, 'UAT alta rápida: grado sin guardar', 'UAT-AR-01', 'EXP-UAT-AR-01', 'UATAR01'),
  (99622, 'UAT alta rápida: ejército, órgano y oficina', 'UAT-AR-02', 'EXP-UAT-AR-02', 'UATAR02'),
  (99623, 'UAT alta rápida: rechazos y permisos', 'UAT-AR-03', 'EXP-UAT-AR-03', 'UATAR03'),
  (99624, 'UAT alta rápida: comercial', 'UAT-AR-04', 'EXP-UAT-AR-04', 'UATAR04'),
  (99625, 'UAT alta rápida: CPV y lugar', 'UAT-AR-05', 'EXP-UAT-AR-05', 'UATAR05'),
  (99626, 'UAT alta rápida: PECAL y RAC', 'UAT-AR-06', 'EXP-UAT-AR-06', 'UATAR06'),
  (99627, 'UAT alta rápida: rechazos en Entidades', 'UAT-AR-07', 'EXP-UAT-AR-07', 'UATAR07'),
  (99628, 'UAT alta rápida: enlazado a E2E', 'UAT-AR-08', 'EXP-UAT-AR-08', 'UATAR08')
) AS v(id, titulo, codexp, largo, nem)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes t WHERE t.idexpediente = v.id);

UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = 5928
WHERE idexpediente = 99628 AND ordinale2e IS NULL;

INSERT INTO expedientes_legacy.tbe2eenlaces (idexpediente, ordinale2e, fechaalta, idusuarioalta)
SELECT 99628, 5928, '2026-12-14 09:30:00'::timestamp, 900003
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbe2eenlaces t WHERE t.idexpediente = 99628);

-- ===========================================================================================================
-- Añadir al elegir en los combos de Entidades (L12): cada combo añade la fila en cuanto se elige, como el
-- `AfterUpdate` del Access (`PECALES_AfterUpdate`, `RACs_AfterUpdate`, `CPVs_AfterUpdate`, `Comerciales_AfterUpdate` y
-- `LugaresEjecucion_AfterUpdate`, Form_FormExpedienteEntidades.cls:1290-1315 y 2018-2027). Dos filas «UAT sel uno» y
-- «UAT sel dos» en cada uno de los cinco catálogos (ids 997021-997022 en Comerciales, 992021-992022 en
-- CPV, 998021-998022 en Lugares, 999021-999022 en PECAL y 9910021-9910022 en RAC) que ningún otro caso toca (los de edición usan las «UAT cat …»), y expedientes sin vínculos, ids 99630-99635
-- (Nº Exp UAT-SE-01 a UAT-SE-06); cada caso usa el suyo para no depender del orden:
--   99630 GU49 (elegir en cada uno de los cinco combos añade la fila; sin botón «Añadir»);
--   99631 GU50 (el teclado: recorrer las opciones con las flechas no añade; Intro sí; Escape no);
--   99632 GU51 (escribir filtra las opciones; sin coincidencias no se añade nada);
--   99633 GU52 («Actuar como»: elegir añade con la confirmación);
--   99634 GD23 (enlazado a E2E, ordinal 5934: elegir deja el mismo rastro que el endpoint de enlace);
--   99635 GU53 (la opción elegida se retiró del catálogo mientras la lista estaba abierta: se rechaza y no se añade nada).
-- ===========================================================================================================

INSERT INTO expedientes_legacy.tbcomerciales (idcomercial, comercial, descripcion)
SELECT v.id, v.nombre, NULL FROM (VALUES
  (997021, 'UAT sel uno'), (997022, 'UAT sel dos')
) AS v(id, nombre)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbcomerciales t WHERE t.idcomercial = v.id);

INSERT INTO expedientes_legacy.tbcpv (idcpv, cpv, descripcion)
SELECT v.id, v.nombre, NULL FROM (VALUES
  (992021, 'UAT sel uno'), (992022, 'UAT sel dos')
) AS v(id, nombre)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbcpv t WHERE t.idcpv = v.id);

INSERT INTO expedientes_legacy.tblugaresejecucion (idlugarejecucion, lugarejecucion, descripcion)
SELECT v.id, v.nombre, NULL FROM (VALUES
  (998021, 'UAT sel uno'), (998022, 'UAT sel dos')
) AS v(id, nombre)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tblugaresejecucion t WHERE t.idlugarejecucion = v.id);

INSERT INTO expedientes_legacy.tbpecal (idpecal, pecal, descripcion)
SELECT v.id, v.nombre, NULL FROM (VALUES
  (999021, 'UAT sel uno'), (999022, 'UAT sel dos')
) AS v(id, nombre)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbpecal t WHERE t.idpecal = v.id);

INSERT INTO expedientes_legacy.tbracs (idrac, rac, correo, descripcion)
SELECT v.id, v.nombre, v.correo, NULL FROM (VALUES
  (9910021, 'UAT sel uno', 'sel.uno@ejemplo.invalid'), (9910022, 'UAT sel dos', NULL)
) AS v(id, nombre, correo)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbracs t WHERE t.idrac = v.id);

INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, titulo, codexp, codexplargo, nemotecnico, esam, eslote, esbasado, esexpediente, tipo, cadenapecal, pecal,
   ambito, aplicaestado, agedysaplica)
SELECT v.id, v.titulo, v.codexp, v.largo, v.nem, 'No', 'No', 'No', 'Sí', 'Expediente individual', NULL, 'No',
       'DEFENSA', 'No', 'No'
FROM (VALUES
  (99630, 'UAT elegir en el combo: los cinco combos', 'UAT-SE-01', 'EXP-UAT-SE-01', 'UATSE01'),
  (99631, 'UAT elegir en el combo: teclado', 'UAT-SE-02', 'EXP-UAT-SE-02', 'UATSE02'),
  (99632, 'UAT elegir en el combo: filtrar', 'UAT-SE-03', 'EXP-UAT-SE-03', 'UATSE03'),
  (99633, 'UAT elegir en el combo: actuando como', 'UAT-SE-04', 'EXP-UAT-SE-04', 'UATSE04'),
  (99634, 'UAT elegir en el combo: enlazado a E2E', 'UAT-SE-05', 'EXP-UAT-SE-05', 'UATSE05'),
  (99635, 'UAT elegir en el combo: opción retirada', 'UAT-SE-06', 'EXP-UAT-SE-06', 'UATSE06')
) AS v(id, titulo, codexp, largo, nem)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes t WHERE t.idexpediente = v.id);

UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = 5934
WHERE idexpediente = 99634 AND ordinale2e IS NULL;

INSERT INTO expedientes_legacy.tbe2eenlaces (idexpediente, ordinale2e, fechaalta, idusuarioalta)
SELECT 99634, 5934, '2026-12-14 09:30:00'::timestamp, 900003
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbe2eenlaces t WHERE t.idexpediente = 99634);

-- ===========================================================================================================
-- Elegir una fila ya enlazada (L14): el combo avisa «ya estaba añadida» y no escribe nada. Un expediente más,
-- id 99636 (Nº Exp UAT-SE-07, caso GU57), que ya tiene enlazada «UAT sel uno» de cada uno de los cinco catálogos
-- (ids de enlace 997201, 992201, 998201, 999201 y 9910201), con su cabecera de PECAL calculada, sin enlace a E2E y sin
-- último cambio; «UAT sel dos» queda sin enlazar para comprobar que sí se añade en el mismo expediente.
-- ===========================================================================================================

INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, titulo, codexp, codexplargo, nemotecnico, esam, eslote, esbasado, esexpediente, tipo, cadenapecal, pecal,
   ambito, aplicaestado, agedysaplica)
SELECT 99636, 'UAT elegir en el combo: ya enlazada', 'UAT-SE-07', 'EXP-UAT-SE-07', 'UATSE07', 'No', 'No', 'No', 'Sí',
       'Expediente individual', 'UAT sel uno', 'Sí', 'DEFENSA', 'No', 'No'
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes t WHERE t.idexpediente = 99636);

INSERT INTO expedientes_legacy.tbexpedientescomerciales (idcomercialexpediente, idcomercial, idexpediente)
SELECT 997201, 997021, 99636
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientescomerciales t WHERE t.idcomercialexpediente = 997201);

INSERT INTO expedientes_legacy.tbexpedientescpvs (idcpvexpediente, idcpv, idexpediente)
SELECT 992201, 992021, 99636
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientescpvs t WHERE t.idcpvexpediente = 992201);

INSERT INTO expedientes_legacy.tbexpedienteslugaresejecucion (idexpedientelugarejecucion, idlugarejecucion, idexpediente)
SELECT 998201, 998021, 99636
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedienteslugaresejecucion t WHERE t.idexpedientelugarejecucion = 998201);

INSERT INTO expedientes_legacy.tbexpedientespecal (idpecalexpediente, idpecal, idexpediente)
SELECT 999201, 999021, 99636
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientespecal t WHERE t.idpecalexpediente = 999201);

INSERT INTO expedientes_legacy.tbexpedientesracs (idracexpediente, idrac, idexpediente)
SELECT 9910201, 9910021, 99636
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientesracs t WHERE t.idracexpediente = 9910201);
