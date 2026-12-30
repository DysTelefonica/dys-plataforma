// Synthetic data only: runs exclusively on disposable replica databases created by `replica/` (never shared or real databases).
import { type Kysely, sql } from "kysely";
import { exigirReplica } from "./migrator.js";

/** Catalog of the 9 specialized legacy HPS queries, seeded into `hpst_legacy.tbconsultas`. */
export const CONSULTAS_HPS = [
  { idconsulta: 1, nombre: "Personal activo con habilitación vigente" },
  { idconsulta: 2, nombre: "Habilitaciones próximas a caducar" },
  { idconsulta: 3, nombre: "Personal con curso de seguridad caducado o pendiente" },
  { idconsulta: 4, nombre: "Pendientes de comunicación de concesión" },
  { idconsulta: 5, nombre: "Habilitaciones por expediente y contratista" },
  { idconsulta: 6, nombre: "Histórico de personal HPS" },
  { idconsulta: 7, nombre: "Personal SICA y tramitación externa" },
  { idconsulta: 8, nombre: "Personal de subcontratas" },
  { idconsulta: 9, nombre: "Resumen de grados por ámbito" },
] as const;

/** Catalog of HPS scopes and clearance grades, seeded into `hpst_legacy.tbhpsgrado`. */
export const GRADOS_HPS = [
  { tipohps: "Nacional", grado: "Reservado" },
  { tipohps: "Nacional", grado: "Confidencial" },
  { tipohps: "Nacional", grado: "Secreto" },
  { tipohps: "OTAN", grado: "Confidencial" },
  { tipohps: "OTAN", grado: "Secreto" },
  { tipohps: "UE", grado: "Reservado" },
  { tipohps: "UE", grado: "Confidencial" },
  { tipohps: "ESA", grado: "Confidencial" },
] as const;

const HASH_A = "a1b2c3d4e5f60718293a4b5c6d7e8f9011223344556677889900aabbccddeeff";
const HASH_B = "b2c3d4e5f60718293a4b5c6d7e8f9011223344556677889900aabbccddeeff01";

/**
 * Seeds 100% synthetic data across `lanzadera_legacy`, `expedientes_legacy`, `hpst_legacy`,
 * and `solicitudes_hps_legacy`. Idempotent; refuses on shared PostgreSQL via `exigirReplica`.
 */
