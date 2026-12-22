export interface Workload {
  window: { start: string; end: string };
  absence: { start: string; end: string } | null;
  affected: string[];
  free_minutes: number;
  committed_minutes: number;
  extra_minutes: number;
  adjusted_minutes: number;
  factor: number;
  samples: number;
  balance_minutes: number;
  risk_count: number;
  unknown_count: number;
  calendar_connected: boolean;
  priorities: {
    project: string; title: string; deadline: string; minutes: number;
    booked_minutes: number; available_before_deadline: number;
    group: boolean; at_risk: boolean; k: number | null;
  }[];
}

export interface Answer {
  review?: import("./review-logic").Review;
  kind: string;
  reply: string;
  options: { id: string; title: string }[];
  suggestions: string[];
  workload?: Workload;
}

export interface Exchange {
  request: string;
  question: string;
  answer: Answer;
}

export function historyForChat(turns: Exchange[]) {
  const lines = turns.slice(-3).flatMap(({ question, answer }) => [
    { role: "user", text: question },
    { role: "assistant", text: answer.reply },
  ]);
  while (lines.reduce((n, line) => n + line.text.length, 0) > 2000) lines.splice(0, 2);
  return lines;
}

export function duration(value: number) {
  const minutes = Math.abs(value);
  const hours = Math.floor(minutes / 60);
  return [hours && hours + " giờ", (!hours || minutes % 60) && minutes % 60 + " phút"]
    .filter(Boolean).join(" ");
}

// Keep the profile's wall clock even when the browser is in another time zone.
export function localTime(iso: string) {
  return iso.slice(8, 10) + "/" + iso.slice(5, 7) + " · " + iso.slice(11, 16);
}
