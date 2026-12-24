-- Preparación de datos sintéticos del alta de usuario técnico desde la ficha (casos U43-U49 y D13-D16 de
-- uat/datos/casos-ficha.json, EXP-104). Solo para la base desechable del UAT (réplica, migración 0017): crea filas en
-- `lanzadera_legacy.tbusuariosaplicaciones` y `tbusuariosaplicacionespermisos`, que en el PostgreSQL común son de la
-- Lanzadera. No es una preparación de la parte (`uat/partes.json`): la aplican las suites `07-entidades-tecnico` y
-- `08-desarrollo-tecnico` en su `beforeAll` (`aplicarPreparacion`), y debe ser idempotente.
--
-- Cada fila cubre una regla (feliz, triste o límite):
--   880001 activa sin fila de permisos: la pregunta «El correo ya pertenece a …» y darle el permiso (U47).
--   880002 de baja: «El usuario está de baja en la Lanzadera…» y nada escrito (U48, D15).
--   880003 activa con el permiso técnico ya dado y con nombre, matrícula y usuario de red a repetir (U46, D14).
--   880004 y 880005: numeración T-AUT (el mayor es T-AUT-041, en una fila de baja, así que la siguiente es T-AUT-042;
--     «T-AUT-7X» no encaja y se ignora) (U44).
--   880007 activa sin fila de permisos, solo para el caso D14 (880001 ya la recibe en U47).
--   880006 activa con fila de permisos sin técnico y otras banderas a «Sí», más otra aplicación, para ver que solo
--     cambia esusuariotecnico (D14).
INSERT INTO lanzadera_legacy.tbaplicaciones (idaplicacion) VALUES (20)
ON CONFLICT (idaplicacion) DO NOTHING;

INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
  (id, correousuario, nombre, usuariored, matricula, fechaalta, activado, esadministrador, observaciones, fechabaja)
VALUES
  (880001, 'uat.existente@telefonica.com', 'Uat Técnica Existente', 'uat.existente', 'UAT-E01',
   '2026-01-10 09:00:00', -1, 'No', 'Fixture UAT EXP-104', NULL),
  (880002, 'uat.baja@telefonica.com', 'Uat Técnica de Baja', 'uat.baja', 'UAT-B01',
   '2026-01-11 09:00:00', 0, 'No', 'Fixture UAT EXP-104', '2026-06-01 09:00:00'),
  (880003, 'uat.tecnica@telefonica.com', 'Uat Técnica Repetida', 'uat.red.rep', 'UAT-REP',
   '2026-01-12 09:00:00', -1, 'No', 'Fixture UAT EXP-104', NULL),
  (880004, 'uat.numerador@telefonica.com', 'Uat Numerador de Baja', 'T-AUT-041', 'T-AUT-041',
   '2026-01-13 09:00:00', 0, 'No', 'Fixture UAT EXP-104', '2026-06-02 09:00:00'),
  (880005, 'uat.ruido@telefonica.com', 'Uat Ruido de Numeración', 'uat.ruido', 'T-AUT-7X',
   '2026-01-14 09:00:00', -1, 'No', 'Fixture UAT EXP-104', NULL),
  (880006, 'uat.banderas@telefonica.com', 'Uat Técnica con Banderas', 'uat.banderas', 'UAT-F01',
   '2026-01-15 09:00:00', -1, 'Sí', 'Fixture UAT EXP-104', NULL),
  (880007, 'uat.sinpermiso@telefonica.com', 'Uat Técnica Sin Permiso', 'uat.sinpermiso', 'UAT-S01',
   '2026-01-16 09:00:00', -1, 'No', 'Fixture UAT EXP-104', NULL)
ON CONFLICT (correousuario) DO NOTHING;

SELECT setval(
  pg_get_serial_sequence('lanzadera_legacy.tbusuariosaplicaciones', 'id'),
  GREATEST((SELECT max(id) FROM lanzadera_legacy.tbusuariosaplicaciones), 1));

INSERT INTO lanzadera_legacy.tbusuariosaplicacionespermisos
  (correousuario, idaplicacion, esusuarioadministrador, esusuariocalidad, esusuarioeconomia,
   esusuariosecretaria, esusuariotecnico, esusuariosinacceso, esusuariocalidadavisos)
VALUES
  ('uat.tecnica@telefonica.com', 19, 'No', 'No', 'No', 'No', 'Sí', 'No', 'No'),
  ('uat.banderas@telefonica.com', 19, 'Sí', 'Sí', 'No', 'Sí', 'No', 'Sí', 'Sí'),
  ('uat.banderas@telefonica.com', 20, 'No', 'No', 'No', 'No', 'No', 'No', 'No')
ON CONFLICT (correousuario, idaplicacion) DO NOTHING;
