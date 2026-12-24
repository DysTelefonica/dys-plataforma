-- Preparación de datos sintéticos para el alta de expedientes (uat/datos/casos-alta.json).
-- Solo para la base local con datos de prueba (`ALLOW_DEV_SEED=1 pnpm db:seed`); no se ejecuta nunca
-- contra datos reales. Es idempotente. Se lanza con:
--   docker compose exec -T db psql -U expedientes -d expedientes < uat/datos/preparacion-alta.sql

-- P1: un Acuerdo Marco propio (9501, DEFENSA, Post-AGEDO «Sí») con códigos únicos que un derivado hereda
-- (N.º de pedido, código de proyecto), un lote 01 con ejército (9502) y un expediente individual (9503).
INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, titulo, codexp, nemotecnico, npedido, codproyecto, cods4h, objetocontrato,
   esam, eslote, esbasado, esexpediente, aplicaestado, agedysaplica, ambito, hpsaplica, postagedo,
   tipo, tipoinforme, estado, contratistaprincipal)
SELECT 9501, 'AM de pruebas de alta', 'UAT-ALTA-AM', 'UATALTA', 'PED-UAT-ALTA', 'PROY-UAT-ALTA',
  'S4H-UAT-ALTA', 'Objeto del AM de pruebas', 'Sí', 'No', 'No', 'No', 'Sí', 'No', 'DEFENSA', 'No',
  'Sí', 'Acuerdo Marco', 'AM', 'Oferta', 'No'
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 9501);

INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, idexpedientepadre, titulo, nemotecnico, ordinal, idejercito, esam, eslote, esbasado,
   esexpediente, aplicaestado, agedysaplica, ambito, hpsaplica, postagedo, tipo, tipoinforme, estado)
SELECT 9502, 9501, 'L1 del AM de pruebas de alta', 'UATALTA_L01', '01',
  (SELECT min(idejercito) FROM expedientes_legacy.tbejercitos WHERE ejercito <> 'N/A'),
  'No', 'Sí', 'No', 'No', 'Sí', 'No', 'DEFENSA', 'No', 'Sí', 'Lote', 'Lote', 'Oferta'
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 9502);

INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, titulo, codexp, esam, eslote, esbasado, esexpediente, aplicaestado, agedysaplica,
   ambito, hpsaplica, postagedo, tipo, tipoinforme, estado)
SELECT 9503, 'Individual de pruebas de alta', 'UAT-ALTA-IND', 'No', 'No', 'No', 'Sí', 'Sí', 'No',
  'DEFENSA', 'No', 'Sí', 'Expediente individual', 'C', 'Oferta'
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 9503);

-- P2: lo que el AM 9501 tiene asociado y un derivado copia: dos comerciales, un PECAL (no «N/A»), la
-- persona tramitadora como responsable (con banderas vacías) y un árbol de tres empresas: adjudicataria,
-- su subcontratista y una participación.
INSERT INTO expedientes_legacy.tbexpedientescomerciales (idexpediente, idcomercial)
SELECT 9501, c.idcomercial FROM expedientes_legacy.tbcomerciales c
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientescomerciales WHERE idexpediente = 9501)
ORDER BY c.idcomercial LIMIT 2;

INSERT INTO expedientes_legacy.tbexpedientespecal (idexpediente, idpecal)
SELECT 9501, min(p.idpecal) FROM expedientes_legacy.tbpecal p
WHERE p.pecal <> 'N/A'
  AND NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientespecal WHERE idexpediente = 9501)
HAVING min(p.idpecal) IS NOT NULL;

INSERT INTO expedientes_legacy.tbexpedientesresponsables
  (idexpediente, idusuario, esjefeproyecto, correosiempre, espreventa)
SELECT 9501, u.id, 'Sí', NULL, ''
FROM expedientes.usuarios u
WHERE u.email = 'tramitadora01@ejemplo.invalid'
  AND NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientesresponsables WHERE idexpediente = 9501);

WITH empresas AS (
  SELECT idsuministrador, row_number() OVER (ORDER BY idsuministrador) AS n
  FROM expedientes_legacy.tbsuministradores
), vacio AS (
  SELECT 1 WHERE NOT EXISTS (
    SELECT 1 FROM expedientes_legacy.tbexpedientessuministradores WHERE idexpediente = 9501)
), raiz AS (
  INSERT INTO expedientes_legacy.tbexpedientessuministradores
    (idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista, descripcon)
  SELECT 9501, e.idsuministrador, NULL, 'Sí', 'No', 'Adjudicatario'
  FROM empresas e, vacio WHERE e.n = 1
  RETURNING idexpedientesuministrador
)
INSERT INTO expedientes_legacy.tbexpedientessuministradores
  (idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista, descripcon)
