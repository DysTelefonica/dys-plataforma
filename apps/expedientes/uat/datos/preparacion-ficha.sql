-- Preparación de dos datos sintéticos para los casos U16 y U21 (uat/datos/casos-ficha.json).
-- Solo para la base local con datos de prueba (`ALLOW_DEV_SEED=1 pnpm db:seed`); no se ejecuta nunca
-- contra datos reales. Se lanza con:
--   docker compose exec -T db psql -U expedientes -d expedientes < uat/datos/preparacion-ficha.sql

-- P1 (U16): el expediente 51 tiene el contrato terminado y se deja sin fin de garantía.
UPDATE expedientes_legacy.tbexpedientes
SET fechafingarantia = NULL
WHERE idexpediente = 51;

-- P2 (U21): un hito del expediente 84 con hora (el valor exacto de FechaHito incluye las 10:30:00).
UPDATE expedientes_legacy.tbexpedienteshitos
SET fechahito = '2025-03-13 10:30:00'
WHERE idexpediente = 84 AND fechahito = '2025-03-13';

-- P2b (U19): dos hitos del expediente 12 en la misma fecha, como los permite el Access: la misma descripción, larga y
-- con un tramo sin espacios, uno con importe y fin de garantía con hora y otro sin ninguno; y un tercero ese día con hora, que no se sustituye.
DELETE FROM expedientes_legacy.tbexpedienteshitos WHERE idexpediente = 12 AND fechahito::date = '2025-08-08';
INSERT INTO expedientes_legacy.tbexpedienteshitos (idexpediente, descripcion, fechahito, importe, fechagarantiahito)
VALUES
  (12, 'Hito UAT repetido con una descripción larga ' || repeat('X', 120), '2025-08-08', 1500.5, '2027-08-08 09:15:00'),
  (12, 'Hito UAT repetido con una descripción larga ' || repeat('X', 120), '2025-08-08', NULL, NULL),
  (12, 'Hito UAT con hora', '2025-08-08 10:30:00', 10, NULL);

-- P3 (U36 a U40, U42 y D12): responsables sintéticos de siete expedientes reservados (121, 123 a 127 y 129), que
-- ningún otro caso usa. Cada uno parte de un estado conocido y distinto: se borran sus responsables y se
-- siembran con ids de la Lanzadera sintéticos (900001 a 900016). Casillas por orden: Preventa, Jefe de
-- proyecto, Avisos por correo; el caso límite de 124 (Tramitadora 06) lleva una casilla vacía y otra nula, como las
-- deja el Access cuando nadie las ha marcado nunca.
--   121 (U36, añadir):            Responsable 01 (900001) No, Sí, No.
--   123 (U37, rechazos):          Tramitadora 03 (900005) No, Sí, No.
--   124 (U38, editar):            Tramitadora 04 (900006) No, No, No; Tramitadora 05 (900007) Sí, Sí, Sí; Tramitadora 06 (900008) '', NULL, Sí.
--   125 (U39, quitar):            Tramitadora 07 (900009) No, Sí, Sí (único jefe de proyecto); Tramitadora 08 (900010) Sí, No, No.
--   126 (U40, técnico y «Ver como»): Tramitadora 09 (900011) No, No, No.
--   127 (D12, API y SQL):         Tramitadora 10 (900012) No, No, No.
--   129 (U42, elegir a quien ya es responsable): Tramitadora 07 (900009) No, Sí, Sí.
DELETE FROM expedientes_legacy.tbexpedientesresponsables
WHERE idexpediente IN (121, 123, 124, 125, 126, 127, 129);

INSERT INTO expedientes_legacy.tbexpedientesresponsables
  (idexpediente, idusuario, espreventa, esjefeproyecto, correosiempre)
VALUES
  (121, 900001, 'No', 'Sí', 'No'),
  (123, 900005, 'No', 'Sí', 'No'),
  (124, 900006, 'No', 'No', 'No'),
  (124, 900007, 'Sí', 'Sí', 'Sí'),
  (124, 900008, '', NULL, 'Sí'),
  (125, 900009, 'No', 'Sí', 'Sí'),
  (125, 900010, 'Sí', 'No', 'No'),
  (126, 900011, 'No', 'No', 'No'),
  (127, 900012, 'No', 'No', 'No'),
  (129, 900009, 'No', 'Sí', 'Sí');

