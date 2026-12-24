-- Preparación de datos sintéticos para la edición de Empresas (uat/datos/casos-empresas.json). Solo para la base
-- local con datos de prueba (`ALLOW_DEV_SEED=1 pnpm db:seed`) y las bases desechables de las pruebas; no se ejecuta
-- nunca contra datos reales (las seis tablas de HPS, Solicitudes HPS y Gestión de Riesgos solo existen en la réplica
-- desechable, migración 0015). Es idempotente. Se lanza con:
--   docker compose exec -T db psql -U expedientes -d expedientes < uat/datos/preparacion-empresas.sql
-- La aplican las suites 26 a 29 (UAT) y `tests/empresas-escritura.test.ts` y `tests/juridica-nc.test.ts` (Vitest): es el fixture único de todas.
-- Sus expedientes cambiarían los totales del buscador y de las demás partes, por eso no la aplica `global-setup.ts`.
--
-- Fixture primero: veintidós empresas «UAT emp …» (ids 99700001-99700022) que cubren, regla por regla, el caso feliz,
-- los tristes y los límites de la edición y de la baja (L4 (2) de odd/tasks/fase3-catalogos.md):
--   01 libre editar         con todos los campos y con descripción y consorcio propio (la edición debe respetarlos).
--   02 libre borrar         sin uso en ninguna aplicación: la baja es posible.
--   03 otra                 CIF «UATE-0003» y nemotécnico «UATE03»: la empresa de «otro id» para duplicados.
--   04 en Expedientes       vinculada en los expedientes 99701, 99702 y 99703 (3 filas de TbExpedientesSuministradores).
--   05 HPS usuario          solo TbUsuarios.IDEmpresaUsuario (1 fila).
--   06 HPS empresa          solo TbUsuarios.IDEmpresaHPS (1 fila).
--   07 HPS histórico usuario  solo TbUsuariosHistoricos.IDEmpresaUsuario (1 fila).
--   08 HPS histórico empresa  solo TbUsuariosHistoricos.IDEmpresaHPS (1 fila).
--   09 HPS SICA             solo TbUsuariosSICA.IDEmpresaTramitadora (1 fila).
--   10 HPS subcontrata usuario        solo TbUsuariosSubcontratas.IDEmpresaUsuario (1 fila).
--   11 HPS subcontrata tramitadora    solo TbUsuariosSubcontratas.IDEmpresaTramitadora (1 fila).
--   12 Solicitudes usuario  solo TbSolicitudes.IDEmpresaUsuario (1 fila).
--   13 Solicitudes tramitadora  solo TbSolicitudes.IDEmpresaTramitadora (1 fila).
--   14 Gestión de Riesgos   solo TbProyectosEdicionesSuministradores.IDSuministrador (1 fila).
--   15 en varias            Expedientes (2 filas: 99704 y 99705), HPS (3 filas: un usuario con la empresa en las dos
--                           columnas, un histórico y una subcontrata), Solicitudes HPS (2 filas) y Gestión de Riesgos (1 fila).
--   16 sin cambios          para la edición sin cambios.
--   17 familia E2E          usada por los expedientes 99706 y 99707 (enlazados a E2E, dos familias) y 99708 (sin enlace):
--                           al renombrarla se avisa a E2E por 99706 y 99707.
--   18 control E2E          usada solo por 99709 (enlazado a E2E): renombrar la 17 no la afecta.
--   19 y 20 sin nemotécnico  dos empresas sin nemotécnico (vacío, NULL): varias sin nemotécnico conviven.
--   21 en jurídica          solo TbJuridicas.IDSuministrador (1 fila): cuenta como uso en Expedientes (L11).
--   22 en expedientes y jurídica  un vínculo (TbExpedientesSuministradores) y una jurídica: Expedientes suma 2 filas.
-- Los ids de TbUsuarios y compañía (99710001…) y los CIF «UATE-00NN» son sintéticos. Más abajo, el fixture de la ficha
-- (empresas 23 a 28 y expedientes 99720-99726).

