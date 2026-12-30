import { expect } from "@playwright/test";
import type { BibliotecaItem, BibliotecaRespuesta } from "../src/shared/biblioteca.js";
import type { FichaRiesgoRespuesta } from "../src/shared/ficha-riesgo.js";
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
        id: "PM|41",
        idPlan: 41,
        tipo: "PM",
        codigo: "PM01",
        disparador: "Seguimiento semanal de permisos municipales",
        estado: "Activo",
        fechaActivacion: "2026-12-16",
        fechaDesactivacion: null,
        incompleto: false,
        motivoIncompleto: null,
        anexos: 0,
        acciones: [
          {
            id: "PMA|81",
            idAccion: 81,
            tipoPlan: "PM",
            codigo: "AC001",
            descripcion: "Revisar expediente de licencia con ayuntamiento",
            responsable: "Persona Prueba01",
            fechaInicio: "2026-12-16",
            fechaFinPrevista: "2027-01-20",
            fechaFinReal: null,
            esUltimaAccion: true,
            estado: "Activa",
            vencida: false,
            incompleto: false,
            anexos: 0,
          },
        ],
      },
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
        acciones: [
          {
            id: "PCA|91",
            idAccion: 91,
            tipoPlan: "PC",
            codigo: "AC001",
            descripcion: "Activar trazado alternativo de canalización",
            responsable: "Persona Prueba02",
            fechaInicio: null,
            fechaFinPrevista: "2027-01-30",
            fechaFinReal: null,
            esUltimaAccion: true,
            estado: "Planificada",
            vencida: false,
            incompleto: false,
            anexos: 0,
          },
        ],
      },
    ],
    materializaciones: [],
    ncsVinculadas: [],
    anexos: [],
    historico: [{ edicion: 3, fecha: "2026-12-15", estado: "Activo", valoracion: "Alto" }],
  };
}

