import { expect } from "@playwright/test";
import type { FichaRiesgoRespuesta } from "../src/shared/ficha-riesgo.js";
import type {
  DecisionNcContextoResponse,
  GuardarDecisionNcBody,
} from "../src/shared/materializaciones.js";
import type { OpcionesRiesgoRespuesta } from "../src/shared/riesgos-escritura.js";
import type { TareasRespuesta } from "../src/shared/tareas.js";
import { captura, test, titulo } from "./ayudas.js";

function crearOpcionesBase(): OpcionesRiesgoRespuesta {
  return {
    idProyecto: 1,
    proyecto: "EXP-PRUEBA-01",
    nombreProyecto: "Proyecto Prueba Uno",
    idEdicionActiva: 2,
    edicionActiva: 3,
    esEdicionActiva: true,
    requiereRiesgoDeBiblioteca: true,
    puedeEditar: true,
    puedeCrearOferta: true,
    responsablesAutorizados: ["Persona Prueba01", "Persona Prueba02"],
    suministradoresEdicion: ["Empresa Prueba A"],
    biblioteca: [],
    riesgosMismaEdicion: [
      {
        idRiesgo: 101,
        codigo: "R001",
        codigoUnico: "001R001",
        descripcion: "Retraso en permisos municipales de zanja",
      },
    ],
    matrizValoracion: [],
    areasImpacto: [],
    estrategiasMitigacion: [
      { valor: "Aceptar", explicacion: "Asumir el riesgo sin plan de mitigación" },
      { valor: "Mitigar", explicacion: "Reducir la probabilidad o el impacto" },
      { valor: "Evitar", explicacion: "Eliminar la causa raíz del riesgo" },
      { valor: "Transferir", explicacion: "Trasladar el impacto a un tercero" },
    ],
    totalNoRetirados: 1,
    priorizacionesUsadas: [1],
    riesgosEliminablesIds: [],
    fechaBaseProyecto: "2026-10-01",
  };
}

function crearFichaBase(): FichaRiesgoRespuesta {
  return {
    proyecto: {
      idProyecto: 1,
      proyecto: "EXP-PRUEBA-01",
      nombreProyecto: "Proyecto Prueba Uno",
      codigoDocumento: "GR-EXP-PRUEBA-01",
      cerrado: false,
    },
    edicion: {
      idEdicion: 2,
      edicion: 3,
      publicada: false,
      fechaEdicion: "2026-12-15",
      fechaPublicacion: null,
    },
    riesgo: {
      idRiesgo: 101,
      idEdicion: 2,
      codigo: "R001",
      codigoUnico: "001R001",
      priorizacion: 1,
      origen: "Ejecución",
      codigoBiblioteca: "BIB-001",
      requiereRiesgoBiblioteca: true,
      descripcion: "Retraso en permisos municipales de zanja",
      causaRaiz: "Tramitación concurrente",
      plazo: "Alto",
      calidad: "Medio",
      coste: "Bajo",
      impactoGlobal: "Alto",
      vulnerabilidad: "Medio",
      valoracion: "Alto",
      mitigacion: "Mitigar",
      contingencia: "Definida",
      requierePlanContingencia: true,
      estado: "Activo",
      fechaEstado: "2026-12-15",
      fechaDetectado: "2026-11-10",
      detectadoPor: "Persona Prueba01",
      entidadDetecta: "Persona",
      fechaMaterializado: null,
      fechaRetirado: null,
      fechaCerrado: null,
      fechaMitigacionAceptar: null,
      justificacionAceptacion: null,
      fechaJustificacionAceptacion: null,
      fechaAprobacionAceptacion: null,
      fechaRechazoAceptacion: null,
      justificacionRetiro: null,
      fechaJustificacionRetiro: null,
      fechaAprobacionRetiro: null,
      fechaRechazoRetiro: null,
      esPrincipal: false,
      idRiesgoPrincipal: null,
      riesgoPendienteRetipificacion: false,
      fechaRiesgoParaRetipificar: null,
      fechaRiesgoRetipificado: null,
      esAlto: true,
      retirado: false,
      retiradoSinVisar: false,
      incompleto: false,
      motivoIncompleto: null,
    },
    planes: [
      {
        id: "PC|51",
        idPlan: 51,
        tipo: "PC",
        codigo: "PC01",
        disparador: "Retraso superior a diez días",
        estado: "Planificado",
        fechaActivacion: null,
        fechaDesactivacion: null,
        incompleto: false,
        motivoIncompleto: null,
        anexos: 0,
        acciones: [],
      },
    ],
    materializaciones: [],
    ncsVinculadas: [],
    anexos: [],
    historico: [{ edicion: 3, fecha: "2026-12-15", estado: "Activo", valoracion: "Alto" }],
  };
}

