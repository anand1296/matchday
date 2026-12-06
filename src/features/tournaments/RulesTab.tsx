import { Card, SectionTitle } from "../../components/ui.tsx";
import { FORMAT_INFO, describeFormat, describeScoring, describeTeamTie } from "../../engine/config.ts";
import { useTournamentCtx } from "./context.tsx";

export function RulesTab() {
  const { t, sport } = useTournamentCtx();
  const pts = t.config.teamTie.mode === "boards" && sport.teamPoints ? sport.teamPoints : sport.points;
  return (
    <div className="grid gap-5">
      <Card>
        <SectionTitle>This tournament</SectionTitle>
        <ul className="grid gap-2 text-sm text-gray-700 list-disc pl-5">
          <li><strong>Format:</strong> {describeFormat(t.config)}. {FORMAT_INFO[t.config.format].blurb}</li>
          <li><strong>Scoring:</strong> {describeScoring(t.config.scoring)}</li>
          {t.config.teamTie.mode !== "direct" && <li><strong>Team ties:</strong> {describeTeamTie(t.config)}</li>}
          <li><strong>Points:</strong> win {pts.win}, draw {pts.draw}, loss {pts.loss}.</li>
          <li><strong>Seeding:</strong> {t.config.seeding === "rating" ? "by self-rating (strongest apart in the draw)" : t.config.seeding === "manual" ? "set by the organiser" : "random draw"}.</li>
          <li><strong>Knockout ties:</strong> {sport.knockoutTiebreak}.</li>
          <li><strong>Table order:</strong> points, then {t.config.format === "swiss" ? "Buchholz (opponents' scores), wins, difference" : "head-to-head among tied entries, then difference and scored"}.</li>
        </ul>
      </Card>
      {sport.rules.map((section) => (
        <Card key={section.title}>
          <SectionTitle>{sport.emoji} {section.title}</SectionTitle>
          <ul className="grid gap-2 text-sm text-gray-700 list-disc pl-5">
            {section.items.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </Card>
      ))}
    </div>
  );
}