test(titulo("F401"), async ({ page: p, abrir }) => {
  const ficha = crearFichaBase();
  const opciones = crearOpcionesBase();

  const conectarApi = (puerta: Awaited<ReturnType<typeof abrir>>) => {
    puerta.interceptarApi = (rutaApp, metodo, cuerpo) => {
      if (rutaApp === "/api/gestiones/1/riesgos/101" && metodo === "GET") {
        return { estado: 200, cuerpo: ficha };
      }
      if (rutaApp === "/api/gestiones/1/riesgos/opciones" && metodo === "GET") {
        return { estado: 200, cuerpo: opciones };
      }
      if (rutaApp === "/api/gestiones/1/riesgos/101/aceptacion" && metodo === "POST") {
        const datos = JSON.parse(cuerpo ?? "{}") as { justificacion: string; fecha?: string };
        const fecha = datos.fecha ?? "2026-12-28";
        ficha.riesgo.mitigacion = "Aceptar";
        ficha.riesgo.justificacionAceptacion = datos.justificacion;
        ficha.riesgo.fechaJustificacionAceptacion = fecha;
        ficha.riesgo.fechaMitigacionAceptar = fecha;
        ficha.riesgo.fechaAprobacionAceptacion = null;
        ficha.riesgo.fechaRechazoAceptacion = null;
        ficha.riesgo.estado = "AceptadoSinVisar";
        ficha.riesgo.fechaEstado = fecha;
        return {
          estado: 200,
          cuerpo: {
            idRiesgo: 101,
            idEdicion: 2,
            estado: "AceptadoSinVisar",
            fechaEstado: fecha,
            mitigacion: "Aceptar",
            requierePlanContingencia: true,
            fechaMaxProximaPublicacion: "2027-01-05",
          },
        };
      }
      if (rutaApp === "/api/gestiones/1/riesgos/101/aceptacion/visar" && metodo === "POST") {
        const datos = JSON.parse(cuerpo ?? "{}") as { accion: string; fecha?: string };
        const fecha = datos.fecha ?? "2026-12-29";
        if (datos.accion === "rechazar") {
          ficha.riesgo.fechaRechazoAceptacion = fecha;
          ficha.riesgo.fechaAprobacionAceptacion = null;
          ficha.riesgo.estado = "AceptadoRechazado";
        } else if (datos.accion === "aprobar") {
          ficha.riesgo.fechaAprobacionAceptacion = fecha;
          ficha.riesgo.fechaRechazoAceptacion = null;
          ficha.riesgo.estado = "Aceptado";
          ficha.riesgo.requierePlanContingencia = false;
        } else {
          ficha.riesgo.fechaAprobacionAceptacion = null;
          ficha.riesgo.fechaRechazoAceptacion = null;
          ficha.riesgo.estado = "AceptadoSinVisar";
        }
        return {
          estado: 200,
          cuerpo: {
            idRiesgo: 101,
            idEdicion: 2,
            estado: ficha.riesgo.estado,
            fechaEstado: fecha,
            mitigacion: "Aceptar",
            requierePlanContingencia: ficha.riesgo.requierePlanContingencia,
            fechaMaxProximaPublicacion: "2027-01-05",
          },
        };
      }
      return undefined;
    };
  };

  // 1. Técnico proposes acceptance in FichaRiesgo (and does NOT see Calidad visado buttons).
  const puertaTecnico = await abrir({ permisos: { EsUsuarioTecnico: true } });
  conectarApi(puertaTecnico);
  await p.goto(`${puertaTecnico.url}/riesgos/gestiones/1/riesgos/101`);

  await p.getByRole("button", { name: "Proponer aceptación" }).click();
  await p.getByLabel("Fecha de solicitud *").fill("2026-12-28");
  await p
    .getByLabel("Justificación de aceptación *")
    .fill("Impacto controlado dentro del margen del proyecto.");
  await captura(p, "F401", "-proponer-aceptacion-tecnico");
  await p.getByRole("button", { name: "Enviar propuesta de aceptación" }).click();
  await expect(
    p.getByText("Aceptación del riesgo R001 propuesta correctamente (estado: AceptadoSinVisar)."),
  ).toBeVisible();
  await expect(p.getByRole("button", { name: "Aprobar aceptación" })).toHaveCount(0);

  // 2. Calidad opens FichaRiesgo, rejects, then undoes rejection and approves acceptance.
  const puertaCalidad = await abrir({ permisos: { EsUsuarioCalidad: true } });
  conectarApi(puertaCalidad);
  await p.goto(`${puertaCalidad.url}/riesgos/gestiones/1/riesgos/101`);

  await p.getByRole("button", { name: "Rechazar aceptación" }).click();
  await p.getByRole("button", { name: "Confirmar rechazo" }).click();
  await expect(p.getByText("Aceptación del riesgo R001 rechazada por Calidad.")).toBeVisible();

  await p.getByRole("button", { name: "Quitar rechazo" }).click();
  await p
    .getByRole("alertdialog", { name: /Retirar rechazo/ })
    .getByRole("button", { name: "Quitar rechazo" })
    .click();
  await expect(p.getByText(/vuelve a AceptadoSinVisar/)).toBeVisible();

  await p.getByRole("button", { name: "Aprobar aceptación" }).click();
  await p.getByRole("button", { name: "Confirmar aprobación" }).click();
  await expect(p.getByText("Aceptación del riesgo R001 aprobada por Calidad.")).toBeVisible();
  await expect(p.getByText("Aceptación aprobada")).toBeVisible();
  await captura(p, "F401", "-aceptacion-aprobada-calidad");
});