-- P4 (U50 a U56 y D17, pestaña Anexos): siete expedientes reservados (20 a 26; el 27 es de D17 y parte sin anexos) con los
-- anexos sintéticos de partida. Las filas las siembra este fichero; los ficheros que cuelgan de ellos (ANEXOS/000NN/<nombre>
-- en la carpeta temporal de la UAT, `UAT_CARPETA_ANEXOS`) los crea `uat/global-setup.ts` con los mismos nombres.
--   20 (U50, añadir):                      sin anexos.
--   21 (U51, nombre repetido):             «Acta de recepción.pdf».
--   22 (U52, nombres no válidos):          «Plano.pdf».
--   23 (U53, abrir con tildes):            «Informe año ñandú.pdf».
--   24 (U54, eliminar con confirmación):   «para-eliminar.txt» y «conservar.pdf».
--   25 (U55, técnico):                     «heredado.dwx» (extensión fuera de la lista, como las filas heredadas del Access).
--   26 (U56, enlace de SharePoint):        sin anexos.
DELETE FROM expedientes_legacy.tbexpedientesanexos WHERE idexpediente IN (20, 21, 22, 23, 24, 25, 26, 27);

INSERT INTO expedientes_legacy.tbexpedientesanexos (idexpediente, nombredocumento)
VALUES
  (21, 'Acta de recepción.pdf'),
  (22, 'Plano.pdf'),
  (23, 'Informe año ñandú.pdf'),
  (24, 'para-eliminar.txt'),
  (24, 'conservar.pdf'),
  (25, 'heredado.dwx');

-- P5 (U57 a U60, pestaña Entidades: Quitar, Copiar y anualidades): cuatro expedientes individuales reservados (131, 132,
-- 136 y 139; sin padre, sin enlace a E2E y sin otro caso que los use). Son los de la semilla, que ya tienen las filas que
-- cada caso necesita; este bloque solo completa lo que falta y lo deja fijado, sin cambiar a ningún expediente de
-- «Con PECAL» a «Sin PECAL» (los cuatro la tienen) ni los totales de ningún listado (solo se añaden dos filas, a 131).
--   131 (U57, quitar): dos de cada bloque. Comerciales «Tramitadora 05» y «Tramitadora 01»; CPV «35400000-9»
--                      y «72000000-5»; lugares «Valencia» y «Rota (Cádiz)»; PECAL «PECAL 2130» y «PECAL 2210»; RAC «Tramitadora 10»
--                      y «Tramitadora 09». La cabecera lleva `cadenapecal` = «PECAL 2130|PECAL 2210».
--   136 (U58, copiar): CPV «34700000-6» y «32000000-3»; lugar «Torrejón de Ardoz (Madrid)» (semilla, sin cambios).
--   132 (U59, añadir anualidad): sin anualidades (semilla; se deja fijado).
--   139 (U60, quitar anualidad): dos anualidades, 2026 (BI IVA 1.000,50 y BI exenta 200) y 2027 (BI IGIC 3.000).
INSERT INTO expedientes_legacy.tbexpedienteslugaresejecucion (idexpediente, idlugarejecucion)
SELECT 131, l.idlugarejecucion FROM expedientes_legacy.tblugaresejecucion l
WHERE l.lugarejecucion = 'Rota (Cádiz)'
  AND NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedienteslugaresejecucion x
                  WHERE x.idexpediente = 131 AND x.idlugarejecucion = l.idlugarejecucion);

INSERT INTO expedientes_legacy.tbexpedientespecal (idexpediente, idpecal)
SELECT 131, p.idpecal FROM expedientes_legacy.tbpecal p
WHERE p.pecal = 'PECAL 2210'
  AND NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientespecal x
                  WHERE x.idexpediente = 131 AND x.idpecal = p.idpecal);

UPDATE expedientes_legacy.tbexpedientes
SET cadenapecal = 'PECAL 2130|PECAL 2210', pecal = 'Sí'
WHERE idexpediente = 131;

