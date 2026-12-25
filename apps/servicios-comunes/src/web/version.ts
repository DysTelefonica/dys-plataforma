/**
 * Qué decir de la versión al enviar la ficha. `versionCambiada` puede ser `null`: no se pudo saber,
 * y entonces nunca se afirma que sea la misma.
 */
export function mensajeVersion(datos: {
  versionCambiada: boolean | null;
  versionProbada: string | null;
  versionAlEnviar: string | null;
}): { texto: string; aviso: boolean } {
  const { versionCambiada, versionProbada, versionAlEnviar } = datos;
  if (versionCambiada === true) {
    return {
      aviso: true,
      texto: `La versión desplegada ha cambiado: se probó la ${versionProbada ?? "(sin versión)"} y al enviar la ficha estaba la ${versionAlEnviar ?? "(sin versión)"}. Se han guardado las dos.`,
    };
  }
  if (versionCambiada === false) {
    return {
      aviso: false,
      texto: "La versión desplegada no ha cambiado desde que la tarea pasó a prueba.",
    };
  }
  return {
    aviso: true,
    texto: versionAlEnviar
      ? "No se ha podido comprobar si la versión desplegada cambió desde que la tarea pasó a prueba."
      : "No se ha podido leer la versión desplegada al enviar la ficha, así que no se sabe si cambió desde que la tarea pasó a prueba.",
  };
}
