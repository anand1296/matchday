import { useState } from "react";
import { Button, EmptyState, Segmented } from "../../components/ui.tsx";
import { navigate } from "../../state/route.ts";
import { useResource } from "../../state/resource.ts";
import { canCreateTournaments } from "../../platform/types.ts";
import { getApi, useSports, useUser } from "../../state/session.ts";
import { TournamentCard } from "./TournamentCard.tsx";

type Filter = "all" | "open" | "live" | "completed";

export function TournamentsPage() {
  const user = useUser();
  const tournaments = useResource("tournaments", () => getApi().listTournaments());
  const sports = useSports();
  const [filter, setFilter] = useState<Filter>("all");
  const [sportId, setSportId] = useState("");
  const shown = tournaments.filter((t) => {
    if (sportId && t.sportId !== sportId) return false;
    if (filter === "open") return t.status === "registration";
    if (filter === "live") return t.status === "live";
    if (filter === "completed") return t.status === "completed";
    return true;
  });
  return (
    <div>
      <div className="flex items-end justify-between flex-wrap gap-3 mb-5">
        <div>
          <h1 className="text-3xl font-extrabold text-slate-800">Tournaments</h1>
          <p className="text-gray-600">Join one, follow the draw and standings, or run your own.</p>
        </div>
        {canCreateTournaments(user) && <Button onClick={() => navigate("/t/new")}>＋ Create a tournament</Button>}
      </div>
      <div className="flex flex-wrap items-center gap-3 mb-5">
        <Segmented
          label="Status"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All" },
            { value: "open", label: "Open to join" },
            { value: "live", label: "Live" },
            { value: "completed", label: "Completed" },
          ]}
        />
        <select aria-label="Sport" value={sportId} onChange={(e) => setSportId(e.target.value)} className="max-w-48!">
          <option value="">Every sport</option>
          {sports.map((s) => (
            <option key={s.id} value={s.id}>
              {s.emoji} {s.name}
            </option>
          ))}
        </select>
      </div>
      {shown.length === 0 ? (
        <EmptyState emoji="🏟️" title={tournaments.length ? "Nothing matches those filters" : "No tournaments yet"}>
          {tournaments.length ? "Try another filter." : "Be the first: create a tournament and invite your friends to join."}
        </EmptyState>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {shown.map((t) => (
            <TournamentCard key={t.id} t={t} />
          ))}
        </div>
      )}
    </div>
  );
}
