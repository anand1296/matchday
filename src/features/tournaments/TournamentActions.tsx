import { CalendarPlus, Share2 } from "lucide-react";
import { useState } from "react";
import { Button, Modal } from "../../components/ui.tsx";
import type { SportDef } from "../../engine/types.ts";
import { calendarFile, googleCalendarUrl, inviteText, type CalendarEvent } from "../../lib/schedule.ts";
import type { TournamentView } from "../../platform/types.ts";
import { useMode } from "../../state/session.ts";
import { toast, toastError } from "../../state/toast.ts";

const KIND = { single: "Singles", double: "Doubles", team: "Teams" } as const;

/** The public link to a tournament (always the overview page, without the current tab). */
const tournamentUrl = (id: string) => `${window.location.origin}/t/${id}`;

/**
 * Share a tournament: the phone's share sheet (WhatsApp, Messages…) where there is one, otherwise the
 * invite is copied. Organisers see "Invite players" while registration is open.
 */
export function ShareInviteButton({ t, sport, organiser }: { t: TournamentView; sport: SportDef; organiser: boolean }) {
  const open = t.status === "registration" && new Date(t.registrationDeadline).getTime() > Date.now();
  const url = tournamentUrl(t.id);
  const format = t.config.kind === "team" ? `Teams of up to ${t.config.teamSize}` : KIND[t.config.kind];
  const text = inviteText({ ...t, sportName: sport.name, sportIcon: sport.emoji, format, registrationOpen: open });

  const share = async () => {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: t.name, text, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return; // they closed the sheet
        // Otherwise (not allowed here, say) fall back to copying.
      }
    }
    try {
      await navigator.clipboard.writeText(`${text}\n${url}`);
      toast("success", open ? "Invite copied. Paste it into WhatsApp or anywhere." : "Link copied");
    } catch (error) {
      toastError(error instanceof Error ? new Error("Couldn't copy. Copy the address from your browser instead.") : error);
    }
  };

  return (
    <Button size="sm" variant={organiser && open ? "primary" : "secondary"} onClick={() => void share()} data-testid="share-invite">
      <Share2 className="h-4 w-4" aria-hidden="true" />
      {organiser && open ? "Invite players" : "Share"}
    </Button>
  );
}

/** Add the tournament to a calendar: an .ics file (Apple, Outlook…) or Google Calendar. */
export function AddToCalendarButton({ t, sport }: { t: TournamentView; sport: SportDef }) {
  const [open, setOpen] = useState(false);
  const mode = useMode();
  if (!t.startsAt) return null;
  const event: CalendarEvent = { id: t.id, name: t.name, startsAt: t.startsAt, endsAt: t.endsAt, venue: t.venue, summary: `${sport.name} tournament on Matchday`, url: tournamentUrl(t.id) };
  const fileName = `${t.name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "tournament"}.ics`;

  const downloadIcs = () => {
    // Served by the API in server mode (phones open calendar files from a real URL most reliably);
    // built in the browser in demo mode.
    if (mode === "server") {
      window.location.href = `/api/tournaments/${encodeURIComponent(t.id)}/calendar.ics`;
    } else {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([calendarFile(event)], { type: "text/calendar;charset=utf-8" }));
      link.download = fileName;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    }
    setOpen(false);
  };

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)} data-testid="add-to-calendar">
        <CalendarPlus className="h-4 w-4" aria-hidden="true" />
        Add to calendar
      </Button>
      <Modal open={open} title="Add to your calendar" onClose={() => setOpen(false)}>
        <div className="grid gap-2">
          <Button variant="secondary" onClick={downloadIcs}>
            Apple Calendar, Outlook or other (.ics)
          </Button>
          <a href={googleCalendarUrl(event)} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)} className="rounded-xl font-medium inline-flex items-center justify-center gap-2 px-4 py-2 text-base bg-white text-gray-800! border border-gray-300 hover:bg-gray-50 hover:no-underline shadow-sm">
            Google Calendar
          </a>
        </div>
      </Modal>
    </>
  );
}