INSERT INTO expedientes_legacy.tbsuministradores
  (idsuministrador, nombre, cif, descripcion, tramitadorahps, nemotecnico, direccion, cp, ciudad, consorciopropio)
SELECT v.id, v.nombre, v.cif, v.descripcion, v.tramitadora, v.nem, v.direccion, v.cp, v.ciudad, v.consorcio
FROM (VALUES
  (99700001, 'UAT emp libre editar', 'UATE-0001', 'Descripción interna', 'No', 'UATE01', 'Calle Ficticia 1', '28001', 'Madrid', 'Sí'),
  (99700002, 'UAT emp libre borrar', 'UATE-0002', NULL, 'No', 'UATE02', NULL, NULL, NULL, NULL),
  (99700003, 'UAT emp otra', 'UATE-0003', NULL, 'Sí', 'UATE03', 'Calle Ficticia 3', '41001', 'Sevilla', NULL),
  (99700004, 'UAT emp en expedientes', 'UATE-0004', NULL, 'No', 'UATE04', NULL, NULL, NULL, NULL),
  (99700005, 'UAT emp HPS usuario', 'UATE-0005', NULL, 'No', 'UATE05', NULL, NULL, NULL, NULL),
  (99700006, 'UAT emp HPS empresa', 'UATE-0006', NULL, 'No', 'UATE06', NULL, NULL, NULL, NULL),
  (99700007, 'UAT emp HPS histórico usuario', 'UATE-0007', NULL, 'No', 'UATE07', NULL, NULL, NULL, NULL),
  (99700008, 'UAT emp HPS histórico empresa', 'UATE-0008', NULL, 'No', 'UATE08', NULL, NULL, NULL, NULL),
  (99700009, 'UAT emp HPS SICA', 'UATE-0009', NULL, 'No', 'UATE09', NULL, NULL, NULL, NULL),
  (99700010, 'UAT emp HPS subcontrata usuario', 'UATE-0010', NULL, 'No', 'UATE10', NULL, NULL, NULL, NULL),
  (99700011, 'UAT emp HPS subcontrata tramitadora', 'UATE-0011', NULL, 'No', 'UATE11', NULL, NULL, NULL, NULL),
  (99700012, 'UAT emp Solicitudes usuario', 'UATE-0012', NULL, 'No', 'UATE12', NULL, NULL, NULL, NULL),
  (99700013, 'UAT emp Solicitudes tramitadora', 'UATE-0013', NULL, 'No', 'UATE13', NULL, NULL, NULL, NULL),
  (99700014, 'UAT emp Riesgos', 'UATE-0014', NULL, 'No', 'UATE14', NULL, NULL, NULL, NULL),
  (99700015, 'UAT emp en varias', 'UATE-0015', NULL, 'No', 'UATE15', NULL, NULL, NULL, NULL),
  (99700016, 'UAT emp sin cambios', 'UATE-0016', 'Sin tocar', 'Sí', 'UATE16', 'Calle Ficticia 16', '08001', 'Barcelona', NULL),
  (99700017, 'UAT emp familia E2E', 'UATE-0017', NULL, 'No', 'UATE17', NULL, NULL, NULL, NULL),
  (99700018, 'UAT emp control E2E', 'UATE-0018', NULL, 'No', 'UATE18', NULL, NULL, NULL, NULL),
  (99700019, 'UAT emp sin nemotécnico A', 'UATE-0019', NULL, 'No', NULL, NULL, NULL, NULL, NULL),
  (99700020, 'UAT emp sin nemotécnico B', 'UATE-0020', NULL, 'No', NULL, NULL, NULL, NULL, NULL),
  (99700021, 'UAT emp en jurídica', 'UATE-0021', NULL, 'No', 'UATE21', NULL, NULL, NULL, NULL),
  (99700022, 'UAT emp en expedientes y jurídica', 'UATE-0022', NULL, 'No', 'UATE22', NULL, NULL, NULL, NULL)
) AS v(id, nombre, cif, descripcion, tramitadora, nem, direccion, cp, ciudad, consorcio)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbsuministradores t WHERE t.idsuministrador = v.id);

