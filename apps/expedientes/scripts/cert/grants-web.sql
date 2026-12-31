-- Lista cerrada de GRANT del rol con el que se conecta la web (DATABASE_URL): todo lo que la aplicación lee y
-- escribe, y nada más. `<rol_web>` se sustituye por el nombre del rol. Sin DDL ni CREATE.
-- La aplica `tests/cert-recorrido.test.ts` a un rol de una base desechable y ejecuta el recorrido completo sobre él.

-- Esquemas (USAGE en todos los que toca la web).
GRANT USAGE ON SCHEMA expedientes, expedientes_legacy, lanzadera_legacy, agedys_legacy, condor_legacy, gestion_riesgos_legacy, hpst_legacy, noconformidades_legacy, solicitudes_hps_legacy TO <rol_web>;

-- Esquema propio de la web (`expedientes`): identidad provisional, suplantaciones, auditoría y catálogo de funciones.
GRANT SELECT ON expedientes.usuarios TO <rol_web>;
GRANT UPDATE (fallos_login, bloqueado_hasta) ON expedientes.usuarios TO <rol_web>;
-- Con el pase de la Lanzadera, la web da de alta a quien entra. Sin `es_admin`: el rol no puede crear una cuenta de administración.
GRANT INSERT (email, nombre, cargo, perfil, password_hash, id_lanzadera, usuario_red) ON expedientes.usuarios TO <rol_web>;
GRANT UPDATE (email, nombre, id_lanzadera, usuario_red) ON expedientes.usuarios TO <rol_web>;
GRANT SELECT, INSERT, UPDATE, DELETE ON expedientes.sesiones TO <rol_web>;
GRANT SELECT, INSERT, UPDATE ON expedientes.suplantaciones TO <rol_web>;
GRANT SELECT, INSERT, UPDATE ON expedientes.auditoria TO <rol_web>;
GRANT SELECT, INSERT, UPDATE, DELETE ON expedientes.avisos_usuario TO <rol_web>;
GRANT SELECT, INSERT, UPDATE, DELETE ON expedientes.catalogo_respuestas TO <rol_web>;
-- Lo que decía una respuesta antes de quitarla o cambiarla: solo se añade, la web no lo lee.
GRANT INSERT ON expedientes.catalogo_respuestas_anteriores TO <rol_web>;
GRANT SELECT, INSERT, UPDATE, DELETE ON expedientes.catalogo_cierres TO <rol_web>;

-- Expedientes (`expedientes_legacy`): el expediente y sus tablas hijas.
GRANT SELECT, INSERT, UPDATE, DELETE ON expedientes_legacy.tbexpedientes, expedientes_legacy.tbexpedientesresponsables, expedientes_legacy.tbexpedientesrespcalidad, expedientes_legacy.tbexpedientesrespseguridad, expedientes_legacy.tbexpedientesanualidades, expedientes_legacy.tbexpedientesmodificados, expedientes_legacy.tbexpedientessuministradores TO <rol_web>;
GRANT SELECT, INSERT, DELETE ON expedientes_legacy.tbexpedientescomerciales, expedientes_legacy.tbexpedientescpvs, expedientes_legacy.tbexpedienteslugaresejecucion, expedientes_legacy.tbexpedientespecal, expedientes_legacy.tbexpedientesracs, expedientes_legacy.tbexpedienteshitos, expedientes_legacy.tbexpedientesanexos TO <rol_web>;
GRANT SELECT, DELETE ON expedientes_legacy.tbexpedientesconentidades TO <rol_web>;
GRANT SELECT ON expedientes_legacy.tbjuridicas, expedientes_legacy.tbestados, expedientes_legacy.tbresponsablesporrol TO <rol_web>;

-- Catálogos que edita la pestaña Entidades (y Empresas).
GRANT SELECT, INSERT, UPDATE, DELETE ON expedientes_legacy.tbcomerciales, expedientes_legacy.tbcpv, expedientes_legacy.tbejercitos, expedientes_legacy.tbgradosclasificacion, expedientes_legacy.tblugaresejecucion, expedientes_legacy.tboficinasprograma, expedientes_legacy.tborganoscontratacion, expedientes_legacy.tbpecal, expedientes_legacy.tbracs, expedientes_legacy.tbsuministradores TO <rol_web>;

-- E2E, último cambio y configuración del estado.
GRANT SELECT, INSERT ON expedientes_legacy.tbe2ecola TO <rol_web>;
GRANT SELECT, INSERT, UPDATE ON expedientes_legacy.tbe2eenlaces, expedientes_legacy.tbultimocambio, expedientes_legacy.tbconfmostrarestado TO <rol_web>;

-- Solo estas tres secuencias: las columnas de identidad (BY DEFAULT y ALWAYS) no necesitan USAGE. `tbexpedientes.ordinale2e` y `tbe2ecola.ordinale2e` usan nextval explícito; el segundo es además DEFAULT nextval, así que cualquier INSERT que lo omita también necesita USAGE (SANEAMIENTO, `odd/tasks/recorrido-otras-aplicaciones.md` L5).
GRANT USAGE ON SEQUENCE expedientes_legacy.tbreservaordinale2ecola_id_seq TO <rol_web>;
-- Contador anterior de la cola: esta versión no lo usa. Se conserva para poder volver a la imagen anterior y se retirará después.
GRANT USAGE ON SEQUENCE expedientes_legacy.tbe2ecola_ordinale2e_seq TO <rol_web>;
GRANT USAGE ON SEQUENCE expedientes_legacy.tbexpedientes_ordinale2e_seq TO <rol_web>;

-- Lanzadera: lectura de personas y alta de usuario técnico (EXP-104).
GRANT SELECT, INSERT ON lanzadera_legacy.tbusuariosaplicaciones TO <rol_web>;
GRANT SELECT, INSERT, UPDATE ON lanzadera_legacy.tbusuariosaplicacionespermisos TO <rol_web>;

-- Otras aplicaciones: solo lectura, salvo `juridicaexp` de las No Conformidades (NC-1). Sin las copias viejas `agedys_legacy.tbexpedientesanualidades` y `tbexpedientescodigocompras` ni la congelada
-- `hpst_legacy.tbusuariosentidades`: «Eliminar expediente» ya no las lee y ningún otro código de la web las lee.
GRANT SELECT ON agedys_legacy.tbproyectos, agedys_legacy.tbfacturascliente, agedys_legacy.tbgtvcontratosexpedientes, condor_legacy.tbsolicitudes, condor_legacy.tbpeticionessub, gestion_riesgos_legacy.tbproyectos, gestion_riesgos_legacy.tbproyectosedicionessuministradores, hpst_legacy.tbusuarios, hpst_legacy.tbusuarioshistoricos, hpst_legacy.tbusuariossica, hpst_legacy.tbusuariossubcontratas, noconformidades_legacy.tbnoconformidades, solicitudes_hps_legacy.tbsolicitudes TO <rol_web>;
GRANT UPDATE (juridicaexp) ON noconformidades_legacy.tbnoconformidades TO <rol_web>;
