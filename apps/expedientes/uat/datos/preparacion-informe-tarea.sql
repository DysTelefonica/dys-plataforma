-- Preparación de datos sintéticos para el informe de la tarea (uat/datos/casos-informe-tarea.json).
-- Solo para la base local con datos de prueba (`ALLOW_DEV_SEED=1 pnpm db:seed`); no se ejecuta nunca
-- contra datos reales. Es idempotente. Se lanza con:
--   docker compose exec -T db psql -U expedientes -d expedientes < uat/datos/preparacion-informe-tarea.sql
-- La aplican las suites 20 y 21, no `global-setup.ts`: sus expedientes entrarían en las listas de tareas y
-- cambiarían los recuentos del panel y de la bandeja de las demás partes.
-- Las fechas cuelgan del día de hoy en Madrid, así que las ventanas de aviso (hoy..hoy+14) y los «Días para
-- el FIN» no dependen del día en que se ejecute.
--
-- Expedientes (ids 9801-9811, Nº Exp UAT-IT-01 a UAT-IT-11, título «UAT informe: …»):
--   9801 tipo 1: estado guardado «Desconocido» con responsables de calidad y de seguridad
--   9802 tipo 2: fin dentro de 3 días y certificación a 9 (Días para el FIN = 9, la certificación manda)
--   9803 tipo 2: fin dentro de 5 días y certificación a 1 (Días para el FIN = 5, manda el fin)
--   9804 tipo 2: fin dentro de 7 días sin meses de garantía (Días para el FIN vacío)
--   9805 tipo 3: dos hitos en la ventana (dentro de 2 y de 10 días) y uno fuera; título con HTML
--   9806 tipo 4: adjudicado sin datos de contrato
--   9807 tipo 5: adjudicado de TSOL sin CodS4H, con una oferta antigua ya adjudicada (no es del tipo 6)
--   9808 tipo 6: oferta de hace 60 días sin resolución
--   9810 AM y 9811 basado suyo (ordinal 2) con oferta de hace 50 días: nemotécnico calculado UATIT10_CB02

-- P1: los diez expedientes. Calidad y seguridad son dos personas de la semilla.
INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, idexpedientepadre, titulo, codexp, nemotecnico, ordinal, esam, eslote, esbasado, esexpediente,
   aplicaestado, agedysaplica, ambito, hpsaplica, postagedo, tipo, tipoinforme, estado, adjudicado, aplicatareas4h,
   cods4h, idresponsablecalidad, idresponsableseguridad,
   fechaoferta, fechaadjudicacion, fechainiciocontrato, fechafincontrato, garantiameses, fechafingarantia,
   fechacertificacion)
SELECT v.id, v.padre, v.titulo, v.codexp, v.nem, v.ord, v.esam, v.eslote, v.esbasado, v.esexp,
  'Sí', 'No', 'DEFENSA', 'No', 'Sí', v.tipo, 'AM', v.estado, v.adjudicado, 'Sí',
  v.s4h,
  CASE WHEN v.personas THEN (SELECT id_lanzadera FROM expedientes.usuarios WHERE email = 'tramitadora01@ejemplo.invalid') END,
  CASE WHEN v.personas THEN (SELECT id_lanzadera FROM expedientes.usuarios WHERE email = 'consulta01@ejemplo.invalid') END,
  h.d + v.ofe, h.d + v.adj, h.d + v.ini, h.d + v.fin, v.meses, h.d + v.gar, h.d + v.cert
