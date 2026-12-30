import { expect } from "@playwright/test";
import type { ArbolRespuesta } from "../src/shared/arbol.js";
import type { FichaRiesgoRespuesta } from "../src/shared/ficha-riesgo.js";
import type { PriorizacionRespuesta } from "../src/shared/planes-escritura.js";
import type { OpcionesRiesgoRespuesta } from "../src/shared/riesgos-escritura.js";
import { captura, test, titulo } from "./ayudas.js";

function crearOpcionesPlanes(): OpcionesRiesgoRespuesta {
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
      {
        idRiesgo: 102,
        codigo: "R002",
        codigoUnico: "001R002",
        descripcion: "Desviación de esfuerzo por cambios de alcance",
      },
    ],
    matrizValoracion: [],
    areasImpacto: [],
    estrategiasMitigacion: [],
    totalNoRetirados: 2,
    priorizacionesUsadas: [1, 2],
    riesgosEliminablesIds: [],
    fechaBaseProyecto: "2026-10-01",
  };
}

function crearArbolPlanes(): ArbolRespuesta {
  return {
    proyecto: {
      idProyecto: 1,
      idExpediente: 1,
      proyecto: "EXP-PRUEBA-01",
      nombreProyecto: "Proyecto Prueba Uno",
      nombreParaNodo: "EXP-PRUEBA-01 — Proyecto Prueba Uno",
      codigoDocumento: "GR-EXP-PRUEBA-01",
      juridica: "Jurídica Prueba A",
      cliente: "Organismo Prueba",
      responsableCalidad: "Persona Prueba03",
      enUte: false,
      cerrado: false,
      fechaPrevistaCierre: "2027-09-30",
      fechaCierre: null,
      fechaFirmaContrato: "2026-06-01",
    },
    ediciones: [
      {
        idEdicion: 1,
        edicion: 2,
        fechaEdicion: "2026-10-01",
        fechaPublicacion: "2026-10-20",
        publicada: true,
      },
      {
        idEdicion: 2,
        edicion: 3,
        fechaEdicion: "2026-12-15",
        fechaPublicacion: null,
        publicada: false,
      },
    ],
    edicion: {
      id: "ED|2",
      idEdicion: 2,
      edicion: 3,
      publicada: false,
      fechaEdicion: "2026-12-15",
      fechaPublicacion: null,
      fechaMaxProximaPublicacion: "2027-01-15",
      elaborado: "Persona Prueba01",
      revisado: "Persona Prueba03",
      aprobado: "Persona Prueba03",
      entregadoACliente: false,
      comentarios: "Edición 3 activa",
      nombreArchivoInforme: null,
      incompleto: false,
      motivosIncompleto: [],
      anexos: 0,
      suministradores: 1,
      fechaUltimoCambio: "2026-12-29 10:00",
      usuarioUltimoCambio: "prueba01",
    },
    riesgos: [
      {
        id: "R|101",
        idRiesgo: 101,
        codigo: "R001",
        codigoUnico: "001R001",
        descripcion: "Retraso en permisos municipales de zanja",
        causaRaiz: "Tramitación concurrente",
        estado: "Abierto",
        fechaEstado: "2026-12-15",
        priorizacion: 1,
        impactoGlobal: "Alto",
        vulnerabilidad: "Medio",
        valoracion: "Alto",
        plazo: "Alto",
        calidad: "Medio",
        coste: "Bajo",
        mitigacion: "Mitigar",
        contingencia: "Definida",
        requierePlanContingencia: true,
        fechaDetectado: "2026-11-10",
        fechaMaterializado: null,
        detectadoPor: "Persona Prueba01",
        entidadDetecta: "Persona",
        origen: "Ejecución",
        codigoBiblioteca: "BIB-001",
        esAlto: true,
        esPrincipal: false,
        idRiesgoPrincipal: null,
        retirado: false,
        retiradoSinVisar: false,
        incompleto: false,
        motivoIncompleto: null,
        anexos: 0,
        historico: [{ edicion: 3, fecha: "2026-12-15", estado: "Abierto", valoracion: "Alto" }],
        planes: [],
      },
      {
        id: "R|102",
        idRiesgo: 102,
        codigo: "R002",
        codigoUnico: "001R002",
        descripcion: "Desviación de esfuerzo por cambios de alcance",
        causaRaiz: "Requisitos en evolución",
        estado: "Abierto",
        fechaEstado: "2026-12-20",
        priorizacion: 2,
        impactoGlobal: "Medio",
        vulnerabilidad: "Medio",
        valoracion: "Medio",
        plazo: "Medio",
        calidad: "Bajo",
        coste: "Medio",
        mitigacion: "Mitigar",
        contingencia: "No requerida",
        requierePlanContingencia: false,
        fechaDetectado: "2026-12-01",
        fechaMaterializado: null,
        detectadoPor: "Persona Prueba02",
        entidadDetecta: "Persona",
        origen: "Ejecución",
        codigoBiblioteca: "BIB-002",
        esAlto: false,
        esPrincipal: false,
        idRiesgoPrincipal: null,
        retirado: false,
        retiradoSinVisar: false,
        incompleto: false,
        motivoIncompleto: null,
        anexos: 0,
        historico: [{ edicion: 3, fecha: "2026-12-20", estado: "Abierto", valoracion: "Medio" }],
        planes: [],
      },
    ],
    publicabilidad: {
      publicable: true,
      totalIncompletos: 0,
      edicionIncompleta: false,
      riesgosIncompletos: 0,
      planesIncompletos: 0,
    },
    totalAnexosProyecto: 0,
  };
}

