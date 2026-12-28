import { type Kysely, sql } from "kysely";
import { exigirReplica, MigracionRechazada } from "./migrator.js";
import { ID_APLICACION } from "./nc-proyecto.js";
import { REPARTO_PROPIO, type Reparto } from "./seed-personas.js";

/*
 * Semilla inventada para bases desechables. Los identificadores van a mano, como están las tablas hoy (casi ninguna
 * tiene identidad), y los valores, como los escribe el Access. El estado de cada registro también se escribe a mano:
 * la semilla no lo calcula. Las citas `fichero:línea` son del código del Access.
 */

/** Lo que no se indica (`undefined`) queda con el valor por defecto de la columna. */
type Fila = Record<string, string | number | null | undefined>;
type Tablas = Record<string, Fila[]>;

/** Yes/No numérico del Access. */
const SI = -1;
const NO = 0;

const correo = (usuariored: string) => `${usuariored}@empresa.test`;

const JURIDICAS = ["Jurídica Prueba A", "Jurídica Prueba B"];

type Expediente = {
  id: number;
  codexp: string;
  nemotecnico: string;
  /** Posiciones en `JURIDICAS`. */
  juridicas: number[];
  calidad: { id: number; nombre: string };
  jefe: { id: number; usuariored: string };
};
const expedientesDe = (r: Reparto): [Expediente, Expediente] => [
  {
    id: 1,
    codexp: "EXP-PRUEBA-01",
    nemotecnico: "PRUEBA UNO",
    juridicas: [0],
    calidad: r.calidad1,
    jefe: r.tecnico1,
  },
  {
    id: 2,
    codexp: "EXP-PRUEBA-02",
    nemotecnico: "PRUEBA DOS",
    juridicas: [0, 1],
    calidad: r.calidad2,
    jefe: r.tecnico2,
  },
];

/** Todas las fechas de aquí abajo son días respecto a hoy: negativo, pasado. */
type Tarea = { estado: string; inicio?: number; prevista?: number; fin?: number; notas?: string };
type Accion = { estado: string; tareas: Tarea[] };

/** Requiere control de eficacia; sin `previsto`, todavía sin detallar; con `hecho`, ya hay resultado. */
type Control = { previsto?: number; hecho?: number; conforme?: "Sí" | "No" };

type NcProyecto = {
  id: number;
  estado: string;
  apertura: number;
  /** Si falta, el primero. */
  expediente?: 2;
  acciones?: Accion[];
  /** De las acciones y las tareas; si falta, el jefe de proyecto. */
  responsable?: "tecnico1";
  control?: Control;
  /** Valores que se apartan de lo habitual. */
  otros?: Fila;
};

const cerradaHace = (dias: number): Accion[] => [
  {
    estado: "FINALIZADA",
    tareas: [{ estado: "FINALIZADA", inicio: -dias - 30, prevista: -dias, fin: -dias }],
  },
];
const conFinPrevisto = (prevista: number): Accion[] =>
  // Vence al día siguiente de la fecha prevista, no el mismo día (ARProyecto.cls:143).
  prevista < 0
    ? [
        {
          estado: "PTEREPLANIFICAR",
          tareas: [{ estado: "PTEREPLANIFICAR", inicio: -30, prevista }],
        },
      ]
    : [{ estado: "ACTIVA", tareas: [{ estado: "ACTIVA", inicio: -30, prevista }] }];

