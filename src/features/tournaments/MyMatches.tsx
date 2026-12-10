import { Card, SectionTitle } from "../../components/ui.tsx";
import { navigate } from "../../state/route.ts";
import { useTournamentCtx } from "./context.tsx";
import { MatchCard } from "./FixturesTab.tsx";
import { myMatches } from "./flow.ts";

/** After the draw: the viewer's next match and how they're doing. */
export function MyMatches() {
  const { t, entryName } = useTournamentCtx();
  const mine = myMatches(t);
  if (!mine) return null;
  const record = [mine.won && `${mine.won} won`, mine.lost && `${mine.lost} lost`, mine.drawn && `${mine.drawn} drawn`].filter(Boolean).join(" · ");
  const open = () => navigate(`/t/${t.id}/fixtures`);
  return (
    <Card className="border-indigo-100" data-testid="my-matches">
      <SectionTitle aside={record ? <span className="text-sm text-gray-600">{record}</span> : undefined}>
        {mine.next ? "Your next match" : mine.pending ? "Your next match" : "Your matches"}
      </SectionTitle>
      <p className="text-sm text-gray-600 mb-3">Playing as {entryName(mine.entryId)}.</p>
      {mine.next ? (
        <>
          <p className="text-xs uppercase tracking-wide text-gray-500 mb-1">{mine.next.roundLabel}</p>
          <MatchCard match={mine.next} onOpen={open} mine />
        </>
      ) : mine.pending ? (
        <p className="text-sm text-gray-700">You'll play in {mine.pending.roundLabel.toLowerCase()} once the other results are in.</p>
      ) : (
        <p className="text-sm text-gray-700">{t.status === "completed" ? "That's all your matches. Thanks for playing!" : "No match waiting for you right now. The organiser may add another round."}</p>
      )}
    </Card>
  );
}