-- Expedientes sintéticos (Nº Exp UAT-EM-01 a UAT-EM-09) que enlazan las empresas anteriores.
INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, titulo, codexp, codexplargo, nemotecnico, esam, eslote, esbasado, esexpediente)
SELECT v.id, v.titulo, v.codexp, v.largo, v.nem, 'No', 'No', 'No', 'Sí'
FROM (VALUES
  (99701, 'UAT empresas: usa la empresa en expedientes (1)', 'UAT-EM-01', 'EXP-UAT-EM-01', 'UATEM01'),
  (99702, 'UAT empresas: usa la empresa en expedientes (2)', 'UAT-EM-02', 'EXP-UAT-EM-02', 'UATEM02'),
  (99703, 'UAT empresas: usa la empresa en expedientes (3)', 'UAT-EM-03', 'EXP-UAT-EM-03', 'UATEM03'),
  (99704, 'UAT empresas: usa la empresa en varias aplicaciones (1)', 'UAT-EM-04', 'EXP-UAT-EM-04', 'UATEM04'),
  (99705, 'UAT empresas: usa la empresa en varias aplicaciones (2)', 'UAT-EM-05', 'EXP-UAT-EM-05', 'UATEM05'),
  (99706, 'UAT empresas: familia E2E (1)', 'UAT-EM-06', 'EXP-UAT-EM-06', 'UATEM06'),
  (99707, 'UAT empresas: familia E2E (2)', 'UAT-EM-07', 'EXP-UAT-EM-07', 'UATEM07'),
  (99708, 'UAT empresas: sin enlace a E2E', 'UAT-EM-08', 'EXP-UAT-EM-08', 'UATEM08'),
  (99709, 'UAT empresas: control E2E', 'UAT-EM-09', 'EXP-UAT-EM-09', 'UATEM09')
) AS v(id, titulo, codexp, largo, nem)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes t WHERE t.idexpediente = v.id);

-- Vínculos con los expedientes (raíces: contratista principal).
INSERT INTO expedientes_legacy.tbexpedientessuministradores
  (idexpedientesuministrador, idexpediente, idsuministrador, descripcon, contratistaprincipal, subcontratista, idpadre)
SELECT v.id, v.exp, v.emp, 'Adjudicatario', 'Sí', 'No', NULL
FROM (VALUES
  (99710001, 99701, 99700004),
  (99710002, 99702, 99700004),
  (99710003, 99703, 99700004),
  (99710004, 99704, 99700015),
  (99710005, 99705, 99700015),
  (99710006, 99706, 99700017),
  (99710007, 99707, 99700017),
  (99710008, 99708, 99700017),
  (99710009, 99709, 99700018),
  (99710010, 99708, 99700022)
) AS v(id, exp, emp)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientessuministradores t WHERE t.idexpedientesuministrador = v.id);

-- Enlaces a E2E (id de la Lanzadera 900003 = Tramitadora 01): 99706, 99707 y 99709; el 99708 no tiene enlace.
UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = v.ord
FROM (VALUES (99706, 5921), (99707, 5922), (99709, 5923)) AS v(id, ord)
WHERE tbexpedientes.idexpediente = v.id AND tbexpedientes.ordinale2e IS NULL;

INSERT INTO expedientes_legacy.tbe2eenlaces (idexpediente, ordinale2e, fechaalta, idusuarioalta)
SELECT v.id, v.ord, '2026-12-14 09:30:00'::timestamp, 900003
FROM (VALUES (99706, 5921), (99707, 5922), (99709, 5923)) AS v(id, ord)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbe2eenlaces t WHERE t.idexpediente = v.id);