export async function sembrar(db: Kysely<unknown>): Promise<void> {
  await exigirReplica(db);

  await db.transaction().execute(async (trx) => {
    // 1. Read-only lanzadera_legacy users and permissions (IDAplicacion = 17)
    await sql`
      INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
        (id, correousuario, usuariored, nombre, activado, esadministrador, permisosasignados)
      VALUES
        (101, 'prueba.admin@ejemplo.invalid', 'uprueba01', 'Persona Prueba01', -1, 'Sí', -1),
        (102, 'prueba.calidad@ejemplo.invalid', 'uprueba02', 'Persona Prueba02', -1, 'No', -1),
        (108, 'prueba.resp08@ejemplo.invalid', 'uprueba08', 'Persona Prueba08', -1, 'Sí', -1),
        (109, 'prueba.resp09@ejemplo.invalid', 'uprueba09', 'Persona Prueba09', -1, 'Sí', -1)
      ON CONFLICT DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO lanzadera_legacy.tbusuariosaplicacionespermisos
        (correousuario, idaplicacion, esusuarioadministrador, esusuariocalidad, esusuarioeconomia, esusuariosecretaria, esusuariotecnico, esusuariosinacceso, esusuariocalidadavisos)
      VALUES
        ('prueba.admin@ejemplo.invalid', 17, 'Sí', 'No', 'No', 'No', 'No', 'No', 'No'),
        ('prueba.calidad@ejemplo.invalid', 17, 'No', 'Sí', 'No', 'No', 'No', 'No', 'No'),
        ('prueba.resp08@ejemplo.invalid', 17, 'Sí', 'No', 'No', 'No', 'No', 'No', 'No'),
        ('prueba.resp09@ejemplo.invalid', 17, 'Sí', 'No', 'No', 'No', 'No', 'No', 'No')
      ON CONFLICT DO NOTHING`.execute(trx);

    // 2. Read-only expedientes_legacy suppliers and expedientes
    await sql`
      INSERT INTO expedientes_legacy.tbsuministradores
        (idsuministrador, nombre, cif, nemotecnico, tramitadorahps, ciudad)
      VALUES
        (10, 'Empresa Prueba01 S.A.', 'A00000001', 'EP01', 'Sí', 'Madrid'),
        (11, 'Empresa Prueba02 S.L.', 'B00000002', 'EP02', 'Sí', 'Madrid'),
        (12, 'Empresa Prueba03 S.A.', 'A00000003', 'EP03', 'No', 'Sevilla')
      ON CONFLICT (idsuministrador) DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO expedientes_legacy.tbexpedientes
        (idexpediente, nemotecnico, titulo, codexp, estado, hpsaplica, contratistaprincipal)
      VALUES
        (201, 'EXP-PRU-01', 'Servicio de pruebas de sistemas clasificados 01', 'EXP-2026-0012', 'En curso', 'Sí', 'Sí'),
        (202, 'EXP-PRU-02', 'Mantenimiento de comunicaciones seguras 02', 'EXP-2025-0104', 'En curso', 'Sí', 'Sí'),
        (203, 'EXP-PRU-03', 'Integración de plataformas de ensayo 03', 'EXP-2026-0019', 'En curso', 'Sí', 'Sí')
      ON CONFLICT (idexpediente) DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO expedientes_legacy.tbexpedientessuministradores
        (idexpedientesuministrador, idexpediente, idsuministrador, contratistaprincipal, subcontratista)
      VALUES
        (301, 201, 10, 'Sí', 'No'),
        (302, 202, 10, 'Sí', 'No'),
        (303, 203, 11, 'Sí', 'No'),
        (304, 203, 12, 'No', 'Sí')
      ON CONFLICT (idexpedientesuministrador) DO NOTHING`.execute(trx);

    // 3. hpst_legacy catalogs
    for (const c of CONSULTAS_HPS) {
      await sql`
        INSERT INTO hpst_legacy.tbconsultas (idconsulta, nombre)
        VALUES (${c.idconsulta}, ${c.nombre})
        ON CONFLICT (idconsulta) DO NOTHING`.execute(trx);
    }

    for (const g of GRADOS_HPS) {
      await sql`
        INSERT INTO hpst_legacy.tbhpsgrado (tipohps, grado)
        VALUES (${g.tipohps}, ${g.grado})
        ON CONFLICT (tipohps, grado) DO NOTHING`.execute(trx);
    }

    await sql`
      INSERT INTO hpst_legacy.tbmotivohps (motivohps)
      VALUES ('Expediente clasificado'), ('Renovación periódica'), ('Soporte técnico')
      ON CONFLICT (motivohps) DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO hpst_legacy.tbjuridicascontratacion (juridica)
      VALUES ('Jurídica Prueba 01'), ('Jurídica Prueba 02')
      ON CONFLICT (juridica) DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO hpst_legacy.tbauxcursos (id)
      VALUES (1), (2)
      ON CONFLICT (id) DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO hpst_legacy.tbconfiguracionusuariosaccesolocal
        (id, correousuario, activo, fechaalta, observaciones)
      VALUES
        (1, 'prueba.admin@ejemplo.invalid', -1, '2026-01-10 09:00:00', 'Cuenta sintética activa de pruebas')
      ON CONFLICT (id) DO NOTHING`.execute(trx);

    // 4. hpst_legacy active personnel, clearances (including pre-1900 date edge case), notes, annexes
    await sql`
      INSERT INTO hpst_legacy.tbusuarios
        (id, dni, nombre, apellido_1, apellido_2, telefono, correo_e, idexpediente, f_nacimiento, lugarnacimiento, motivo_hps, f_curso, cursoenvigor, requiere_curso, idempresausuario, idempresahps, requierecomunicacionconcesion)
      VALUES
        (1, '00000003C', 'Persona', 'Prueba03', 'Uno', '600000003', 'prueba.persona03@ejemplo.invalid', 202, '1988-04-14 00:00:00', 'Madrid', 'Expediente clasificado', '2025-03-20 00:00:00', 'Sí', 'Sí', 10, 10, 'Sí'),
        (2, '00000004D', 'Persona', 'Prueba04', 'Dos', '600000004', 'prueba.persona04@ejemplo.invalid', 203, '1991-09-02 00:00:00', 'Madrid', 'Soporte técnico', '2024-06-15 00:00:00', 'No', 'Sí', 11, 11, 'No'),
        (3, '00000005E', 'Persona', 'Prueba05', 'Tres', '600000005', 'prueba.persona05@ejemplo.invalid', 201, '1985-11-23 00:00:00', 'Sevilla', 'Renovación periódica', '2026-02-01 00:00:00', 'Sí', 'Sí', 10, 10, 'No')
      ON CONFLICT (id) DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO hpst_legacy.tbhps
        (idusuario, tipohps, f_concesion, f_caducidad, grado, renovacion, f_solicitud, especialidad)
      VALUES
        (1, 'Nacional', '2022-01-17 00:00:00', '2027-01-17 00:00:00', 'Reservado', 'Sí', '2021-10-01 00:00:00', 'Sistemas'),
        (1, 'OTAN', '2023-11-10 00:00:00', '2028-11-10 00:00:00', 'Confidencial', 'No', '2023-07-05 00:00:00', 'Comunicaciones'),
        (2, 'Nacional', '0201-09-05 00:00:00', '2028-09-05 00:00:00', 'Confidencial', 'No', '2023-05-01 00:00:00', 'Ensayo fecha antigua'),
        (3, 'UE', '2024-04-12 00:00:00', '2029-04-12 00:00:00', 'Reservado', 'No', '2024-01-15 00:00:00', 'Integración')
      ON CONFLICT (idusuario, tipohps) DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO hpst_legacy.tbobservaciones (idobservacion, id, fecha, observacion, tipo)
      VALUES
        (1, 1, '2026-12-18 10:00:00', 'Renovación Nacional preparada en solicitud sintética.', 'Seguimiento'),
        (2, 1, '2025-03-20 12:30:00', 'Registrado certificado de curso de seguridad en vigor.', 'Curso')
      ON CONFLICT (idobservacion) DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO hpst_legacy.tbanexosusuarioshps (idanexo, nombreanexo, idusuario, hash, eshistorico)
      VALUES
        (1, 'resolucion_nacional_00000003C.pdf', 1, ${HASH_A}, 'No'),
        (2, 'certificado_curso_00000003C.pdf', 1, ${HASH_B}, 'No')
      ON CONFLICT (idanexo) DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO hpst_legacy.tbusuarioanexos (idanexo, nombreanexo, idusuario, hash)
      VALUES (1, 'anexo_complementario_00000003C.pdf', 1, ${HASH_A})
      ON CONFLICT (idanexo) DO NOTHING`.execute(trx);

    // 5. hpst_legacy historic personnel (includes unmapped idempresausuario=999 for LEFT JOIN coverage)
    await sql`
      INSERT INTO hpst_legacy.tbusuarioshistoricos
        (id, dni, nombre, apellido_1, apellido_2, correo_e, idexpediente, f_baja, motivo_hps, cursoenvigor, idempresausuario, idempresahps)
      VALUES
        (501, '00000006F', 'Persona', 'Prueba06', 'Historico', 'prueba.persona06@ejemplo.invalid', 202, '2025-09-30 00:00:00', 'Expediente clasificado', 'No', 10, 10),
        (502, '00000007G', 'Persona', 'Prueba07', 'Historico', 'prueba.persona07@ejemplo.invalid', 202, '2024-12-15 00:00:00', 'Expediente clasificado', 'No', 999, 10)
      ON CONFLICT (id) DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO hpst_legacy.tbobservacioneshistoricas (idobservacion, id, fecha, observacion, tipo)
      VALUES (1, 501, '2025-09-30 14:00:00', 'Paso a histórico tras fin de asignación.', 'Baja')
      ON CONFLICT (idobservacion) DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO hpst_legacy.tbanexosusuarioshistoricos (idanexo, nombreanexo, idusuario, hash)
      VALUES (1, 'baja_historica_00000006F.pdf', 501, ${HASH_B})
      ON CONFLICT (idanexo) DO NOTHING`.execute(trx);

    // 6. hpst_legacy SICA and subcontractors
    await sql`
      INSERT INTO hpst_legacy.tbusuariossica
        (id, idhps, nombre, apellido_1, apellido_2, tramitacionexterna, correo_e, idempresatramitadora, fechacreacion)
      VALUES
        ('SICA-PRU-001', 1, 'Persona', 'Prueba03', 'Uno', 'No', 'prueba.persona03@ejemplo.invalid', 10, '2025-01-15 09:00:00')
      ON CONFLICT (id) DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO hpst_legacy.tbanexosusuariossica (idanexo, nombreanexo, idusuariosica, hash)
      VALUES (1, 'alta_sica_00000003C.pdf', 'SICA-PRU-001', ${HASH_A})
      ON CONFLICT (idanexo) DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO hpst_legacy.tbusuariossubcontratas
        (idsubcontrata, dni, nombre, apellido1, apellido2, email, telefono, idexpediente, idempresausuario, idempresatramitadora, motivo_hps, fechacursotlf)
      VALUES
        (1, '00000008H', 'Persona', 'Prueba08', 'Subcontrata', 'prueba.persona08@ejemplo.invalid', '600000008', 203, 12, 11, 'Soporte técnico', '2026-01-20 00:00:00')
      ON CONFLICT (idsubcontrata) DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO hpst_legacy.tbhpssubcontratas
        (idsubcontrata, tipohps, f_concesion, f_caducidad, grado, renovacion, f_solicitud)
      VALUES
        (1, 'Nacional', '2024-02-01 00:00:00', '2029-02-01 00:00:00', 'Reservado', 'No', '2023-11-10 00:00:00')
      ON CONFLICT (idsubcontrata, tipohps) DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO hpst_legacy.tbanexosusuariossubcontratas (idanexo, nombreanexo, idsubcontrata, hash)
      VALUES (1, 'resolucion_subcontrata_00000008H.pdf', 1, ${HASH_B})
      ON CONFLICT (idanexo) DO NOTHING`.execute(trx);

    // 7. solicitudes_hps_legacy config, justifications, responsibles, requests, milestones, logs
    await sql`
      INSERT INTO solicitudes_hps_legacy.tbconfiguracion
        (id, diaspararecordatorioexcel1, diaspararecordatorioexcel2, diascancelacionpremarga, diaspararecordatoriorellenomarga1, diaspararecordatoriorellenomarga2, diascancelacionmarga, buzonseguridad, emaildirectorseguridad, correodeenvio, autocancelacionpremarga, autocancelacionmarga, correosautomaticos, correoadministrador)
      VALUES
        (1, 7, 14, 30, 10, 20, 45, 'prueba.buzon@ejemplo.invalid', 'prueba.direccion@ejemplo.invalid', 'prueba.envio@ejemplo.invalid', 'No', 'No', 'No', 'prueba.admin@ejemplo.invalid')
      ON CONFLICT (id) DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO solicitudes_hps_legacy.tbjustificaciones (idjustificacion, titulo, descripcion, activa)
      VALUES
        (1, 'Incorporación a expediente clasificado', 'Personal asignado a proyecto con requisito de habilitación de seguridad.', -1),
        (2, 'Renovación por caducidad próxima', 'Tramitación previa al vencimiento del grado vigente.', -1),
        (3, 'Motivo histórico inactivo', 'Justificación desactivada para pruebas de filtro.', 0)
      ON CONFLICT (idjustificacion) DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO solicitudes_hps_legacy.tbresponsables (idresponsable, nombre, correo, descripcion)
      VALUES
        (1, 'Persona Prueba08', 'prueba.resp08@ejemplo.invalid', 'Responsable sintético principal'),
        (2, 'Persona Prueba09', 'prueba.resp09@ejemplo.invalid', 'Responsable sintético secundario')
      ON CONFLICT (idresponsable) DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO solicitudes_hps_legacy.tbsolicitudes
        (idsolicitud, gestor, dni, nombre, apellido1, apellido2, email, telefono, idexpediente, idempresausuario, idempresatramitadora, urladjunto, fechacreacion, fechaultimocambio, usuariocreacion, usuarioultimocambio, emailresponsable, estado, observaciones, tipo, correosautomaticos, motivo_hps, idusuariohps, urladjuntoenvioons, nemotecnico, idjustificacion)
      VALUES
        (41, 'Persona Prueba01', '00000002B', 'Persona', 'Prueba02', 'Solicitud', 'prueba.persona02@ejemplo.invalid', '600000002', 201, 10, 10, 'plantilla_sol_0041.xlsx', '2026-12-12 16:05:00', '2026-12-18 11:24:00', 'prueba.admin@ejemplo.invalid', 'prueba.resp08@ejemplo.invalid', 'prueba.resp08@ejemplo.invalid', 'En trámite ONS', 'Incorporación al equipo de soporte clasificado.', 'Traspaso ONS', 'No', 'Expediente clasificado', 1, 'acuse_ons_0041.pdf', 'EXP-PRU-01', 1),
        (42, 'Persona Prueba01', '00000004D', 'Persona', 'Prueba04', 'Dos', 'prueba.persona04@ejemplo.invalid', '600000004', 203, 11, 11, NULL, '2026-12-15 10:15:00', '2026-12-15 10:15:00', 'prueba.admin@ejemplo.invalid', 'prueba.admin@ejemplo.invalid', 'prueba.resp09@ejemplo.invalid', 'Pendiente Excel', 'Esperando plantilla firmada.', 'Alta', 'No', 'Soporte técnico', 2, NULL, 'EXP-PRU-03', 1),
        (43, 'Persona Prueba01', '00000005E', 'Persona', 'Prueba05', 'Tres', 'prueba.persona05@ejemplo.invalid', '600000005', 202, 10, 10, 'plantilla_sol_0043.xlsx', '2026-11-03 09:00:00', '2026-12-27 13:40:00', 'prueba.admin@ejemplo.invalid', 'prueba.resp08@ejemplo.invalid', 'prueba.resp08@ejemplo.invalid', 'Concedida', 'Pendiente de registro final en HPS.', 'Renovación', 'No', 'Renovación periódica', 3, 'resolucion_ons_0043.pdf', 'EXP-PRU-02', 2)
      ON CONFLICT (idsolicitud) DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO solicitudes_hps_legacy.tbsolicitudesfechas
        (idsolicitud, fechaenvioexcel, fecharecepcionexcel, fechaenvioons, fecharegistroenhps, fechaenviotraspasoons)
      VALUES
        (41, '2026-12-12 16:10:00', '2026-12-14 09:10:00', '2026-12-18 11:24:00', NULL, '2026-12-18 11:24:00'),
        (42, '2026-12-15 10:20:00', NULL, NULL, NULL, NULL),
        (43, '2026-11-03 09:30:00', '2026-11-05 11:00:00', '2026-11-10 08:45:00', NULL, NULL)
      ON CONFLICT (idsolicitud) DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO solicitudes_hps_legacy.tblogsgeneral
        (idlog, fecha, usuario, accion, descripcion, dni, correosautomaticos, idsolicitud)
      VALUES
        (1, '2026-12-12 16:05:00', 'prueba.admin@ejemplo.invalid', 'Alta', 'Alta inicial de solicitud sintética 41.', '00000002B', 'No', 41),
        (2, '2026-12-18 11:24:00', 'prueba.resp08@ejemplo.invalid', 'Envío ONS', 'Enviado paquete a ONS y registrado acuse.', '00000002B', 'No', 41)
      ON CONFLICT (idlog) DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO solicitudes_hps_legacy.tbultimocambio (id, idsolicitud, fechacambio, idusuariocambio)
      VALUES (1, 41, '2026-12-18 11:24:00', 108)
      ON CONFLICT (id) DO NOTHING`.execute(trx);

    await sql`
      INSERT INTO solicitudes_hps_legacy.tbcorreosenviados
        (idcorreo, aplicacion, destinatarios, asunto, fechagrabacion, idsolicitud, accion, programado)
      VALUES
        (1, 'SOLICITUDES_HPS', 'prueba.persona02@ejemplo.invalid', 'Histórico sintético de prueba', '2026-12-12 16:10:00', 41, 'EnvioExcel', 'No')
      ON CONFLICT (idcorreo) DO NOTHING`.execute(trx);

    // 8. Sync all 15 certified identity sequences above seeded IDs (tbusuarios > max(tbusuarios, tbusuarioshistoricos))
    await sql`SELECT setval('hpst_legacy.tbanexosusuarioshistoricos_idanexo_seq', COALESCE((SELECT MAX(idanexo) FROM hpst_legacy.tbanexosusuarioshistoricos), 1))`.execute(
      trx,
    );
    await sql`SELECT setval('hpst_legacy.tbanexosusuarioshps_idanexo_seq', COALESCE((SELECT MAX(idanexo) FROM hpst_legacy.tbanexosusuarioshps), 1))`.execute(
      trx,
    );
    await sql`SELECT setval('hpst_legacy.tbanexosusuariossica_idanexo_seq', COALESCE((SELECT MAX(idanexo) FROM hpst_legacy.tbanexosusuariossica), 1))`.execute(
      trx,
    );
    await sql`SELECT setval('hpst_legacy.tbanexosusuariossubcontratas_idanexo_seq', COALESCE((SELECT MAX(idanexo) FROM hpst_legacy.tbanexosusuariossubcontratas), 1))`.execute(
      trx,
    );
    await sql`SELECT setval('hpst_legacy.tbconfiguracionusuariosaccesolocal_id_seq', COALESCE((SELECT MAX(id) FROM hpst_legacy.tbconfiguracionusuariosaccesolocal), 1))`.execute(
      trx,
    );
    await sql`SELECT setval('hpst_legacy.tbobservaciones_idobservacion_seq', COALESCE((SELECT MAX(idobservacion) FROM hpst_legacy.tbobservaciones), 1))`.execute(
      trx,
    );
    await sql`SELECT setval('hpst_legacy.tbobservacioneshistoricas_idobservacion_seq', COALESCE((SELECT MAX(idobservacion) FROM hpst_legacy.tbobservacioneshistoricas), 1))`.execute(
      trx,
    );
    await sql`SELECT setval('hpst_legacy.tbusuarios_id_seq', GREATEST(COALESCE((SELECT MAX(id) FROM hpst_legacy.tbusuarios), 1), COALESCE((SELECT MAX(id) FROM hpst_legacy.tbusuarioshistoricos), 1)))`.execute(
      trx,
    );
    await sql`SELECT setval('hpst_legacy.tbusuariossubcontratas_idsubcontrata_seq', COALESCE((SELECT MAX(idsubcontrata) FROM hpst_legacy.tbusuariossubcontratas), 1))`.execute(
      trx,
    );

    await sql`SELECT setval('solicitudes_hps_legacy.tbconfiguracion_id_seq', COALESCE((SELECT MAX(id) FROM solicitudes_hps_legacy.tbconfiguracion), 1))`.execute(
      trx,
    );
    await sql`SELECT setval('solicitudes_hps_legacy.tbjustificaciones_idjustificacion_seq', COALESCE((SELECT MAX(idjustificacion) FROM solicitudes_hps_legacy.tbjustificaciones), 1))`.execute(
      trx,
    );
    await sql`SELECT setval('solicitudes_hps_legacy.tblogsgeneral_idlog_seq', COALESCE((SELECT MAX(idlog) FROM solicitudes_hps_legacy.tblogsgeneral), 1))`.execute(
      trx,
    );
    await sql`SELECT setval('solicitudes_hps_legacy.tbresponsables_idresponsable_seq', COALESCE((SELECT MAX(idresponsable) FROM solicitudes_hps_legacy.tbresponsables), 1))`.execute(
      trx,
    );
    await sql`SELECT setval('solicitudes_hps_legacy.tbsolicitudes_idsolicitud_seq', COALESCE((SELECT MAX(idsolicitud) FROM solicitudes_hps_legacy.tbsolicitudes), 1))`.execute(
      trx,
    );
    await sql`SELECT setval('solicitudes_hps_legacy.tbultimocambio_id_seq', COALESCE((SELECT MAX(id) FROM solicitudes_hps_legacy.tbultimocambio), 1))`.execute(
      trx,
    );
  });
}