FROM (SELECT (now() AT TIME ZONE 'Europe/Madrid')::date AS d) h,
(VALUES
  (9801, NULL::int, 'UAT informe: estado desconocido', 'UAT-IT-01', 'UATIT01', NULL::varchar, 'No', 'No', 'No', 'Sí',
    'Expediente individual', 'Desconocido', 'No', NULL::varchar, true,
    NULL::int, NULL::int, -10, NULL::int, 12, NULL::int, NULL::int),
  (9802, NULL, 'UAT informe: fin con certificación posterior', 'UAT-IT-02', 'UATIT02', NULL, 'No', 'No', 'No', 'Sí',
    'Expediente individual', 'Ejecución', 'No', NULL, false,
    NULL, NULL, -300, 3, 12, 368, 9),
  (9803, NULL, 'UAT informe: fin con certificación anterior', 'UAT-IT-03', 'UATIT03', NULL, 'No', 'No', 'No', 'Sí',
    'Expediente individual', 'Ejecución', 'No', NULL, false,
    NULL, NULL, -200, 5, 24, 735, 1),
  (9804, NULL, 'UAT informe: fin sin meses de garantía', 'UAT-IT-04', 'UATIT04', NULL, 'No', 'No', 'No', 'Sí',
    'Expediente individual', 'Ejecución', 'No', NULL, false,
    NULL, NULL, -100, 7, NULL, NULL, NULL),
  (9805, NULL, 'UAT informe: <b>cierre</b> & «entrega»', 'UAT-IT-05', 'UATIT05', NULL, 'No', 'No', 'No', 'Sí',
    'Expediente individual', 'Ejecución', 'No', NULL, false,
    NULL, NULL, -100, 100, 12, 465, NULL),
  (9806, NULL, 'UAT informe: adjudicado sin contrato', 'UAT-IT-06', 'UATIT06', NULL, 'No', 'No', 'No', 'Sí',
    'Expediente individual', 'Adjudicada', 'Sí', 'S4H-UAT9806', false,
    NULL, -30, NULL, NULL, NULL, NULL, NULL),
  (9807, NULL, 'UAT informe: adjudicado de TSOL sin CodS4H', 'UAT-IT-07', 'UATIT07', NULL, 'No', 'No', 'No', 'Sí',
    'Expediente individual', 'Ejecución', 'Sí', NULL, false,
    -90, -20, -10, 200, 12, 565, NULL),
  (9808, NULL, 'UAT informe: oferta sin resolución', 'UAT-IT-08', 'UATIT08', NULL, 'No', 'No', 'No', 'Sí',
    'Expediente individual', 'Oferta', 'No', NULL, false,
    -60, NULL, NULL, NULL, NULL, NULL, NULL),
  (9810, NULL, 'UAT informe: acuerdo marco padre', 'UAT-IT-10', 'UATIT10', NULL, 'Sí', 'No', 'No', 'No',
    'Acuerdo marco', 'Oferta', 'No', NULL, false,
    NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  (9811, 9810, 'UAT informe: basado en oferta', 'UAT-IT-11', 'NO-SE-USA', '2', 'No', 'No', 'Sí', 'No',
    'Contrato basado', 'Oferta', 'No', NULL, false,
    -50, NULL, NULL, NULL, NULL, NULL, NULL)
) AS v(id, padre, titulo, codexp, nem, ord, esam, eslote, esbasado, esexp, tipo, estado, adjudicado, s4h, personas,
       ofe, adj, ini, fin, meses, gar, cert)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes WHERE idexpediente = v.id);

-- P2: 9807 tiene a TSOL (id 1 de la semilla) como contratista principal.
INSERT INTO expedientes_legacy.tbexpedientessuministradores
  (idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista)
SELECT 9807, 1, NULL, 'Sí', 'No'
WHERE NOT EXISTS (
  SELECT 1 FROM expedientes_legacy.tbexpedientessuministradores x
  WHERE x.idexpediente = 9807 AND x.idsuministrador = 1 AND x.idpadre IS NULL
);

-- P3: los hitos de 9805: dos dentro de la ventana de aviso y uno fuera.
INSERT INTO expedientes_legacy.tbexpedienteshitos (idhitoexpediente, idexpediente, descripcion, fechahito)
SELECT v.id, 9805, v.descripcion, h.d + v.dias
FROM (SELECT (now() AT TIME ZONE 'Europe/Madrid')::date AS d) h,
(VALUES
  (998051, 'Entrega de documentación', 2),
  (998052, 'Recepción parcial', 10),
  (998053, 'Hito fuera del plazo de aviso', 40)
) AS v(id, descripcion, dias)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedienteshitos WHERE idhitoexpediente = v.id);

