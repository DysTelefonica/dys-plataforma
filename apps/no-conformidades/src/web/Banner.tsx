import { FranjaSuplantacion } from "@dys/ui/FranjaSuplantacion";

/** La franja común mientras se ve la aplicación como otra persona, y quién mira. De ese modo se sale en la Lanzadera. */
export function Banner({ sujeto, actor }: { sujeto: string; actor: string }) {
  return (
    <FranjaSuplantacion
      modo="ver"
      sujeto={sujeto}
      segundos={null}
      aviso=""
      enlaceSalida={{ destino: "/", texto: "Salir desde la Lanzadera" }}
    >
      <p className="quien-mira">
        Quien mira es <b>{actor}</b>
      </p>
    </FranjaSuplantacion>
  );
}
