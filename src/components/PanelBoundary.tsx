/**
 * A panel that fails must not take the window with it.
 *
 * Before this existed a single thrown value inside a tab unmounted the whole
 * React tree, which is what "everything is hidden by a blank component" looks
 * like from the outside: no message, no panel, nothing to click. Now the failing
 * panel is replaced by an explanation, the error text, and a retry — the rest of
 * the app (file list, preview, header, History) keeps working.
 */

import { Component, Fragment, type ErrorInfo, type ReactNode } from "react";
import { Icon } from "./Icon";

interface Props {
  /** Shown in the fallback: "Arrange", "Duplicates", … */
  name: string;
  children: ReactNode;
  /** Called when the user asks to try again, so the app can reset related state. */
  onRecover?: () => void;
}

interface State {
  error: Error | null;
  /** Bumped on retry so the children remount from scratch. */
  attempt: number;
  copied: boolean;
}

export class PanelBoundary extends Component<Props, State> {
  state: State = { error: null, attempt: 0, copied: false };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Local only: there is no telemetry, and this console line is the whole
    // diagnostic trail. It is shown to the user as well, not just logged.
    console.error(`[${this.props.name}] panel failed`, error, info.componentStack);
  }

  private retry = (): void => {
    this.props.onRecover?.();
    this.setState((state) => ({ error: null, attempt: state.attempt + 1, copied: false }));
  };

  private copy = (): void => {
    const text = `${this.props.name} panel error\n\n${this.state.error?.message ?? "unknown"}\n\n${this.state.error?.stack ?? ""}`;
    void navigator.clipboard?.writeText(text).then(
      () => this.setState({ copied: true }),
      () => this.setState({ copied: false }),
    );
  };

  render(): ReactNode {
    const { error, attempt, copied } = this.state;

    if (!error) {
      return <Fragment key={attempt}>{this.props.children}</Fragment>;
    }

    return (
      <div className="panel panel-failed" role="alert">
        <div className="panel-head">
          <span className="panel-title">
            <Icon name="alert" size={14} />
            {this.props.name} could not be drawn
          </span>
          <span className="spacer" />
          <span className="badge tone-warn">recovered</span>
        </div>

        <div className="panel-body pad stack">
          <p className="hint" style={{ margin: 0 }}>
            Nothing was changed on disk — this panel stopped while working out what to show. The rest of the app still
            works, and your files are untouched.
          </p>
          <pre className="errorbox mono">{error.message || String(error)}</pre>
          <div className="row wrap" style={{ gap: 6 }}>
            <button className="btn sm" type="button" onClick={this.retry}>
              <Icon name="refresh" size={11} />
              Try again
            </button>
            <button className="btn sm ghost" type="button" onClick={this.copy}>
              <Icon name="duplicate" size={11} />
              {copied ? "Copied" : "Copy details"}
            </button>
            <button
              className="btn sm ghost"
              type="button"
              onClick={() => {
                window.location.reload();
              }}
            >
              <Icon name="arrowRight" size={11} />
              Reload the app
            </button>
          </div>
          <p className="hint" style={{ margin: 0 }}>
            If it keeps happening on the same folder, the details above are the exact place to look — nothing about them
            leaves this machine.
          </p>
        </div>
      </div>
    );
  }
}
