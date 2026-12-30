import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import type { FichaRiesgoRespuesta } from "../shared/ficha-riesgo";
import type { Me } from "../shared/me";
import {
  buscarValoracionEnMatriz,
  CODIGO_BIBLIOTECA_RETIPIFICAR,
  calcularImpactoGlobal,
  calcularRequierePlanContingencia,
  type EntidadDetecta,
  NIVELES_IMPACTO,
  type NivelImpacto,
  type OpcionesRiesgoRespuesta,
  ORIGENES_RIESGO,
  type OrigenRiesgo,
  type RiesgoMutadoResponse,
} from "../shared/riesgos-escritura";
import { actualizarRiesgo, crearRiesgo, ErrorApi, fetchOpcionesRiesgo } from "./api";

type PestanaRiesgo = "definicion" | "valoracion" | "mitigacion";

const PESTANAS: readonly { id: PestanaRiesgo; etiqueta: string }[] = [
  { id: "definicion", etiqueta: "1. Definición" },
  { id: "valoracion", etiqueta: "2. Valoración" },
  { id: "mitigacion", etiqueta: "3. Mitigación y contingencia" },
];

const CONTINGENCIAS_POSIBLES = ["No requerida", "Pendiente", "Definida", "Activada"] as const;

const DESCRIPCION_VULNERABILIDAD: Readonly<Record<NivelImpacto, string>> = {
  "Muy Bajo": "Probabilidad hasta el 25 %",
  Bajo: "Probabilidad entre el 25 % y el 45 %",
  Medio: "Probabilidad entre el 45 % y el 65 %",
  Alto: "Probabilidad entre el 65 % y el 85 %",
  "Muy Alto": "Probabilidad superior al 85 %",
};

type EstadoFormulario = {
  codRiesgoBiblioteca: string;
  descripcion: string;
  causaRaiz: string;
  fechaDetectado: string;
  entidadDetecta: EntidadDetecta;
  detectadoPor: string;
  origen: OrigenRiesgo;
  idRiesgoPrincipal: string;
  priorizacion: string;
  plazo: NivelImpacto;
  coste: NivelImpacto;
  calidad: NivelImpacto;
  vulnerabilidad: NivelImpacto;
  mitigacion: string;
  contingencia: string;
};

