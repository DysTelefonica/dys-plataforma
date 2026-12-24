-- Preparación de datos sintéticos para la Búsqueda Simplificada del técnico (uat/datos/casos-busqueda-tecnica.json).
-- Solo para la base local con datos de prueba (`ALLOW_DEV_SEED=1 pnpm db:seed`); no se ejecuta nunca
-- contra datos reales. Es idempotente. Se lanza con:
--   docker compose exec -T db psql -U expedientes -d expedientes < uat/datos/preparacion-busqueda-tecnica.sql
-- La aplican las suites 18 y 19, no `global-setup.ts`: sus expedientes (más de dos mil, para probar la lista
-- sin tope) cambiarían los totales del buscador y de las demás partes.
-- Las fechas cuelgan de la fecha de hoy (`current_date`), así que el estado calculado no depende del día.

-- P1: una persona y dos empresas propias, para que Miembro del proyecto y Empresa tengan valores únicos.
INSERT INTO expedientes.usuarios (email, nombre, cargo, perfil, password_hash, id_lanzadera)
SELECT 'tecnica.uat@ejemplo.invalid', 'Técnica Uat 01', 'Cargo', 'Consulta', 'x', 990001
WHERE NOT EXISTS (SELECT 1 FROM expedientes.usuarios WHERE email = 'tecnica.uat@ejemplo.invalid');

INSERT INTO expedientes_legacy.tbsuministradores (idsuministrador, nombre, cif, nemotecnico, consorciopropio)
SELECT v.id, v.nombre, v.cif, v.nem, 'No'
FROM (VALUES
  (990001, 'UAT Técnica Alfa, S.A.', 'B9900001', 'UATALFA'),
  (990002, 'UAT Técnica Beta, S.L.', 'B9900002', NULL::varchar)
) AS v(id, nombre, cif, nem)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbsuministradores WHERE idsuministrador = v.id);

-- P2: diez expedientes (ids 9701-9710). El estado guardado no coincide con el calculado a propósito: la lista
-- debe mostrar el calculado (`GetESTADOCalculado`):
--   9701 AM, APLICAESTADO = No → «--»                    9706 individual solo con fecha de preoferta → PreOferta
--   9702 lote de 9701 en ejecución                        9707 individual adjudicado sin fin de contrato → Adjudicada
--   9703 basado de 9702 con la garantía vencida → Cerrado 9708 individual desestimado
--   9704 basado de 9701 en garantía                       9709 individual perdido
--   9705 individual solo con fecha de oferta → Oferta     9710 individual con el cálculo fallido (sin fin de garantía)
INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, idexpedientepadre, titulo, codexp, nemotecnico, esam, eslote, esbasado, esexpediente,
   aplicaestado, agedysaplica, ambito, hpsaplica, postagedo, tipo, tipoinforme, estado,
   fechapreoferta, fechaoferta, fechaadjudicacion, fechadesestimada, fechaperdida,
   fechainiciocontrato, fechafincontrato, garantiameses, fechafingarantia)
SELECT v.id, v.padre, v.titulo, v.codexp, v.nem, v.esam, v.eslote, v.esbasado, v.esexp, v.aplica, 'No',
  'DEFENSA', 'No', 'Sí', v.tipo, 'AM', v.estado,
  current_date + v.pre, current_date + v.ofe, current_date + v.adj, current_date + v.des, current_date + v.per,
  current_date + v.ini, current_date + v.fin, v.meses, current_date + v.gar
