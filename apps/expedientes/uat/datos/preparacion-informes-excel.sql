-- Preparación de datos sintéticos para los informes Excel (uat/datos/casos-informes-excel.json): Consulta Simple,
-- Consulta Completa e Informe Unificado. Solo para la base local con datos de prueba (`ALLOW_DEV_SEED=1 pnpm db:seed`);
-- no se ejecuta nunca contra datos reales. Es idempotente. Se lanza con:
--   docker compose exec -T db psql -U expedientes -d expedientes < uat/datos/preparacion-informes-excel.sql
-- La aplican las suites 22 y 23, no `global-setup.ts`: sus expedientes cambiarían los totales del buscador y de las demás partes.
-- Todos llevan «UAT informes» en el título y Nº Exp UAT-IN-01 a UAT-IN-10 para acotar la búsqueda.

-- P1: personas (jefes de proyecto con distinto rol, calidad y seguridad), un ejército y un contratista propios.
INSERT INTO expedientes.usuarios (email, nombre, cargo, perfil, password_hash, id_lanzadera)
SELECT v.email, v.nombre, 'Cargo', 'Consulta', 'x', v.lanzadera
FROM (VALUES
  ('informes01@ejemplo.invalid', 'Informes 01 JP', 990101),
  ('informes02@ejemplo.invalid', 'Informes 02 Preventa', 990102),
  ('informes03@ejemplo.invalid', 'Informes 03 Técnica', 990103),
  ('informes04@ejemplo.invalid', 'Informes 04 Doble', 990104),
  ('informes05@ejemplo.invalid', 'Informes 05 Calidad', 990105),
  ('informes06@ejemplo.invalid', 'Informes 06 Seguridad', 990106),
  ('informes07@ejemplo.invalid', 'Informes 07 Genérico', 990107)
) AS v(email, nombre, lanzadera)
WHERE NOT EXISTS (SELECT 1 FROM expedientes.usuarios u WHERE u.email = v.email);

INSERT INTO expedientes_legacy.tbejercitos (idejercito, ejercito)
SELECT 990101, 'UAT Ejército Informes'
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbejercitos WHERE idejercito = 990101);

INSERT INTO expedientes_legacy.tbsuministradores (idsuministrador, nombre, cif, nemotecnico, consorciopropio)
SELECT 990101, 'UAT Informes, S.A.', 'B9901010', 'UATINF', 'No'
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbsuministradores WHERE idsuministrador = 990101);

-- P2: diez expedientes (ids 9901-9910):
--   9901 AM ▸ 9902 lote ▸ 9903 basado (el completo: cuatro responsables, enlace E2E vivo, todas las columnas del simple)
--   9901 ▸ 9904 basado (enlace E2E dado de baja y sin responsable de seguridad)
--   9901 ▸ 9910 basado
--   9905 individual AGEDYS genérico (con un solo responsable que no es jefe de proyecto ni preventa)
--   9906 AM ▸ 9907 lote ▸ 9908 basado; 9906 ▸ 9909 basado
-- Calidad «Informes 05 Calidad» en 9903, 9908, 9909 y 9910.
INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, idexpedientepadre, titulo, codexp, codexplargo, nemotecnico, esam, eslote, esbasado, esexpediente,
   aplicaestado, agedysaplica, agedysgenerico, ambito, hpsaplica, postagedo, tipo, tipoinforme, estado,
   idejercito, idresponsablecalidad, idresponsableseguridad, fechainiciocontrato, fechafincontrato, ordinale2e)
SELECT v.id, v.padre, v.titulo, v.codexp, v.largo, v.nem, v.esam, v.eslote, v.esbasado, v.esexp,
  'Sí', 'No', v.generico, 'DEFENSA', 'No', 'Sí', v.tipo, 'AM', v.estado,
  v.ejercito, v.calidad, v.seguridad, v.ini::date, v.fin::date, v.ordinal
