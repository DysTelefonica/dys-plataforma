import { Component, type ReactNode } from "react";

type Props = {
  children: ReactNode;
  resetKey?: string;
};

type State = {
  error: boolean;
};

/** Lightweight React error boundary protecting lazy screens with a clean recovery action. */
export class LimiteError extends Component<Props, State> {
  override state: State = { error: false };

  static getDerivedStateFromError(): State {
    return { error: true };
  }

  override componentDidUpdate(prevProps: Props): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: false });
    }
  }

  private reintentar = () => {
    this.setState({ error: false });
  };

  override render(): ReactNode {
    if (this.state.error) {
      return (
        <section className="note red" role="alert">
          <p>
            <b>No se ha podido mostrar esta pantalla.</b> Inténtelo de nuevo o recargue la página.
          </p>
          <p className="acciones-error">
            <button type="button" className="btn" onClick={this.reintentar}>
              Reintentar
            </button>
          </p>
        </section>
      );
    }
    return this.props.children;
  }
}