function crearFichaPlanes(): FichaRiesgoRespuesta {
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
      estado: "Abierto",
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
        disparador: "Retraso superior a diez días en autorización municipal",
        estado: "SinAcciones",
        fechaActivacion: null,
        fechaDesactivacion: null,
        incompleto: true,
        motivoIncompleto: "El plan de contingencia no tiene acciones registradas.",
        anexos: 0,
        acciones: [],
      },
    ],
    materializaciones: [],
    ncsVinculadas: [],
    anexos: [],
    historico: [{ edicion: 3, fecha: "2026-12-15", estado: "Abierto", valoracion: "Alto" }],
  };
}

function crearPriorizacionBase(): PriorizacionRespuesta {
  return {
    proyecto: {
      idProyecto: 1,
      proyecto: "EXP-PRUEBA-01",
      nombreProyecto: "Proyecto Prueba Uno",
      cerrado: false,
    },
    edicion: {
      idEdicion: 2,
      edicion: 3,
      publicada: false,
      esEdicionActiva: true,
      propuestaEsUltimaEdicion: true,
      fechaEdicion: "2026-12-15",
      fechaPublicacion: null,
    },
    puedeEditar: true,
    totalActivos: 2,
    riesgos: [
      {
        idRiesgo: 101,
        codigo: "R001",
        descripcion: "Retraso en permisos municipales de zanja",
        causaRaiz: "Tramitación concurrente",
        valoracion: "Alto",
        estado: "Abierto",
        priorizacion: null,
        priorizacionEdicionAnterior: 1,
      },
      {
        idRiesgo: 102,
        codigo: "R002",
        descripcion: "Desviación de esfuerzo por cambios de alcance",
        causaRaiz: "Requisitos en evolución",
        valoracion: "Medio",
        estado: "Abierto",
        priorizacion: null,
        priorizacionEdicionAnterior: 2,
      },
    ],
  };
}

