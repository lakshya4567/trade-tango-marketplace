export const CHAIN_STATUS_LABEL: Record<string, string> = {
  forming: "Waiting for answers",
  active: "Underway",
  completed: "Completed",
  cancelled: "Cancelled",
  failed: "Could not start",
};

export function chainTone(status: string): "neutral" | "gold" | "good" | "bad" {
  if (status === "completed") return "good";
  if (status === "forming" || status === "active") return "gold";
  return "bad";
}

export const MEMBER_STATUS_LABEL: Record<string, string> = { invited: "Not answered yet", accepted: "Accepted", declined: "Declined" };

export const DEFAULT_STATUS_LABEL: Record<string, string> = {
  reported: "Under review",
  penalty_set: "Penalty decided",
  waived: "No penalty",
  appealed: "Appeal under review",
  appeal_upheld: "Appeal accepted — penalty removed",
  appeal_rejected: "Appeal rejected — penalty stands",
};

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** Finds a listing id inside a pasted listing link or a bare id. */
export function listingIdFrom(text: string): string | null {
  return UUID.exec(text)?.[0]?.toLowerCase() ?? null;
}
