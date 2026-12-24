-- Preparación de datos sintéticos para el Gestor E2E (uat/datos/casos-gestor-e2e.json).
-- Solo para la base local con datos de prueba (`ALLOW_DEV_SEED=1 pnpm db:seed`); no se ejecuta nunca
-- contra datos reales. Es idempotente. Se lanza con:
--   docker compose exec -T db psql -U expedientes -d expedientes < uat/datos/preparacion-gestor-e2e.sql
-- La aplican las suites 16 y 17, no `global-setup.ts`: sus enlaces cambiarían lo que ven el filtro
-- «Enlazado a E2E» del buscador y los casos de enlazar/desvincular.

-- P1: siete familias propias (ids 9601-9653, ordinales 5601-5653). Las que escriben tienen una familia para
-- los casos de usuario (EU*) y otra para los de desarrollo (ED*), así los casos no dependen del orden:
--   9601 (AM «UATGE01») con dos lotes y un basado: lista, familia, «Exportar a E2E ahora» y «Ver como».
--   9611 (AM «UATGE02») con un lote y un basado: «Desvincular» (EU09).
--   9621 (AM «UATGE03») con un lote sin ordinal ni enlace: «Generar JSON» (EU08).
--   9631 y 9632 (AM «UATGE04» y «UATGE05»): enlaces dados de baja, para el modo Histórico.
--   9641 (AM «UATGE06») con un lote sin ordinal ni enlace: «Generar JSON» (ED02).
--   9651 (AM «UATGE07») con un lote y un basado: «Desvincular» (ED03).
INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, idexpedientepadre, titulo, codexp, nemotecnico, ordinal, esam, eslote, esbasado,
   esexpediente, aplicaestado, agedysaplica, ambito, hpsaplica, postagedo, tipo, tipoinforme, estado,
   ordinale2e)
SELECT v.id, v.padre, v.titulo, v.codexp, v.nem, v.ordinal, v.esam, v.eslote, v.esbasado, 'No', 'Sí',
  'No', 'DEFENSA', 'No', 'Sí', v.tipo, v.tipoinforme, 'Oferta', v.ordinale2e
FROM (VALUES
  (9601, NULL::int, 'AM del Gestor E2E uno', 'UAT-GE-01', 'UATGE01', NULL::varchar, 'Sí', 'No', 'No', 'Acuerdo marco', 'AM', 5601),
  (9602, 9601, 'Lote 01 del Gestor E2E uno', NULL, 'UATGE01_L01', '01', 'No', 'Sí', 'No', 'Lote', 'Lote', 5602),
  (9603, 9602, 'Basado del lote 01 del Gestor E2E uno', NULL, 'UATGE01_L01_B01', '01', 'No', 'No', 'Sí', 'Contrato basado', 'C', 5603),
  (9604, 9601, 'Lote 02 del Gestor E2E uno', NULL, 'UATGE01_L02', '02', 'No', 'Sí', 'No', 'Lote', 'Lote', 5604),
  (9611, NULL, 'AM del Gestor E2E dos', 'UAT-GE-02', 'UATGE02', NULL, 'Sí', 'No', 'No', 'Acuerdo marco', 'AM', 5611),
  (9612, 9611, 'Lote 01 del Gestor E2E dos', NULL, 'UATGE02_L01', '01', 'No', 'Sí', 'No', 'Lote', 'Lote', 5612),
  (9613, 9612, 'Basado del lote 01 del Gestor E2E dos', NULL, 'UATGE02_L01_B01', '01', 'No', 'No', 'Sí', 'Contrato basado', 'C', 5613),
  (9621, NULL, 'AM del Gestor E2E tres', 'UAT-GE-03', 'UATGE03', NULL, 'Sí', 'No', 'No', 'Acuerdo marco', 'AM', 5621),
  (9622, 9621, 'Lote 01 del Gestor E2E tres', NULL, 'UATGE03_L01', '01', 'No', 'Sí', 'No', 'Lote', 'Lote', NULL),
  (9631, NULL, 'AM del Gestor E2E cuatro (baja)', 'UAT-GE-04', 'UATGE04', NULL, 'Sí', 'No', 'No', 'Acuerdo marco', 'AM', 5631),
  (9632, NULL, 'AM del Gestor E2E cinco (baja)', 'UAT-GE-05', 'UATGE05', NULL, 'Sí', 'No', 'No', 'Acuerdo marco', 'AM', 5632),
  (9641, NULL, 'AM del Gestor E2E seis', 'UAT-GE-06', 'UATGE06', NULL, 'Sí', 'No', 'No', 'Acuerdo marco', 'AM', 5641),
  (9642, 9641, 'Lote 01 del Gestor E2E seis', NULL, 'UATGE06_L01', '01', 'No', 'Sí', 'No', 'Lote', 'Lote', NULL),
  (9651, NULL, 'AM del Gestor E2E siete', 'UAT-GE-07', 'UATGE07', NULL, 'Sí', 'No', 'No', 'Acuerdo marco', 'AM', 5651),
  (9652, 9651, 'Lote 01 del Gestor E2E siete', NULL, 'UATGE07_L01', '01', 'No', 'Sí', 'No', 'Lote', 'Lote', 5652),
  (9653, 9652, 'Basado del lote 01 del Gestor E2E siete', NULL, 'UATGE07_L01_B01', '01', 'No', 'No', 'Sí', 'Contrato basado', 'C', 5653)
) AS v(id, padre, titulo, codexp, nem, ordinal, esam, eslote, esbasado, tipo, tipoinforme, ordinale2e)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes WHERE idexpediente = v.id);