const NC_PROYECTO: NcProyecto[] = [
  { id: 1, estado: "REGISTRADA", apertura: -3 },
  {
    id: 2,
    estado: "ACSSINTAREAS",
    apertura: -10,
    acciones: [{ estado: "SINACCIONES", tareas: [] }],
    // Sin tareas pendientes el Access la guarda como cerrada, aunque siga abierta (FuncionesGenerales.bas:3795).
    otros: { cerrada: "Sí" },
  },
  {
    id: 3,
    estado: "PLANIFICADA",
    apertura: -12,
    acciones: [
      { estado: "REGISTRADA", tareas: [{ estado: "REGISTRADA" }, { estado: "REGISTRADA" }] },
    ],
  },
  {
    id: 4,
    estado: "ENEJECUCION",
    apertura: -120,
    acciones: [
      {
        estado: "ACTIVA",
        tareas: [
          { estado: "FINALIZADA", inicio: -110, prevista: -60, fin: -65 },
          { estado: "ACTIVA", inicio: -60, prevista: 30, notas: "Nota de prueba de la tarea 412." },
        ],
      },
      {
        estado: "ACTIVA",
        tareas: [{ estado: "ACTIVA", inicio: -80, prevista: 60 }, { estado: "REGISTRADA" }],
      },
    ],
    control: {},
    otros: { notas: "Nota de prueba de la NC 4.", codigoriesgo: "R001|R002" },
  },
  { id: 5, estado: "ENEJECUCION", apertura: -40, acciones: conFinPrevisto(0) },
  { id: 6, estado: "ENEJECUCION", apertura: -40, acciones: conFinPrevisto(1) },
  {
    id: 7,
    estado: "ENEJECUCIONFUERADEPLAZO",
    apertura: -40,
    acciones: conFinPrevisto(-1),
    otros: { notas: "Nota de prueba de la NC 7." },
  },
  {
    id: 8,
    estado: "Cerrada",
    apertura: -100,
    acciones: cerradaHace(50),
    otros: { codigoriesgo: "R001" },
  },
  {
    id: 9,
    estado: "Cerrada",
    apertura: -200,
    expediente: 2,
    acciones: cerradaHace(120),
    control: { previsto: -60, hecho: -58, conforme: "Sí" },
  },
  {
    id: 10,
    estado: "CERRADAPTECE",
    apertura: -90,
    acciones: cerradaHace(30),
    control: { previsto: 0 },
  },
  {
    id: 11,
    estado: "CERRADAPTECE",
    apertura: -90,
    acciones: cerradaHace(30),
    control: { previsto: 1 },
  },
  { id: 12, estado: "CERRADAPTECE", apertura: -90, acciones: cerradaHace(20), control: {} },
  {
    id: 13,
    estado: "CERRADAPTECECADUCADA",
    apertura: -90,
    expediente: 2,
    acciones: cerradaHace(30),
    control: { previsto: -1 },
  },
  {
    id: 14,
    estado: "CERRADACENOCONFORME",
    apertura: -150,
    acciones: cerradaHace(90),
    control: { previsto: -40, hecho: -39, conforme: "No" },
  },
  {
    id: 15,
    estado: "BORRADA",
    apertura: -45,
    acciones: conFinPrevisto(-5),
    otros: { borrado: SI, motivoborrado: "Alta de prueba duplicada." },
  },
  {
    // Vinculada a la 7 desde otro expediente: copia su estado, sus notas, sus acciones y sus tareas
    // (FuncionesGenerales.bas:2621-2756). El Access no escribe `codigonoconformidadasociada`.
    id: 16,
    estado: "ENEJECUCIONFUERADEPLAZO",
    apertura: -40,
    expediente: 2,
    acciones: conFinPrevisto(-1),
    responsable: "tecnico1",
    otros: { idncasociada: 7, idtipo: 1, notas: "Nota de prueba de la NC 7." },
  },
];

type NcAuditoria = Omit<NcProyecto, "expediente" | "responsable"> & {
  /** Es de una persona de Calidad, las únicas que ofrece el filtro (FuncionesGenerales.bas:2841-2852). */
  deCalidad?: true;
  idauditoria: number;
  tipo: "NC" | "OB" | "OP";
  /** Correlativo dentro de la auditoría y del tipo (Auditoria.cls:46-58). */
  numero: string;
};
const NC_AUDITORIA: NcAuditoria[] = [
  {
    id: 1,
    idauditoria: 1,
    tipo: "NC",
    numero: "1",
    estado: "ENEJECUCION",
    apertura: -190,
    acciones: [
      {
        estado: "ACTIVA",
        tareas: [
          { estado: "FINALIZADA", inicio: -180, prevista: -90, fin: -95 },
          { estado: "ACTIVA", inicio: -90, prevista: 20 },
        ],
      },
    ],
    otros: { notas: "Nota de prueba de la NC de auditoría 1." },
  },
  {
    id: 2,
    idauditoria: 1,
    tipo: "OB",
    numero: "1",
    estado: "Cerrada",
    apertura: -190,
    deCalidad: true,
    otros: {
      requiereaccioncorrectiva: "No",
      motivonoaccioncorrectiva: "Motivo de prueba.",
      cerrada: "Sí",
    },
  },
  { id: 3, idauditoria: 1, tipo: "OP", numero: "1", estado: "REGISTRADA", apertura: -190 },
  {
    id: 4,
    idauditoria: 2,
    tipo: "NC",
    numero: "1",
    estado: "Cerrada",
    apertura: -95,
    acciones: cerradaHace(50),
    control: { previsto: -20, hecho: -20, conforme: "Sí" },
  },
  {
    id: 5,
    idauditoria: 2,
    tipo: "OB",
    numero: "1",
    estado: "ENEJECUCIONFUERADEPLAZO",
    apertura: -95,
    acciones: conFinPrevisto(-1),
  },
];

