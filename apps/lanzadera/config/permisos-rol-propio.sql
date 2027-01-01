-- Lista cerrada de permisos del rol que atiende sobre el esquema propio, `lanzadera`. Los de `lanzadera_legacy` y la cola de correo están en permisos-rol.sql.
-- Lo aplica migrate.js con ROL_SERVICIO (véase README.md), después de retirar al rol todo lo que tuviera: lo que no está aquí no lo puede hacer.
-- El rol que atiende no es el que migra: ese es dueño del esquema, y un dueño podría borrar la auditoría.
-- Los identificadores salen de la identidad de cada tabla: no hace falta permiso sobre ninguna secuencia.
-- Una tabla o columna nueva no funciona hasta decidir aquí su permiso; lo comprueba tests/permisos-rol-propio.test.ts.
GRANT USAGE ON SCHEMA lanzadera TO <rol>;
-- El arranque comprueba que no falte ninguna migración.
GRANT SELECT ON lanzadera.kysely_migration TO <rol>;

-- Auditoría: solo añadir, y leer lo que alguien lee.
GRANT SELECT, INSERT ON lanzadera.auditoria TO <rol>;
GRANT SELECT, INSERT ON lanzadera.auditoria_resultados TO <rol>;
GRANT SELECT, INSERT ON lanzadera.auditoria_administracion TO <rol>;
GRANT SELECT, INSERT ON lanzadera.entradas_aplicacion TO <rol>;
GRANT INSERT ON lanzadera.auditoria_aplicaciones TO <rol>;
GRANT INSERT ON lanzadera.auditoria_personas_access TO <rol>;
GRANT INSERT ON lanzadera.accesos_sesion TO <rol>;

-- No se borran, y de cada fila solo cambia su final. Cada cambio queda anotado en la auditoría, salvo el último uso de un token.
GRANT SELECT, INSERT, UPDATE (modo_actuar_desde, motivo_actuar, fin_real, finalizada_por) ON lanzadera.suplantaciones TO <rol>;
GRANT SELECT, INSERT, UPDATE (retirado_en, retirado_por, ultimo_uso, ultimo_uso_ip) ON lanzadera.tokens_personales TO <rol>;
GRANT SELECT, INSERT, UPDATE (usado_en, cancelado_en) ON lanzadera.enlaces_acceso TO <rol>;
GRANT SELECT, INSERT, UPDATE (estado, resuelto_en) ON lanzadera.confirmaciones_pendientes TO <rol>;

GRANT SELECT, INSERT, UPDATE (nombre, password_hash, contrasena_desde, fallos_login, bloqueado_hasta) ON lanzadera.usuarios TO <rol>;
GRANT SELECT, INSERT, UPDATE (sujeto_id, suplantacion_id, ultima_actividad), DELETE ON lanzadera.sesiones TO <rol>;
GRANT SELECT, INSERT, UPDATE (leido), DELETE ON lanzadera.avisos_usuario TO <rol>;
-- El servidor solo lo lee; lo escribe alta-admin, que va con este mismo rol.
GRANT SELECT, INSERT, UPDATE (nombre, descripcion) ON lanzadera.aplicaciones TO <rol>;
