import { motion } from "framer-motion";
import { Button, Card, SectionTitle } from "../../components/ui.tsx";
import { FORMAT_INFO } from "../../engine/config.ts";
import { href, navigate } from "../../state/route.ts";
import { useResource } from "../../state/resource.ts";
import { canCreateTournaments } from "../../platform/types.ts";
import { getApi, useSports, useUser } from "../../state/session.ts";
import { TournamentCard } from "../tournaments/TournamentCard.tsx";

export default function HomePage() {
  const user = useUser();
  const sports = useSports();
  const tournaments = useResource("tournaments", () => getApi().listTournaments());
  const active = tournaments.filter((t) => t.status !== "completed").slice(0, 3);
  return (
    <div className="grid gap-10">
      <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="text-center pt-6 sm:pt-12">
        <p className="text-sm font-semibold tracking-widest text-emerald-700 uppercase mb-2">Fixtures · Brackets · Standings</p>
        <h1 className="text-5xl sm:text-6xl font-extrabold tracking-tight text-slate-800">
          Run the whole tournament.
          <br />
          <span className="bg-linear-to-r from-emerald-600 to-indigo-600 bg-clip-text text-transparent">Settle every tie.</span>
        </h1>
        <p className="text-gray-600 max-w-2xl mx-auto mt-4 text-lg">
          Matchday builds the draw, keeps the score and updates the table for football, basketball, badminton, table tennis, chess, carrom, cricket and any game you invent.
        </p>
        <div className="flex flex-wrap justify-center gap-3 mt-7">
          {canCreateTournaments(user) && (
            <Button size="lg" onClick={() => navigate("/t/new")}>
              🏆 Create a tournament
            </Button>
          )}
          <Button size="lg" variant={canCreateTournaments(user) ? "secondary" : "primary"} onClick={() => navigate("/tournaments")}>
            Browse tournaments
          </Button>
        </div>
        {!user && (
          <p className="text-sm text-gray-500 mt-4">
            New? <a href={href("/signup")}>Create a free account</a>: just a name, a username and your date of birth.
          </p>
        )}
      </motion.section>

      <section>
        <SectionTitle aside={<a href={href("/sports")} className="text-sm">All sports →</a>}>Pick your game</SectionTitle>
        <div className="flex flex-wrap gap-3">
          {sports.map((s) => (
            <a key={s.id} href={href(`/sports/${s.id}`)} className="rounded-2xl bg-white/90 border border-gray-100 shadow-sm px-4 py-3 flex items-center gap-2 text-slate-800 hover:border-emerald-300 hover:no-underline">
              <span className="text-2xl">{s.emoji}</span>
              <span className="font-medium">{s.name}</span>
            </a>
          ))}
          <a href={href("/sports/new")} className="rounded-2xl border-2 border-dashed border-gray-300 px-4 py-3 text-gray-600 hover:border-emerald-400 hover:no-underline">
            ＋ Your own game
          </a>
        </div>
      </section>

      <section>
        <SectionTitle aside={<a href={href("/tournaments")} className="text-sm">See all →</a>}>Happening now</SectionTitle>
        {active.length ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {active.map((t) => (
              <TournamentCard key={t.id} t={t} />
            ))}
          </div>
        ) : (
          <Card className="text-center text-gray-600">No tournaments are running yet. Start the first one!</Card>
        )}
      </section>

      <section className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
        {(Object.keys(FORMAT_INFO) as (keyof typeof FORMAT_INFO)[]).map((f) => (
          <Card key={f}>
            <div className="text-3xl mb-1">{FORMAT_INFO[f].emoji}</div>
            <h3 className="font-bold text-slate-800">{FORMAT_INFO[f].name}</h3>
            <p className="text-sm text-gray-600">{FORMAT_INFO[f].blurb}</p>
          </Card>
        ))}
      </section>
    </div>
  );
}