/** El menor o el mayor de los días indicados; nada si no hay ninguno. */
const extremo = (elegir: typeof Math.max, xs: (number | undefined)[]) => {
  const dias = xs.filter((x) => x !== undefined);
  return dias.length ? elegir(...dias) : undefined;
};

/** Las filas de cada tabla, en el orden de sus claves ajenas. `hoy` es una fecha AAAA-MM-DD. */
export function generarDatos(hoy: string, reparto: Reparto = REPARTO_PROPIO): Tablas {
  const [expediente1, expediente2] = expedientesDe(reparto);
  const base = Date.parse(`${hoy}T00:00:00Z`);
  const dia = (n: number) => new Date(base + n * 86_400_000).toISOString().slice(0, 10);
  const diaONulo = (n: number | undefined) => (n === undefined ? null : dia(n));

  /** Acción `<NC><n>` y tarea `<acción><n>`: la segunda tarea de la primera acción de la NC 4 es la 412. */
  const filasDeAcciones = (
    nc: Pick<NcProyecto, "id" | "apertura" | "acciones">,
    claveNc: "idnoconformidad" | "id",
    responsable: string,
  ) => {
    const acciones = (nc.acciones ?? []).map(({ estado, tareas }, i) => ({
      idaccioncorrectiva: nc.id * 10 + i + 1,
      [claveNc]: nc.id,
      naccion: i + 1,
      accioncorrectiva: `Acción correctiva de prueba ${i + 1}`,
      fechaaccioncorrectiva: dia(nc.apertura),
      estado,
      fechainicialminima: diaONulo(
        extremo(
          Math.min,
          tareas.map((t) => t.inicio),
        ),
      ),
      fechafinprevistaultima: diaONulo(
        extremo(
          Math.max,
          tareas.map((t) => t.prevista),
        ),
      ),
      fechafinalultima: diaONulo(
        extremo(
          Math.max,
          tareas.map((t) => t.fin),
        ),
      ),
      responsable,
    }));
    const tareas = (nc.acciones ?? []).flatMap((accion, i) =>
      accion.tareas.map((t, j) => ({
        idaccionrealizada: (nc.id * 10 + i + 1) * 10 + j + 1,
        idaccioncorrectiva: nc.id * 10 + i + 1,
        naccion: j + 1,
        accionrealizada: `Tarea de prueba ${j + 1}`,
        // El Access la iguala al fin real y la vacía si no lo hay (ARProyectoOperaciones.cls:240-247).
        fechaaccionrealizada: diaONulo(t.fin),
        fechainicio: diaONulo(t.inicio),
        fechafinprevista: diaONulo(t.prevista),
        fechafinreal: diaONulo(t.fin),
        estado: t.estado,
        notas: t.notas,
        responsable,
      })),
    );
    return { acciones, tareas };
  };

  /** Lo que las NC de proyecto y las de auditoría guardan igual. */
  const comunesDeNc = ({ acciones, apertura, control }: Omit<NcProyecto, "id">): Fila => {
    const tareas = (acciones ?? []).flatMap((a) => a.tareas);
    const abierta = tareas.some((t) => t.fin === undefined);
    return {
      fechaapertura: dia(apertura),
      fprevcierre: diaONulo(
        extremo(
          Math.max,
          tareas.map((t) => t.prevista),
        ),
      ),
      fechacierre: abierta
        ? null
        : diaONulo(
            extremo(
              Math.max,
              tareas.map((t) => t.fin),
            ),
          ),
      cerrada: tareas.length === 0 ? null : abierta ? "No" : "Sí",
      borrado: NO,
      requierecontroleficacia: control ? "Sí" : "No",
      motivonorequierecontroleficacia: control ? null : "Motivo de prueba.",
      controleficacia: control?.previsto === undefined ? null : "Control de eficacia de prueba.",
      fechaprevistacontroleficacia: diaONulo(control?.previsto),
      fechacontroleficacia: diaONulo(control?.hecho),
      resultadocontroleficacia: control?.conforme ? "Resultado de prueba." : null,
      conformecontroleficacia: control?.conforme ?? null,
    };
  };

  const deProyecto = NC_PROYECTO.map((nc) => {
    const expediente = nc.expediente ? expediente2 : expediente1;
    const juridica = expediente.juridicas.map((j) => JURIDICAS[j]).join("|");
    return {
      fila: {
        idnoconformidad: nc.id,
        codigonoconformidad: `NC${String(nc.id).padStart(4, "0")}`,
        esnoconformidad: SI,
        requiereacr: SI,
        idexpediente: expediente.id,
        codexp: expediente.codexp,
        expediente: expediente.codexp,
        nemotecnico: expediente.nemotecnico,
        juridica,
        juridicaexp: juridica,
        // Calidad se guarda por su nombre, y el técnico, por su usuario de red (constructor.bas:4053-4055).
        responsablecalidad: expediente.calidad.nombre,
        responsabletelefonica: expediente.jefe.usuariored,
        descripcion: `Descripción de prueba de la NC ${nc.id}.`,
        causa: "Causa de prueba.",
        causayanalisraiz: "Causa de prueba.",
        idtipo: nc.id % 2 === 0 ? 2 : 1,
        // Las dos listas son fijas en la ficha (Form_FormNCProyectoGeneral.form.txt:1214 y 1656).
        entidadresponsable: "Telefónica",
        detectadopor: nc.id % 2 === 0 ? "RAC" : "Cliente",
        estado: nc.estado,
        ...comunesDeNc(nc),
        ...nc.otros,
      } as Fila,
      ...filasDeAcciones(
        nc,
        "idnoconformidad",
        (nc.responsable ? reparto.tecnico1 : expediente.jefe).usuariored,
      ),
    };
  });

  const deAuditoria = NC_AUDITORIA.map((nc) => {
    // En auditoría el responsable se guarda por su nombre (NCAuditoria.cls:24).
    // Con la lista de la Lanzadera, todas de Calidad: un técnico no entra en auditorías y no vería las suyas.
    const deCalidad = nc.id % 2 === 0 ? reparto.calidad1 : reparto.calidad2;
    const responsable = (
      nc.deCalidad ? reparto.calidad1 : reparto === REPARTO_PROPIO ? reparto.tecnico2 : deCalidad
    ).nombre;
    const comunes = comunesDeNc(nc);
    if (nc.otros?.requiereaccioncorrectiva === "No") {
      // Se cierra el día en que se abre (NCaUDITORIAOperaciones.cls:165-173).
      comunes.fprevcierre = comunes.fechaapertura ?? null;
      comunes.fechacierre = comunes.fechaapertura ?? null;
    }
    return {
      fila: {
        id: nc.id,
        idauditoria: nc.idauditoria,
        tipo: nc.tipo,
        numero: nc.numero,
        descripcion: `Descripción de prueba de la NC de auditoría ${nc.id}.`,
        causaraiz: "Causa de prueba.",
        puntonorma: "Punto de prueba 1",
        responsableimplantacion: responsable,
        requiereaccioncorrectiva: "Sí",
        estado: nc.estado,
        ...comunes,
        ...nc.otros,
      } as Fila,
      ...filasDeAcciones(nc, "id", responsable),
    };
  });

  return {
    "lanzadera_legacy.tbaplicaciones": [
      { idaplicacion: ID_APLICACION, nombreaplicacion: "No Conformidades", nombrecorto: "NC" },
    ],
    "lanzadera_legacy.tbusuariosaplicaciones": reparto.usuarios.map(
      ({ id, usuariored, nombre }) => ({
        id,
        correousuario: correo(usuariored),
        usuariored,
        nombre,
        activado: SI,
        permisosasignados: SI,
        esadministrador: "No",
        fechaalta: dia(-400),
      }),
    ),
    "lanzadera_legacy.tbusuariosaplicacionespermisos": reparto.usuarios.map(
      ({ usuariored, rol }) => ({
        correousuario: correo(usuariored),
        idaplicacion: ID_APLICACION,
        esusuarioadministrador: "No",
        esusuariocalidad: "No",
        esusuarioeconomia: "No",
        esusuariosecretaria: "No",
        esusuariotecnico: "No",
        esusuariosinacceso: "No",
        esusuariocalidadavisos: "No",
        [rol]: "Sí",
      }),
    ),
    "expedientes_legacy.tbexpedientes": [expediente1, expediente2].map((e) => ({
      idexpediente: e.id,
      codexp: e.codexp,
      nemotecnico: e.nemotecnico,
      titulo: `Expediente de prueba ${e.id}`,
      idresponsablecalidad: e.calidad.id,
      esexpediente: "Sí",
      esam: "No",
      eslote: "No",
      fechacreacion: dia(-400),
    })),
    "expedientes_legacy.tbjuridicas": JURIDICAS.map((juridica, i) => ({
      idjuridica: i + 1,
      juridica,
    })),
    "expedientes_legacy.tbexpedientesjuridicas": [expediente1, expediente2].flatMap((e) =>
      e.juridicas.map((j, i) => ({
        idexpedientejuridica: e.id * 10 + i + 1,
        idexpediente: e.id,
        idjuridica: j + 1,
        contratistaprincipal: i === 0 ? "Sí" : "No",
      })),
    ),
    "expedientes_legacy.tbexpedientesresponsables": [expediente1, expediente2].flatMap((e) =>
      [...new Set([reparto.tecnico1, reparto.tecnico2])].map(({ id }, i) => ({
        idexpedienteresponsable: e.id * 10 + i + 1,
        idexpediente: e.id,
        idusuario: id,
        // El jefe de proyecto es el responsable con «Sí» (Expediente.cls:309).
        esjefeproyecto: id === e.jefe.id ? "Sí" : "No",
        correosiempre: "No",
      })),
    ),
    "gestion_riesgos_legacy.tbproyectos": [
      {
        idproyecto: 1,
        idexpediente: expediente1.id,
        proyecto: expediente1.codexp,
        nombreproyecto: "Proyecto de prueba 1",
      },
    ],
    // El Access ofrece los riesgos de la última edición (constructor.bas:3012-3024).
    "gestion_riesgos_legacy.tbproyectosediciones": [
      { idedicion: 1, idproyecto: 1, edicion: 1, fechaedicion: dia(-300) },
      { idedicion: 2, idproyecto: 1, edicion: 2, fechaedicion: dia(-150) },
    ],
    "gestion_riesgos_legacy.tbriesgos": [
      { idriesgo: 1, idedicion: 1, codigoriesgo: "R001", codigounico: "PRUEBA-01-R001" },
      { idriesgo: 2, idedicion: 2, codigoriesgo: "R001", codigounico: "PRUEBA-01-R001" },
      { idriesgo: 3, idedicion: 2, codigoriesgo: "R002", codigounico: "PRUEBA-01-R002" },
    ].map((r) => ({
      ...r,
      descripcion: `Riesgo de prueba ${r.codigoriesgo}`,
      fechadetectado: dia(-300),
    })),
    "noconformidades_legacy.tbtiposncproyectos": [
      { idtipo: 1, tipologia: "Tipo de prueba 1" },
      { idtipo: 2, tipologia: "Tipo de prueba 2" },
    ],
    "noconformidades_legacy.tbauxpuntonorma": [{ puntonorma: "Punto de prueba 1" }],
    "noconformidades_legacy.tbnoconformidades": deProyecto.map((nc) => nc.fila),
    "noconformidades_legacy.tbncaccioncorrectivas": deProyecto.flatMap((nc) => nc.acciones),
    "noconformidades_legacy.tbncaccionesrealizadas": deProyecto.flatMap((nc) => nc.tareas),
    // La tarea 421, replanificada dos veces; solo la segunda retrasa el fin de toda la NC
    // (ReplanificacionesProyectoOperaciones.cls:149-196).
    "noconformidades_legacy.tbreplanificacionesproyecto": [
      { id: 1, el: -45, de: -40, a: -5, maximoAntes: 30, maximoDespues: 30, aumento: NO },
      { id: 2, el: -10, de: -5, a: 60, maximoAntes: 30, maximoDespues: 60, aumento: SI },
    ].map((r) => ({
      idreplanificacion: r.id,
      idnoconformidad: 4,
      idaccionrealizada: 421,
      fechareprogramacion: dia(r.el),
      fechaprevistaalinicio: dia(r.de),
      fechaprevistareplanificada: dia(r.a),
      maxglobalantesreplanificacion: dia(r.maximoAntes),
      maxglobaldespuesreplanificacion: dia(r.maximoDespues),
      esaumentomaxglobal: r.aumento,
      observaciones: "Replanificación de prueba.",
    })),
    // Solo los datos: los ficheros no existen. El de una tarea no lleva `idnoconformidad`
    // (DocumentoProyectoOperaciones.cls:226-238); los nombres, como DocumentoProyecto.cls:219 y 266.
    "noconformidades_legacy.tbncdocumentos": [
      {
        iddocumento: 1,
        idnoconformidad: 4,
        idnoconformidadresultante: 4,
        documento: "Documento de prueba 1",
        nombreanexo: "NC0004_01.pdf",
      },
      {
        iddocumento: 2,
        idaccionrealizada: 411,
        idnoconformidadresultante: 4,
        documento: "Documento de prueba 2",
        nombreanexo: "NC0004_AR0411_01.pdf",
      },
      {
        iddocumento: 3,
        idnoconformidad: 8,
        idnoconformidadresultante: 8,
        documento: "Documento de prueba 3",
        nombreanexo: "NC0008_01.pdf",
      },
    ],
    // Las líneas van separadas como las escribe el Access (LogNCProyecto.cls:131-154).
    "noconformidades_legacy.tblog": [
      { idlog: 101, idnc: 7, el: -40, titulo: "Alta de prueba", linea: "Dato uno\r\nDato dos" },
      { idlog: 102, idnc: 7, el: -20, titulo: "Cambio de prueba", linea: null },
      { idlog: 103, idac: 71, el: -30, titulo: "Alta de la acción de prueba", linea: null },
      { idlog: 104, idar: 711, el: -30, titulo: "Alta de la tarea de prueba", linea: "Dato tres" },
    ].map(({ el, ...l }) => ({
      ...{ idnc: null, idac: null, idar: null },
      ...l,
      fecha: `${dia(el)}T09:30:00`,
      usuario: reparto.calidad1.usuariored,
    })),
    // «Sí» y la misma fecha dos veces, como RiesgoRepositorio.bas:125-129.
    "gestion_riesgos_legacy.tbriesgosnc": [
      { id: 1, idnc: 4, idriesgo: 2, el: -118 },
      { id: 2, idnc: 4, idriesgo: 3, el: -118 },
      { id: 3, idnc: 8, idriesgo: 2, el: -98 },
    ].map(({ el, ...r }) => ({
      ...r,
      fecharegistro: dia(el),
      paranc: "Sí",
      fechadecison: dia(el),
    })),
    "noconformidades_legacy.tbauditorias": [
      { idauditoria: 1, tipo: "Interna", fechainicio: dia(-200), fechafin: dia(-195) },
      { idauditoria: 2, tipo: "Externa", fechainicio: dia(-100), fechafin: dia(-97) },
    ],
    "noconformidades_legacy.tbnoconformidadesauditoria": deAuditoria.map((nc) => nc.fila),
    "noconformidades_legacy.tbncauditoriaaccioncorrectivas": deAuditoria.flatMap((n) => n.acciones),
    "noconformidades_legacy.tbncauditoriaaccionesrealizadas": deAuditoria.flatMap((n) => n.tareas),
    "noconformidades_legacy.tbreplanificacionesauditoria": [
      {
        idreplanificacion: 1,
        idnoconformidad: 1,
        idaccionrealizada: 112,
        fechareprogramacion: dia(-35),
        fechaprevistaalinicio: dia(-30),
        fechaprevistareplanificada: dia(20),
        observaciones: "Replanificación de prueba.",
      },
    ],
    // Uno de la auditoría, uno de una NC y uno de una tarea (DocumentoAuditoria.cls:435, 495 y 535).
    "noconformidades_legacy.tbdocumentosauditorias": [
      { iddocumento: 1, idauditoria: 1, nombreanexo: "AU_01.pdf" },
      { iddocumento: 2, idnoconformidad: 1, nombreanexo: "NC01_01.pdf" },
      { iddocumento: 3, idaccionrealizada: 111, nombreanexo: "AR01_01.pdf" },
    ].map((d) => ({
      ...d,
      idauditoriaresultante: 1,
      documento: `Documento de prueba ${d.iddocumento}`,
    })),
  };
}