DELETE FROM expedientes_legacy.tbexpedientesanualidades WHERE idexpediente IN (132, 139);

INSERT INTO expedientes_legacy.tbexpedientesanualidades
  (idexpediente, "año", biiva, biipsi, biigic, biexenta, iva, ipsi, igic)
VALUES
  (139, 2026, 1000.50, NULL, NULL, 200, 21, 8, 7),
  (139, 2027, NULL, NULL, 3000, NULL, 21, 8, 7);

-- P6 (U61 y U62, pestaña Entidades: responsables múltiples de calidad y de seguridad):
--   Filas de Lanzadera para los usuarios sintéticos (900001..900018): FK de tbexpedientesrespcalidad/seguridad
--   y secuencia por encima de 900018 para que los altos de técnicos en 07-entidades-tecnico no colisionen.
--   Roles «Seguridad» en tbresponsablesporrol para Tramitadora 05 (900007), 06 (900008) y 07 (900009).
--   133 (U61, ciclo completo): parte sin responsables de calidad ni de seguridad.
--   135 (U62, solo lectura para técnico y «Ver como»): parte con dos de calidad (Tramitadora 01 principal,
--       Tramitadora 02 secundario) y dos de seguridad (Tramitadora 05 principal, Tramitadora 06 secundario).
INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
  (id, correousuario, nombre, usuariored, activado, esadministrador, fechabaja)
SELECT id_lanzadera, email, nombre, usuario_red, -1, CASE WHEN es_admin THEN 'Sí' ELSE 'No' END, NULL
FROM expedientes.usuarios
WHERE id_lanzadera IS NOT NULL
ON CONFLICT (correousuario) DO NOTHING;

SELECT setval(
  pg_get_serial_sequence('lanzadera_legacy.tbusuariosaplicaciones', 'id'),
  GREATEST((SELECT max(id) FROM lanzadera_legacy.tbusuariosaplicaciones), 1)
);

INSERT INTO expedientes_legacy.tbresponsablesporrol (idresponsableporrol, idusuario, rol)
SELECT
  (SELECT COALESCE(MAX(idresponsableporrol), 0) FROM expedientes_legacy.tbresponsablesporrol)
    + ROW_NUMBER() OVER (ORDER BY v.idusuario),
  v.idusuario,
  'Seguridad'
FROM (VALUES (900007), (900008), (900009)) AS v(idusuario)
WHERE NOT EXISTS (
  SELECT 1 FROM expedientes_legacy.tbresponsablesporrol r
  WHERE r.idusuario = v.idusuario AND lower(r.rol) = 'seguridad'
);

DELETE FROM expedientes_legacy.tbexpedientesrespcalidad WHERE idexpediente IN (133, 135);
DELETE FROM expedientes_legacy.tbexpedientesrespseguridad WHERE idexpediente IN (133, 135);

UPDATE expedientes_legacy.tbexpedientes
SET idresponsablecalidad = NULL, idresponsableseguridad = NULL
WHERE idexpediente = 133;

INSERT INTO expedientes_legacy.tbexpedientesrespcalidad (idexpediente, idusuario, esprincipal)
VALUES
  (135, 900003, -1),
  (135, 900004, 0);

INSERT INTO expedientes_legacy.tbexpedientesrespseguridad (idexpediente, idusuario, esprincipal)
VALUES
  (135, 900007, -1),
  (135, 900008, 0);

UPDATE expedientes_legacy.tbexpedientes
SET idresponsablecalidad = 900003, idresponsableseguridad = 900007
WHERE idexpediente = 135;

-- P7 (U75, EXP-175): un expediente reservado (117, EXP-2024-0117, AGEDYS «Sí Exp Normal») vinculado a un DPD de
-- AGEDYS, para que quitar AGEDYS se rechace al registrar. Id propio (9.400.117) que no colisiona con P3 de búsqueda.
INSERT INTO agedys_legacy.tbproyectos (id_proyectos, codproyectos, idexpediente)
VALUES (9400117, 'DPD-UAT-0117-A', 117)
ON CONFLICT DO NOTHING;