SELECT 9501, e.idsuministrador, r.idexpedientesuministrador, 'No', 'Sí', 'Subcontratista'
FROM empresas e, raiz r WHERE e.n = 2
UNION ALL
SELECT 9501, e.idsuministrador, NULL, 'No', 'Sí', 'Participación Telefónica'
FROM empresas e, raiz r WHERE e.n = 3;

-- P3: la preparación falla si el AM 9501 se queda sin alguna de las colecciones que AD01 y AD03 comparan
-- con las de su derivado: sin filas, esas comparaciones serían una igualdad vacía.
DO $$
BEGIN
  IF (SELECT count(*) FROM expedientes_legacy.tbexpedientescomerciales WHERE idexpediente = 9501) = 0
     OR (SELECT count(*) FROM expedientes_legacy.tbexpedientespecal WHERE idexpediente = 9501) = 0
     OR (SELECT count(*) FROM expedientes_legacy.tbexpedientesresponsables WHERE idexpediente = 9501) = 0
     OR (SELECT count(*) FROM expedientes_legacy.tbexpedientessuministradores WHERE idexpediente = 9501) <> 3
  THEN
    RAISE EXCEPTION 'La preparación del alta no dejó comerciales, PECAL, responsable y tres empresas en el AM 9501';
  END IF;
END $$;

-- P4 (EXP-080, Nº de lote / Nº de basado): cuatro Acuerdos Marco propios con hermanos de número variado,
-- sin ninguna colección (ni PECAL ni pedido): el alta de un derivado no choca con códigos heredados.
--   9511 «AM UAT ordinales»: lotes 01, 02 y 03 (propuesta 04); el lote 9513 (02) tiene basados 01, 03 y «x»
--        (el último por `ORDER BY Ordinal DESC` es «x», no numérico: propuesta 01, que ya usa el 9515).
--   9521 «AM UAT cien»: un lote con el 99 (propuesta 100, borde de las dos cifras).
--   9531 «AM UAT sin número»: sin derivados (propuesta 01; AU16 lo deja vacío).
--   9541 «AM UAT no numérico»: un lote cuyo número guardado es «x» (la ficha lo muestra vacío).
INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, idexpedientepadre, titulo, codexp, nemotecnico, ordinal, esam, eslote, esbasado,
   esexpediente, aplicaestado, agedysaplica, ambito, hpsaplica, postagedo, tipo, tipoinforme, estado,
   contratistaprincipal)
SELECT v.id, v.padre, v.titulo, v.codexp, v.nemotecnico, v.ordinal,
  CASE v.clase WHEN 'am' THEN 'Sí' ELSE 'No' END,
  CASE v.clase WHEN 'lote' THEN 'Sí' ELSE 'No' END,
  CASE v.clase WHEN 'basado' THEN 'Sí' ELSE 'No' END,
  'No', 'Sí', 'No', 'DEFENSA', 'No', 'Sí',
  CASE v.clase WHEN 'am' THEN 'Acuerdo Marco' WHEN 'lote' THEN 'Lote' ELSE 'Contrato Basado de Lote' END,
  CASE v.clase WHEN 'am' THEN 'AM' WHEN 'lote' THEN 'Lote' ELSE 'Basado' END,
  'Oferta', 'No'
FROM (VALUES
  (9511, NULL::int, 'am',     'AM UAT ordinales',                'UAT-ORD-AM',  'UATORD',              NULL::text),
  (9512, 9511,      'lote',   'L1 del AM UAT ordinales',         NULL,          'UATORD_L01',          '01'),
  (9513, 9511,      'lote',   'L2 del AM UAT ordinales',         NULL,          'UATORD_L02',          '02'),
  (9514, 9511,      'lote',   'L3 del AM UAT ordinales',         NULL,          'UATORD_L03',          '03'),
  (9515, 9513,      'basado', 'Basado 1 de UAT ordinales',       'UAT-ORD-B1',  'UATORD_L02_CB01_ANT', '01'),
  (9516, 9513,      'basado', 'Basado 3 de UAT ordinales',       'UAT-ORD-B3',  'UATORD_L02_CB03',     '03'),
  (9517, 9513,      'basado', 'Basado x de UAT ordinales',       'UAT-ORD-BX',  'UATORD_L02_CBX',      'x'),
  (9521, NULL,      'am',     'AM UAT cien',                     'UAT-CIEN-AM', 'UATCIEN',             NULL),
  (9522, 9521,      'lote',   'L99 del AM UAT cien',             NULL,          'UATCIEN_L99',         '99'),
  (9531, NULL,      'am',     'AM UAT sin número',               'UAT-VAC-AM',  'UATVAC',              NULL),
  (9541, NULL,      'am',     'AM UAT no numérico',              'UAT-NUM-AM',  'UATNUM',              NULL),
  (9542, 9541,      'lote',   'Lote x del AM UAT no numérico',   NULL,          'UATNUM_LX',           'x')
) AS v(id, padre, clase, titulo, codexp, nemotecnico, ordinal)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes e WHERE e.idexpediente = v.id);
