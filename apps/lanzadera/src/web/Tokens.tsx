import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type RefObject, useEffect, useRef, useState } from "react";
import type { Me } from "../shared/auth";
import { AVISO_DIAS, type TokenAjeno, type TokenCreado, type TokenListado } from "../shared/tokens";
import { describirAmbitos } from "./ambitos-token";
import { ApiError, fetchTokens, fetchTokensAjenos, retirarToken } from "./api";
import { CrearToken } from "./CrearToken";
import { Icon } from "./Icon";

type Vista = "lista" | "crear" | "hecho";

const FECHA = new Intl.DateTimeFormat("es-ES", { dateStyle: "long", timeZone: "Europe/Madrid" });
const FECHA_HORA = new Intl.DateTimeFormat("es-ES", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "Europe/Madrid",
});
export const fechaLarga = (iso: string | Date) => FECHA.format(new Date(iso));

const quedan = (dias: number) => (dias === 1 ? "Queda 1 día" : `Quedan ${dias} días`);

/** Pone el foco en el título de la vista que acaba de aparecer, para quien no ve la pantalla. */
function useFocoEnTitulo(enfocar: boolean): RefObject<HTMLHeadingElement | null> {
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (enfocar) titulo.current?.focus();
  }, [enfocar]);
  return titulo;
}

/** Los tokens personales: la lista, crear uno y el valor recién creado, que se enseña una sola vez. */
export function Tokens({ me }: { me: Me }) {
  const [vista, setVista] = useState<Vista>("lista");
  const [creado, setCreado] = useState<TokenCreado | null>(null);
  // El foco solo se mueve al cambiar de vista: al entrar en la página no se le quita a nadie.
  const [cambiada, setCambiada] = useState(false);
  const ir = (siguiente: Vista) => {
    setCambiada(true);
    setVista(siguiente);
  };

  if (!me.tokens) {
    return (
      <p className="degbox" role="alert">
        <Icon nombre="lock" />
        <span>
          <b>No disponible</b>{" "}
          {me.suplantacion
            ? "Los tokens no se gestionan mientras se ve la Lanzadera como otra persona."
            : "Los tokens no están activados para su cuenta."}
        </span>
      </p>
    );
  }
  if (vista === "crear") {
    return (
      <CrearToken
        me={me}
        enfocar={cambiada}
        onCancelar={() => ir("lista")}
        onCreado={(token) => {
          setCreado(token);
          ir("hecho");
        }}
      />
    );
  }
  if (vista === "hecho" && creado) {
    return (
      <Creado
        token={creado}
        onVolver={() => {
          // El valor no se guarda en ningún otro sitio: al salir, se pierde.
          setCreado(null);
          ir("lista");
        }}
      />
    );
  }
  return <Lista me={me} enfocar={cambiada} onCrear={() => ir("crear")} />;
}