-- HPS: usuarios (empresa del usuario y empresa HPS), históricos, SICA y subcontratas.
INSERT INTO hpst_legacy.tbusuarios (id, dni, nombre, apellido_1, idempresausuario, idempresahps, idexpediente)
SELECT v.id, v.dni, v.nombre, 'Ficticio', v.usuario, v.hps, NULL
FROM (VALUES
  (99711005, 'UATDNI05', 'UAT usuario 05', 99700005, NULL::int),
  (99711006, 'UATDNI06', 'UAT usuario 06', NULL, 99700006),
  (99711015, 'UATDNI15', 'UAT usuario 15', 99700015, 99700015)
) AS v(id, dni, nombre, usuario, hps)
WHERE NOT EXISTS (SELECT 1 FROM hpst_legacy.tbusuarios t WHERE t.id = v.id);

INSERT INTO hpst_legacy.tbusuarioshistoricos (id, dni, nombre, apellido_1, idempresausuario, idempresahps, idexpediente)
SELECT v.id, v.dni, v.nombre, 'Ficticio', v.usuario, v.hps, NULL
FROM (VALUES
  (99712007, 'UATDNH07', 'UAT histórico 07', 99700007, NULL::int),
  (99712008, 'UATDNH08', 'UAT histórico 08', NULL, 99700008),
  (99712015, 'UATDNH15', 'UAT histórico 15', 99700015, NULL)
) AS v(id, dni, nombre, usuario, hps)
WHERE NOT EXISTS (SELECT 1 FROM hpst_legacy.tbusuarioshistoricos t WHERE t.id = v.id);

INSERT INTO hpst_legacy.tbusuariossica (id, nombre, apellido_1, idempresatramitadora)
SELECT v.id, v.nombre, 'Ficticio', v.tramitadora
FROM (VALUES ('UATSICA09', 'UAT SICA 09', 99700009)) AS v(id, nombre, tramitadora)
WHERE NOT EXISTS (SELECT 1 FROM hpst_legacy.tbusuariossica t WHERE t.id = v.id);

INSERT INTO hpst_legacy.tbusuariossubcontratas (idsubcontrata, nombre, apellido1, idempresausuario, idempresatramitadora, idexpediente)
SELECT v.id, v.nombre, 'Ficticio', v.usuario, v.tramitadora, NULL
FROM (VALUES
  (99713010, 'UAT subcontrata 10', 99700010, NULL::int),
  (99713011, 'UAT subcontrata 11', NULL, 99700011),
  (99713015, 'UAT subcontrata 15', 99700015, NULL)
) AS v(id, nombre, usuario, tramitadora)
WHERE NOT EXISTS (SELECT 1 FROM hpst_legacy.tbusuariossubcontratas t WHERE t.idsubcontrata = v.id);

-- Solicitudes HPS.
INSERT INTO solicitudes_hps_legacy.tbsolicitudes (idsolicitud, nombre, apellido1, idempresausuario, idempresatramitadora, idexpediente)
SELECT v.id, v.nombre, 'Ficticio', v.usuario, v.tramitadora, NULL
FROM (VALUES
  (99714012, 'UAT solicitud 12', 99700012, NULL::int),
  (99714013, 'UAT solicitud 13', NULL, 99700013),
  (99714015, 'UAT solicitud 15', 99700015, 99700015),
  (99714016, 'UAT solicitud 16', 99700015, NULL)
) AS v(id, nombre, usuario, tramitadora)
WHERE NOT EXISTS (SELECT 1 FROM solicitudes_hps_legacy.tbsolicitudes t WHERE t.idsolicitud = v.id);

-- Gestión de Riesgos.
INSERT INTO gestion_riesgos_legacy.tbproyectosedicionessuministradores (id, idedicion, idsuministrador)
SELECT v.id, 1, v.emp
FROM (VALUES (99715014, 99700014), (99715015, 99700015)) AS v(id, emp)
WHERE NOT EXISTS (SELECT 1 FROM gestion_riesgos_legacy.tbproyectosedicionessuministradores t WHERE t.id = v.id);

-- Personas jurídicas de Expedientes (TbJuridicas.IDSuministrador): una por cada empresa 21 y 22.
INSERT INTO expedientes_legacy.tbjuridicas (idjuridica, juridica, idsuministrador)
SELECT v.id, v.nombre, v.emp
FROM (VALUES
  (99716021, 'UAT jurídica 21', 99700021),
  (99716022, 'UAT jurídica 22', 99700022)
) AS v(id, nombre, emp)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbjuridicas t WHERE t.idjuridica = v.id);

