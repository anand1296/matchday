import { Choice, cx } from "../../components/ui.tsx";
import type { SportDef } from "../../engine/types.ts";
import { RATING_MAX, RATING_MIN, RATING_WORDS, overallRating, type SportRating } from "../../lib/ratings.ts";
import { useSports } from "../../state/session.ts";

export function RatingSlider({ id, label, value, onChange }: { id: string; label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="mb-2">
      <div className="flex justify-between text-sm mb-1">
        <label htmlFor={id} className="font-medium text-slate-700">
          {label}
        </label>
        <span className="text-emerald-700 font-semibold tabular">
          {value}/10 <span className="text-gray-500 font-normal">· {RATING_WORDS[value]}</span>
        </span>
      </div>
      <input id={id} type="range" min={RATING_MIN} max={RATING_MAX} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

function blank(sport: SportDef): SportRating {
  if (sport.skills.length) {
    return {
      sportId: sport.id,
      rating: 5,
      specialization: sport.specializations[0]?.id ?? null,
      skills: Object.fromEntries(sport.skills.map((s) => [s.id, 5])),
    };
  }
  return { sportId: sport.id, rating: 5 };
}

function RatingPanel({ sport, entry, onChange }: { sport: SportDef; entry: SportRating; onChange: (e: SportRating) => void }) {
  if (!sport.skills.length) {
    return <RatingSlider id={`rate-${sport.id}`} label={sport.ratingLabel} value={entry.rating} onChange={(rating) => onChange({ ...entry, rating })} />;
  }
  return (
    <div>
      {sport.specializations.length > 0 && (
        <fieldset className="mb-3">
          <legend className="text-sm font-medium text-slate-700 mb-1">Your specialization</legend>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={`${sport.name} specialization`}>
            {sport.specializations.map((sp) => (
              <button type="button"
                key={sp.id}
                role="radio"
                aria-checked={entry.specialization === sp.id}
                onClick={() => onChange({ ...entry, specialization: sp.id })}
                title={sp.description}
                className={cx(
                  "px-3 py-1.5 rounded-full text-sm border",
                  entry.specialization === sp.id ? "bg-indigo-600 text-white border-indigo-600" : "bg-white text-gray-700 border-gray-300 hover:border-indigo-300",
                )}
              >
                {sp.name}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {sport.skills.map((skill) => (
        <RatingSlider
          key={skill.id}
          id={`rate-${sport.id}-${skill.id}`}
          label={`${skill.name} rating`}
          value={entry.skills?.[skill.id] ?? 5}
          onChange={(v) => {
            const skills = { ...(entry.skills ?? {}), [skill.id]: v };
            onChange({ ...entry, skills, rating: overallRating(sport, { rating: entry.rating, skills }) });
          }}
        />
      ))}
    </div>
  );
}

/** Pick the sports you play and rate yourself in each. Used by sign-up and the profile. */
export function SportRatingEditor({ value, onChange }: { value: SportRating[]; onChange: (v: SportRating[]) => void }) {
  const sports = useSports();
  const toggle = (sport: SportDef) => {
    if (value.some((v) => v.sportId === sport.id)) onChange(value.filter((v) => v.sportId !== sport.id));
    else onChange([...value, blank(sport)]);
  };
  return (
    <div>
      <div className="grid sm:grid-cols-2 gap-3" role="group" aria-label="Sports you play">
        {sports.map((sport) => {
          const entry = value.find((v) => v.sportId === sport.id);
          return (
            <div key={sport.id} className={cx("rounded-2xl border transition-colors", entry ? "border-emerald-400 bg-emerald-50/50" : "border-gray-200 bg-white")}>
              <label className="flex items-center gap-3 p-4 cursor-pointer">
                <input type="checkbox" checked={!!entry} onChange={() => toggle(sport)} aria-label={`I play ${sport.name}`} />
                <span className="text-2xl">{sport.emoji}</span>
                <span className="font-semibold text-slate-800">{sport.name}</span>
              </label>
              {entry && (
                <div className="px-4 pb-4">
                  <RatingPanel
                    sport={sport}
                    entry={entry}
                    onChange={(next) => onChange(value.map((v) => (v.sportId === sport.id ? next : v)))}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="text-xs text-gray-500 mt-3">Ratings are just your own honest guess. Organisers can use them to seed draws and balance teams. You can change them any time.</p>
    </div>
  );
}

export { Choice };