FROM (VALUES
  (9901, NULL::int, 'UAT informes: acuerdo marco', 'UAT-IN-01', 'EXP-UAT-IN-01', 'UATIN01', 'Sí', 'No', 'No', 'No', 'No', 'Acuerdo marco', 'Oferta',
    NULL::int, NULL::int, NULL::int, NULL::text, NULL::text, NULL::int),
  (9902, 9901, 'UAT informes: lote', 'UAT-IN-02', 'EXP-UAT-IN-02', 'UATIN01_L01', 'No', 'Sí', 'No', 'No', 'No', 'Lote', 'Oferta',
    NULL, NULL, NULL, NULL, NULL, NULL),
  (9903, 9902, 'UAT informes: basado completo', 'UAT-IN-03', 'EXP-UAT-IN-03', 'UATIN01_L01_B01', 'No', 'No', 'Sí', 'No', 'No', 'Contrato basado', 'Ejecución',
    990101, 990105, 990106, '2026-01-31', '2027-03-05', 4001),
  (9904, 9901, 'UAT informes: basado sin enlace E2E', 'UAT-IN-04', 'EXP-UAT-IN-04', 'UATIN01_B02', 'No', 'No', 'Sí', 'No', 'No', 'Contrato basado', 'Cerrado',
    NULL, NULL, 0, NULL, NULL, 4002),
  (9905, NULL, 'UAT informes: individual AGEDYS genérico', 'UAT-IN-05', 'EXP-UAT-IN-05', 'UATIN05', 'No', 'No', 'No', 'Sí', 'Sí', 'Expediente individual', 'Oferta',
    NULL, NULL, NULL, NULL, NULL, NULL),
  (9906, NULL, 'UAT informes: acuerdo marco dos', 'UAT-IN-06', 'EXP-UAT-IN-06', 'UATIN06', 'Sí', 'No', 'No', 'No', 'No', 'Acuerdo marco', 'Oferta',
    NULL, NULL, NULL, NULL, NULL, NULL),
  (9907, 9906, 'UAT informes: lote dos', 'UAT-IN-07', 'EXP-UAT-IN-07', 'UATIN06_L01', 'No', 'Sí', 'No', 'No', 'No', 'Lote', 'Oferta',
    NULL, NULL, NULL, NULL, NULL, NULL),
  (9908, 9907, 'UAT informes: basado del lote dos', 'UAT-IN-08', 'EXP-UAT-IN-08', 'UATIN06_L01_B01', 'No', 'No', 'Sí', 'No', 'No', 'Contrato basado', 'Oferta',
    NULL, 990105, NULL, NULL, NULL, NULL),
  (9909, 9906, 'UAT informes: basado directo dos', 'UAT-IN-09', 'EXP-UAT-IN-09', 'UATIN06_B02', 'No', 'No', 'Sí', 'No', 'No', 'Contrato basado', 'Oferta',
    NULL, 990105, NULL, NULL, NULL, NULL),
  (9910, 9901, 'UAT informes: basado directo uno', 'UAT-IN-10', 'EXP-UAT-IN-10', 'UATIN01_B03', 'No', 'No', 'Sí', 'No', 'No', 'Contrato basado', 'Oferta',
    NULL, 990105, NULL, NULL, NULL, NULL)
) AS v(id, padre, titulo, codexp, largo, nem, esam, eslote, esbasado, esexp, generico, tipo, estado,
       ejercito, calidad, seguridad, ini, fin, ordinal)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes WHERE idexpediente = v.id);

-- P3: el contratista principal de 9901, 9903 y 9910 (el criterio «Contratista» del Informe Unificado).
INSERT INTO expedientes_legacy.tbexpedientessuministradores
  (idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista)
SELECT v.exp, 990101, NULL, 'Sí', 'No'
FROM (VALUES (9901), (9903), (9910)) AS v(exp)
WHERE NOT EXISTS (
  SELECT 1 FROM expedientes_legacy.tbexpedientessuministradores x
  WHERE x.idexpediente = v.exp AND x.idsuministrador = 990101 AND x.idpadre IS NULL
);

-- P4: responsables de 9903 en este orden (jefe de proyecto, preventa, técnico, jefe de proyecto y preventa) y el
-- único de 9905, que es el genérico de AGEDYS.
INSERT INTO expedientes_legacy.tbexpedientesresponsables
  (idexpediente, idusuario, esjefeproyecto, espreventa, correosiempre)
SELECT v.exp, v.usuario, v.jp, v.preventa, 'No'
FROM (VALUES
  (1, 9903, 990101, 'Sí', 'No'),
  (2, 9903, 990102, 'No', 'Sí'),
  (3, 9903, 990103, 'No', 'No'),
  (4, 9903, 990104, 'Sí', 'Sí'),
  (5, 9905, 990107, 'No', 'No')
) AS v(orden, exp, usuario, jp, preventa)
WHERE NOT EXISTS (
  SELECT 1 FROM expedientes_legacy.tbexpedientesresponsables r
  WHERE r.idexpediente = v.exp AND r.idusuario = v.usuario
)
ORDER BY v.orden;

-- P5: enlaces E2E: 9903 vivo (ordinal 4001) y 9904 dado de baja (su ordinal residual 4002 no se debe mostrar).
INSERT INTO expedientes_legacy.tbe2eenlaces (idexpediente, ordinale2e, fechaalta, fechabaja, idusuarioalta)
SELECT v.exp, v.ordinal, '2026-01-01 00:00:00', v.baja::timestamp, 1
FROM (VALUES (9903, 4001, NULL::text), (9904, 4002, '2026-02-01 00:00:00')) AS v(exp, ordinal, baja)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbe2eenlaces l WHERE l.idexpediente = v.exp);