-- ===========================================================================================================
-- «Ver detalle» y «Nuevo suministrador» de la pestaña Suministradores de la ficha (T10, EXP-112 y EXP-113): seis
-- empresas «UAT emp ficha …» (ids 99700023-99700028) y siete expedientes sintéticos (ids 99720-99726, Nº Exp UAT-FD-01
-- a UAT-FD-07; relaciones 99718001-99718009). Cada caso usa los suyos para no depender del orden:
--   99720 MU23, MU25, MU26 y MU28 (lectura, solo lectura del técnico y de «Ver como», Órgano): la empresa «raíz»
--         (99700028) es contratista principal y «ficha detalle» (99700023, con todos los campos y «Tramitadora de HPS»
--         = «Sí») cuelga de ella;
--   99721 MU24: «ficha guardar» (99700024) se edita y se guarda desde la ficha;
--   99722 y 99723 MU24 y MD12: «ficha E2E» (99700025) está en las dos; 99722 está enlazado a E2E (ordinal 5924) y 99723
--         no: renombrarla desde la ficha avisa por 99722 y solo por 99722;
--   99724 MU27: «ficha rechazo» (99700026), cuyos rechazos (CIF repetido, nombre vacío) no escriben nada;
--   99725 MU29 y MU31: «ficha alta previa» (99700027) hace que el filtro por el nombre de la empresa nueva
--         («UAT emp ficha alta») devuelva dos filas; el árbol tiene una empresa y el alta no la añade;
--   99726 MU30: rechazos del alta («Nuevo suministrador») sin escribir nada.
-- ===========================================================================================================

INSERT INTO expedientes_legacy.tbsuministradores
  (idsuministrador, nombre, cif, descripcion, tramitadorahps, nemotecnico, direccion, cp, ciudad, consorciopropio)
SELECT v.id, v.nombre, v.cif, v.descripcion, v.tramitadora, v.nem, v.direccion, v.cp, v.ciudad, v.consorcio
FROM (VALUES
  (99700023, 'UAT emp ficha detalle', 'UATE-0023', 'Descripción ficha', 'Sí', 'UATE23', 'Calle Ficticia 23', '45001', 'Toledo', NULL),
  (99700024, 'UAT emp ficha guardar', 'UATE-0024', NULL, 'No', 'UATE24', 'Calle Ficticia 24', '28024', 'Madrid', NULL),
  (99700025, 'UAT emp ficha E2E', 'UATE-0025', NULL, 'No', 'UATE25', NULL, NULL, NULL, NULL),
  (99700026, 'UAT emp ficha rechazo', 'UATE-0026', NULL, 'No', 'UATE26', 'Calle Ficticia 26', '28026', 'Madrid', NULL),
  (99700027, 'UAT emp ficha alta previa', 'UATE-0027', NULL, 'No', 'UATE27', NULL, NULL, NULL, NULL),
  (99700028, 'UAT emp ficha raíz', 'UATE-0028', NULL, 'No', 'UATE28', NULL, NULL, NULL, NULL)
) AS v(id, nombre, cif, descripcion, tramitadora, nem, direccion, cp, ciudad, consorcio)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbsuministradores t WHERE t.idsuministrador = v.id);

INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, titulo, codexp, codexplargo, nemotecnico, esam, eslote, esbasado, esexpediente, tipo, cadenapecal, pecal,
   ambito, aplicaestado, agedysaplica)
SELECT v.id, v.titulo, v.codexp, v.largo, v.nem, 'No', 'No', 'No', 'Sí', 'Expediente individual', NULL, 'No',
       'DEFENSA', 'No', 'No'
