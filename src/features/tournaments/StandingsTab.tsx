import { Card, EmptyState, SectionTitle, cx } from "../../components/ui.tsx";
import { computeProgress, stageTables } from "../../engine/lifecycle.ts";
import { Podium } from "./OverviewTab.tsx";
import { useTournamentCtx } from "./context.tsx";

export function StandingsTab() {
  const { t, entryName } = useTournamentCtx();
  const tables = stageTables(t.config, t.entries, t.matches);
  const progress = computeProgress(t.config, t.entries, t.matches);
  const mine = new Set(t.entries.filter((e) => t.viewer.playerId && e.playerIds.includes(t.viewer.playerId)).map((e) => e.id));
  const hasKnockout = t.matches.some((m) => m.stage === "knockout");
  const teamTie = t.config.teamTie.mode !== "direct";

  if (tables.length === 0 && !progress.champion) {
    return (
      <EmptyState emoji="📊" title="No standings yet">
        {hasKnockout ? "" : "Standings appear once the draw is made and results come in."}
      </EmptyState>
    );
  }
  return (
    <div className="grid gap-6">
      {progress.champion && t.status === "completed" && (
        <Card>
          <SectionTitle>🏆 Final result</SectionTitle>
          <Podium podium={progress.podium.length ? progress.podium : [progress.champion]} />
        </Card>
      )}
      {hasKnockout && !progress.champion && <p className="text-sm text-gray-600">The knockout stage is under way. See the Fixtures tab for the bracket.</p>}
      {tables.map((table) => {
        const swiss = table.stage === "swiss";
        return (
          <Card key={table.stage}>
            <SectionTitle>{table.title}</SectionTitle>
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-testid={`standings-${table.stage}`}>
                <caption className="sr-only">{table.title}</caption>
                <thead>
                  <tr className="text-left text-xs text-gray-500 border-b border-gray-100">
                    <th className="py-2 pr-2 w-8">#</th>
                    <th className="py-2 pr-2">{t.config.kind === "team" ? "Team" : t.config.kind === "double" ? "Pair" : "Player"}</th>
                    <th className="py-2 px-2 text-right" title="Played">P</th>
                    <th className="py-2 px-2 text-right" title="Won">W</th>
                    <th className="py-2 px-2 text-right" title="Drawn">D</th>
                    <th className="py-2 px-2 text-right" title="Lost">L</th>
                    <th className="py-2 px-2 text-right" title={teamTie ? "Rubbers/boards for–against" : "For–against"}>{teamTie ? "Units" : "+/−"}</th>
                    {swiss && <th className="py-2 px-2 text-right" title="Buchholz: sum of opponents' scores (tie-break)">Buch.</th>}
                    <th className="py-2 pl-2 text-right">Pts</th>
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row) => (
                    <tr key={row.entryId} className={cx("border-b border-gray-50 last:border-0", mine.has(row.entryId) && "bg-indigo-50/60")}>
                      <td className="py-2 pr-2 tabular text-gray-500">{row.rank}</td>
                      <td className="py-2 pr-2 font-medium text-slate-800">{entryName(row.entryId)}{mine.has(row.entryId) && <span className="text-xs text-indigo-600"> · you</span>}</td>
                      <td className="py-2 px-2 text-right tabular">{row.played}</td>
                      <td className="py-2 px-2 text-right tabular">{row.won}</td>
                      <td className="py-2 px-2 text-right tabular">{row.drawn}</td>
                      <td className="py-2 px-2 text-right tabular">{row.lost}</td>
                      <td className="py-2 px-2 text-right tabular">{teamTie ? `${row.gf}–${row.ga}` : row.gd > 0 ? `+${row.gd}` : row.gd}</td>
                      {swiss && <td className="py-2 px-2 text-right tabular">{row.buchholz}</td>}
                      <td className="py-2 pl-2 text-right tabular font-bold">{row.points}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        );
      })}
    </div>
  );
}