-- P4: los bordes de las listas (ids 9812-9827, Nº Exp UAT-IT-12 a UAT-IT-27, título «UAT informe: …»). Las
-- ventanas son [hoy, hoy+15) en el fin de contrato y en los hitos, y «más de 44 días» (45 o más) en las ofertas:
--   9812 tipo 2: fin hoy (Días para el FIN 0)        9814 fin dentro de 15 días: no entra
--   9813 tipo 2: fin dentro de 14 días, 0 meses      9815 fin ayer: no entra
--        de garantía (MESES «0» y Días 14)           9816 acuerdo marco con fin dentro de 3 días: no entra
--   9817 tipo 3: hitos hoy, dentro de 14 días (dos, con empate de fecha), dentro de 15 y ayer
--   9818 tipo 6: oferta de hace 45 días (entra)      9819 hace 44 días: no entra
--   9820 oferta de hace 90 días y perdida: no entra  9821 oferta de hace 80 días y adjudicada: no entra
--   9822 tipo 1: estado Desconocido sin aplicar estado: no entra
--   9823 tipo 1: Desconocido, con el cálculo fallido (el fin ya pasó y no hay fin de garantía): Estado en blanco
--   9824 tipo 4: adjudicado sin contrato sin aplicar estado: no entra; 9825 con meses de garantía: no entra
--   9826 tipo 5: adjudicado de TSOL con CodS4H: no entra; 9827 sin aplicar tareas S4H: no entra
INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, idexpedientepadre, titulo, codexp, nemotecnico, esam, eslote, esbasado, esexpediente,
   aplicaestado, agedysaplica, ambito, hpsaplica, postagedo, tipo, tipoinforme, estado, adjudicado, aplicatareas4h,
   cods4h, fechaoferta, fechaadjudicacion, fechaperdida, fechainiciocontrato, fechafincontrato, garantiameses,
   fechafingarantia)
SELECT v.id, NULL, v.titulo, v.codexp, v.nem, v.esam, 'No', 'No', v.esexp,
  v.aplica, 'No', 'DEFENSA', 'No', 'Sí', CASE WHEN v.esam = 'Sí' THEN 'Acuerdo marco' ELSE 'Expediente individual' END,
  'AM', v.estado, v.adjudicado, v.s4h, v.cods4h,
  h.d + v.ofe, h.d + v.adj, h.d + v.per, h.d + v.ini, h.d + v.fin, v.meses, h.d + v.gar