FROM (VALUES
  (99720, 'UAT ficha empresas: ver detalle', 'UAT-FD-01', 'EXP-UAT-FD-01', 'UATFD01'),
  (99721, 'UAT ficha empresas: guardar desde la ficha', 'UAT-FD-02', 'EXP-UAT-FD-02', 'UATFD02'),
  (99722, 'UAT ficha empresas: enlazado a E2E', 'UAT-FD-03', 'EXP-UAT-FD-03', 'UATFD03'),
  (99723, 'UAT ficha empresas: sin enlace a E2E', 'UAT-FD-04', 'EXP-UAT-FD-04', 'UATFD04'),
  (99724, 'UAT ficha empresas: rechazos al guardar', 'UAT-FD-05', 'EXP-UAT-FD-05', 'UATFD05'),
  (99725, 'UAT ficha empresas: nuevo suministrador', 'UAT-FD-06', 'EXP-UAT-FD-06', 'UATFD06'),
  (99726, 'UAT ficha empresas: rechazos del alta', 'UAT-FD-07', 'EXP-UAT-FD-07', 'UATFD07')
) AS v(id, titulo, codexp, largo, nem)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes t WHERE t.idexpediente = v.id);

-- Árboles: raíz = contratista principal; con idpadre, suministrador de esa relación.
INSERT INTO expedientes_legacy.tbexpedientessuministradores
  (idexpedientesuministrador, idexpediente, idsuministrador, descripcon, contratistaprincipal, subcontratista, idpadre)
SELECT v.id, v.exp, v.emp,
       CASE WHEN v.padre IS NULL THEN 'Adjudicatario' ELSE 'Subcontratista' END,
       CASE WHEN v.padre IS NULL THEN 'Sí' ELSE 'No' END,
       CASE WHEN v.padre IS NULL THEN 'No' ELSE 'Sí' END,
       v.padre
FROM (VALUES
  (99718001, 99720, 99700028, NULL::int),
  (99718002, 99720, 99700023, 99718001),
  (99718003, 99721, 99700024, NULL),
  (99718004, 99722, 99700025, NULL),
  (99718005, 99723, 99700025, NULL),
  (99718006, 99724, 99700026, NULL),
  (99718007, 99725, 99700027, NULL),
  (99718008, 99726, 99700027, NULL)
) AS v(id, exp, emp, padre)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientessuministradores t WHERE t.idexpedientesuministrador = v.id);

-- Enlace a E2E del 99722 (id de la Lanzadera 900003 = Tramitadora 01); el 99723 no tiene enlace.
UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = 5924
WHERE idexpediente = 99722 AND ordinale2e IS NULL;

INSERT INTO expedientes_legacy.tbe2eenlaces (idexpediente, ordinale2e, fechaalta, idusuarioalta)
SELECT 99722, 5924, '2026-12-14 09:30:00'::timestamp, 900003
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbe2eenlaces t WHERE t.idexpediente = 99722);

-- ===========================================================================================================
-- Cierre de la fase 3 (auditoría de fixtures): la empresa 29 «UAT emp solo en reparto de jurídicas» (id 99700029) solo
-- figura en TbExpedientesJuridicas.IDSuministrador (id 99717029, expediente 99701 y jurídica 99716021). Por L11 de
-- odd/tasks/fase3-catalogos.md esa columna NO cuenta como uso: la baja es posible (caso MU35 y Vitest de la baja).
-- ===========================================================================================================

INSERT INTO expedientes_legacy.tbsuministradores
  (idsuministrador, nombre, cif, descripcion, tramitadorahps, nemotecnico, direccion, cp, ciudad, consorciopropio)
SELECT 99700029, 'UAT emp solo en reparto de jurídicas', 'UATE-0029', NULL, 'No', 'UATE29', NULL, NULL, NULL, NULL
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbsuministradores t WHERE t.idsuministrador = 99700029);

INSERT INTO expedientes_legacy.tbexpedientesjuridicas
  (idexpedientejuridica, idexpediente, idjuridica, idsuministrador, contratistaprincipal, subcontratista)
SELECT 99717029, 99701, 99716021, 99700029, 'No', 'Sí'
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientesjuridicas t WHERE t.idexpedientejuridica = 99717029);

