-- Preparación de datos sintéticos para el buscador de expedientes (uat/datos/casos-busqueda.json).
-- Solo para la base local con datos de prueba (`ALLOW_DEV_SEED=1 pnpm db:seed`); no se ejecuta nunca
-- contra datos reales. Se lanza con:
--   docker compose exec -T db psql -U expedientes -d expedientes < uat/datos/preparacion-busqueda.sql

-- P1 (BU08): un expediente individual (134, EXP-2024-0134, DEFENSA, Post-AGEDO «Sí») enlazado a E2E
-- para que el filtro «Enlazado a E2E» tenga resultados tanto en «Sí» como en «No» al abrir la búsqueda.
INSERT INTO expedientes_legacy.tbe2eenlaces
  (idexpediente, ordinale2e, fechaalta, idusuarioalta)
SELECT 134, 1134, TIMESTAMP '2026-12-16 09:00:00', 900003
WHERE NOT EXISTS (
  SELECT 1 FROM expedientes_legacy.tbe2eenlaces
  WHERE idexpediente = 134 AND fechabaja IS NULL
);

-- P2 (BD07, BD08): Enlazar construye el JSON de la familia, que lee
-- los responsables de la Lanzadera (`lanzadera_legacy.tbusuariosaplicaciones`). La réplica la trae vacía desde la
-- migración 0017: los responsables salen a `null`, igual que sin persona asignada. No hace falta crearla aquí.

-- P3 (BU30, BU31, BD10): el individual 140 (EXP-2026-0140) lo usan otras aplicaciones, para que Eliminar lo rechace con el
-- recuento por aplicación (EXP-130, odd/tasks/eliminar-dependencias.md). Dos DPD de AGEDYS y un usuario de HPS, con ids
-- propios (9.400.xxx). Esas tablas tienen clave ajena hacia `tbexpedientes` desde la réplica 0020 (odd/tasks/fk-idexpediente.md); este fixture usa el expediente 140, que existe.
INSERT INTO agedys_legacy.tbproyectos (id_proyectos, codproyectos, idexpediente)
VALUES (9400001, 'DPD-UAT-0140-A', 140), (9400002, 'DPD-UAT-0140-B', 140)
ON CONFLICT DO NOTHING;
-- P4 (BU29): el lote 11, que tiene un basado, lo usa además AGEDYS: el rechazo dice los dos motivos.
INSERT INTO agedys_legacy.tbproyectos (id_proyectos, codproyectos, idexpediente)
VALUES (9400003, 'DPD-UAT-0011-A', 11)
ON CONFLICT DO NOTHING;
INSERT INTO hpst_legacy.tbusuarios (id, nombre, apellido_1, apellido_2, idexpediente)
VALUES (9400001, 'Usuaria', 'Hps', '01', 140)
ON CONFLICT DO NOTHING;

-- P5 (BU42): el individual 61 (EXP-2026-0061, DEFENSA, Post-AGEDO «Sí») tiene fecha de pérdida, así que su estado calculado
-- es «Perdido» cualquier día; se le deja guardado «Oferta», como un expediente que nadie ha vuelto a registrar.
UPDATE expedientes_legacy.tbexpedientes SET estado = 'Oferta' WHERE idexpediente = 61;