/** Ya se sembró: están sus no conformidades de proyecto, a las que la web nunca quita la fila ni cambia el código. */
async function yaSembrada(db: Kysely<unknown>, datos: Tablas): Promise<boolean> {
  const { rows } = await sql<{ clave: string }>`
    SELECT idnoconformidad || ' ' || codigonoconformidad AS clave
    FROM noconformidades_legacy.tbnoconformidades`.execute(db);
  const hay = new Set(rows.map((f) => f.clave));
  return (datos["noconformidades_legacy.tbnoconformidades"] ?? []).every((f) =>
    hay.has(`${f.idnoconformidad} ${f.codigonoconformidad}`),
  );
}

/** Hay alguna que no puso la semilla: se reconocen por su identificador y su descripción o su código. */
async function hayAjenas(db: Kysely<unknown>, datos: Tablas): Promise<boolean> {
  const clave = (fila: Fila | undefined) => `${fila?.id} ${fila?.marca}`;
  const propias = (tabla: string, id: string, marca: string) =>
    new Set((datos[tabla] ?? []).map((f) => clave({ id: f[id], marca: f[marca] })));
  for (const [tabla, id, marca] of [
    ["noconformidades_legacy.tbnoconformidades", "idnoconformidad", "codigonoconformidad"],
    ["noconformidades_legacy.tbnoconformidadesauditoria", "id", "numero"],
  ] as const) {
    const suyas = propias(tabla, id, marca);
    const { rows } = await sql<Fila>`
      SELECT ${sql.ref(id)} AS id, ${sql.ref(marca)} AS marca FROM ${sql.table(tabla)}`.execute(db);
    if (rows.some((fila) => !suyas.has(clave(fila)))) return true;
  }
  return false;
}