-- ===========================================================================================================
-- NC-1 (#45, odd/tasks/nc1-juridicaexp.md): `TbNoConformidades.JuridicaExp` en la misma transacción que las empresas.
-- Fixture primero: cinco empresas (99700030-99700034), ocho expedientes (99730-99737, «UAT-NC-01» a «UAT-NC-08») y
-- sus no conformidades (99741001-99741011, en `noconformidades_legacy.tbnoconformidades`, que solo existe en la réplica
-- desechable, migración 0016). Cada expediente cubre una regla; los casos MU36 a MU40 y MD14 a MD21 y
-- `tests/juridica-nc.test.ts` parten de este estado:
--   99730 alta y cambio     sin empresas; dos NC: una con `juridicaexp` vacío y otra con un valor viejo «ANTIGUA».
--   99731 quitar (UTE)      dos contratistas principales (UNC30 y UNC31) y dos NC con «UNC30|UNC31».
--   99732 actualizar        un contratista principal (UNC32) y dos NC desfasadas («DESACTUALIZADA» y vacía).
--   99733 control          un contratista principal (UNC30) y una NC «UAT-NC-CONTROL»: ninguna escritura de los
--                           demás expedientes la toca.
--   99734 sin NC            un contratista principal (UNC30) y ninguna NC: las escrituras funcionan igual.
--   99735 renombrar         contratista principal «UNC34» y una NC «UNC34».
--   99736 renombrar control «UNC34» solo como subcontratista de «UNC30»: renombrarla no cambia su cadena («UNC30»).
--   99737 cambio de nivel   «UNC30» y, bajo ella, «UNC31»: moverla a la raíz añade UNC31 a la cadena (NC «UNC30»).
-- Además: una NC sin `idexpediente` (solo el Nº Exp. «UAT-NC-01» en texto, «SIN-IDEXPEDIENTE»), que ninguna
-- escritura toca, y una fila de Gestión de Riesgos del 99730 (`CadenaNombreAutorizados` «UAT GR intacta»), que la web
-- no escribe nunca (S2). La empresa 99700033 no tiene nemotécnico: aporta su nombre.
-- ===========================================================================================================

INSERT INTO expedientes_legacy.tbsuministradores
  (idsuministrador, nombre, cif, descripcion, tramitadorahps, nemotecnico, direccion, cp, ciudad, consorciopropio)
SELECT v.id, v.nombre, v.cif, NULL, 'No', v.nem, NULL, NULL, NULL, NULL
FROM (VALUES
  (99700030, 'UAT NC alfa', 'UATC-0030', 'UNC30'),
  (99700031, 'UAT NC beta', 'UATC-0031', 'UNC31'),
  (99700032, 'UAT NC gamma', 'UATC-0032', 'UNC32'),
  (99700033, 'UAT NC sin nemotécnico', 'UATC-0033', NULL),
  (99700034, 'UAT NC renombrar', 'UATC-0034', 'UNC34')
) AS v(id, nombre, cif, nem)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbsuministradores t WHERE t.idsuministrador = v.id);

INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, titulo, codexp, codexplargo, nemotecnico, esam, eslote, esbasado, esexpediente, tipo, cadenapecal, pecal,
   ambito, aplicaestado, agedysaplica)
SELECT v.id, v.titulo, v.codexp, v.largo, v.nem, 'No', 'No', 'No', 'Sí', 'Expediente individual', NULL, 'No',
       'DEFENSA', 'No', 'No'
