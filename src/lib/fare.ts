/** Shared between the server lookup and the client fallback link. */
export type FareQuery = { kind: "ride" | "entry"; from?: string; to?: string; mode?: string; service?: string; place?: string; city?: string };

export function fareQuery(q: FareQuery): string {
  if (q.kind === "ride") {
    const how = q.service || (q.mode && q.mode !== "other" ? q.mode : "");
    return [how, q.from, "to", q.to, "adult fare"].filter(Boolean).join(" ");
  }
  return [q.place, q.city, "adult admission price"].filter(Boolean).join(" ");
}
export const fareSearchUrl = (q: FareQuery) => `https://www.google.com/search?q=${encodeURIComponent(fareQuery(q))}`;
