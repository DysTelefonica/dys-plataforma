import { FranjaSuplantacion } from "@dys/ui/FranjaSuplantacion";
import type { Me } from "../shared/me";

type Props = NonNullable<Me["suplantacion"]> & { sujeto: string };

/** Shared impersonation banner showing who is viewing or acting on behalf of another user. */
export function Banner({ sujeto, actor, modo }: Props) {
  return (
    <FranjaSuplantacion
      modo={modo}
      sujeto={sujeto}
      segundos={null}
      aviso=""
      enlaceSalida={{ destino: "/", texto: "Salir desde la Lanzadera" }}
    >
      <p className="quien-mira">
        {modo === "actuar" ? (
          <>
            Cada cambio se registra como «hecho por <b>{actor}</b> actuando como <b>{sujeto}</b>»
          </>
        ) : (
          <>
            Quien mira es <b>{actor}</b>
          </>
        )}
      </p>
    </FranjaSuplantacion>
  );
}