/** La semilla escribe los identificadores a mano: el contador de cada tabla se deja por encima, y nunca baja. */
async function adelantarContadores(db: Kysely<unknown>): Promise<void> {
  const { rows } = await sql<{ tabla: string; columna: string; contador: string }>`
    SELECT c.table_schema || '.' || c.table_name AS tabla, c.column_name AS columna,
      pg_get_serial_sequence(c.table_schema || '.' || c.table_name, c.column_name) AS contador
    FROM information_schema.columns c
    WHERE c.table_schema = 'noconformidades_legacy' AND c.is_identity = 'YES'`.execute(db);
  for (const { tabla, columna, contador } of rows) {
    await sql`SELECT setval(${contador}::regclass, max(${sql.ref(columna)}))
      FROM ${sql.table(tabla)}
      HAVING max(${sql.ref(columna)}) >= (
        SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM ${sql.table(contador)})`.execute(
      db,
    );
  }
}

/**
 * Siembra en una sola transacción. Una fila que ya existe se deja como está. Repetirla solo añade personas: lo demás
 * puede haberlo cambiado o eliminado alguien. Se niega si no es suya y hay no conformidades: no son inventadas.
 */
export async function sembrar(
  db: Kysely<unknown>,
  hoy: string,
  reparto: Reparto = REPARTO_PROPIO,
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    await exigirReplica(trx);
    const datos = generarDatos(hoy, reparto);
    const soloPersonas = await yaSembrada(trx, datos);
    if (!soloPersonas && (await hayAjenas(trx, datos))) {
      throw new MigracionRechazada(
        "En esta base hay no conformidades que no ha puesto la semilla: no se ejecuta aquí.",
      );
    }
    for (const [tabla, filas] of Object.entries(datos)) {
      if (soloPersonas && !tabla.startsWith("lanzadera_legacy.")) continue;
      await trx
        .withTables<Record<string, Fila>>()
        .insertInto(tabla)
        .values(filas)
        .onConflict((c) => c.doNothing())
        .execute();
    }
    await adelantarContadores(trx);
  });
}