test(titulo("F304"), async ({ page: p, abrir }) => {
  const arbol = crearArbolPlanes();
  const ficha = crearFichaPlanes();
  const opciones = crearOpcionesPlanes();
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });

  puerta.interceptarApi = (rutaApp, metodo, cuerpo) => {
    if (rutaApp.startsWith("/api/gestiones/1/arbol") && metodo === "GET") {
      return { estado: 200, cuerpo: arbol };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/opciones" && metodo === "GET") {
      return { estado: 200, cuerpo: opciones };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/101" && metodo === "GET") {
      return { estado: 200, cuerpo: ficha };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/101/planes" && metodo === "POST") {
      const datos = JSON.parse(cuerpo ?? "{}") as {
        tipo: "mitigacion" | "contingencia";
        disparador: string;
      };
      const esPm = datos.tipo === "mitigacion";
      const nuevo = {
        id: esPm ? "PM|41" : "PC|52",
        idPlan: esPm ? 41 : 52,
        tipo: esPm ? ("PM" as const) : ("PC" as const),
        codigo: esPm ? "PM01" : "PC02",
        disparador: datos.disparador,
        estado: "SinAcciones",
        fechaActivacion: null,
        fechaDesactivacion: null,
        incompleto: true,
        motivoIncompleto: "El plan no tiene acciones registradas.",
        anexos: 0,
        acciones: [],
      };
      arbol.riesgos[0]?.planes.push(nuevo);
      ficha.planes.push(nuevo);
      return {
        estado: 201,
        cuerpo: {
          idPlan: nuevo.idPlan,
          idRiesgo: 101,
          idEdicion: 2,
          tipo: datos.tipo,
          codigo: nuevo.codigo,
          disparador: nuevo.disparador,
          estado: nuevo.estado,
          fechaActivacion: null,
          fechaDesactivacion: null,
          fechaMaxProximaPublicacion: "2027-01-15",
        },
      };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/101/planes/mitigacion/41" && metodo === "PUT") {
      const datos = JSON.parse(cuerpo ?? "{}") as { disparador: string };
      const plan = arbol.riesgos[0]?.planes.find((x) => x.idPlan === 41);
      if (plan) plan.disparador = datos.disparador;
      return {
        estado: 200,
        cuerpo: {
          idPlan: 41,
          idRiesgo: 101,
          idEdicion: 2,
          tipo: "mitigacion",
          codigo: "PM01",
          disparador: datos.disparador,
          estado: "SinAcciones",
          fechaActivacion: null,
          fechaDesactivacion: null,
          fechaMaxProximaPublicacion: "2027-01-15",
        },
      };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/101/planes/contingencia/51" && metodo === "DELETE") {
      ficha.planes = ficha.planes.filter((x) => x.idPlan !== 51);
      return {
        estado: 200,
        cuerpo: {
          eliminado: true,
          idPlan: 51,
          idRiesgo: 101,
          idEdicion: 2,
          tipo: "contingencia",
          fechaMaxProximaPublicacion: "2027-01-15",
        },
      };
    }
    return undefined;
  };

  // 1. Create PM plan from Risk Tree inspector and edit it.
  await p.goto(`${puerta.url}/riesgos/gestiones/1/arbol`);
  const vistaArbol = p.getByRole("tree", { name: "Jerarquía de riesgos de la edición" });
  await expect(vistaArbol).toBeVisible();

  await p.getByRole("button", { name: "Nuevo plan de mitigación" }).click();
  await p.getByLabel("Denominación *").fill("Seguimiento semanal de permisos municipales");
  await captura(p, "F304", "-crear-plan-arbol");

  await p.getByRole("button", { name: "Crear plan de mitigación" }).click();
  await expect(p.getByText("Plan PM01 creado correctamente.")).toBeVisible();
  await expect(vistaArbol.locator('.tree-row[data-id="PM|41"]')).toBeVisible();

  // Edit PM01 from Plan Level 3 inspector.
  await p.getByRole("button", { name: "Editar plan" }).click();
  await p.getByLabel("Denominación *").fill("Seguimiento quincenal con ayuntamiento");
  await p.getByRole("button", { name: "Guardar cambios del plan" }).click();
  await expect(p.getByText("Plan PM01 actualizado correctamente.")).toBeVisible();
  await expect(p.getByText("Seguimiento quincenal con ayuntamiento").first()).toBeVisible();

  // 2. Open Risk Sheet and delete PC01 plan with confirmation.
  await p.goto(`${puerta.url}/riesgos/gestiones/1/riesgos/101`);
  await expect(p.getByRole("tab", { name: /Planes de contingencia \(PC\)/ })).toBeVisible();
  await p.getByRole("tab", { name: /Planes de contingencia \(PC\)/ }).click();
  await expect(p.getByRole("heading", { name: /PC01 · Plan de Contingencia/ })).toBeVisible();
  await captura(p, "F304", "-planes-ficha");

  await p.getByRole("button", { name: "Eliminar plan" }).click();
  await expect(p.getByRole("alertdialog", { name: "Confirmar eliminación de plan" })).toBeVisible();
  await p.getByRole("button", { name: "Confirmar eliminación" }).click();
  await expect(p.getByText("Plan PC01 eliminado correctamente.")).toBeVisible();
});