FROM (VALUES
  (9701, NULL::int, 'UAT técnica: acuerdo marco Ávila', 'UAT-TC-01', 'UATTC01', 'Sí', 'No', 'No', 'No', 'No', 'Acuerdo marco', 'Oferta',
    NULL::int, NULL::int, NULL::int, NULL::int, NULL::int, NULL::int, NULL::int, NULL::int, NULL::int),
  (9702, 9701, 'UAT técnica: lote en ejecución', 'UAT-TC-02', 'UATTC01_L01', 'No', 'Sí', 'No', 'No', 'Sí', 'Lote', 'Oferta',
    NULL, NULL, -110, NULL, NULL, -100, 265, 12, 630),
  (9703, 9702, 'UAT técnica: basado cerrado', 'UAT-TC-03', 'UATTC01_L01_B01', 'No', 'No', 'Sí', 'No', 'Sí', 'Contrato basado', 'Garantía',
    NULL, NULL, -710, NULL, NULL, -700, -400, 12, -35),
  (9704, 9701, 'UAT técnica: basado en garantía', 'UAT-TC-04', 'UATTC01_B02', 'No', 'No', 'Sí', 'No', 'Sí', 'Contrato basado', 'Ejecución',
    NULL, NULL, -310, NULL, NULL, -300, -60, 12, 305),
  (9705, NULL, 'UAT técnica: instalación en oferta', 'UAT-TC-05', 'UATTC05', 'No', 'No', 'No', 'Sí', 'Sí', 'Expediente individual', 'Cerrado',
    NULL, -20, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  (9706, NULL, 'UAT técnica: instalación en preoferta', 'UAT-TC-06', 'UATTC06', 'No', 'No', 'No', 'Sí', 'Sí', 'Expediente individual', 'Oferta',
    -30, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  (9707, NULL, 'UAT técnica: instalación adjudicada', 'UAT-TC-07', 'UATTC07', 'No', 'No', 'No', 'Sí', 'Sí', 'Expediente individual', 'Oferta',
    NULL, NULL, -15, NULL, NULL, NULL, NULL, NULL, NULL),
  (9708, NULL, 'UAT técnica: instalación desestimada', 'UAT-TC-08', 'UATTC08', 'No', 'No', 'No', 'Sí', 'Sí', 'Expediente individual', 'Oferta',
    NULL, NULL, NULL, -5, NULL, NULL, NULL, NULL, NULL),
  (9709, NULL, 'UAT técnica: instalación perdida', 'UAT-TC-09', 'UATTC09', 'No', 'No', 'No', 'Sí', 'Sí', 'Expediente individual', 'Oferta',
    NULL, NULL, NULL, NULL, -8, NULL, NULL, NULL, NULL),
  (9710, NULL, 'UAT técnica: instalación con cálculo fallido', 'UAT-TC-10', 'UATTC10', 'No', 'No', 'No', 'Sí', 'Sí', 'Expediente individual', 'Cerrado',
    NULL, NULL, -400, NULL, NULL, -390, -30, 12, NULL)
) AS v(id, padre, titulo, codexp, nem, esam, eslote, esbasado, esexp, aplica, tipo, estado,
       pre, ofe, adj, des, per, ini, fin, meses, gar)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes WHERE idexpediente = v.id);

-- P3: sus empresas: 9702 tiene Alfa y Beta (Beta, sin nemotécnico, va primero en la cadena), 9703 solo Alfa,
-- 9704 Alfa que no es contratista principal y 9705 Beta como subcontratista de Alfa.
INSERT INTO expedientes_legacy.tbexpedientessuministradores
  (idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista)
SELECT v.exp, v.sum, NULL, v.principal, 'No'
FROM (VALUES
  (9702, 990001, 'Sí'),
  (9702, 990002, 'Sí'),
  (9703, 990001, 'Sí'),
  (9704, 990001, 'No'),
  (9705, 990001, 'Sí')
) AS v(exp, sum, principal)
WHERE NOT EXISTS (
  SELECT 1 FROM expedientes_legacy.tbexpedientessuministradores x
  WHERE x.idexpediente = v.exp AND x.idsuministrador = v.sum AND x.idpadre IS NULL
);
INSERT INTO expedientes_legacy.tbexpedientessuministradores
  (idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista)
SELECT 9705, 990002, x.idexpedientesuministrador, 'No', 'Sí'
FROM expedientes_legacy.tbexpedientessuministradores x
WHERE x.idexpediente = 9705 AND x.idsuministrador = 990001 AND x.idpadre IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM expedientes_legacy.tbexpedientessuministradores y
    WHERE y.idexpediente = 9705 AND y.idsuministrador = 990002
  );

-- P4: su jefe de proyecto: Técnica Uat 01 en 9702 y 9703 (y como miembro sin serlo en 9704).
INSERT INTO expedientes_legacy.tbexpedientesresponsables (idexpediente, idusuario, esjefeproyecto, correosiempre)
SELECT v.exp, 990001, v.jp, 'No'
FROM (VALUES (9702, 'Sí'), (9703, 'Sí'), (9704, 'No')) AS v(exp, jp)
WHERE NOT EXISTS (
  SELECT 1 FROM expedientes_legacy.tbexpedientesresponsables r
  WHERE r.idexpediente = v.exp AND r.idusuario = 990001
);

