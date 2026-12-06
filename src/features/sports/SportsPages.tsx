import { Badge, Button, Card, SectionTitle } from "../../components/ui.tsx";
import { FORMAT_INFO, describeScoring } from "../../engine/config.ts";
import type { SportDef } from "../../engine/types.ts";
import { canCreateTournaments } from "../../platform/types.ts";
import { href, navigate } from "../../state/route.ts";
import { session, useSport, useSports, useUser } from "../../state/session.ts";
import { toast, toastError } from "../../state/toast.ts";

const KIND_LABEL = { single: "Singles", double: "Doubles", team: "Teams" } as const;

export function SportsPage() {
  const sports = useSports();
  return (
    <div>
      <div className="flex items-end justify-between flex-wrap gap-3 mb-5">
        <div>
          <h1 className="text-3xl font-extrabold text-slate-800">Sports</h1>
          <p className="text-gray-600">Matchday knows the rules, scoring and tournament formats of each game. Don't see yours? Create it.</p>
        </div>
        <Button onClick={() => navigate("/sports/new")}>＋ Create a custom game</Button>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {sports.map((s) => (
          <a key={s.id} href={href(`/sports/${s.id}`)} className="block group hover:no-underline">
            <Card className="h-full group-hover:border-emerald-300 group-hover:shadow-md transition">
              <div className="flex items-start justify-between">
                <span className="text-4xl">{s.emoji}</span>
                {!s.builtin && <Badge tone="indigo">Custom</Badge>}
              </div>
              <h2 className="text-xl font-bold text-slate-800 mt-2">{s.name}</h2>
              <p className="text-sm text-gray-600 mb-3">{s.tagline}</p>
              <div className="flex flex-wrap gap-1.5">
                {s.participantKinds.map((k) => (
                  <Badge key={k} tone="green">
                    {KIND_LABEL[k]}
                  </Badge>
                ))}
                {s.formats.map((f) => (
                  <Badge key={f}>{FORMAT_INFO[f].name}</Badge>
                ))}
              </div>
            </Card>
          </a>
        ))}
      </div>
    </div>
  );
}

export function SportRules({ sport }: { sport: SportDef }) {
  return (
    <div className="grid gap-3">
      {sport.rules.map((section, i) => (
        <details key={section.title} open={i === 0} className="rounded-xl border border-gray-200 bg-white px-4 py-3">
          <summary className="cursor-pointer font-semibold text-slate-800">{section.title}</summary>
          <ul className="list-disc pl-5 mt-2 space-y-1.5 text-sm text-gray-700">
            {section.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}

export function SportPage({ id }: { id: string }) {
  const sport = useSport(id);
  const user = useUser();
  if (!sport) {
    return (
      <Card className="max-w-md mx-auto text-center">
        <div className="text-4xl mb-2">🤷</div>
        <p>We don't know that game.</p>
        <a href={href("/sports")}>See all sports</a>
      </Card>
    );
  }
  const mine = !sport.builtin && sport.createdBy && sport.createdBy === user?.id;
  return (
    <div className="grid gap-5 max-w-4xl mx-auto">
      <a href={href("/sports")} className="text-sm">
        ← All sports
      </a>
      <div className="flex items-start gap-4 flex-wrap">
        <span className="text-6xl">{sport.emoji}</span>
        <div className="flex-1 min-w-60">
          <h1 className="text-3xl font-extrabold text-slate-800">{sport.name}</h1>
          <p className="text-gray-600">{sport.description}</p>
        </div>
        {canCreateTournaments(user) && (
          <Button size="lg" onClick={() => navigate(`/t/new?sport=${sport.id}`)}>
            🏆 Create a {sport.name} tournament
          </Button>
        )}
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <Card>
          <SectionTitle>How it's played</SectionTitle>
          <dl className="text-sm grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
            <dt className="text-gray-500">Players</dt>
            <dd>{sport.participantKinds.map((k) => KIND_LABEL[k]).join(", ")}</dd>
            <dt className="text-gray-500">Scoring</dt>
            <dd>{describeScoring(sport.scoring)}</dd>
            <dt className="text-gray-500">League points</dt>
            <dd>
              Win {sport.points.win} · Draw {sport.points.draw} · Loss {sport.points.loss}
              {sport.teamPoints && ` (team matches: ${sport.teamPoints.win}/${sport.teamPoints.draw}/${sport.teamPoints.loss})`}
            </dd>
            <dt className="text-gray-500">Team size</dt>
            <dd>
              {sport.teamSize.min}-{sport.teamSize.max}
              {sport.teamMode === "boards" && ` · ${sport.boards ?? 4} boards, colours alternate`}
              {sport.teamMode === "rubbers" && " · played as rubbers (singles and doubles)"}
            </dd>
            <dt className="text-gray-500">Knockout tie</dt>
            <dd>{sport.knockoutTiebreak}</dd>
            {sport.skills.length > 0 && (
              <>
                <dt className="text-gray-500">Rated by</dt>
                <dd>{sport.skills.map((s) => s.name).join(" and ")}, with a specialization ({sport.specializations.map((s) => s.name).join(", ")})</dd>
              </>
            )}
          </dl>
        </Card>
        <Card>
          <SectionTitle>Tournament formats</SectionTitle>
          <ul className="space-y-2 text-sm">
            {sport.formats.map((f) => (
              <li key={f} className="flex gap-2">
                <span>{FORMAT_INFO[f].emoji}</span>
                <span>
                  <strong>{FORMAT_INFO[f].name}.</strong> <span className="text-gray-600">{FORMAT_INFO[f].blurb}</span>
                </span>
              </li>
            ))}
          </ul>
          {sport.teamPresets && sport.teamPresets.length > 0 && (
            <div className="mt-3 pt-3 border-t border-gray-100 text-sm">
              <p className="font-medium mb-1">Team tie layouts</p>
              <ul className="text-gray-600 space-y-0.5">
                {sport.teamPresets.map((p) => (
                  <li key={p.id}>
                    <strong>{p.name}:</strong> {p.description}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      </div>

      <div>
        <SectionTitle>Rules</SectionTitle>
        <SportRules sport={sport} />
      </div>

      {mine && (
        <Card className="border-red-100">
          <p className="text-sm text-gray-600 mb-2">You created this game. You can delete it while no tournament uses it.</p>
          <Button
            variant="danger"
            onClick={() =>
              void session
                .deleteSport(sport.id)
                .then(() => {
                  toast("info", `${sport.name} deleted`);
                  navigate("/sports");
                })
                .catch(toastError)
            }
          >
            Delete {sport.name}
          </Button>
        </Card>
      )}
    </div>
  );
}