function fechaHoyIso(): string {
  const ahora = new Date();
  const y = ahora.getFullYear();
  const m = String(ahora.getMonth() + 1).padStart(2, "0");
  const d = String(ahora.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function esNivelValido(v: string | null | undefined): v is NivelImpacto {
  return NIVELES_IMPACTO.includes(v as NivelImpacto);
}

function esOrigenValido(v: string | null | undefined): v is OrigenRiesgo {
  return ORIGENES_RIESGO.includes(v as OrigenRiesgo);
}

function esEntidadValida(v: string | null | undefined): v is EntidadDetecta {
  return v === "Persona" || v === "Empresa";
}

function esCodigoRetip(codigo: string): boolean {
  return codigo.trim().toUpperCase() === CODIGO_BIBLIOTECA_RETIPIFICAR;
}

function estadoInicialFormulario(
  opciones: OpcionesRiesgoRespuesta,
  riesgo?: FichaRiesgoRespuesta["riesgo"],
): EstadoFormulario {
  if (riesgo) {
    const entidadInicial: EntidadDetecta = esEntidadValida(riesgo.entidadDetecta)
      ? riesgo.entidadDetecta
      : opciones.suministradoresEdicion.some(
            (s) => s.toLowerCase() === (riesgo.detectadoPor ?? "").trim().toLowerCase(),
          )
        ? "Empresa"
        : "Persona";

    return {
      codRiesgoBiblioteca: riesgo.codigoBiblioteca ?? "",
      descripcion: riesgo.descripcion ?? "",
      causaRaiz: riesgo.causaRaiz ?? "",
      fechaDetectado: riesgo.fechaDetectado ?? fechaHoyIso(),
      entidadDetecta: entidadInicial,
      detectadoPor:
        riesgo.detectadoPor ??
        (entidadInicial === "Persona"
          ? (opciones.responsablesAutorizados[0] ?? "")
          : (opciones.suministradoresEdicion[0] ?? "")),
      origen: esOrigenValido(riesgo.origen) ? riesgo.origen : "Ejecución",
      idRiesgoPrincipal: riesgo.idRiesgoPrincipal != null ? String(riesgo.idRiesgoPrincipal) : "",
      priorizacion: riesgo.priorizacion != null ? String(riesgo.priorizacion) : "",
      plazo: esNivelValido(riesgo.plazo) ? riesgo.plazo : "Medio",
      coste: esNivelValido(riesgo.coste) ? riesgo.coste : "Medio",
      calidad: esNivelValido(riesgo.calidad) ? riesgo.calidad : "Medio",
      vulnerabilidad: esNivelValido(riesgo.vulnerabilidad) ? riesgo.vulnerabilidad : "Medio",
      mitigacion: riesgo.mitigacion ?? opciones.estrategiasMitigacion[0]?.valor ?? "Mitigar",
      contingencia: riesgo.contingencia ?? "",
    };
  }

  const entidadDefecto: EntidadDetecta =
    opciones.responsablesAutorizados.length > 0 || opciones.suministradoresEdicion.length === 0
      ? "Persona"
      : "Empresa";

  return {
    codRiesgoBiblioteca: "",
    descripcion: "",
    causaRaiz: "",
    fechaDetectado: fechaHoyIso(),
    entidadDetecta: entidadDefecto,
    detectadoPor:
      entidadDefecto === "Persona"
        ? (opciones.responsablesAutorizados[0] ?? "")
        : (opciones.suministradoresEdicion[0] ?? ""),
    origen: "Ejecución",
    idRiesgoPrincipal: "",
    priorizacion: "",
    plazo: "Bajo",
    coste: "Bajo",
    calidad: "Bajo",
    vulnerabilidad: "Bajo",
    mitigacion:
      opciones.estrategiasMitigacion.find((e) => e.valor === "Mitigar")?.valor ??
      opciones.estrategiasMitigacion[0]?.valor ??
      "Mitigar",
    contingencia: "",
  };
}

/** Coordinates React Query cache invalidation after risk mutations (`GR-057`). */
export function invalidarCachesRiesgo(
  queryClient: ReturnType<typeof useQueryClient>,
  idProyecto: number,
  idRiesgo?: number,
): void {
  void queryClient.invalidateQueries({ queryKey: ["arbol-riesgos", idProyecto] });
  void queryClient.invalidateQueries({ queryKey: ["opciones-riesgo", idProyecto] });
  void queryClient.invalidateQueries({ queryKey: ["priorizacion", idProyecto] });
  void queryClient.invalidateQueries({ queryKey: ["gestiones"] });
  void queryClient.invalidateQueries({ queryKey: ["tareas"] });
  void queryClient.invalidateQueries({ queryKey: ["tareas-resumen"] });
  if (idRiesgo != null) {
    void queryClient.invalidateQueries({ queryKey: ["ficha-riesgo", idProyecto, idRiesgo] });
  } else {
    void queryClient.invalidateQueries({ queryKey: ["ficha-riesgo", idProyecto] });
  }
}

export type FormularioRiesgoProps = {
  idProyecto: number;
  opciones: OpcionesRiesgoRespuesta;
  riesgoExistente?: FichaRiesgoRespuesta["riesgo"];
  onGuardado: (res: RiesgoMutadoResponse) => void;
  onCancelar?: () => void;
};

export function FormularioRiesgo({
  idProyecto,
  opciones,
  riesgoExistente,
  onGuardado,
  onCancelar,
}: FormularioRiesgoProps) {
  const queryClient = useQueryClient();
  const esEdicion = Boolean(riesgoExistente);
  const [pestana, setPestana] = useState<PestanaRiesgo>("definicion");
  const [filtroBiblioteca, setFiltroBiblioteca] = useState("");
  const [errorForm, setErrorForm] = useState<string | null>(null);
  const [form, setForm] = useState<EstadoFormulario>(() =>
    estadoInicialFormulario(opciones, riesgoExistente),
  );

  const requiereBiblioteca = opciones.requiereRiesgoDeBiblioteca;
  const esRetipificar = esCodigoRetip(form.codRiesgoBiblioteca);
  const itemBibliotecaSeleccionado = useMemo(
    () =>
      opciones.biblioteca.find(
        (b) => b.codigo.toLowerCase() === form.codRiesgoBiblioteca.trim().toLowerCase(),
      ) ?? null,
    [opciones.biblioteca, form.codRiesgoBiblioteca],
  );
  const descripcionBloqueada =
    requiereBiblioteca && Boolean(itemBibliotecaSeleccionado) && !esRetipificar;

  const bibliotecaFiltrada = useMemo(() => {
    const elegibles = opciones.biblioteca.filter(
      (b) =>
        b.activo ||
        esCodigoRetip(b.codigo) ||
        (esEdicion && b.codigo.toLowerCase() === form.codRiesgoBiblioteca.trim().toLowerCase()),
    );
    const q = filtroBiblioteca.trim().toLowerCase();
    if (!q) return elegibles;
    return elegibles.filter(
      (b) =>
        b.codigo.toLowerCase().includes(q) ||
        b.descripcion.toLowerCase().includes(q) ||
        (b.familia ?? "").toLowerCase().includes(q),
    );
  }, [opciones.biblioteca, filtroBiblioteca, esEdicion, form.codRiesgoBiblioteca]);

  const opcionesDetectadoPor = useMemo(() => {
    const base =
      form.entidadDetecta === "Persona"
        ? opciones.responsablesAutorizados
        : opciones.suministradoresEdicion;
    const lista = [...base];
    if (
      esEdicion &&
      form.detectadoPor.trim() &&
      !lista.some((v) => v.toLowerCase() === form.detectadoPor.trim().toLowerCase())
    ) {
      lista.unshift(form.detectadoPor.trim());
    }
    return lista;
  }, [
    form.entidadDetecta,
    form.detectadoPor,
    esEdicion,
    opciones.responsablesAutorizados,
    opciones.suministradoresEdicion,
  ]);

  const opcionesPrincipales = useMemo(
    () =>
      opciones.riesgosMismaEdicion.filter(
        (r) => !riesgoExistente || r.idRiesgo !== riesgoExistente.idRiesgo,
      ),
    [opciones.riesgosMismaEdicion, riesgoExistente],
  );

  const origenesDisponibles = useMemo(
    () =>
      ORIGENES_RIESGO.filter((o) => !(o === "Oferta" && !esEdicion && !opciones.puedeCrearOferta)),
    [esEdicion, opciones.puedeCrearOferta],
  );

  // Live valuation preview matching server rules.
  const impactoGlobalVivo = useMemo(
    () => calcularImpactoGlobal(form.plazo, form.calidad, form.coste),
    [form.plazo, form.calidad, form.coste],
  );
  const valoracionViva = useMemo(
    () =>
      buscarValoracionEnMatriz(impactoGlobalVivo, form.vulnerabilidad, opciones.matrizValoracion),
    [impactoGlobalVivo, form.vulnerabilidad, opciones.matrizValoracion],
  );
  const requiereContingenciaViva = useMemo(
    () =>
      calcularRequierePlanContingencia({
        estado:
          form.mitigacion !== "Aceptar" && riesgoExistente?.estado === "Aceptado"
            ? "Abierto"
            : (riesgoExistente?.estado ?? "Abierto"),
        valoracion: valoracionViva,
      }),
    [form.mitigacion, riesgoExistente?.estado, valoracionViva],
  );

  const descripcionArea = (tipo: string, indice: string): string | null => {
    const fila = opciones.areasImpacto.find(
      (a) =>
        a.tipo.toLowerCase() === tipo.toLowerCase() &&
        a.indice.toLowerCase() === indice.toLowerCase(),
    );
    return fila?.descripcion ?? null;
  };

  const explicacionMitigacion = useMemo(
    () =>
      opciones.estrategiasMitigacion.find(
        (e) => e.valor.toLowerCase() === form.mitigacion.trim().toLowerCase(),
      )?.explicacion ?? null,
    [opciones.estrategiasMitigacion, form.mitigacion],
  );

  const cambioAceptarAOtra =
    esEdicion && riesgoExistente?.mitigacion === "Aceptar" && form.mitigacion.trim() !== "Aceptar";

  const limitePriorizacion = esEdicion
    ? Math.max(1, opciones.totalNoRetirados)
    : opciones.totalNoRetirados + 1;

  const mutacionGuardar = useMutation({
    mutationFn: () => {
      const descripcionFinal =
        descripcionBloqueada && itemBibliotecaSeleccionado
          ? itemBibliotecaSeleccionado.descripcion
          : form.descripcion.trim();
      const cuerpo = {
        descripcion: descripcionFinal,
        causaRaiz: form.causaRaiz.trim() || null,
        fechaDetectado: form.fechaDetectado.trim(),
        entidadDetecta: form.entidadDetecta,
        detectadoPor: form.detectadoPor.trim(),
        origen: form.origen,
        codRiesgoBiblioteca: requiereBiblioteca ? form.codRiesgoBiblioteca.trim() || null : null,
        idRiesgoPrincipal: form.idRiesgoPrincipal ? Number(form.idRiesgoPrincipal) : null,
        plazo: form.plazo,
        coste: form.coste,
        calidad: form.calidad,
        vulnerabilidad: form.vulnerabilidad,
        mitigacion: form.mitigacion.trim(),
        contingencia: form.contingencia.trim() || null,
        priorizacion: form.priorizacion.trim() ? Number(form.priorizacion.trim()) : null,
      };
      if (esEdicion && riesgoExistente) {
        return actualizarRiesgo(idProyecto, riesgoExistente.idRiesgo, cuerpo);
      }
      return crearRiesgo(idProyecto, cuerpo);
    },
    onSuccess: (res) => {
      setErrorForm(null);
      invalidarCachesRiesgo(queryClient, idProyecto, res.idRiesgo);
      onGuardado(res);
    },
    onError: (err) => {
      setErrorForm(
        err instanceof ErrorApi && err.texto ? err.texto : "No se ha podido guardar el riesgo.",
      );
    },
  });

  const cambiarBiblioteca = (codigo: string) => {
    const item = opciones.biblioteca.find((b) => b.codigo === codigo);
    if (esCodigoRetip(codigo)) {
      setForm((prev) => ({
        ...prev,
        codRiesgoBiblioteca: codigo,
      }));
    } else if (item) {
      setForm((prev) => ({
        ...prev,
        codRiesgoBiblioteca: codigo,
        descripcion: item.descripcion,
      }));
    } else {
      setForm((prev) => ({
        ...prev,
        codRiesgoBiblioteca: "",
      }));
    }
  };

  const cambiarEntidadDetecta = (nuevaEntidad: EntidadDetecta) => {
    const listaNueva =
      nuevaEntidad === "Persona"
        ? opciones.responsablesAutorizados
        : opciones.suministradoresEdicion;
    setForm((prev) => ({
      ...prev,
      entidadDetecta: nuevaEntidad,
      detectadoPor: listaNueva[0] ?? "",
    }));
  };

  const enviarFormulario = (e: FormEvent) => {
    e.preventDefault();
    const errores: string[] = [];

    if (requiereBiblioteca) {
      if (!form.codRiesgoBiblioteca.trim()) {
        errores.push("Debe seleccionar un riesgo de la biblioteca.");
      }
      if (!form.causaRaiz.trim()) {
        errores.push("La causa raíz es obligatoria.");
      }
    }

    const descripcionFinal =
      descripcionBloqueada && itemBibliotecaSeleccionado
        ? itemBibliotecaSeleccionado.descripcion
        : form.descripcion.trim();
    if (!descripcionFinal) {
      errores.push("La descripción del riesgo es obligatoria.");
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.fechaDetectado.trim())) {
      errores.push("La fecha de detección es obligatoria.");
    } else if (form.fechaDetectado.trim() > fechaHoyIso()) {
      errores.push("La fecha de detección no puede ser posterior a la fecha actual.");
    }

    if (!form.detectadoPor.trim()) {
      errores.push("Debe indicar quién detecta el riesgo.");
    }

    if (!form.mitigacion.trim()) {
      errores.push("La estrategia de mitigación es obligatoria.");
    }

    if (form.priorizacion.trim()) {
      const n = Number(form.priorizacion.trim());
      if (!Number.isInteger(n) || n < 1 || n > limitePriorizacion) {
        errores.push(`La priorización debe ser un entero entre 1 y ${limitePriorizacion}.`);
      }
    }

    if (errores.length > 0) {
      setErrorForm(errores.join(" "));
      return;
    }

    setErrorForm(null);
    mutacionGuardar.mutate();
  };

  const valoracionBadge =
    valoracionViva === "Muy Alto" || valoracionViva === "Alto"
      ? "err"
      : valoracionViva === "Medio"
        ? "warn"
        : "ok";

  return (
    <form
      className="tareas-grupos"
      onSubmit={enviarFormulario}
      aria-label={esEdicion ? "Formulario de edición de riesgo" : "Formulario de nuevo riesgo"}
      noValidate
    >
      <div className="proyecto-tabs" role="tablist" aria-label="Pestañas de la ficha del riesgo">
        {PESTANAS.map((tab) => {
          const activa = pestana === tab.id;
          return (
            <button
              key={tab.id}
              id={`tab-riesgo-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={activa}
              aria-controls={`panel-riesgo-${tab.id}`}
              className={`proyecto-tab${activa ? " activa" : ""}`}
              onClick={() => setPestana(tab.id)}
            >
              {tab.etiqueta}
            </button>
          );
        })}
      </div>

      {errorForm && (
        <p className="note red" role="alert">
          <b>{errorForm}</b>
        </p>
      )}

      {pestana === "definicion" && (
        <section
          id="panel-riesgo-definicion"
          role="tabpanel"
          aria-labelledby="tab-riesgo-definicion"
          className="sec-box"
        >
          <h3>Definición del riesgo</h3>

          {requiereBiblioteca && (
            <div className="form-grid two">
              <div className="campo">
                <label htmlFor="rf-buscar-bib">Filtrar biblioteca</label>
                <input
                  id="rf-buscar-bib"
                  type="search"
                  placeholder="Buscar código, familia o descripción…"
                  value={filtroBiblioteca}
                  onChange={(e) => setFiltroBiblioteca(e.target.value)}
                />
              </div>

              <div className="campo">
                <label htmlFor="rf-biblioteca">Riesgo de biblioteca *</label>
                <select
                  id="rf-biblioteca"
                  required
                  value={form.codRiesgoBiblioteca}
                  onChange={(e) => cambiarBiblioteca(e.target.value)}
                >
                  <option value="">Seleccione un riesgo tipo…</option>
                  {bibliotecaFiltrada.map((item) => (
                    <option key={item.codigo} value={item.codigo}>
                      {item.codigo} — {item.descripcion}
                    </option>
                  ))}
                  {!bibliotecaFiltrada.some((b) => esCodigoRetip(b.codigo)) && (
                    <option value={CODIGO_BIBLIOTECA_RETIPIFICAR}>
                      {CODIGO_BIBLIOTECA_RETIPIFICAR} — Riesgo pendiente de retipificación por
                      Calidad
                    </option>
                  )}
                </select>
              </div>
            </div>
          )}

          {requiereBiblioteca && esRetipificar && (
            <p className="note amb" role="status">
              <b>Código {CODIGO_BIBLIOTECA_RETIPIFICAR} seleccionado:</b> la descripción queda
              desbloqueada para que usted la redacte libremente y el riesgo quedará marcado como{" "}
              <b>pendiente de retipificación por Calidad</b>.
            </p>
          )}

          {descripcionBloqueada && (
            <p className="campo-ayuda">
              La descripción se fija automáticamente desde el riesgo de biblioteca seleccionado.
              Para redactar una descripción personalizada, elija el código{" "}
              <code>{CODIGO_BIBLIOTECA_RETIPIFICAR}</code>.
            </p>
          )}

          <div className="form-grid">
            <div className="campo full">
              <label htmlFor="rf-descripcion">Descripción del riesgo *</label>
              <textarea
                id="rf-descripcion"
                required
                readOnly={descripcionBloqueada}
                disabled={descripcionBloqueada}
                value={form.descripcion}
                onChange={(e) => setForm((prev) => ({ ...prev, descripcion: e.target.value }))}
                placeholder="Describa el riesgo identificado en el proyecto…"
              />
            </div>

            <div className="campo full">
              <label htmlFor="rf-causa">
                Causa raíz{requiereBiblioteca ? " *" : " (opcional)"}
              </label>
              <textarea
                id="rf-causa"
                required={requiereBiblioteca}
                value={form.causaRaiz}
                onChange={(e) => setForm((prev) => ({ ...prev, causaRaiz: e.target.value }))}
                placeholder="Indique la causa raíz del riesgo…"
              />
            </div>

            <div className="campo">
              <label htmlFor="rf-fecha">Fecha de detección *</label>
              <input
                id="rf-fecha"
                type="date"
                required
                max={fechaHoyIso()}
                value={form.fechaDetectado}
                onChange={(e) => setForm((prev) => ({ ...prev, fechaDetectado: e.target.value }))}
              />
            </div>

            <div className="campo">
              <label htmlFor="rf-entidad">Entidad que detecta *</label>
              <select
                id="rf-entidad"
                value={form.entidadDetecta}
                onChange={(e) => cambiarEntidadDetecta(e.target.value as EntidadDetecta)}
              >
                <option value="Persona">Persona</option>
                <option value="Empresa">Empresa</option>
              </select>
            </div>

            <div className="campo">
              <label htmlFor="rf-detectado-por">Detectado por *</label>
              <select
                id="rf-detectado-por"
                required
                value={form.detectadoPor}
                onChange={(e) => setForm((prev) => ({ ...prev, detectadoPor: e.target.value }))}
              >
                <option value="">
                  {form.entidadDetecta === "Persona"
                    ? "Seleccione un responsable autorizado…"
                    : "Seleccione un suministrador de la edición…"}
                </option>
                {opcionesDetectadoPor.map((nombre) => (
                  <option key={nombre} value={nombre}>
                    {nombre}
                  </option>
                ))}
              </select>
              {form.entidadDetecta === "Empresa" &&
                opciones.suministradoresEdicion.length === 0 && (
                  <span className="campo-ayuda">
                    Esta edición no tiene suministradores asociados; seleccione «Persona».
                  </span>
                )}
            </div>

            <div className="campo">
              <label htmlFor="rf-origen">Origen *</label>
              <select
                id="rf-origen"
                value={form.origen}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, origen: e.target.value as OrigenRiesgo }))
                }
              >
                {origenesDisponibles.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </div>

            <div className="campo">
              <label htmlFor="rf-principal">Riesgo principal</label>
              <select
                id="rf-principal"
                value={form.idRiesgoPrincipal}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, idRiesgoPrincipal: e.target.value }))
                }
              >
                <option value="">(Ninguno)</option>
                {opcionesPrincipales.map((r) => (
                  <option key={r.idRiesgo} value={String(r.idRiesgo)}>
                    {r.codigo} — {r.descripcion}
                  </option>
                ))}
              </select>
            </div>

            <div className="campo">
              <label htmlFor="rf-priorizacion">Priorización (opcional)</label>
              <input
                id="rf-priorizacion"
                type="number"
                min={1}
                max={limitePriorizacion}
                step={1}
                value={form.priorizacion}
                onChange={(e) => setForm((prev) => ({ ...prev, priorizacion: e.target.value }))}
                placeholder={`1 a ${limitePriorizacion} o vacío`}
              />
              <span className="campo-ayuda">
                Puede dejarse vacía; si se indica, debe estar entre 1 y {limitePriorizacion} y libre
                en la edición.
              </span>
            </div>
          </div>
        </section>
      )}

      {pestana === "valoracion" && (
        <section
          id="panel-riesgo-valoracion"
          role="tabpanel"
          aria-labelledby="tab-riesgo-valoracion"
          className="sec-box"
        >
          <h3>Valoración (plazo, coste, calidad y vulnerabilidad)</h3>

          <div className="form-grid two">
            <div className="campo">
              <label htmlFor="rf-plazo">Impacto en plazo *</label>
              <select
                id="rf-plazo"
                value={form.plazo}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, plazo: e.target.value as NivelImpacto }))
                }
              >
                {NIVELES_IMPACTO.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              {descripcionArea("Plazo", form.plazo) && (
                <span className="campo-ayuda">{descripcionArea("Plazo", form.plazo)}</span>
              )}
            </div>

            <div className="campo">
              <label htmlFor="rf-coste">Impacto en coste *</label>
              <select
                id="rf-coste"
                value={form.coste}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, coste: e.target.value as NivelImpacto }))
                }
              >
                {NIVELES_IMPACTO.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              {descripcionArea("Coste", form.coste) && (
                <span className="campo-ayuda">{descripcionArea("Coste", form.coste)}</span>
              )}
            </div>

            <div className="campo">
              <label htmlFor="rf-calidad">Impacto en calidad *</label>
              <select
                id="rf-calidad"
                value={form.calidad}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, calidad: e.target.value as NivelImpacto }))
                }
              >
                {NIVELES_IMPACTO.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              {descripcionArea("Calidad", form.calidad) && (
                <span className="campo-ayuda">{descripcionArea("Calidad", form.calidad)}</span>
              )}
            </div>

            <div className="campo">
              <label htmlFor="rf-vulnerabilidad">Vulnerabilidad *</label>
              <select
                id="rf-vulnerabilidad"
                value={form.vulnerabilidad}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    vulnerabilidad: e.target.value as NivelImpacto,
                  }))
                }
              >
                {NIVELES_IMPACTO.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              <span className="campo-ayuda">{DESCRIPCION_VULNERABILIDAD[form.vulnerabilidad]}</span>
            </div>
          </div>

          <div className="val-preview" aria-live="polite">
            <div className="val-card">
              <span className="val-label">Impacto global calculado</span>
              <strong className="val-value" data-testid="preview-impacto-global">
                {impactoGlobalVivo ?? "—"}
              </strong>
              <span className="campo-ayuda">
                Máximo de plazo, coste y calidad; si los tres coinciden en Bajo, Medio o Alto, sube
                un nivel.
              </span>
            </div>
            <div className="val-card">
              <span className="val-label">Valoración resultante</span>
              <div className="val-value-row">
                <strong className="val-value" data-testid="preview-valoracion">
                  {valoracionViva ?? "Sin coincidencia"}
                </strong>
                {valoracionViva && (
                  <span className={`gr-badge ${valoracionBadge}`}>{valoracionViva}</span>
                )}
              </div>
              <span className="campo-ayuda">
                Cruce de impacto global ({impactoGlobalVivo ?? "—"}) y vulnerabilidad (
                {form.vulnerabilidad}).
              </span>
            </div>
            <div className="val-card">
              <span className="val-label">Plan de contingencia</span>
              <strong className="val-value" data-testid="preview-contingencia">
                {requiereContingenciaViva === "Sí" ? "Requerido (Sí)" : "No requerido (No)"}
              </strong>
              <span className="campo-ayuda">
                Obligatorio si el riesgo se materializa o su valoración es Alto o Muy Alto.
              </span>
            </div>
          </div>
        </section>
      )}

      {pestana === "mitigacion" && (
        <section
          id="panel-riesgo-mitigacion"
          role="tabpanel"
          aria-labelledby="tab-riesgo-mitigacion"
          className="sec-box"
        >
          <h3>Mitigación y contingencia</h3>

          {cambioAceptarAOtra && (
            <p className="note amb" role="status">
              Al cambiar la estrategia de mitigación desde <b>Aceptar</b> a <b>{form.mitigacion}</b>
              , se eliminarán la justificación y las fechas de aceptación asociadas al guardar.
            </p>
          )}

          <div className="form-grid two">
            <div className="campo">
              <label htmlFor="rf-mitigacion">Estrategia de mitigación *</label>
              <select
                id="rf-mitigacion"
                required
                value={form.mitigacion}
                onChange={(e) => setForm((prev) => ({ ...prev, mitigacion: e.target.value }))}
              >
                {opciones.estrategiasMitigacion.map((m) => (
                  <option key={m.valor} value={m.valor}>
                    {m.valor}
                  </option>
                ))}
              </select>
              {explicacionMitigacion && (
                <span className="campo-ayuda">{explicacionMitigacion}</span>
              )}
            </div>

            <div className="campo">
              <label htmlFor="rf-contingencia">Estado de contingencia</label>
              <select
                id="rf-contingencia"
                value={form.contingencia}
                onChange={(e) => setForm((prev) => ({ ...prev, contingencia: e.target.value }))}
              >
                <option value="">
                  Automático ({requiereContingenciaViva === "Sí" ? "Pendiente" : "No requerida"})
                </option>
                {CONTINGENCIAS_POSIBLES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <span className="campo-ayuda">
                Requiere plan de contingencia: <b>{requiereContingenciaViva}</b>
              </span>
            </div>
          </div>
        </section>
      )}

      <div className="form-actions">
        <button type="submit" className="btn pri" disabled={mutacionGuardar.isPending}>
          {mutacionGuardar.isPending
            ? "Guardando…"
            : esEdicion
              ? "Guardar cambios del riesgo"
              : "Crear riesgo"}
        </button>
        {pestana !== "definicion" && (
          <button
            type="button"
            className="btn"
            onClick={() => setPestana(pestana === "mitigacion" ? "valoracion" : "definicion")}
          >
            Pestaña anterior
          </button>
        )}
        {pestana !== "mitigacion" && (
          <button
            type="button"
            className="btn"
            onClick={() => setPestana(pestana === "definicion" ? "valoracion" : "mitigacion")}
          >
            Siguiente pestaña
          </button>
        )}
        {onCancelar && (
          <button type="button" className="btn" onClick={onCancelar}>
            Cancelar
          </button>
        )}
      </div>
    </form>
  );
}

/** Dedicated route page for `/gestiones/:id/riesgos/nuevo`. */
export function NuevoRiesgo({ me }: { me: Me }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const idProyecto = Number(id);
  const valido = Number.isInteger(idProyecto) && idProyecto > 0;
  const modoSuplantacion = Boolean(me.suplantacion);

  const {
    data: opciones,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ["opciones-riesgo", idProyecto],
    queryFn: ({ signal }) => fetchOpcionesRiesgo(idProyecto, signal),
    enabled: valido,
  });

  if (!valido) {
    return (
      <div className="gestiones-page">
        <p className="note amb" role="alert">
          El identificador de gestión de riesgo no es válido.
        </p>
        <p>
          <Link to="/gestiones">Volver a Gestiones de riesgo</Link>
        </p>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="gestiones-page">
        <p role="status">Cargando opciones del formulario de riesgo…</p>
      </div>
    );
  }

  if (error || !opciones) {
    const estado = error instanceof ErrorApi ? error.estado : undefined;
    const mensaje =
      error instanceof ErrorApi && error.texto
        ? error.texto
        : "No se han podido cargar las opciones para dar de alta el riesgo.";
    return (
      <div className="gestiones-page">
        <div className={`note ${estado === 403 ? "amb" : "red"}`} role="alert">
          <b>{mensaje}</b>{" "}
          {estado !== 403 && estado !== 404 && (
            <button type="button" className="btn" onClick={() => void refetch()}>
              Reintentar
            </button>
          )}
        </div>
        <p>
          <Link to={`/gestiones/${idProyecto}/arbol`}>Volver al árbol de riesgos</Link>
        </p>
      </div>
    );
  }

  return (
    <div className="gestiones-page">
      <header className="page-head">
        <div>
          <nav className="crumb" aria-label="Ruta de navegación">
            <Link to="/gestiones">Gestiones de riesgo</Link>
            <span aria-hidden="true">›</span>
            <Link to={`/gestiones/${idProyecto}/arbol`}>{opciones.proyecto}</Link>
            <span aria-hidden="true">›</span>
            <span className="cur">Nuevo riesgo</span>
          </nav>
          <h1>Nuevo riesgo</h1>
          <p className="sub">
            {opciones.proyecto} — {opciones.nombreProyecto}
            {opciones.edicionActiva != null ? ` · Edición ${opciones.edicionActiva}` : ""}
          </p>
        </div>
        <div className="page-actions">
          <Link className="btn" to={`/gestiones/${idProyecto}/arbol`}>
            Volver al árbol
          </Link>
        </div>
      </header>

      {modoSuplantacion || !opciones.puedeEditar ? (
        <p className="note amb" role="alert">
          {modoSuplantacion
            ? "En modo «Ver como» o suplantación solo se permite consultar; no puede dar de alta riesgos."
            : "La edición seleccionada no está activa o el proyecto está cerrado; no se pueden dar de alta nuevos riesgos."}
        </p>
      ) : (
        <FormularioRiesgo
          idProyecto={idProyecto}
          opciones={opciones}
          onGuardado={(res) => {
            void navigate(`/gestiones/${idProyecto}/riesgos/${res.idRiesgo}`, {
              state: { mensaje: `Riesgo ${res.codigoRiesgo} creado correctamente.` },
            });
          }}
          onCancelar={() => void navigate(`/gestiones/${idProyecto}/arbol`)}
        />
      )}
    </div>
  );
}
