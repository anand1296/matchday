import { Component, type ReactNode } from "react";
import { Button, Card } from "./ui.tsx";
import { invalidate } from "../state/resource.ts";

interface State {
  error: Error | null;
}

/** Catches failed loads (rejected `use()` promises) and render errors, with a retry. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  retry = () => {
    invalidate();
    this.setState({ error: null });
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <Card className="max-w-lg mx-auto text-center my-10">
        <div className="text-4xl mb-2">🤕</div>
        <h2 className="text-lg font-semibold mb-1">That didn't load</h2>
        <p className="text-sm text-gray-600 mb-4">{this.state.error.message}</p>
        <Button onClick={this.retry}>Try again</Button>
      </Card>
    );
  }
}