function Lista({ me, enfocar, onCrear }: { me: Me; enfocar: boolean; onCrear: () => void }) {
  const [deQuien, setDeQuien] = useState<"mios" | "todos">("mios");
  const [aviso, setAviso] = useState("");
  const titulo = useFocoEnTitulo(enfocar);
  const cliente = useQueryClient();
  const propios = useQuery({
    queryKey: ["tokens", me.usuario.id],
    queryFn: fetchTokens,
    gcTime: 0,
  });
  const ajenos = useQuery({
    queryKey: ["tokens", "todos", me.usuario.id],
    queryFn: fetchTokensAjenos,
    enabled: me.esAdmin && deQuien === "todos",
    gcTime: 0,
  });
  const retirar = useMutation({
    mutationFn: (token: TokenListado) => retirarToken(token.id),
    onSuccess: async (_vacio, token) => {
      setAviso(`«${token.nombre}» retirado. Ha dejado de funcionar.`);
      await cliente.invalidateQueries({ queryKey: ["tokens"] });
      // El botón de ese token ya no existe: el foco vuelve al título.
      titulo.current?.focus();
    },
  });
  const consulta = deQuien === "mios" ? propios : ajenos;
  const filas: (TokenListado | TokenAjeno)[] = consulta.data ?? [];

  return (
    <>
      <div className="pagehd">
        <div>
          <p className="eyebrow">Mi cuenta · Tokens</p>
          <h1 ref={titulo} tabIndex={-1}>
            Tokens
          </h1>
          <p>
            Un token permite que su asistente use las aplicaciones en su nombre, con los permisos
            que usted elija. Nunca puede hacer más que usted.
          </p>
        </div>
        <button className="btn pri" type="button" onClick={onCrear}>
          <Icon nombre="plus" /> Crear token
        </button>
      </div>
      <section className="card panel" aria-label="Lista de tokens">
        {me.esAdmin && (
          <fieldset className="seg tk-deq">
            <legend className="sr">De quién</legend>
            <label>
              <input
                type="radio"
                name="de-quien"
                checked={deQuien === "mios"}
                onChange={() => setDeQuien("mios")}
              />
              Los míos
            </label>
            <label>
              <input
                type="radio"
                name="de-quien"
                checked={deQuien === "todos"}
                onChange={() => setDeQuien("todos")}
              />
              De todas las personas
            </label>
          </fieldset>
        )}
        {consulta.isPending && consulta.fetchStatus !== "idle" && (
          <p className="hint" role="status">
            Cargando…
          </p>
        )}
        {consulta.isError && (
          <p className="degbox" role="alert">
            <Icon nombre="alert" />
            <span>
              {consulta.error instanceof ApiError
                ? consulta.error.message
                : "No se han podido cargar los tokens."}
            </span>
          </p>
        )}
        {retirar.isError && (
          <p className="err" role="alert">
            {retirar.error instanceof ApiError
              ? retirar.error.message
              : "No se ha podido retirar el token."}
          </p>
        )}
        {consulta.data && filas.length > 0 && (
          <div className="tblw">
            <table className="tbl">
              <caption className="sr">
                {deQuien === "mios" ? "Mis tokens" : "Tokens de todas las personas"}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Token</th>
                  <th scope="col">Puede</th>
                  <th scope="col">Último uso</th>
                  <th scope="col">Caduca</th>
                  <th scope="col">
                    <span className="sr">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filas.map((token) => (
                  <Fila
                    key={token.id}
                    token={token}
                    conPersona={deQuien === "todos"}
                    ocupado={retirar.isPending}
                    onRetirar={() => retirar.mutate(token)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {consulta.data && filas.length === 0 && (
          <p className="hint">
            {deQuien === "mios"
              ? "No tiene ningún token. Cree uno para que su asistente pueda ayudarle."
              : "Ninguna persona tiene tokens."}
          </p>
        )}
        <p className="hint" role="status">
          {aviso}
        </p>
      </section>
    </>
  );
}

function Fila({
  token,
  conPersona,
  ocupado,
  onRetirar,
}: {
  token: TokenListado | TokenAjeno;
  conPersona: boolean;
  ocupado: boolean;
  onRetirar: () => void;
}) {
  // La confirmación está en el propio botón: el primer clic pregunta, el segundo retira, y salir del botón lo deja como estaba.
  const [seguro, setSeguro] = useState(false);
  return (
    <tr>
      <td data-l="Token">
        <b>{token.nombre}</b>
        <br />
        <span className="hint tk-mono">dys_{token.principio}…</span>
        {conPersona && "persona" in token && (
          <>
            <br />
            <span className="hint">{token.persona.nombre}</span>
          </>
        )}
      </td>
      <td data-l="Puede" className="tk-puede">
        {describirAmbitos(token.ambitos).map((linea) => (
          <span key={linea} className="badge b-gry">
            {linea}
          </span>
        ))}
      </td>
      <td data-l="Último uso">
        {token.ultimoUso ? FECHA_HORA.format(new Date(token.ultimoUso)) : "Nunca"}
      </td>
      <td data-l="Caduca">
        {fechaLarga(token.caducaEn)}
        {token.diasRestantes <= AVISO_DIAS && (
          <>
            <br />
            <span className="badge b-amb">{quedan(token.diasRestantes)}</span>
          </>
        )}
      </td>
      <td className="r">
        <button
          className={seguro ? "btn mini pri dng" : "btn mini"}
          type="button"
          disabled={ocupado}
          onBlur={() => setSeguro(false)}
          onClick={(evento) => {
            // El segundo clic de un doble clic no confirma: nadie habría leído la pregunta. Con el teclado, `detail` es 0.
            if (evento.detail > 1) return;
            if (seguro) onRetirar();
            else setSeguro(true);
          }}
        >
          {seguro ? "¿Seguro? Retirar ya" : "Retirar"}
          <span className="sr"> el token {token.nombre}</span>
        </button>
      </td>
    </tr>
  );
}

function Creado({ token, onVolver }: { token: TokenCreado; onVolver: () => void }) {
  const titulo = useFocoEnTitulo(true);
  const [copiado, setCopiado] = useState<"" | "si" | "no">("");
  async function copiar() {
    try {
      await navigator.clipboard.writeText(token.valor);
      setCopiado("si");
    } catch {
      setCopiado("no");
    }
  }
  return (
    <>
      <div className="pagehd">
        <div>
          <p className="eyebrow">Mi cuenta · Tokens</p>
          <h1 ref={titulo} tabIndex={-1}>
            Token creado
          </h1>
        </div>
      </div>
      <section className="card panel" aria-label="Valor del token">
        <p className="note ok">
          <Icon nombre="check" />
          <span>
            <b>Cópielo ahora.</b> Por seguridad no se volverá a enseñar. Si lo pierde, retírelo y
            cree otro.
          </span>
        </p>
        <div className="tk-valor-fila">
          <code className="tk-valor" data-valor-token>
            {token.valor}
          </code>
          <button className="btn pri" type="button" onClick={copiar}>
            <Icon nombre="clip" /> Copiar
          </button>
        </div>
        <p className="hint" role="status">
          {copiado === "si" && "Copiado."}
          {copiado === "no" && "No se ha podido copiar. Selecciónelo y cópielo a mano."}
        </p>
        <p className="tk-guardar">
          Guárdelo en un lugar seguro. Lo necesitará para conectar su asistente.
        </p>
        <dl className="kv">
          <dt>Nombre</dt>
          <dd>{token.nombre}</dd>
          <dt>Caduca</dt>
          <dd>{fechaLarga(token.caducaEn)}</dd>
        </dl>
        <button className="btn" type="button" onClick={onVolver}>
          Ir a mis tokens
        </button>
      </section>
    </>
  );
}
