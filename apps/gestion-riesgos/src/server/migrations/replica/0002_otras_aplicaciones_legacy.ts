import { type Kysely, sql } from "kysely";

/*
 * Réplica de las 16 tablas externas de solo lectura en 7 esquemas `*_legacy` para bases DESECHABLES: `migrator.ts` se niega a ejecutarla en el PostgreSQL común. Es el DDL literal certificado (pg_dump, sin datos), sin comentarios.
 */
const DDL = [
  "CREATE SCHEMA IF NOT EXISTS agedo20_legacy",
  "CREATE SCHEMA IF NOT EXISTS agedys_legacy",
  "CREATE SCHEMA IF NOT EXISTS control_cambios_legacy",
  "CREATE SCHEMA IF NOT EXISTS correos_legacy",
  "CREATE SCHEMA IF NOT EXISTS expedientes_legacy",
  "CREATE SCHEMA IF NOT EXISTS lanzadera_legacy",
  "CREATE SCHEMA IF NOT EXISTS noconformidades_legacy",
  `CREATE TABLE agedo20_legacy.tbdocumentos (
    iddocumento integer NOT NULL,
    fechaalta timestamp(0) without time zone,
    codexp character varying(50),
    codigo character varying(50) NOT NULL,
    titulo character varying(255),
    tipo character varying(50),
    area character varying(50),
    edicion integer,
    fedicion timestamp(0) without time zone,
    fentradaenvigor timestamp(0) without time zone,
    archivo character varying(50),
    responsableedicion character varying(255),
    urlcarpetaarchivoslocales text,
    cadenanombrearchivos text,
    urlcarpetaagedo text,
    centro character varying(50),
    clasificacion character varying(50),
    registrador character varying(50),
    registroentrada character varying(50),
    registrosalida character varying(50),
    versionable character varying(2),
    ultimaversion character varying(2),
    estado character varying(50),
    fechacaducidad timestamp(0) without time zone,
    clase character varying(50),
    observaciones text,
    fechadecomienzonuevaversion timestamp(0) without time zone,
    iddocumentonuevaversion integer,
    iddocumentorevision integer,
    ncparaindicador character varying(255),
    ncabiertacerrada character varying(255),
    adjuntoencriptado character varying(2)
)`,
  `CREATE TABLE agedys_legacy.tbproyectos (
    id_proyectos integer NOT NULL,
    codproyectos character varying(50) NOT NULL,
    nacreedorsap integer,
    email character varying(255),
    codarticulo character varying(50),
    descripcion character varying(255),
    expediente character varying(50),
    peticionario character varying(50),
    peticionarioreal character varying(50),
    fechapeticion timestamp(0) without time zone,
    ofertarecibidafecha timestamp(0) without time zone,
    fecharecepcioneconomica timestamp(0) without time zone,
    observacioneseconomicas text,
    observacionescalidad character varying(255),
    codofertasuministrador character varying(50),
    criteriocompras character varying(255),
    importesiniva double precision DEFAULT 0,
    observaciones text,
    fregistro timestamp(0) without time zone,
    eliminado smallint DEFAULT 0 NOT NULL,
    feliminado timestamp(0) without time zone,
    finicionecesidad timestamp(0) without time zone,
    ffinnecesidad timestamp(0) without time zone,
    codcontratogtv character varying(255),
    posicioncontratogtv integer DEFAULT 0,
    tipopedido character varying(50),
    idexpediente integer DEFAULT 0,
    ristraresponsablesexptemp character varying(255),
    fechafinagendatecnica timestamp(0) without time zone,
    estadocorto character varying(255),
    estadolargo character varying(255),
    fechapreparadoparavisadooferta timestamp(0) without time zone,
    fechavisadooferta timestamp(0) without time zone,
    fecharechazooferta timestamp(0) without time zone,
    eliminadoobservaciones text,
    CONSTRAINT tbproyectos_eliminado_ck CHECK ((eliminado = ANY (ARRAY[0, '-1'::integer])))
)`,
  `CREATE TABLE control_cambios_legacy.tbaplicacionesversiones (
    idversion integer NOT NULL,
    idaplicacion integer,
    version character varying(255),
    descripcion text,
    fechainicio timestamp(0) without time zone,
    fechafin timestamp(0) without time zone,
    versionprincipal character varying(2),
    urlrequisitosprevios character varying(255)
)`,
  `CREATE TABLE control_cambios_legacy.tbcambiodocumentos (
    iddoc integer NOT NULL,
    idcambio integer,
    urldocumento character varying(255)
)`,
  `CREATE TABLE control_cambios_legacy.tbversioncambios (
    idcambio integer NOT NULL,
    idversion integer,
    codcambio character varying(255) NOT NULL,
    nombrecambio character varying(255),
    descripcioncambio text,
    esbug character varying(2),
    esmejora character varying(2),
    mostrareninformegeneral character varying(2)
)`,
  `CREATE TABLE correos_legacy.tbcorreosenviados (
    idcorreo integer NOT NULL,
    urladjunto text,
    aplicacion character varying(255),
    originador character varying(50),
    destinatarios text,
    destinatariosconcopia text,
    destinatariosconcopiaoculta text,
    asunto character varying(255),
    cuerpo text,
    fechaenvio timestamp(0) without time zone,
    observaciones text,
    ndpd character varying(50),
    npedido character varying(50),
    nfactura character varying(50),
    fechagrabacion timestamp(0) without time zone,
    cuerpohtml smallint DEFAULT 0 NOT NULL,
    idedicion integer,
    CONSTRAINT tbcorreosenviados_cuerpohtml_ck CHECK ((cuerpohtml = ANY (ARRAY[0, '-1'::integer])))
)`,
  `ALTER TABLE correos_legacy.tbcorreosenviados ALTER COLUMN idcorreo ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME correos_legacy.tbcorreosenviados_idcorreo_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
)`,
  `CREATE TABLE expedientes_legacy.tbexpedientes (
    idexpediente integer NOT NULL,
    idexpedientepadre integer,
    ordinale2e integer,
    nemotecnico character varying(255),
    titulo text,
    importelicitacion double precision,
    importecontratacion double precision,
    codproyecto character varying(255),
    codexp character varying(255),
    codexplargo character varying(255),
    cods4h character varying(255),
    fechainiciocontrato timestamp(0) without time zone,
    fechafincontrato timestamp(0) without time zone,
    fechafingarantia timestamp(0) without time zone,
    esam character varying(2),
    eslote character varying(2),
    esbasado character varying(255),
    esexpediente character varying(2),
    ordinal character varying(255),
    idgradoclasificacion integer,
    idorganocontratacion integer,
    idoficinaprograma integer,
    idejercito integer,
    accesosharepoint text,
    observaciones text,
    fechacreacion timestamp(0) without time zone,
    idusuariocreacion character varying(255),
    fechaultimocambio timestamp(0) without time zone,
    idusuarioultimocambio character varying(255),
    idestado integer,
    ambito character varying(10),
    npedido character varying(255),
    idresponsablecalidad integer,
    adjudicado character varying(2),
    enperiododeadjudicacion character varying(2),
    tipo character varying(255),
    tipoinforme character varying(255),
    agedysaplica character varying(2),
    agedysgenerico character varying(2),
    hpsaplica character varying(2),
    cadenapecal character varying(255),
    pecal character varying(2),
    postagedo character varying(2),
    fechapreoferta timestamp(0) without time zone,
    aplicaestado character varying(2),
    fechainiciolicitacion timestamp(0) without time zone,
    fechaoferta timestamp(0) without time zone,
    fechaadjudicacion timestamp(0) without time zone,
    fechafirmacontrato timestamp(0) without time zone,
    garantiameses character varying(255),
    fechacertificacion timestamp(0) without time zone,
    fechaperdida timestamp(0) without time zone,
    fechadesestimada timestamp(0) without time zone,
    estado character varying(255),
    codigoactividad character varying(255),
    aplicatareas4h character varying(2),
    contratistaprincipal character varying(2),
    idresponsableseguridad integer,
    objetocontrato text,
    hashactual character varying(255),
    hashultimaexportacion character varying(255)
)`,
  `ALTER TABLE expedientes_legacy.tbexpedientes ALTER COLUMN idexpediente ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME expedientes_legacy.tbexpedientes_idexpediente_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
)`,
  `CREATE TABLE expedientes_legacy.tbexpedientesjuridicas (
    idexpedientejuridica integer DEFAULT 0 NOT NULL,
    idexpediente integer DEFAULT 0,
    idjuridica integer DEFAULT 0,
    idsuministrador integer,
    contratistaprincipal character varying(2),
    subcontratista character varying(2)
)`,
  `CREATE TABLE expedientes_legacy.tbexpedientesresponsables (
    idexpedienteresponsable integer NOT NULL,
    idexpediente integer NOT NULL,
    idusuario integer NOT NULL,
    correosiempre character varying(2),
    esjefeproyecto character varying(2),
    espreventa character varying(2)
)`,
  `ALTER TABLE expedientes_legacy.tbexpedientesresponsables ALTER COLUMN idexpedienteresponsable ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME expedientes_legacy.tbexpedientesresponsables_idexpedienteresponsable_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
)`,
  `CREATE TABLE expedientes_legacy.tbexpedientessuministradores (
    idexpedientesuministrador integer NOT NULL,
    idexpediente integer NOT NULL,
    idsuministrador integer NOT NULL,
    idpadre integer,
    descripcon text,
    contratistaprincipal character varying(2),
    subcontratista character varying(2)
)`,
  `ALTER TABLE expedientes_legacy.tbexpedientessuministradores ALTER COLUMN idexpedientesuministrador ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME expedientes_legacy.tbexpedientessuministradores_idexpedientesuministrador_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
)`,
  `CREATE TABLE expedientes_legacy.tbjuridicas (
    idjuridica integer NOT NULL,
    juridica character varying(255) NOT NULL,
    descripcion text,
    idsuministrador integer
)`,
  `CREATE TABLE expedientes_legacy.tbsuministradores (
    idsuministrador integer NOT NULL,
    nombre character varying(255),
    cif character varying(255) NOT NULL,
    descripcion text,
    tramitadorahps character varying(2),
    nemotecnico character varying(255),
    direccion text,
    cp character varying(255),
    ciudad character varying(255),
    consorciopropio character varying(2)
)`,
  `ALTER TABLE expedientes_legacy.tbsuministradores ALTER COLUMN idsuministrador ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME expedientes_legacy.tbsuministradores_idsuministrador_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
)`,
  `CREATE TABLE lanzadera_legacy.tbaplicaciones (
    idaplicacion integer NOT NULL,
    nombreaplicacion character varying(255) NOT NULL,
    nombrecorto character varying(255) NOT NULL,
    nombreejecutable character varying(255),
    nombrearchivodatos character varying(255),
    pass character varying(255),
    nombrecarpeta character varying(255),
    nombrefuncionpublicacion character varying(255),
    nombrecarpetatemporal character varying(255),
    tituloaplicacion character varying(255),
    nombreiconoparaarbol character varying(255),
    nombreicono character varying(255),
    nombreiconolanzadera character varying(255),
    ejecucionenoficina character varying(2),
    nombrecarpetadocumentacion character varying(255),
    nombredirectorioiconos character varying(255),
    nombredirectorioayuda character varying(255),
    nombredirectoriorecursos character varying(255),
    urldirectorioiconoaplicacion character varying(255),
    enpruebas character varying(2),
    coniconoenlanzadera character varying(2),
    comando text
)`,
  `ALTER TABLE lanzadera_legacy.tbaplicaciones ALTER COLUMN idaplicacion ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME lanzadera_legacy.tbaplicaciones_idaplicacion_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
)`,
  `CREATE TABLE lanzadera_legacy.tbusuariosaplicaciones (
    correousuario character varying(255) NOT NULL,
    password character varying(255),
    usuariored character varying(255),
    nombre character varying(255),
    matricula character varying(255),
    fechaalta timestamp(0) without time zone,
    activado smallint DEFAULT 0 NOT NULL,
    fechaproximocambiocontrasenia timestamp(0) without time zone,
    fechaultimaconexion timestamp(0) without time zone,
    tienequecambiarlacontrasenia smallint DEFAULT 0 NOT NULL,
    telefono character varying(255),
    movil character varying(255),
    observaciones text,
    usuarioimborrable smallint DEFAULT 0 NOT NULL,
    esadministrador character varying(2),
    permisosasignados smallint DEFAULT 0 NOT NULL,
    fechabaja timestamp(0) without time zone,
    passwordnuncacaduca smallint DEFAULT 0 NOT NULL,
    mantenerlanzaderaabierta smallint DEFAULT 0 NOT NULL,
    passincialplana character varying(255),
    usuariossid character varying(255),
    id smallint NOT NULL,
    jefedelusuario character varying(50),
    permisopruebas character varying(2),
    paratareasprogramadas smallint DEFAULT 0 NOT NULL,
    fechabloqueo timestamp(0) without time zone,
    CONSTRAINT tbusuariosaplicaciones_activado_ck CHECK ((activado = ANY (ARRAY[0, '-1'::integer]))),
    CONSTRAINT tbusuariosaplicaciones_mantenerlanzaderaabierta_ck CHECK ((mantenerlanzaderaabierta = ANY (ARRAY[0, '-1'::integer]))),
    CONSTRAINT tbusuariosaplicaciones_paratareasprogramadas_ck CHECK ((paratareasprogramadas = ANY (ARRAY[0, '-1'::integer]))),
    CONSTRAINT tbusuariosaplicaciones_passwordnuncacaduca_ck CHECK ((passwordnuncacaduca = ANY (ARRAY[0, '-1'::integer]))),
    CONSTRAINT tbusuariosaplicaciones_permisosasignados_ck CHECK ((permisosasignados = ANY (ARRAY[0, '-1'::integer]))),
    CONSTRAINT tbusuariosaplicaciones_tienequecambiarlacontrasenia_ck CHECK ((tienequecambiarlacontrasenia = ANY (ARRAY[0, '-1'::integer]))),
    CONSTRAINT tbusuariosaplicaciones_usuarioimborrable_ck CHECK ((usuarioimborrable = ANY (ARRAY[0, '-1'::integer])))
)`,
  `CREATE TABLE lanzadera_legacy.tbusuariosaplicacionespermisos (
    correousuario character varying(255) NOT NULL,
    idaplicacion integer NOT NULL,
    esusuarioadministrador character varying(2),
    esusuariocalidad character varying(2),
    esusuarioeconomia character varying(2),
    esusuariosecretaria character varying(2),
    esusuariotecnico character varying(2),
    esusuariosinacceso character varying(2),
    esusuariocalidadavisos character varying(2)
)`,
  `CREATE TABLE noconformidades_legacy.tbnoconformidades (
    idnoconformidad integer NOT NULL,
    juridica character varying(255),
    codigonoconformidad character varying(255) NOT NULL,
    esnoconformidad smallint DEFAULT '-1'::integer NOT NULL,
    expediente character varying(255) NOT NULL,
    proyecto character varying(255),
    vehiculo character varying(255),
    descripcion text,
    causa text,
    entidadresponsable character varying(50),
    responsabletelefonica character varying(50),
    fechaapertura timestamp(0) without time zone,
    fechacierre timestamp(0) without time zone,
    fprevcierre timestamp(0) without time zone,
    tipo character varying(255),
    notas text,
    borrado smallint DEFAULT 0 NOT NULL,
    requiereacr smallint DEFAULT 0 NOT NULL,
    acr text,
    motivoborrado text,
    requierecontroleficacia character varying(255),
    controleficacia text,
    fechacontroleficacia timestamp(0) without time zone,
    fechaprevistacontroleficacia timestamp(0) without time zone,
    resultadocontroleficacia text,
    conformecontroleficacia character varying(2),
    responsablecalidad character varying(255),
    idexpediente integer,
    codexp character varying(255),
    nemotecnico character varying(255),
    juridicaexp character varying(255),
    responsablecalidadexp character varying(255),
    causayanalisraiz text,
    tipologia character varying(255),
    idproyecto integer DEFAULT 0,
    codigoriesgo character varying(255),
    detectadopor character varying(255),
    responsableejecucion character varying(255),
    estado character varying(255),
    idtipo integer,
    cerrada character varying(2),
    idncasociada integer,
    codigonoconformidadasociada character varying(255),
    codconcesionasociada character varying(255),
    motivonorequierecontroleficacia text,
    CONSTRAINT tbnoconformidades_borrado_ck CHECK ((borrado = ANY (ARRAY[0, '-1'::integer]))),
    CONSTRAINT tbnoconformidades_esnoconformidad_ck CHECK ((esnoconformidad = ANY (ARRAY[0, '-1'::integer]))),
    CONSTRAINT tbnoconformidades_requiereacr_ck CHECK ((requiereacr = ANY (ARRAY[0, '-1'::integer])))
)`,
  `ALTER TABLE ONLY agedo20_legacy.tbdocumentos
    ADD CONSTRAINT tbdocumentos_primarykey PRIMARY KEY (iddocumento)`,
  `ALTER TABLE ONLY agedys_legacy.tbproyectos
    ADD CONSTRAINT tbproyectos_primarykey PRIMARY KEY (id_proyectos)`,
  `ALTER TABLE ONLY control_cambios_legacy.tbaplicacionesversiones
    ADD CONSTRAINT tbaplicacionesversiones_primarykey PRIMARY KEY (idversion)`,
  `ALTER TABLE ONLY control_cambios_legacy.tbcambiodocumentos
    ADD CONSTRAINT tbcambiodocumentos_primarykey PRIMARY KEY (iddoc)`,
  `ALTER TABLE ONLY control_cambios_legacy.tbversioncambios
    ADD CONSTRAINT tbversioncambios_primarykey PRIMARY KEY (idcambio)`,
  `ALTER TABLE ONLY correos_legacy.tbcorreosenviados
    ADD CONSTRAINT tbcorreosenviados_pkey PRIMARY KEY (idcorreo)`,
  `ALTER TABLE ONLY expedientes_legacy.tbexpedientes
    ADD CONSTRAINT tbexpedientes_primarykey PRIMARY KEY (idexpediente)`,
  `ALTER TABLE ONLY expedientes_legacy.tbexpedientesjuridicas
    ADD CONSTRAINT tbexpedientesjuridicas_primarykey PRIMARY KEY (idexpedientejuridica)`,
  `ALTER TABLE ONLY expedientes_legacy.tbexpedientesresponsables
    ADD CONSTRAINT tbexpedientesresponsables_primarykey PRIMARY KEY (idexpedienteresponsable)`,
  `ALTER TABLE ONLY expedientes_legacy.tbexpedientessuministradores
    ADD CONSTRAINT tbexpedientessuministradores_primarykey PRIMARY KEY (idexpedientesuministrador)`,
  `ALTER TABLE ONLY expedientes_legacy.tbjuridicas
    ADD CONSTRAINT tbjuridicas_primarykey PRIMARY KEY (idjuridica)`,
  `ALTER TABLE ONLY expedientes_legacy.tbsuministradores
    ADD CONSTRAINT tbsuministradores_primarykey PRIMARY KEY (idsuministrador)`,
  `ALTER TABLE ONLY lanzadera_legacy.tbaplicaciones
    ADD CONSTRAINT tbaplicaciones_primarykey PRIMARY KEY (idaplicacion)`,
  `ALTER TABLE ONLY lanzadera_legacy.tbusuariosaplicaciones
    ADD CONSTRAINT tbusuariosaplicaciones_primarykey PRIMARY KEY (correousuario)`,
  `ALTER TABLE ONLY lanzadera_legacy.tbusuariosaplicacionespermisos
    ADD CONSTRAINT tbusuariosaplicacionespermisos_primarykey PRIMARY KEY (correousuario, idaplicacion)`,
  `ALTER TABLE ONLY noconformidades_legacy.tbnoconformidades
    ADD CONSTRAINT tbnoconformidades_primarykey PRIMARY KEY (idnoconformidad)`,
  "CREATE INDEX tbdocumentos_iddocumentonuevaversion ON agedo20_legacy.tbdocumentos USING btree (iddocumentonuevaversion)",
  "CREATE INDEX tbdocumentos_iddocumentorevision ON agedo20_legacy.tbdocumentos USING btree (iddocumentorevision)",
  "CREATE INDEX tbdocumentos_idexpediente ON agedo20_legacy.tbdocumentos USING btree (codexp)",
  "CREATE INDEX tbdocumentos_idregistro ON agedo20_legacy.tbdocumentos USING btree (iddocumento)",
  "CREATE UNIQUE INDEX tbproyectos_codproyectos ON agedys_legacy.tbproyectos USING btree (codproyectos)",
  "CREATE UNIQUE INDEX tbproyectos_codproyectos_ci ON agedys_legacy.tbproyectos USING btree (lower((codproyectos)::text))",
  "CREATE INDEX tbproyectos_idexpediente ON agedys_legacy.tbproyectos USING btree (idexpediente)",
  "CREATE INDEX tbaplicacionesversiones_idaplicacion ON control_cambios_legacy.tbaplicacionesversiones USING btree (idaplicacion)",
  "CREATE INDEX tbaplicacionesversiones_idversion ON control_cambios_legacy.tbaplicacionesversiones USING btree (idversion)",
  "CREATE UNIQUE INDEX tbaplicacionesversiones_sec ON control_cambios_legacy.tbaplicacionesversiones USING btree (idaplicacion, version)",
  "CREATE UNIQUE INDEX tbaplicacionesversiones_sec_ci ON control_cambios_legacy.tbaplicacionesversiones USING btree (idaplicacion, lower((version)::text))",
  "CREATE INDEX tbcambiodocumentos_idcambio ON control_cambios_legacy.tbcambiodocumentos USING btree (idcambio)",
  "CREATE INDEX tbcambiodocumentos_iddoc ON control_cambios_legacy.tbcambiodocumentos USING btree (iddoc)",
  "CREATE INDEX tbcambiodocumentos_tbversioncambiostbcambiodocumentos ON control_cambios_legacy.tbcambiodocumentos USING btree (idcambio)",
  "CREATE UNIQUE INDEX tbversioncambios_codcambio ON control_cambios_legacy.tbversioncambios USING btree (codcambio)",
  "CREATE UNIQUE INDEX tbversioncambios_codcambio_ci ON control_cambios_legacy.tbversioncambios USING btree (lower((codcambio)::text))",
  "CREATE INDEX tbversioncambios_idcambio ON control_cambios_legacy.tbversioncambios USING btree (idcambio)",
  "CREATE INDEX tbversioncambios_idversion ON control_cambios_legacy.tbversioncambios USING btree (idversion)",
  "CREATE UNIQUE INDEX tbversioncambios_sec ON control_cambios_legacy.tbversioncambios USING btree (idversion, nombrecambio)",
  "CREATE UNIQUE INDEX tbversioncambios_sec_ci ON control_cambios_legacy.tbversioncambios USING btree (idversion, lower((nombrecambio)::text))",
  "CREATE INDEX tbversioncambios_tbaplicacionesversionestbversioncambios ON control_cambios_legacy.tbversioncambios USING btree (idversion)",
  "CREATE INDEX tbcorreosenviados_idcorreo ON correos_legacy.tbcorreosenviados USING btree (idcorreo)",
  "CREATE INDEX tbcorreosenviados_idedicion ON correos_legacy.tbcorreosenviados USING btree (idedicion)",
  "CREATE INDEX tbexpedientes_idejercito ON expedientes_legacy.tbexpedientes USING btree (idejercito)",
  "CREATE INDEX tbexpedientes_idestado ON expedientes_legacy.tbexpedientes USING btree (idestado)",
  "CREATE INDEX tbexpedientes_idexpediente ON expedientes_legacy.tbexpedientes USING btree (idexpediente)",
  "CREATE INDEX tbexpedientes_idexpediente1 ON expedientes_legacy.tbexpedientes USING btree (idexpedientepadre)",
  "CREATE INDEX tbexpedientes_idgradoclasificacion ON expedientes_legacy.tbexpedientes USING btree (idgradoclasificacion)",
  "CREATE INDEX tbexpedientes_idoficinaprograma ON expedientes_legacy.tbexpedientes USING btree (idoficinaprograma)",
  "CREATE INDEX tbexpedientes_idorganocontratacion ON expedientes_legacy.tbexpedientes USING btree (idorganocontratacion)",
  "CREATE INDEX tbexpedientes_idresponsablecalidad ON expedientes_legacy.tbexpedientes USING btree (idresponsableseguridad)",
  "CREATE INDEX tbexpedientes_idusuario ON expedientes_legacy.tbexpedientes USING btree (idresponsablecalidad)",
  "CREATE UNIQUE INDEX tbexpedientes_unico ON expedientes_legacy.tbexpedientes USING btree (ordinale2e)",
  "CREATE INDEX tbexpedientesjuridicas_idexpediente ON expedientes_legacy.tbexpedientesjuridicas USING btree (idexpediente)",
  "CREATE INDEX tbexpedientesjuridicas_idexpedientejuridica ON expedientes_legacy.tbexpedientesjuridicas USING btree (idexpedientejuridica)",
  "CREATE INDEX tbexpedientesjuridicas_idjuridica ON expedientes_legacy.tbexpedientesjuridicas USING btree (idjuridica)",
  "CREATE INDEX tbexpedientesjuridicas_idsuministrador ON expedientes_legacy.tbexpedientesjuridicas USING btree (idsuministrador)",
  "CREATE UNIQUE INDEX tbexpedientesjuridicas_sec ON expedientes_legacy.tbexpedientesjuridicas USING btree (idexpediente, idjuridica)",
  "CREATE INDEX tbexpedientesjuridicas_tbexpedientestbexpedientesjuridicas ON expedientes_legacy.tbexpedientesjuridicas USING btree (idexpediente)",
  "CREATE INDEX tbexpedientesresponsables_idexpediente ON expedientes_legacy.tbexpedientesresponsables USING btree (idexpediente)",
  "CREATE INDEX tbexpedientesresponsables_idexpedienteresponasble ON expedientes_legacy.tbexpedientesresponsables USING btree (idexpedienteresponsable)",
  "CREATE INDEX tbexpedientesresponsables_idusuario ON expedientes_legacy.tbexpedientesresponsables USING btree (idusuario)",
  "CREATE INDEX tbexpedientesresponsables_sec ON expedientes_legacy.tbexpedientesresponsables USING btree (idexpediente, idusuario)",
  "CREATE INDEX tbexpedientesresponsables_tbexpedientestbexpedientesre_1b7ae1d5 ON expedientes_legacy.tbexpedientesresponsables USING btree (idexpediente)",
  "CREATE INDEX tbexpedientessuministradores_idexpediente ON expedientes_legacy.tbexpedientessuministradores USING btree (idexpediente)",
  "CREATE UNIQUE INDEX tbexpedientessuministradores_idexpedientejuridica ON expedientes_legacy.tbexpedientessuministradores USING btree (idexpedientesuministrador)",
  "CREATE INDEX tbexpedientessuministradores_idpadre ON expedientes_legacy.tbexpedientessuministradores USING btree (idpadre)",
  "CREATE INDEX tbexpedientessuministradores_idsuministrador ON expedientes_legacy.tbexpedientessuministradores USING btree (idsuministrador)",
  "CREATE INDEX tbexpedientessuministradores_tbexpedientestbexpediente_0532c76c ON expedientes_legacy.tbexpedientessuministradores USING btree (idexpediente)",
  "CREATE INDEX tbexpedientessuministradores_tbsuministradorestbexpedi_f716a1f4 ON expedientes_legacy.tbexpedientessuministradores USING btree (idsuministrador)",
  "CREATE INDEX tbjuridicas_idjuridica ON expedientes_legacy.tbjuridicas USING btree (idjuridica)",
  "CREATE INDEX tbjuridicas_idsuministrador ON expedientes_legacy.tbjuridicas USING btree (idsuministrador)",
  "CREATE UNIQUE INDEX tbjuridicas_juridica ON expedientes_legacy.tbjuridicas USING btree (juridica)",
  "CREATE UNIQUE INDEX tbjuridicas_juridica_ci ON expedientes_legacy.tbjuridicas USING btree (lower((juridica)::text))",
  "CREATE UNIQUE INDEX tbsuministradores_cif ON expedientes_legacy.tbsuministradores USING btree (cif)",
  "CREATE UNIQUE INDEX tbsuministradores_cif_ci ON expedientes_legacy.tbsuministradores USING btree (lower((cif)::text))",
  "CREATE INDEX tbsuministradores_idsuministrador ON expedientes_legacy.tbsuministradores USING btree (idsuministrador)",
  "CREATE INDEX tbaplicaciones_idaplicacion ON lanzadera_legacy.tbaplicaciones USING btree (idaplicacion)",
  "CREATE UNIQUE INDEX tbaplicaciones_nombreaplicacion ON lanzadera_legacy.tbaplicaciones USING btree (nombreaplicacion)",
  "CREATE UNIQUE INDEX tbaplicaciones_nombreaplicacion1 ON lanzadera_legacy.tbaplicaciones USING btree (nombrecorto)",
  "CREATE UNIQUE INDEX tbaplicaciones_nombreaplicacion1_ci ON lanzadera_legacy.tbaplicaciones USING btree (lower((nombrecorto)::text))",
  "CREATE UNIQUE INDEX tbaplicaciones_nombreaplicacion_ci ON lanzadera_legacy.tbaplicaciones USING btree (lower((nombreaplicacion)::text))",
  "CREATE UNIQUE INDEX tbusuariosaplicaciones_id ON lanzadera_legacy.tbusuariosaplicaciones USING btree (id)",
  "CREATE INDEX tbusuariosaplicaciones_usuariossid ON lanzadera_legacy.tbusuariosaplicaciones USING btree (usuariossid)",
  "CREATE INDEX tbusuariosaplicacionespermisos_correousuario ON lanzadera_legacy.tbusuariosaplicacionespermisos USING btree (correousuario)",
  "CREATE INDEX tbusuariosaplicacionespermisos_idaplicacion ON lanzadera_legacy.tbusuariosaplicacionespermisos USING btree (idaplicacion)",
  `CREATE INDEX "tbusuariosaplicacionespermisos_{cc570485-919b-4483-817_53a21452" ON lanzadera_legacy.tbusuariosaplicacionespermisos USING btree (idaplicacion)`,
  `CREATE INDEX "tbusuariosaplicacionespermisos_{d37b534e-7186-4341-95d_8e3c0544" ON lanzadera_legacy.tbusuariosaplicacionespermisos USING btree (correousuario)`,
  "CREATE UNIQUE INDEX tbnoconformidades_codigonoconformidad ON noconformidades_legacy.tbnoconformidades USING btree (codigonoconformidad)",
  "CREATE UNIQUE INDEX tbnoconformidades_codigonoconformidad_ci ON noconformidades_legacy.tbnoconformidades USING btree (lower((codigonoconformidad)::text))",
  "CREATE INDEX tbnoconformidades_idexpediente ON noconformidades_legacy.tbnoconformidades USING btree (idexpediente)",
  "CREATE INDEX tbnoconformidades_idncasociada ON noconformidades_legacy.tbnoconformidades USING btree (idncasociada)",
  "CREATE INDEX tbnoconformidades_idnoconformidad ON noconformidades_legacy.tbnoconformidades USING btree (idnoconformidad)",
  "CREATE INDEX tbnoconformidades_idproyecto ON noconformidades_legacy.tbnoconformidades USING btree (idproyecto)",
  "CREATE INDEX tbnoconformidades_idtipo ON noconformidades_legacy.tbnoconformidades USING btree (idtipo)",
  `ALTER TABLE ONLY control_cambios_legacy.tbversioncambios
    ADD CONSTRAINT fk_tbaplicacionesversionestbversioncambios FOREIGN KEY (idversion) REFERENCES control_cambios_legacy.tbaplicacionesversiones(idversion) ON UPDATE CASCADE`,
  `ALTER TABLE ONLY control_cambios_legacy.tbcambiodocumentos
    ADD CONSTRAINT fk_tbversioncambiostbcambiodocumentos FOREIGN KEY (idcambio) REFERENCES control_cambios_legacy.tbversioncambios(idcambio) ON UPDATE CASCADE`,
  `ALTER TABLE ONLY expedientes_legacy.tbexpedientesjuridicas
    ADD CONSTRAINT fk_tbexpedientestbexpedientesjuridicas FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente) ON UPDATE CASCADE ON DELETE CASCADE`,
  `ALTER TABLE ONLY expedientes_legacy.tbexpedientesresponsables
    ADD CONSTRAINT fk_tbexpedientestbexpedientesresponsables FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente) ON UPDATE CASCADE ON DELETE CASCADE`,
  `ALTER TABLE ONLY expedientes_legacy.tbexpedientessuministradores
    ADD CONSTRAINT fk_tbexpedientestbexpedientessuministradores FOREIGN KEY (idexpediente) REFERENCES expedientes_legacy.tbexpedientes(idexpediente) ON UPDATE CASCADE ON DELETE CASCADE`,
  `ALTER TABLE ONLY expedientes_legacy.tbexpedientessuministradores
    ADD CONSTRAINT fk_tbsuministradorestbexpedientessuministradores FOREIGN KEY (idsuministrador) REFERENCES expedientes_legacy.tbsuministradores(idsuministrador) ON UPDATE CASCADE ON DELETE CASCADE`,
  `ALTER TABLE ONLY lanzadera_legacy.tbusuariosaplicacionespermisos
    ADD CONSTRAINT "fk_{cc570485-919b-4483-817f-22cc7ed23d6e}" FOREIGN KEY (idaplicacion) REFERENCES lanzadera_legacy.tbaplicaciones(idaplicacion) ON UPDATE CASCADE ON DELETE CASCADE`,
  `ALTER TABLE ONLY lanzadera_legacy.tbusuariosaplicacionespermisos
    ADD CONSTRAINT "fk_{d37b534e-7186-4341-95de-c52bb833445f}" FOREIGN KEY (correousuario) REFERENCES lanzadera_legacy.tbusuariosaplicaciones(correousuario) ON UPDATE CASCADE ON DELETE CASCADE`,
];

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const sentencia of DDL) await sql.raw(sentencia).execute(db);
}
