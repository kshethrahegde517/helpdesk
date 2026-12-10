import { PRIORITY_LABEL, STATUS_LABEL } from "@/lib/format";
import type { Activity, Priority, TicketStatus } from "@/lib/types";

type Ref = { id: number; name: string } | null | undefined;
const name = (r: unknown) => (r as Ref)?.name ?? "nobody";

const FIELD_LABEL: Record<string, string> = {
  subject: "subject",
  description: "description",
  module_id: "module",
  submodule_id: "submodule",
  category_id: "category",
  subcategory_id: "subcategory",
  priority: "priority",
};

/** Human-readable sentence for a ticket history entry. */
export function describeActivity(a: Activity): string {
  const d = a.details;
  switch (a.action) {
    case "created":
      return `created the ticket with ${PRIORITY_LABEL[d.priority as Priority] ?? d.priority} priority`;
    case "status_changed": {
      const s = `changed status from ${STATUS_LABEL[d.from as TicketStatus]} to ${STATUS_LABEL[d.to as TicketStatus]}`;
      return d.automatic ? `${s} (automatic)` : s;
    }
    case "assigned":
      return `assigned the ticket to ${name(d.to)}`;
    case "reassigned":
      return `reassigned the ticket from ${name(d.from)} to ${name(d.to)}`;
    case "unassigned":
      return `unassigned ${name(d.from)}`;
    case "escalated": {
      const target = [d.to_level && `level ${name(d.to_level)}`, d.to_assignee && name(d.to_assignee)].filter(Boolean).join(" / ");
      return `escalated the ticket to ${target}`;
    }
    case "reply_added":
      return "replied";
    case "note_added":
      return "added an internal note";
    case "attachment_added":
      return `attached ${(d.files as string[] | undefined)?.join(", ") ?? "files"}`;
    case "updated": {
      const fields = Object.keys(d).map((k) => {
        if (k === "priority") {
          const p = d.priority as { from: Priority; to: Priority };
          return `priority ${PRIORITY_LABEL[p.from]} → ${PRIORITY_LABEL[p.to]}`;
        }
        return FIELD_LABEL[k] ?? k;
      });
      return `updated ${fields.join(", ")}`;
    }
    default:
      return a.action.replace(/_/g, " ");
  }
}