test(titulo("F305"), async ({ page: p, abrir }) => {
  const arbol = crearArbolPlanes();
  arbol.riesgos[0]?.planes.push({
    id: "PM|41",
    idPlan: 41,
    tipo: "PM",
    codigo: "PM01",
    disparador: "Seguimiento semanal de permisos",
    estado: "SinAcciones",
    fechaActivacion: null,
    fechaDesactivacion: null,
    incompleto: true,
    motivoIncompleto: "El plan no tiene acciones registradas.",
    anexos: 0,
    acciones: [],
  });
  const opciones = crearOpcionesPlanes();
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });

  puerta.interceptarApi = (rutaApp, metodo, cuerpo) => {
    if (rutaApp.startsWith("/api/gestiones/1/arbol") && metodo === "GET") {
      return { estado: 200, cuerpo: arbol };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/opciones" && metodo === "GET") {
      return { estado: 200, cuerpo: opciones };
    }
    if (
      rutaApp === "/api/gestiones/1/riesgos/101/planes/mitigacion/41/acciones" &&
      metodo === "POST"
    ) {
      const datos = JSON.parse(cuerpo ?? "{}") as {
        accion: string;
        responsable: string;
        fechaInicio: string | null;
        fechaFinPrevista: string | null;
        fechaFinReal: string | null;
      };
      const plan = arbol.riesgos[0]?.planes[0];
      if (plan) {
        plan.estado = "Activo";
        plan.incompleto = false;
        plan.motivoIncompleto = null;
        plan.fechaActivacion = datos.fechaInicio;
        plan.acciones.push({
          id: "PMA|81",
          idAccion: 81,
          tipoPlan: "PM",
          codigo: "AC001",
          descripcion: datos.accion,
          responsable: datos.responsable,
          fechaInicio: datos.fechaInicio,
          fechaFinPrevista: datos.fechaFinPrevista,
          fechaFinReal: datos.fechaFinReal,
          esUltimaAccion: false,
          estado: "Activa",
          vencida: true,
          incompleto: false,
          anexos: 0,
        });
      }
      return {
        estado: 201,
        cuerpo: {
          idAccion: 81,
          idPlan: 41,
          idRiesgo: 101,
          idEdicion: 2,
          tipo: "mitigacion",
          codigo: "AC001",
          estadoAccion: "Activa",
          estadoPlan: "Activo",
          necesitaReplanificacion: true,
          fechaMaxProximaPublicacion: "2027-01-15",
        },
      };
    }
    if (
      rutaApp === "/api/gestiones/1/riesgos/101/planes/mitigacion/41/acciones/81" &&
      metodo === "PUT"
    ) {
      const datos = JSON.parse(cuerpo ?? "{}") as {
        accion: string;
        responsable: string;
        fechaInicio: string | null;
        fechaFinPrevista: string | null;
        fechaFinReal: string | null;
      };
      const plan = arbol.riesgos[0]?.planes[0];
      const acc = plan?.acciones[0];
      if (plan && acc) {
        acc.descripcion = datos.accion;
        acc.responsable = datos.responsable;
        acc.fechaInicio = datos.fechaInicio;
        acc.fechaFinPrevista = datos.fechaFinPrevista;
        acc.fechaFinReal = datos.fechaFinReal;
        acc.estado = "Finalizada";
        acc.vencida = false;
        plan.estado = "Finalizado";
        plan.fechaDesactivacion = datos.fechaFinReal;
      }
      return {
        estado: 200,
        cuerpo: {
          idAccion: 81,
          idPlan: 41,
          idRiesgo: 101,
          idEdicion: 2,
          tipo: "mitigacion",
          codigo: "AC001",
          estadoAccion: "Finalizada",
          estadoPlan: "Finalizado",
          necesitaReplanificacion: false,
          fechaMaxProximaPublicacion: "2027-01-15",
        },
      };
    }
    if (
      rutaApp === "/api/gestiones/1/riesgos/101/planes/mitigacion/41/acciones/81" &&
      metodo === "DELETE"
    ) {
      const plan = arbol.riesgos[0]?.planes[0];
      if (plan) {
        plan.acciones = [];
        plan.estado = "SinAcciones";
        plan.incompleto = true;
      }
      return {
        estado: 200,
        cuerpo: {
          eliminado: true,
          idAccion: 81,
          idPlan: 41,
          idRiesgo: 101,
          idEdicion: 2,
          tipo: "mitigacion",
          estadoPlan: "SinAcciones",
          fechaMaxProximaPublicacion: "2027-01-15",
        },
      };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/arbol`);
  const vistaArbol = p.getByRole("tree", { name: "Jerarquía de riesgos de la edición" });
  await vistaArbol.locator('.tree-row[data-id="PM|41"]').click();
  await p.getByRole("button", { name: "Nueva acción" }).click();

  await p.getByLabel("Descripción de la acción *").fill("Solicitar informe municipal anticipado");
  await p.getByLabel("Responsable de la acción *").selectOption("Persona Prueba02");

  // Validation guard: fechaInicio without fechaFinPrevista must fail cleanly.
  await p.getByLabel("Fecha de inicio").fill("2026-11-15");
  await p.getByRole("button", { name: "Añadir acción" }).click();
  await expect(
    p.getByText("Si se indica la fecha de inicio, la fecha fin prevista es obligatoria."),
  ).toBeVisible();

  // Past fechaFinPrevista triggers live overdue replanification notice and saves cleanly.
  await p.getByLabel(/Fecha fin prevista/).fill("2026-12-01");
  await expect(p.getByText(/necesita replanificación/i)).toBeVisible();
  await captura(p, "F305", "-accion-validacion-replanificacion");

  await p.getByRole("button", { name: "Añadir acción" }).click();
  await expect(
    p.getByText("Acción AC001 añadida correctamente (estado del plan: Activo)."),
  ).toBeVisible();
  await expect(vistaArbol.locator('.tree-row[data-id="PMA|81"]')).toBeVisible();

  // Edit action from Level 4 inspector -> close with fechaFinReal -> plan Finalizado.
  await p.getByRole("button", { name: "Editar acción" }).click();
  await p.getByLabel("Fecha fin real").fill("2026-12-10");
  await p.getByRole("button", { name: "Guardar cambios de la acción" }).click();
  await expect(
    p.getByText("Acción AC001 actualizada correctamente (estado del plan: Finalizado)."),
  ).toBeVisible();

  // Delete action from Level 4 inspector -> plan reverts to SinAcciones.
  await p.getByRole("button", { name: "Eliminar acción" }).click();
  await expect(
    p.getByRole("alertdialog", { name: "Confirmar eliminación de acción" }),
  ).toBeVisible();
  await p.getByRole("button", { name: "Confirmar eliminación" }).click();
  await expect(
    p.getByText("Acción AC001 eliminada correctamente (estado del plan: SinAcciones)."),
  ).toBeVisible();
});

test(titulo("F306"), async ({ page: p, abrir }) => {
  const arbol = crearArbolPlanes();
  const opciones = crearOpcionesPlanes();
  const prio = crearPriorizacionBase();
  const recibidos: { priorizaciones: { idRiesgo: number; priorizacion: number | null }[] }[] = [];
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });

  puerta.interceptarApi = (rutaApp, metodo, cuerpo) => {
    if (rutaApp.startsWith("/api/gestiones/1/arbol") && metodo === "GET") {
      return { estado: 200, cuerpo: arbol };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/opciones" && metodo === "GET") {
      return { estado: 200, cuerpo: opciones };
    }
    if (rutaApp.startsWith("/api/gestiones/1/priorizacion") && metodo === "GET") {
      return { estado: 200, cuerpo: prio };
    }
    if (rutaApp === "/api/gestiones/1/priorizacion" && metodo === "PUT") {
      const datos = JSON.parse(cuerpo ?? "{}") as {
        priorizaciones: { idRiesgo: number; priorizacion: number | null }[];
      };
      recibidos.push(datos);
      for (const item of datos.priorizaciones) {
        const rp = prio.riesgos.find((r) => r.idRiesgo === item.idRiesgo);
        if (rp) rp.priorizacion = item.priorizacion;
        const ra = arbol.riesgos.find((r) => r.idRiesgo === item.idRiesgo);
        if (ra) ra.priorizacion = item.priorizacion;
      }
      return {
        estado: 200,
        cuerpo: {
          idEdicion: 2,
          actualizados: 2,
          totalActivos: 2,
          fechaMaxProximaPublicacion: "2027-01-15",
        },
      };
    }
    return undefined;
  };

  // Open Risk Tree and navigate to Priorización de riesgos via header link.
  await p.goto(`${puerta.url}/riesgos/gestiones/1/arbol`);
  await p.getByRole("link", { name: "Priorización de riesgos" }).first().click();
  await expect(p.getByRole("heading", { name: "Priorización de riesgos", level: 1 })).toBeVisible();

  // E04-6 closing-mode notice is visible and priorizacion inputs are NOT auto-filled from prior edition.
  await expect(p.getByText(/Edición marcada como última publicación/)).toBeVisible();
  const inputR001 = p.getByLabel("Prioridad para R001");
  const inputR002 = p.getByLabel("Prioridad para R002");
  await expect(inputR001).toHaveValue("");
  await expect(inputR002).toHaveValue("");

  // Duplicate priority is rejected locally before sending PUT.
  await inputR001.fill("1");
  await inputR002.fill("1");
  await p.getByRole("button", { name: "Guardar priorización" }).click();
  await expect(
    p.getByRole("alert").filter({ hasText: /La prioridad 1 está repetida/ }),
  ).toBeVisible();

  // Assign swapped permutation (R002=#1, R001=#2) and save.
  await inputR001.fill("2");
  await inputR002.fill("1");
  await captura(p, "F306", "-tabla-priorizacion");
  await p.getByRole("button", { name: "Guardar priorización" }).click();
  await expect(
    p.getByText("Priorización guardada correctamente (2 riesgos actualizados)."),
  ).toBeVisible();
  expect(recibidos.at(-1)?.priorizaciones).toEqual([
    { idRiesgo: 101, priorizacion: 2 },
    { idRiesgo: 102, priorizacion: 1 },
  ]);

  // Return to tree and confirm R002 now appears first with badge 01.
  await p.getByRole("link", { name: "Volver al árbol" }).click();
  const vistaArbol = p.getByRole("tree", { name: "Jerarquía de riesgos de la edición" });
  const primeraFilaRiesgo = vistaArbol.locator('.tree-row[data-id^="R|"]').first();
  await expect(primeraFilaRiesgo).toHaveAttribute("data-id", "R|102");
  await captura(p, "F306", "-arbol-orden-actualizado");
});