-- P5: 2.100 expedientes de relleno (ids 100001-102100) para comprobar que la lista no tiene tope y se
-- desplaza sin pintar todas las filas. Sin Nº Exp: no cambian la lista de Nº Exp.
INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, titulo, esam, eslote, esbasado, esexpediente, aplicaestado, agedysaplica, ambito, hpsaplica,
   postagedo, tipo, tipoinforme, estado)
SELECT 100000 + g, 'Relleno sintético de la lista ' || lpad(g::text, 4, '0'), 'No', 'No', 'No', 'Sí', 'No', 'No',
  'DEFENSA', 'No', 'Sí', 'Expediente individual', 'AM', 'NoAPlica'
FROM generate_series(1, 2100) AS g
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 100000 + g);

-- P6: nueve expedientes de borde (ids 9711-9719, Nº Exp UAT-TB-01 a UAT-TB-08 y UAT-TB-99, título «UAT borde: …»). No llevan la
-- palabra «técnica», así que no cambian los diez de arriba (que se buscan con «UAT técnica»). Sus fechas cuelgan
-- de hoy en Madrid (el día del servidor), no de `current_date`, para que los bordes de hoy y ayer no se muevan
-- entre las 23:00 y las 24:00 UTC:
--   9711 y 9712 caracteres especiales (%, _, comilla simple, HTML, guillemets) que la palabra clave toma literales
--   9713 y 9714 el mismo Nº Exp (UAT-TB-99) dos veces: un empate que se ordena por id
--   9715 fin de contrato hoy → En ejecución       9717 fin de garantía ayer → Cerrado
--   9716 fin de contrato ayer, garantía hoy → En garantía
--   9718 inicio de contrato sin fin → fechas irregulares: Desconocido
--   9719 sin título, sin Nº Exp y sin fechas, solo con nemotécnico (UATTB09)
INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, idexpedientepadre, titulo, codexp, nemotecnico, esam, eslote, esbasado, esexpediente,
   aplicaestado, agedysaplica, ambito, hpsaplica, postagedo, tipo, tipoinforme, estado,
   fechaadjudicacion, fechainiciocontrato, fechafincontrato, garantiameses, fechafingarantia)
SELECT v.id, NULL, v.titulo, v.codexp, v.nem, 'No', 'No', 'No', 'Sí', 'Sí', 'No',
  'DEFENSA', 'No', 'Sí', 'Expediente individual', 'AM', 'Oferta',
  h.d + v.adj, h.d + v.ini, h.d + v.fin, v.meses, h.d + v.gar
FROM (SELECT (now() AT TIME ZONE 'Europe/Madrid')::date AS d) h,
(VALUES
  (9711, 'UAT borde: 50% de descuento y_guion', 'UAT-TB-01', 'UATTB01',
    NULL::int, NULL::int, NULL::int, NULL::int, NULL::int),
  (9712, 'UAT borde: 500 unidades yXguion O''Brien <b>negrita</b> & «comillas»', 'UAT-TB-02', 'UATTB02',
    NULL, NULL, NULL, NULL, NULL),
  (9713, 'UAT borde: duplicado primero', 'UAT-TB-99', 'UATTB03',
    NULL, NULL, NULL, NULL, NULL),
  (9714, 'UAT borde: duplicado segundo', 'UAT-TB-99', 'UATTB04',
    NULL, NULL, NULL, NULL, NULL),
  (9715, 'UAT borde: fin de contrato hoy', 'UAT-TB-05', 'UATTB05',
    -210, -200, 0, 12, 365),
  (9716, 'UAT borde: fin de contrato ayer', 'UAT-TB-06', 'UATTB06',
    -370, -366, -1, 12, 0),
  (9717, 'UAT borde: fin de garantía ayer', 'UAT-TB-07', 'UATTB07',
    -400, -396, -2, 12, -1),
  (9718, 'UAT borde: inicio sin fin de contrato', 'UAT-TB-08', 'UATTB08',
    -5, -5, NULL, NULL, NULL),
  (9719, '', NULL, 'UATTB09',
    NULL, NULL, NULL, NULL, NULL)
) AS v(id, titulo, codexp, nem, adj, ini, fin, meses, gar)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes WHERE idexpediente = v.id);