test(titulo("F402"), async ({ page: p, abrir }) => {
  const bandeja: TareasRespuesta = {
    perfil: "calidad",
    alcance: "mias",
    fechaReferencia: "2026-12-30",
    total: 2,
    urgentes: 0,
    categorias: [
      {
        clave: "RIESGOSACEPTADOSPORVISAR",
        titulo: "Riesgos aceptados por visar",
        explicacion: "Riesgos con estrategia de aceptación pendientes de visado por Calidad.",
        urgente: false,
        total: 1,
        elementos: [
          {
            id: "RIESGOSACEPTADOSPORVISAR:1:2:101",
            idProyecto: 1,
            proyecto: "EXP-PRUEBA-01",
            nombreProyecto: "Proyecto Prueba Uno",
            responsableCalidad: "Persona Prueba03",
            idEdicion: 2,
            edicion: 3,
            idRiesgo: 101,
            codigoRiesgo: "R001",
            idMaterializacion: null,
            fechaReferencia: "2026-12-28",
            diasHastaLimite: null,
            detalle: "Retraso en permisos municipales de zanja",
            tipoDestino: "ficha",
            rutaDestino: "/gestiones/1/riesgos/101",
          },
        ],
      },
      {
        clave: "RIESGOSRETIRADOSPORVISAR",
        titulo: "Riesgos retirados por visar",
        explicacion: "Riesgos con solicitud de retirada pendiente de visado por Calidad.",
        urgente: false,
        total: 1,
        elementos: [
          {
            id: "RIESGOSRETIRADOSPORVISAR:1:2:102",
            idProyecto: 1,
            proyecto: "EXP-PRUEBA-01",
            nombreProyecto: "Proyecto Prueba Uno",
            responsableCalidad: "Persona Prueba03",
            idEdicion: 2,
            edicion: 3,
            idRiesgo: 102,
            codigoRiesgo: "R002",
            idMaterializacion: null,
            fechaReferencia: "2026-12-28",
            diasHastaLimite: null,
            detalle: "Desviación de esfuerzo por cambios de alcance",
            tipoDestino: "ficha",
            rutaDestino: "/gestiones/1/riesgos/102",
          },
        ],
      },
    ],
  };

  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  puerta.interceptarApi = (rutaApp, metodo) => {
    if (rutaApp.startsWith("/api/tareas/resumen") && metodo === "GET") {
      return { estado: 200, cuerpo: { total: bandeja.total, urgentes: 0 } };
    }
    if (rutaApp.startsWith("/api/tareas") && metodo === "GET") {
      return { estado: 200, cuerpo: bandeja };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/101/aceptacion/visar" && metodo === "POST") {
      const cat = bandeja.categorias.find((c) => c.clave === "RIESGOSACEPTADOSPORVISAR");
      if (cat) {
        cat.elementos = [];
        cat.total = 0;
      }
      bandeja.total = bandeja.categorias.reduce((acc, c) => acc + c.total, 0);
      return {
        estado: 200,
        cuerpo: {
          idRiesgo: 101,
          idEdicion: 2,
          estado: "Aceptado",
          fechaEstado: "2026-12-29",
          mitigacion: "Aceptar",
          requierePlanContingencia: false,
          fechaMaxProximaPublicacion: "2027-01-05",
        },
      };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/102/retirada/visar" && metodo === "POST") {
      const cat = bandeja.categorias.find((c) => c.clave === "RIESGOSRETIRADOSPORVISAR");
      if (cat) {
        cat.elementos = [];
        cat.total = 0;
      }
      bandeja.total = bandeja.categorias.reduce((acc, c) => acc + c.total, 0);
      return {
        estado: 200,
        cuerpo: {
          idRiesgo: 102,
          idEdicion: 2,
          estado: "Retirado",
          fechaEstado: "2026-12-29",
          mitigacion: "Mitigar",
          requierePlanContingencia: false,
          accionesCerradas: 2,
          fechaMaxProximaPublicacion: "2027-01-05",
        },
      };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/tareas`);
  await expect(p.getByRole("heading", { name: "Tareas pendientes", level: 1 })).toBeVisible();

  // 1. Visa acceptance directly from /tareas modal.
  const secAcept = p.locator('section[data-categoria="RIESGOSACEPTADOSPORVISAR"]');
  await secAcept.getByRole("button", { name: "Visar…" }).click();
  const modal = p.getByRole("dialog");
  await expect(modal.getByRole("heading", { name: "Visar aceptación de riesgo" })).toBeVisible();
  await captura(p, "F402", "-modal-visar-tareas");
  await modal.getByRole("button", { name: "Aprobar" }).click();
  await expect(
    p.getByText("Aceptación de R001 (EXP-PRUEBA-01) aprobada correctamente."),
  ).toBeVisible();

  // 2. Visa retirement directly from /tareas modal.
  const secRet = p.locator('section[data-categoria="RIESGOSRETIRADOSPORVISAR"]');
  await secRet.getByRole("button", { name: "Visar…" }).click();
  await expect(
    p.getByRole("dialog").getByRole("heading", { name: "Visar retirada de riesgo" }),
  ).toBeVisible();
  await p.getByRole("dialog").getByRole("button", { name: "Aprobar" }).click();
  await expect(
    p.getByText(
      /Retirada de R002 \(EXP-PRUEBA-01\) aprobada correctamente\. \(2 acciones cerradas\)/,
    ),
  ).toBeVisible();
  await expect(p.getByText("No tiene tareas pendientes.")).toBeVisible();
  await captura(p, "F402", "-tareas-actualizadas");
});

test(titulo("F403"), async ({ page: p, abrir }) => {
  const ficha = crearFichaBase();
  const opciones = crearOpcionesBase();
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });

  puerta.interceptarApi = (rutaApp, metodo, cuerpo) => {
    if (rutaApp === "/api/gestiones/1/riesgos/101" && metodo === "GET") {
      return { estado: 200, cuerpo: ficha };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/opciones" && metodo === "GET") {
      return { estado: 200, cuerpo: opciones };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/101/retirada" && metodo === "POST") {
      const datos = JSON.parse(cuerpo ?? "{}") as { fechaRetirado: string; justificacion: string };
      ficha.riesgo.fechaRetirado = datos.fechaRetirado;
      ficha.riesgo.justificacionRetiro = datos.justificacion;
      ficha.riesgo.fechaJustificacionRetiro = datos.fechaRetirado;
      ficha.riesgo.fechaAprobacionRetiro = null;
      ficha.riesgo.fechaRechazoRetiro = null;
      ficha.riesgo.estado = "RetiradoSinVisar";
      ficha.riesgo.retirado = true;
      ficha.riesgo.retiradoSinVisar = true;
      return {
        estado: 200,
        cuerpo: {
          idRiesgo: 101,
          idEdicion: 2,
          estado: "RetiradoSinVisar",
          fechaEstado: datos.fechaRetirado,
          mitigacion: "Mitigar",
          requierePlanContingencia: false,
          fechaMaxProximaPublicacion: "2027-01-05",
        },
      };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/101/retirada/visar" && metodo === "POST") {
      const datos = JSON.parse(cuerpo ?? "{}") as { accion: string; fecha?: string };
      const fecha = datos.fecha ?? "2026-12-29";
      ficha.riesgo.fechaAprobacionRetiro = fecha;
      ficha.riesgo.estado = "Retirado";
      ficha.riesgo.retiradoSinVisar = false;
      for (const plan of ficha.planes) {
        plan.estado = "Finalizado";
        for (const acc of plan.acciones) {
          acc.fechaInicio = acc.fechaInicio ?? fecha;
          acc.fechaFinPrevista = acc.fechaFinPrevista ?? fecha;
          acc.fechaFinReal = fecha;
          acc.estado = "Finalizada";
        }
      }
      return {
        estado: 200,
        cuerpo: {
          idRiesgo: 101,
          idEdicion: 2,
          estado: "Retirado",
          fechaEstado: fecha,
          mitigacion: "Mitigar",
          requierePlanContingencia: false,
          accionesCerradas: 2,
          fechaMaxProximaPublicacion: "2027-01-05",
        },
      };
    }
    if (rutaApp === "/api/gestiones/1/riesgos/101/retirada" && metodo === "DELETE") {
      ficha.riesgo.fechaRetirado = null;
      ficha.riesgo.justificacionRetiro = null;
      ficha.riesgo.fechaJustificacionRetiro = null;
      ficha.riesgo.fechaAprobacionRetiro = null;
      ficha.riesgo.fechaRechazoRetiro = null;
      ficha.riesgo.estado = "Cerrado";
      ficha.riesgo.retirado = false;
      ficha.riesgo.retiradoSinVisar = false;
      return {
        estado: 200,
        cuerpo: {
          idRiesgo: 101,
          idEdicion: 2,
          estado: "Cerrado",
          fechaEstado: "2026-12-29",
          mitigacion: "Mitigar",
          requierePlanContingencia: true,
          fechaMaxProximaPublicacion: "2027-01-05",
        },
      };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/riesgos/101`);

  // 1. Propose retirement.
  await p.getByRole("button", { name: "Proponer retirada" }).click();
  await p.getByLabel("Fecha de retirada *").fill("2026-12-28");
  await p
    .getByLabel("Justificación de retirada *")
    .fill("Licencia municipal concedida definitivamente.");
  await p.getByRole("button", { name: "Enviar propuesta de retirada" }).click();
  await expect(
    p.getByText("Retirada del riesgo R001 propuesta correctamente (estado: RetiradoSinVisar)."),
  ).toBeVisible();

  // 2. Calidad approves retirement (closing 2 open actions).
  await p.getByRole("button", { name: "Aprobar retirada" }).click();
  await expect(
    p.getByText(/se cerrarán automáticamente todas las acciones abiertas/),
  ).toBeVisible();
  await p.getByRole("button", { name: "Confirmar aprobación de retirada" }).click();
  await expect(
    p.getByText(
      /Retirada del riesgo R001 aprobada por Calidad\. Se han cerrado automáticamente 2 acciones abiertas/,
    ),
  ).toBeVisible();
  await captura(p, "F403", "-retirada-aprobada");

  // 3. Re-enable risk (cancel retirement).
  await p.getByRole("button", { name: "Reactivar riesgo" }).click();
  await p.getByRole("button", { name: "Confirmar reactivación" }).click();
  await expect(
    p.getByText("Riesgo R001 reactivado correctamente (estado: Cerrado)."),
  ).toBeVisible();
  await captura(p, "F403", "-riesgo-reactivado");
});

test(titulo("F404"), async ({ page: p, abrir }) => {
  const elementos: BibliotecaItem[] = [
    {
      idRiesgoTipo: 1,
      codigo: "R-PR-01",
      tipo: "Técnico",
      familia: "Suministro",
      descripcion: "Retraso en la entrega de componentes de terceros",
      usuario: "Persona Prueba03",
      fechaAlta: "2026-09-01",
      fechaModificacion: null,
      activo: true,
    },
    {
      idRiesgoTipo: 30,
      codigo: "R-PR-30",
      tipo: "Especial",
      familia: "General",
      descripcion: "Pendiente de retipificación por Calidad",
      usuario: "Persona Prueba03",
      fechaAlta: "2026-09-01",
      fechaModificacion: null,
      activo: true,
    },
  ];
  let siguienteId = 31;

  const respuestaBiblioteca = (): BibliotecaRespuesta => ({
    total: elementos.length,
    familias: Array.from(
      new Set(elementos.map((e) => e.familia).filter(Boolean) as string[]),
    ).sort(),
    elementos: [...elementos],
  });

  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  puerta.interceptarApi = (rutaApp, metodo, cuerpo) => {
    if (rutaApp.startsWith("/api/biblioteca") && metodo === "GET") {
      const mUso = /^\/api\/biblioteca\/(\d+)\/uso$/.exec(rutaApp);
      if (mUso) {
        const id = Number(mUso[1]);
        const item = elementos.find((e) => e.idRiesgoTipo === id);
        return {
          estado: 200,
          cuerpo: {
            idRiesgoTipo: id,
            codigo: item?.codigo ?? `R-PR-${id}`,
            esReservadoRetipificacion: item?.codigo === "R-PR-30",
            usadoEnRiesgos: id === 1 ? 2 : 0,
            proyectos:
              id === 1
                ? [
                    {
                      idProyecto: 1,
                      proyecto: "EXP-PRUEBA-01",
                      nombreProyecto: "Proyecto Prueba Uno",
                      riesgos: 2,
                    },
                  ]
                : [],
          },
        };
      }
      return { estado: 200, cuerpo: respuestaBiblioteca() };
    }
    if (rutaApp === "/api/biblioteca" && metodo === "POST") {
      const datos = JSON.parse(cuerpo ?? "{}") as {
        familia: string;
        tipo?: string | null;
        descripcion: string;
        activo: "Sí" | "No";
      };
      const nuevo: BibliotecaItem = {
        idRiesgoTipo: siguienteId++,
        codigo: "R-PR-31",
        tipo: datos.tipo ?? null,
        familia: datos.familia,
        descripcion: datos.descripcion,
        usuario: "Persona Prueba03",
        fechaAlta: "2026-12-30",
        fechaModificacion: null,
        activo: datos.activo === "Sí",
      };
      elementos.push(nuevo);
      return { estado: 201, cuerpo: nuevo };
    }
    const mId = /^\/api\/biblioteca\/(\d+)$/.exec(rutaApp);
    if (mId && metodo === "PUT") {
      const id = Number(mId[1]);
      const datos = JSON.parse(cuerpo ?? "{}") as {
        familia: string;
        tipo?: string | null;
        descripcion: string;
        activo: "Sí" | "No";
      };
      const item = elementos.find((e) => e.idRiesgoTipo === id);
      if (item) {
        item.familia = datos.familia;
        item.tipo = datos.tipo ?? null;
        item.descripcion = datos.descripcion;
        item.activo = datos.activo === "Sí";
        item.fechaModificacion = "2026-12-30";
      }
      return { estado: 200, cuerpo: item };
    }
    if (mId && metodo === "DELETE") {
      const id = Number(mId[1]);
      const idx = elementos.findIndex((e) => e.idRiesgoTipo === id);
      const [borrado] = idx >= 0 ? elementos.splice(idx, 1) : [];
      return {
        estado: 200,
        cuerpo: { eliminado: true, idRiesgoTipo: id, codigo: borrado?.codigo ?? "R-PR-31" },
      };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/biblioteca`);
  await expect(p.getByRole("heading", { name: "Biblioteca de riesgos", level: 1 })).toBeVisible();

  // Verify R-PR-30 has Edit & Delete disabled.
  const filaRpr30 = p.locator("tbody tr", { hasText: "R-PR-30" });
  await expect(filaRpr30.getByRole("button", { name: "Editar" })).toBeDisabled();
  await expect(filaRpr30.getByRole("button", { name: "Eliminar" })).toBeDisabled();

  // 1. Create a new Biblioteca item (R-PR-31).
  await p.getByRole("button", { name: "Nuevo riesgo tipo" }).click();
  await p.getByLabel("Familia *").fill("Seguridad");
  await p.getByLabel("Tipo (opcional)").fill("Técnico");
  await p.getByLabel("Descripción *").fill("Retraso por auditoría de ciberseguridad externa");
  await captura(p, "F404", "-nuevo-riesgo-biblioteca");
  await p.getByRole("button", { name: "Guardar riesgo tipo" }).click();
  await expect(p.getByText("Riesgo de biblioteca R-PR-31 creado correctamente.")).toBeVisible();

  // 2. Edit the created item.
  const fila31 = p.locator("tbody tr", { hasText: "R-PR-31" });
  await fila31.getByRole("button", { name: "Editar" }).click();
  await p
    .getByLabel("Descripción *")
    .fill("Retraso por auditoría de ciberseguridad externa (actualizado)");
  await p.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(
    p.getByText("Riesgo de biblioteca R-PR-31 actualizado correctamente."),
  ).toBeVisible();

  // 3. Check usage on used item R-PR-01 -> shows projects & disables Delete.
  const fila01 = p.locator("tbody tr", { hasText: "R-PR-01" });
  await fila01.getByRole("button", { name: "Ver uso" }).click();
  await expect(p.getByText(/EXP-PRUEBA-01/)).toBeVisible();
  await expect(fila01.getByRole("button", { name: "Eliminar" })).toBeDisabled();
  await captura(p, "F404", "-uso-biblioteca");

  // 4. Delete unused R-PR-31 with confirmation.
  await fila31.getByRole("button", { name: "Eliminar" }).click();
  await expect(
    p.getByRole("alertdialog", { name: "Confirmar eliminación de riesgo de biblioteca" }),
  ).toBeVisible();
  await p.getByRole("button", { name: "Confirmar eliminación" }).click();
  await expect(p.getByText("Riesgo de biblioteca R-PR-31 eliminado correctamente.")).toBeVisible();
});