-- P6: cinco expedientes de borde (ids 9921-9925, Nº Exp UAT-IX-01 a UAT-IX-05, título «… UAT excel borde: …»). No
-- llevan «UAT informes» en el título, así que no cambian las listas de arriba (que se buscan con «UAT informes»):
--   9921 y 9922 títulos que empiezan por = y por @ (y con HTML, +, - y guillemets): el libro los guarda como texto
--   9923 sin ningún dato: sin contratista, ejército, fechas, responsables ni calidad ni seguridad
--   9924 dos contratistas principales (el de nombre sin nemotécnico va primero) y un subcontratista que no cuenta
--   9925 un responsable con usuario y otro cuyo usuario no existe, que sale en «Jefe Proyecto» con su id
INSERT INTO expedientes_legacy.tbsuministradores (idsuministrador, nombre, cif, nemotecnico, consorciopropio)
SELECT v.id, v.nombre, v.cif, v.nem, 'No'
FROM (VALUES
  (990102, 'UAT Informes Beta, S.L.', 'B9901020', NULL::varchar),
  (990103, 'UAT Informes Gamma, S.A.', 'B9901030', 'UATGAM')
) AS v(id, nombre, cif, nem)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbsuministradores WHERE idsuministrador = v.id);

INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, titulo, codexp, codexplargo, nemotecnico, esam, eslote, esbasado, esexpediente,
   aplicaestado, agedysaplica, agedysgenerico, ambito, hpsaplica, postagedo, tipo, tipoinforme, estado)
SELECT v.id, v.titulo, v.codexp, 'EXP-' || v.codexp, v.nem, 'No', 'No', 'No', 'Sí',
  'Sí', 'No', 'No', 'DEFENSA', 'No', 'Sí', 'Expediente individual', 'AM', 'Oferta'
FROM (VALUES
  (9921, '=SUMA(1+1) UAT excel borde: <b>«fórmula»</b> & "comillas"', 'UAT-IX-01', 'UATIX01'),
  (9922, '@usuario UAT excel borde: +54 -guion', 'UAT-IX-02', 'UATIX02'),
  (9923, 'UAT excel borde: sin ningún dato', 'UAT-IX-03', 'UATIX03'),
  (9924, 'UAT excel borde: dos contratistas principales', 'UAT-IX-04', 'UATIX04'),
  (9925, 'UAT excel borde: responsable sin usuario', 'UAT-IX-05', 'UATIX05')
) AS v(id, titulo, codexp, nem)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes WHERE idexpediente = v.id);

-- 9924: Beta y UATINF principales; Gamma, subcontratista de UATINF (no cuenta).
INSERT INTO expedientes_legacy.tbexpedientessuministradores
  (idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista)
SELECT 9924, v.sum, NULL, 'Sí', 'No'
FROM (VALUES (990101), (990102)) AS v(sum)
WHERE NOT EXISTS (
  SELECT 1 FROM expedientes_legacy.tbexpedientessuministradores x
  WHERE x.idexpediente = 9924 AND x.idsuministrador = v.sum AND x.idpadre IS NULL
);
INSERT INTO expedientes_legacy.tbexpedientessuministradores
  (idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista)
SELECT 9924, 990103, x.idexpedientesuministrador, 'No', 'Sí'
FROM expedientes_legacy.tbexpedientessuministradores x
WHERE x.idexpediente = 9924 AND x.idsuministrador = 990101 AND x.idpadre IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM expedientes_legacy.tbexpedientessuministradores y
    WHERE y.idexpediente = 9924 AND y.idsuministrador = 990103
  );

-- 9925: Ana (jefa de proyecto) y un responsable cuyo idusuario no corresponde a ninguna persona.
INSERT INTO expedientes_legacy.tbexpedientesresponsables
  (idexpediente, idusuario, esjefeproyecto, espreventa, correosiempre)
SELECT 9925, v.usuario, v.jp, 'No', 'No'
FROM (VALUES (990101, 'Sí'), (999999, 'No')) AS v(usuario, jp)
WHERE NOT EXISTS (
  SELECT 1 FROM expedientes_legacy.tbexpedientesresponsables r
  WHERE r.idexpediente = 9925 AND r.idusuario = v.usuario
);

-- P7: 2.000 expedientes «UAT excel masivo cupo NNNN» (ids 300001-302000) y uno más, «UAT excel masivo
-- desbordado» (id 302001), para el tope de 2.000 resultados de la búsqueda: «excel masivo cupo» da justo 2.000 y «excel masivo»
-- da 2.001. Ids de seis cifras, los más largos de la lista de ids de una exportación.
INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, titulo, codexp, codexplargo, nemotecnico, esam, eslote, esbasado, esexpediente,
   aplicaestado, agedysaplica, ambito, hpsaplica, postagedo, tipo, tipoinforme, estado)
SELECT 300000 + g,
  CASE WHEN g <= 2000 THEN 'UAT excel masivo cupo ' || lpad(g::text, 4, '0') ELSE 'UAT excel masivo desbordado' END,
  'UAT-MA-' || lpad(g::text, 4, '0'), 'EXP-UAT-MA-' || lpad(g::text, 4, '0'), 'UATMA' || lpad(g::text, 4, '0'),
  'No', 'No', 'No', 'Sí', 'No', 'No', 'DEFENSA', 'No', 'Sí', 'Expediente individual', 'AM', 'NoAPlica'
FROM generate_series(1, 2001) AS g
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 300000 + g);