-- P2: sus enlaces. Los lotes 9622 y 9642 no tienen enlace ni ordinal; los dos de baja llevan el motivo del Gestor y el de
-- la búsqueda, como los dejaría el Access. Id de la Lanzadera 900003 = Tramitadora 01.
INSERT INTO expedientes_legacy.tbe2eenlaces
  (idexpediente, ordinale2e, fechaalta, fechabaja, idusuarioalta, idusuariobaja, motivobaja)
SELECT v.id, v.ord, v.alta::timestamp, v.baja::timestamp, 900003, v.ubaja, v.motivo
FROM (VALUES
  (9601, 5601, '2026-12-15 08:12:40', NULL, NULL::int, NULL),
  (9602, 5602, '2026-12-15 08:12:40', NULL, NULL, NULL),
  (9603, 5603, '2026-12-15 08:12:40', NULL, NULL, NULL),
  (9604, 5604, '2026-12-15 08:12:40', NULL, NULL, NULL),
  (9611, 5611, '2026-12-14 09:30:00', NULL, NULL, NULL),
  (9612, 5612, '2026-12-14 09:30:00', NULL, NULL, NULL),
  (9613, 5613, '2026-12-14 09:30:00', NULL, NULL, NULL),
  (9621, 5621, '2026-12-13 10:45:10', NULL, NULL, NULL),
  (9641, 5641, '2026-12-12 11:20:00', NULL, NULL, NULL),
  (9651, 5651, '2026-12-11 12:00:00', NULL, NULL, NULL),
  (9652, 5652, '2026-12-11 12:00:00', NULL, NULL, NULL),
  (9653, 5653, '2026-12-11 12:00:00', NULL, NULL, NULL),
  (9631, 5631, '2025-10-21 11:02:19', '2026-09-30 15:48:07', 900003, 'Baja desde form de Gestión'),
  (9632, 5632, '2025-07-14 08:55:31', '2026-06-18 12:10:44', 900003, 'Manual desde Gestión')
) AS v(id, ord, alta, baja, ubaja, motivo)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbe2eenlaces WHERE idexpediente = v.id);

-- P3: tres filas de la cola con ordinales altos (la secuencia de la cola empieza en 1, no chocan). Las fechas
-- cuelgan de «ayer» en Madrid, para que la sección AYER no dependa del día de la prueba:
--   8001: procesada y verificada ayer (el Access la mostraba dos veces en AYER; la web, una);
--   8002: procesada ayer y fallida al verificar, con su motivo;
--   8003: pendiente (solo en AHORA).
INSERT INTO expedientes_legacy.tbe2ecola
  (idexpediente, ordinale2e, fechadeteccion, tipoorigen, estado, fechaprocesado, idusuarioorigen,
   estadoimportacion, fechaverificacion, motivofallo)
SELECT v.exp, v.ord,
  ((now() AT TIME ZONE 'Europe/Madrid')::date - 1) + v.det::time,
  v.origen, v.estado,
  CASE WHEN v.proc IS NULL THEN NULL ELSE ((now() AT TIME ZONE 'Europe/Madrid')::date - 1) + v.proc::time END,
  900003, v.imp,
  CASE WHEN v.ver IS NULL THEN NULL ELSE ((now() AT TIME ZONE 'Europe/Madrid')::date - 1) + v.ver::time END,
  v.fallo
FROM (VALUES
  (9601, 8001, '16:55:02', 'Auto', 'Enviado', '17:02:14', 'Procesado', '17:07:30', NULL),
  (9611, 8002, '16:55:03', 'Auto', 'Enviado', '17:02:15', 'Fallido', '17:07:31', 'El JSON no supera la validación de esquema de E2E'),
  (9621, 8003, '18:00:00', 'Manual', 'Pendiente', NULL, 'Pendiente', NULL, NULL)
) AS v(exp, ord, det, origen, estado, proc, imp, ver, fallo)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbe2ecola WHERE ordinale2e = v.ord);