test(titulo("F405"), async ({ page: p, abrir }) => {
  const ficha = crearFichaBase();
  const opciones = crearOpcionesBase();
  let siguienteMatId = 301;

  const puerta = await abrir({ permisos: { EsUsuarioTecnico: true } });
  puerta.interceptarApi = (rutaApp, metodo, cuerpo) => {
    if (rutaApp === "/api/gestiones/1/riesgos/101" && metodo === "GET") {
      return { estado: 200, cuerpo: ficha };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/opciones" && metodo === "GET") {
      return { estado: 200, cuerpo: opciones };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/101/materializaciones" && metodo === "POST") {
      const datos = JSON.parse(cuerpo ?? "{}") as {
        fecha: string;
        idPlanContingencia?: number | null;
      };
      const idMat = siguienteMatId++;
      ficha.riesgo.estado = "Materializado";
      ficha.riesgo.fechaEstado = datos.fecha;
      ficha.riesgo.fechaMaterializado = datos.fecha;
      ficha.riesgo.requierePlanContingencia = true;
      ficha.materializaciones.push({
        id: idMat,
        idEdicion: 2,
        edicion: 3,
        codigoRiesgo: "R001",
        fecha: datos.fecha,
        esMaterializacion: true,
        idNc: null,
        paraNc: false,
        paraNcTexto: null,
        fechaDecision: null,
        estado: "Materializado",
        idPlanContingencia: datos.idPlanContingencia ?? null,
      });
      return {
        estado: 201,
        cuerpo: {
          idMaterializacion: idMat,
          idRiesgo: 101,
          idEdicion: 2,
          codigoRiesgo: "R001",
          estado: "Materializado",
          fechaEstado: datos.fecha,
          fechaMaterializado: datos.fecha,
          esMaterializacion: true,
          idPlanContingencia: datos.idPlanContingencia ?? null,
          requierePlanContingencia: true,
          fechaMaxProximaPublicacion: "2027-01-05",
        },
      };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/101/materializaciones/301" && metodo === "PATCH") {
      const datos = JSON.parse(cuerpo ?? "{}") as {
        fecha: string;
        idPlanContingencia?: number | null;
      };
      const row = ficha.materializaciones.find((m) => m.id === 301);
      if (row) {
        row.fecha = datos.fecha;
        row.idPlanContingencia = datos.idPlanContingencia ?? null;
      }
      ficha.riesgo.fechaMaterializado = datos.fecha;
      ficha.riesgo.fechaEstado = datos.fecha;
      return {
        estado: 200,
        cuerpo: {
          idMaterializacion: 301,
          idRiesgo: 101,
          idEdicion: 2,
          codigoRiesgo: "R001",
          estado: "Materializado",
          fechaEstado: datos.fecha,
          fechaMaterializado: datos.fecha,
          esMaterializacion: true,
          idPlanContingencia: datos.idPlanContingencia ?? null,
          requierePlanContingencia: true,
          fechaMaxProximaPublicacion: "2027-01-05",
        },
      };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/riesgos/101`);
  await expect(p.getByRole("heading", { name: "Materialización del riesgo" })).toBeVisible();

  // 1. Open Materialize modal -> PC01 (id 51) is auto-preselected when there is 1 PC.
  await p.getByRole("button", { name: "Materializar riesgo" }).click();
  const modalMat = p.getByRole("dialog", { name: /Materializar riesgo R001/ });
  await expect(modalMat.getByLabel("Plan de contingencia")).toHaveValue("51");
  await modalMat.getByLabel("Fecha de materialización *").fill("2026-12-20");
  await captura(p, "F405", "-modal-materializar");
  await modalMat.getByRole("button", { name: "Confirmar materialización" }).click();

  await expect(
    p.getByText("Riesgo R001 materializado correctamente con fecha 2026-12-20."),
  ).toBeVisible();
  // Técnico must NOT see Calidad "Decidir NC…" button.
  await expect(p.getByRole("button", { name: "Decidir NC…" })).toHaveCount(0);

  // 2. Edit current materialization (date -> 2026-12-22, PC -> Ninguno).
  await p.getByRole("button", { name: "Editar materialización vigente" }).click();
  const modalEdit = p.getByRole("dialog", { name: /Editar materialización vigente/ });
  await modalEdit.getByLabel("Fecha de materialización *").fill("2026-12-22");
  await modalEdit.getByLabel("Plan de contingencia").selectOption("");
  await modalEdit.getByRole("button", { name: "Guardar cambios" }).click();

  await expect(
    p.getByText("Materialización vigente del riesgo R001 actualizada correctamente."),
  ).toBeVisible();
  await expect(p.locator("article", { hasText: "Materialización del riesgo" })).toContainText(
    "2026-12-22",
  );
  await captura(p, "F405", "-materializacion-actualizada");
});

test(titulo("F406"), async ({ page: p, abrir }) => {
  const ficha = crearFichaBase();
  ficha.riesgo.estado = "Materializado";
  ficha.riesgo.fechaMaterializado = "2026-12-20";
  ficha.riesgo.fechaEstado = "2026-12-20";
  ficha.materializaciones = [
    {
      id: 301,
      idEdicion: 2,
      edicion: 3,
      codigoRiesgo: "R001",
      fecha: "2026-12-20",
      esMaterializacion: true,
      idNc: null,
      paraNc: false,
      paraNcTexto: null,
      fechaDecision: null,
      estado: "Materializado",
      idPlanContingencia: 51,
    },
  ];
  const opciones = crearOpcionesBase();

  const puerta = await abrir({ permisos: { EsUsuarioTecnico: true } });
  puerta.interceptarApi = (rutaApp, metodo) => {
    if (rutaApp === "/api/gestiones/1/riesgos/101" && metodo === "GET") {
      return { estado: 200, cuerpo: ficha };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/opciones" && metodo === "GET") {
      return { estado: 200, cuerpo: opciones };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/101/materializaciones/quitar" && metodo === "POST") {
      ficha.riesgo.estado = "Activo";
      ficha.riesgo.fechaMaterializado = null;
      ficha.riesgo.fechaEstado = "2026-12-29";
      ficha.materializaciones.push({
        id: 302,
        idEdicion: 2,
        edicion: 3,
        codigoRiesgo: "R001",
        fecha: "2026-12-29",
        esMaterializacion: false,
        idNc: null,
        paraNc: false,
        paraNcTexto: null,
        fechaDecision: null,
        estado: "Activo",
        idPlanContingencia: null,
      });
      return {
        estado: 200,
        cuerpo: {
          idMaterializacion: 302,
          idRiesgo: 101,
          idEdicion: 2,
          codigoRiesgo: "R001",
          estado: "Activo",
          fechaEstado: "2026-12-29",
          fechaMaterializado: null,
          esMaterializacion: false,
          idPlanContingencia: null,
          requierePlanContingencia: true,
          fechaMaxProximaPublicacion: "2027-01-05",
        },
      };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/riesgos/101`);
  await p.getByRole("button", { name: "Volver a habilitar riesgo" }).click();
  await expect(
    p.getByRole("alertdialog", { name: "Confirmar habilitación del riesgo" }),
  ).toBeVisible();
  await p.getByRole("button", { name: "Confirmar habilitación" }).click();

  await expect(
    p.getByText("Riesgo R001 habilitado de nuevo correctamente (estado: Activo)."),
  ).toBeVisible();
  const panelMat = p.locator("article", { hasText: "Materialización del riesgo" });
  await expect(panelMat.getByText("Habilitado", { exact: true })).toBeVisible();
  await expect(panelMat.getByRole("button", { name: "Materializar riesgo" })).toBeVisible();
  await captura(p, "F406", "-riesgo-habilitado");
});

test(titulo("F407"), async ({ page: p, abrir }) => {
  const ficha = crearFichaBase();
  ficha.riesgo.estado = "Materializado";
  ficha.riesgo.fechaMaterializado = "2026-12-20";
  ficha.materializaciones = [
    {
      id: 401,
      idEdicion: 2,
      edicion: 3,
      codigoRiesgo: "R001",
      fecha: "2026-12-20",
      esMaterializacion: true,
      idNc: null,
      paraNc: false,
      paraNcTexto: null,
      fechaDecision: null,
      estado: "Materializado",
      idPlanContingencia: 51,
    },
  ];
  const opciones = crearOpcionesBase();

  const contextoDecision: DecisionNcContextoResponse = {
    proyecto: {
      idProyecto: 1,
      proyecto: "EXP-PRUEBA-01",
      nombreProyecto: "Proyecto Prueba Uno",
    },
    riesgo: {
      idRiesgo: 101,
      codigo: "R001",
      descripcion: "Retraso en permisos municipales de zanja",
      estado: "Materializado",
    },
    idInicial: 401,
    materializaciones: [
      {
        id: 401,
        idEdicion: 2,
        edicion: 3,
        codigoRiesgo: "R001",
        fecha: "2026-12-20",
        esMaterializacion: true,
        idPlanContingencia: 51,
        codigoPlanContingencia: "PC01",
        estado: "Materializado",
        idNc: null,
        codigoNc: null,
        paraNc: null,
        fechaDecision: null,
        estadoDecision: "pendiente",
      },
    ],
    ncsDisponibles: [
      {
        idNoConformidad: 701,
        codigo: "NC-PRUEBA-001",
        expediente: "EXP-PRUEBA-01",
        proyecto: "Proyecto Prueba Uno",
        descripcion: "Desviación de plazo por permisos municipales",
        fechaApertura: "2026-12-19",
        estado: "Abierta",
        cerrada: false,
        delMismoProyecto: true,
      },
    ],
  };

  const bandeja: TareasRespuesta = {
    perfil: "calidad",
    alcance: "mias",
    fechaReferencia: "2026-12-30",
    total: 1,
    urgentes: 0,
    categorias: [
      {
        clave: "RIESGOSMATERIALIZADOSPORDECIDIR",
        titulo: "Riesgos materializados por decidir",
        explicacion:
          "Materializaciones registradas en ediciones activas pendientes de decisión de NC.",
        urgente: false,
        total: 1,
        elementos: [
          {
            id: "RIESGOSMATERIALIZADOSPORDECIDIR:1:2:401",
            idProyecto: 1,
            proyecto: "EXP-PRUEBA-01",
            nombreProyecto: "Proyecto Prueba Uno",
            responsableCalidad: "Persona Prueba03",
            idEdicion: 2,
            edicion: 3,
            idRiesgo: 101,
            codigoRiesgo: "R001",
            idMaterializacion: 401,
            fechaReferencia: "2026-12-20",
            diasHastaLimite: null,
            detalle: "Materializado",
            tipoDestino: "ficha",
            rutaDestino: "/gestiones/1/riesgos/101",
          },
        ],
      },
    ],
  };

  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  puerta.interceptarApi = (rutaApp, metodo, cuerpo) => {
    if (rutaApp === "/api/gestiones/1/riesgos/101" && metodo === "GET") {
      return { estado: 200, cuerpo: ficha };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/opciones" && metodo === "GET") {
      return { estado: 200, cuerpo: opciones };
    }
    if (rutaApp.startsWith("/api/tareas/resumen") && metodo === "GET") {
      return { estado: 200, cuerpo: { total: bandeja.total, urgentes: 0 } };
    }
    if (rutaApp.startsWith("/api/tareas") && metodo === "GET") {
      return { estado: 200, cuerpo: bandeja };
    }
    if (
      rutaApp.startsWith("/api/gestiones/1/riesgos/101/materializaciones/decision") &&
      metodo === "GET"
    ) {
      return { estado: 200, cuerpo: contextoDecision };
    }
    if (
      rutaApp === "/api/gestiones/1/riesgos/101/materializaciones/401/decision" &&
      metodo === "PUT"
    ) {
      const body = JSON.parse(cuerpo ?? "{}") as GuardarDecisionNcBody;
      const matCtx = contextoDecision.materializaciones[0];
      const matFicha = ficha.materializaciones[0];
      const cat = bandeja.categorias[0];
      if (body.accion === "no-nc") {
        if (matCtx) {
          matCtx.idNc = null;
          matCtx.codigoNc = null;
          matCtx.paraNc = "No";
          matCtx.fechaDecision = "2026-12-30";
          matCtx.estadoDecision = "no-nc";
        }
        if (matFicha) {
          matFicha.idNc = null;
          matFicha.paraNc = false;
          matFicha.paraNcTexto = "No";
          matFicha.fechaDecision = "2026-12-30";
        }
        if (cat) {
          cat.elementos = [];
          cat.total = 0;
        }
        bandeja.total = 0;
        return {
          estado: 200,
          cuerpo: {
            idMaterializacion: 401,
            idRiesgo: 101,
            idNc: null,
            codigoNc: null,
            paraNc: "No",
            fechaDecision: "2026-12-30",
            estadoDecision: "no-nc",
          },
        };
      }
      if (body.accion === "vincular-nc") {
        if (matCtx) {
          matCtx.idNc = body.idNc;
          matCtx.codigoNc = "NC-PRUEBA-001";
          matCtx.paraNc = "Sí";
          matCtx.fechaDecision = "2026-12-30";
          matCtx.estadoDecision = "vinculada";
        }
        if (matFicha) {
          matFicha.idNc = body.idNc;
          matFicha.paraNc = true;
          matFicha.paraNcTexto = "Sí";
          matFicha.fechaDecision = "2026-12-30";
        }
        if (cat) {
          cat.elementos = [];
          cat.total = 0;
        }
        bandeja.total = 0;
        return {
          estado: 200,
          cuerpo: {
            idMaterializacion: 401,
            idRiesgo: 101,
            idNc: body.idNc,
            codigoNc: "NC-PRUEBA-001",
            paraNc: "Sí",
            fechaDecision: "2026-12-30",
            estadoDecision: "vinculada",
          },
        };
      }
      // revocar — restores materialization 401 to Calidad's pending tasks tray
      if (matCtx) {
        matCtx.idNc = null;
        matCtx.codigoNc = null;
        matCtx.paraNc = null;
        matCtx.fechaDecision = null;
        matCtx.estadoDecision = "pendiente";
      }
      if (matFicha) {
        matFicha.idNc = null;
        matFicha.paraNc = false;
        matFicha.paraNcTexto = null;
        matFicha.fechaDecision = null;
      }
      if (cat) {
        cat.elementos = [
          {
            id: "RIESGOSMATERIALIZADOSPORDECIDIR:1:2:401",
            idProyecto: 1,
            proyecto: "EXP-PRUEBA-01",
            nombreProyecto: "Proyecto Prueba Uno",
            responsableCalidad: "Persona Prueba03",
            idEdicion: 2,
            edicion: 3,
            idRiesgo: 101,
            codigoRiesgo: "R001",
            idMaterializacion: 401,
            fechaReferencia: "2026-12-20",
            diasHastaLimite: null,
            detalle: "Materializado",
            tipoDestino: "ficha",
            rutaDestino: "/gestiones/1/riesgos/101",
          },
        ];
        cat.total = 1;
      }
      bandeja.total = 1;
      return {
        estado: 200,
        cuerpo: {
          idMaterializacion: 401,
          idRiesgo: 101,
          idNc: null,
          codigoNc: null,
          paraNc: null,
          fechaDecision: null,
          estadoDecision: "pendiente",
        },
      };
    }
    return undefined;
  };

  // 1. Open unified DecisionNcModal from FichaRiesgo ("No requiere NC" -> "Vincular NC existente" -> "Revocar decisión").
  await p.goto(`${puerta.url}/riesgos/gestiones/1/riesgos/101`);
  await p.getByRole("button", { name: "Decidir NC…" }).first().click();

  const modal = p.getByRole("dialog", { name: "Decisión de no conformidad" });
  await expect(modal).toBeVisible();
  await expect(
    modal.getByText(/creación de una nueva no conformidad directamente desde Gestión de Riesgos/),
  ).toBeVisible();

  await modal.getByRole("button", { name: "No requiere NC" }).click();
  await expect(modal.getByText(/la materialización #401 no requiere no conformidad/)).toBeVisible();

  await modal.getByLabel("No conformidad existente para vincular").selectOption("701");
  await modal.getByRole("button", { name: "Vincular NC existente" }).click();
  await expect(modal.getByText(/vinculada a NC-PRUEBA-001 \(#701\)/)).toBeVisible();
  await captura(p, "F407", "-modal-decision-nc-ficha");

  await modal.getByRole("button", { name: "Revocar decisión" }).click();
  await expect(modal.getByText(/Decisión revocada para la materialización #401/)).toBeVisible();
  await modal.getByRole("button", { name: "Cerrar" }).click();

  // 2. Open the SAME unified DecisionNcModal from /tareas (RIESGOSMATERIALIZADOSPORDECIDIR) and decide "Vincular NC existente".
  await p.goto(`${puerta.url}/riesgos/tareas`);
  const secMat = p.locator('section[data-categoria="RIESGOSMATERIALIZADOSPORDECIDIR"]');
  await secMat.getByRole("button", { name: "Decidir NC…" }).click();

  const modalTareas = p.getByRole("dialog", { name: "Decisión de no conformidad" });
  await expect(modalTareas).toBeVisible();
  await captura(p, "F407", "-modal-decision-nc-tareas");
  await modalTareas.getByRole("button", { name: "Vincular NC existente" }).click();
  await expect(modalTareas.getByText(/vinculada a NC-PRUEBA-001 \(#701\)/)).toBeVisible();
  await modalTareas.getByRole("button", { name: "Cerrar" }).click();

  await expect(p.getByText("No tiene tareas pendientes.")).toBeVisible();
});
