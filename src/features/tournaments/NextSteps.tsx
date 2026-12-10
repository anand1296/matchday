import { Button, Card, SectionTitle, cx } from "../../components/ui.tsx";
import { href } from "../../state/route.ts";
import { useTournamentCtx } from "./context.tsx";
import { organiserSteps, type Step } from "./flow.ts";
import { ShareInviteButton } from "./TournamentActions.tsx";
import { useRosterActions } from "./useRosterActions.ts";

const ICON = { done: "✓", current: "", todo: "" } as const;

/** The organiser's checklist on the Overview: what's done, what to do now (with the button for it), what's next. */
export function NextSteps() {
  const { t, sport } = useTournamentCtx();
  const { busy, autoGroup, draw } = useRosterActions();
  const steps = organiserSteps(t);
  const unit = t.config.kind === "double" ? "pairs" : "teams";
  const waiting = t.players.length - t.entries.reduce((n, e) => n + e.playerIds.length, 0);
  const tab = (name: string) => href(`/t/${t.id}/${name}`);

  const actions = (step: Step) => {
    switch (step.id) {
      case "invite":
        return (
          <>
            <ShareInviteButton t={t} sport={sport} organiser />
            <a className="text-sm" href={tab("players")}>
              Add people yourself
            </a>
          </>
        );
      case "group":
        return (
          <>
            {waiting > 1 || (waiting === 1 && t.config.kind === "team") ? (
              <Button size="sm" disabled={busy} onClick={() => void autoGroup()} data-testid="auto-group">
                ⚖️ Auto-{t.config.kind === "double" ? "pair" : "team up"} {waiting} waiting
              </Button>
            ) : null}
            <a className="text-sm" href={tab("players")}>
              {t.config.kind === "double" ? "Pair by hand" : "Build teams by hand"}
            </a>
          </>
        );
      case "draw":
        return step.detail.startsWith("Ready") ? (
          <Button size="sm" disabled={busy} onClick={() => void draw()} data-testid="draw-now">
            🎲 Close registration and draw
          </Button>
        ) : (
          <>
            <ShareInviteButton t={t} sport={sport} organiser />
            <a className="text-sm" href={tab("players")}>
              Go to the {t.config.kind === "single" ? "players" : unit}
            </a>
          </>
        );
      case "play":
        return (
          <a className="text-sm" href={tab("fixtures")}>
            Enter results
          </a>
        );
      case "share":
        return <ShareInviteButton t={t} sport={sport} organiser />;
    }
  };

  return (
    <Card className="border-indigo-100" data-testid="next-steps">
      <SectionTitle>Next steps</SectionTitle>
      <ol className="grid gap-3">
        {steps.map((step, i) => (
          <li key={step.id} className="flex gap-3" data-testid={`step-${step.id}`} data-state={step.state}>
            <span
              aria-hidden="true"
              className={cx(
                "mt-0.5 h-6 w-6 shrink-0 rounded-full grid place-items-center text-xs font-bold",
                step.state === "done" && "bg-emerald-100 text-emerald-700",
                step.state === "current" && "bg-indigo-600 text-white",
                step.state === "todo" && "bg-gray-100 text-gray-500",
              )}
            >
              {ICON[step.state] || i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className={cx("font-medium", step.state === "todo" ? "text-gray-500" : "text-slate-800", step.state === "done" && "line-through decoration-gray-300")}>
                {step.title}
                <span className="sr-only"> ({step.state === "current" ? "do this now" : step.state})</span>
              </p>
              {step.state !== "done" && <p className={cx("text-sm", step.state === "current" ? "text-gray-700" : "text-gray-400")}>{step.detail}</p>}
              {step.state === "current" && <div className="mt-2 flex flex-wrap items-center gap-3">{actions(step)}</div>}
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}