FROM (SELECT (now() AT TIME ZONE 'Europe/Madrid')::date AS d) h,
(VALUES
  (9812, 'UAT informe: fin de contrato hoy', 'UAT-IT-12', 'UATIT12', 'No', 'Sí', 'Sí', 'Ejecución', 'No', 'Sí', NULL::varchar,
    NULL::int, NULL::int, NULL::int, -100, 0, 12, 365),
  (9813, 'UAT informe: fin dentro de 14 días sin garantía', 'UAT-IT-13', 'UATIT13', 'No', 'Sí', 'Sí', 'Ejecución', 'No', 'Sí', NULL,
    NULL, NULL, NULL, -100, 14, 0, NULL),
  (9814, 'UAT informe: fin dentro de 15 días', 'UAT-IT-14', 'UATIT14', 'No', 'Sí', 'Sí', 'Ejecución', 'No', 'Sí', NULL,
    NULL, NULL, NULL, -100, 15, 12, 380),
  (9815, 'UAT informe: fin ayer', 'UAT-IT-15', 'UATIT15', 'No', 'Sí', 'Sí', 'Garantía', 'No', 'Sí', NULL,
    NULL, NULL, NULL, -100, -1, 12, 364),
  (9816, 'UAT informe: acuerdo marco con fin próximo', 'UAT-IT-16', 'UATIT16', 'Sí', 'No', 'Sí', 'Ejecución', 'No', 'Sí', NULL,
    NULL, NULL, NULL, -100, 3, 12, 368),
  (9817, 'UAT informe: hitos en los bordes', 'UAT-IT-17', 'UATIT17', 'No', 'Sí', 'Sí', 'Oferta', 'No', 'Sí', NULL,
    NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  (9818, 'UAT informe: oferta de hace 45 días', 'UAT-IT-18', 'UATIT18', 'No', 'Sí', 'Sí', 'Oferta', 'No', 'Sí', NULL,
    -45, NULL, NULL, NULL, NULL, NULL, NULL),
  (9819, 'UAT informe: oferta de hace 44 días', 'UAT-IT-19', 'UATIT19', 'No', 'Sí', 'Sí', 'Oferta', 'No', 'Sí', NULL,
    -44, NULL, NULL, NULL, NULL, NULL, NULL),
  (9820, 'UAT informe: oferta perdida', 'UAT-IT-20', 'UATIT20', 'No', 'Sí', 'Sí', 'Perdido', 'No', 'Sí', NULL,
    -90, NULL, -10, NULL, NULL, NULL, NULL),
  (9821, 'UAT informe: oferta adjudicada', 'UAT-IT-21', 'UATIT21', 'No', 'Sí', 'Sí', 'Adjudicada', 'Sí', 'Sí', 'S4H-UAT9821',
    -90, -80, NULL, NULL, NULL, NULL, NULL),
  (9822, 'UAT informe: desconocido sin aplicar estado', 'UAT-IT-22', 'UATIT22', 'No', 'Sí', 'No', 'Desconocido', 'No', 'Sí', NULL,
    NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  (9823, 'UAT informe: desconocido con cálculo fallido', 'UAT-IT-23', 'UATIT23', 'No', 'Sí', 'Sí', 'Desconocido', 'No', 'Sí', NULL,
    NULL, -410, NULL, -400, -5, 12, NULL),
  (9824, 'UAT informe: adjudicado sin aplicar estado', 'UAT-IT-24', 'UATIT24', 'No', 'Sí', 'No', 'Adjudicada', 'Sí', 'Sí', 'S4H-UAT9824',
    NULL, -30, NULL, NULL, NULL, NULL, NULL),
  (9825, 'UAT informe: adjudicado con meses de garantía', 'UAT-IT-25', 'UATIT25', 'No', 'Sí', 'Sí', 'Adjudicada', 'Sí', 'Sí', 'S4H-UAT9825',
    NULL, -30, NULL, NULL, NULL, 12, NULL),
  (9826, 'UAT informe: TSOL con CodS4H', 'UAT-IT-26', 'UATIT26', 'No', 'Sí', 'Sí', 'Adjudicada', 'Sí', 'Sí', 'S4H-UAT9826',
    NULL, -30, NULL, NULL, NULL, NULL, NULL),
  (9827, 'UAT informe: TSOL sin aplicar tareas S4H', 'UAT-IT-27', 'UATIT27', 'No', 'Sí', 'Sí', 'Adjudicada', 'Sí', 'No', NULL,
    NULL, -30, NULL, NULL, NULL, NULL, NULL)
) AS v(id, titulo, codexp, nem, esam, esexp, aplica, estado, adjudicado, s4h, cods4h,
       ofe, adj, per, ini, fin, meses, gar)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes WHERE idexpediente = v.id);

-- P5: TSOL (id 1 de la semilla) es contratista principal de 9826 y 9827.
INSERT INTO expedientes_legacy.tbexpedientessuministradores
  (idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista)
SELECT v.exp, 1, NULL, 'Sí', 'No'
FROM (VALUES (9826), (9827)) AS v(exp)
WHERE NOT EXISTS (
  SELECT 1 FROM expedientes_legacy.tbexpedientessuministradores x
  WHERE x.idexpediente = v.exp AND x.idsuministrador = 1 AND x.idpadre IS NULL
);

-- P6: los hitos de 9817 (ids 998171-998175): hoy, dentro de 14 días (dos, con la misma fecha: el empate se
-- ordena por id), dentro de 15 días y ayer. Entran los tres primeros días de la ventana [hoy, hoy+15).
INSERT INTO expedientes_legacy.tbexpedienteshitos (idhitoexpediente, idexpediente, descripcion, fechahito)
SELECT v.id, 9817, v.descripcion, h.d + v.dias
FROM (SELECT (now() AT TIME ZONE 'Europe/Madrid')::date AS d) h,
(VALUES
  (998171, 'Hito de hoy', 0),
  (998172, 'Hito del último día A', 14),
  (998173, 'Hito del último día B', 14),
  (998174, 'Hito dentro de 15 días', 15),
  (998175, 'Hito de ayer', -1)
) AS v(id, descripcion, dias)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedienteshitos WHERE idhitoexpediente = v.id);

-- P7: 45 adjudicados sin contrato más (ids 9830-9874, Nº Exp UAT-IM-01 a UAT-IM-45, «UAT informe masivo NN»)
-- para que el informe del tipo 4 lleve decenas de filas sin tope ni paginación.
INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, titulo, codexp, nemotecnico, esam, eslote, esbasado, esexpediente, aplicaestado, agedysaplica,
   ambito, hpsaplica, postagedo, tipo, tipoinforme, estado, adjudicado, aplicatareas4h, cods4h, fechaadjudicacion)
SELECT 9829 + g, 'UAT informe masivo ' || lpad(g::text, 2, '0'), 'UAT-IM-' || lpad(g::text, 2, '0'),
  'UATIM' || lpad(g::text, 2, '0'), 'No', 'No', 'No', 'Sí', 'Sí', 'No', 'DEFENSA', 'No', 'Sí',
  'Expediente individual', 'AM', 'Adjudicada', 'Sí', 'Sí', 'S4H-UATIM' || lpad(g::text, 2, '0'),
  (now() AT TIME ZONE 'Europe/Madrid')::date - (g + 5)
FROM generate_series(1, 45) AS g
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 9829 + g);