FROM (VALUES
  (99730, 'UAT NC: alta y cambio de empresas', 'UAT-NC-01', 'EXP-UAT-NC-01', 'UATNC01'),
  (99731, 'UAT NC: quitar de expediente (UTE)', 'UAT-NC-02', 'EXP-UAT-NC-02', 'UATNC02'),
  (99732, 'UAT NC: actualizar para informe', 'UAT-NC-03', 'EXP-UAT-NC-03', 'UATNC03'),
  (99733, 'UAT NC: expediente de control', 'UAT-NC-04', 'EXP-UAT-NC-04', 'UATNC04'),
  (99734, 'UAT NC: sin no conformidades', 'UAT-NC-05', 'EXP-UAT-NC-05', 'UATNC05'),
  (99735, 'UAT NC: renombrar la empresa', 'UAT-NC-06', 'EXP-UAT-NC-06', 'UATNC06'),
  (99736, 'UAT NC: renombrar, control', 'UAT-NC-07', 'EXP-UAT-NC-07', 'UATNC07'),
  (99737, 'UAT NC: cambio de nivel', 'UAT-NC-08', 'EXP-UAT-NC-08', 'UATNC08')
) AS v(id, titulo, codexp, largo, nem)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientes t WHERE t.idexpediente = v.id);

INSERT INTO expedientes_legacy.tbexpedientessuministradores
  (idexpedientesuministrador, idexpediente, idsuministrador, descripcon, contratistaprincipal, subcontratista, idpadre)
SELECT v.id, v.exp, v.emp,
       CASE WHEN v.padre IS NULL THEN 'Adjudicatario' ELSE 'Subcontratista' END,
       CASE WHEN v.padre IS NULL THEN 'Sí' ELSE 'No' END,
       CASE WHEN v.padre IS NULL THEN 'No' ELSE 'Sí' END,
       v.padre
FROM (VALUES
  (99719001, 99731, 99700030, NULL::int),
  (99719002, 99731, 99700031, NULL),
  (99719003, 99732, 99700032, NULL),
  (99719004, 99733, 99700030, NULL),
  (99719005, 99734, 99700030, NULL),
  (99719006, 99735, 99700034, NULL),
  (99719007, 99736, 99700030, NULL),
  (99719008, 99736, 99700034, 99719007),
  (99719009, 99737, 99700030, NULL),
  (99719010, 99737, 99700031, 99719009)
) AS v(id, exp, emp, padre)
WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientessuministradores t WHERE t.idexpedientesuministrador = v.id);

INSERT INTO noconformidades_legacy.tbnoconformidades
  (idnoconformidad, codigonoconformidad, expediente, idexpediente, codexp, juridicaexp)
SELECT v.id, v.codigo, v.cod, v.exp, v.cod, v.cadena
FROM (VALUES
  (99741001, 'UAT-NC-0001', 'UAT-NC-01', 99730, NULL::text),
  (99741002, 'UAT-NC-0002', 'UAT-NC-01', 99730, 'ANTIGUA'),
  (99741003, 'UAT-NC-0003', 'UAT-NC-02', 99731, 'UNC30|UNC31'),
  (99741004, 'UAT-NC-0004', 'UAT-NC-02', 99731, 'UNC30|UNC31'),
  (99741005, 'UAT-NC-0005', 'UAT-NC-03', 99732, 'DESACTUALIZADA'),
  (99741006, 'UAT-NC-0006', 'UAT-NC-03', 99732, NULL),
  (99741007, 'UAT-NC-0007', 'UAT-NC-04', 99733, 'UAT-NC-CONTROL'),
  (99741008, 'UAT-NC-0008', 'UAT-NC-06', 99735, 'UNC34'),
  (99741009, 'UAT-NC-0009', 'UAT-NC-07', 99736, 'UNC30'),
  (99741010, 'UAT-NC-0010', 'UAT-NC-08', 99737, 'UNC30'),
  (99741011, 'UAT-NC-0011', 'UAT-NC-01', NULL, 'SIN-IDEXPEDIENTE')
) AS v(id, codigo, cod, exp, cadena)
WHERE NOT EXISTS (SELECT 1 FROM noconformidades_legacy.tbnoconformidades t WHERE t.idnoconformidad = v.id);

INSERT INTO gestion_riesgos_legacy.tbproyectos (idproyecto, idexpediente, proyecto, cadenanombreautorizados)
SELECT 99742001, 99730, 'UAT-NC-01', 'UAT GR intacta'
WHERE NOT EXISTS (SELECT 1 FROM gestion_riesgos_legacy.tbproyectos t WHERE t.idproyecto = 99742001);
