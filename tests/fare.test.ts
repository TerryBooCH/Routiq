import { describe, expect, it } from "vitest";
import { fareQuery, fareSearchUrl } from "@/lib/fare";

describe("fare search", () => {
  it("asks for the adult fare of a ride", () => {
    expect(fareQuery({ kind: "ride", from: "Nagoya", to: "Takayama", mode: "Bus", service: "Nohi bus" })).toBe("Nohi bus Nagoya to Takayama adult fare");
    expect(fareQuery({ kind: "ride", from: "A", to: "B", mode: "other" })).toBe("A to B adult fare");
  });
  it("asks for the adult entry price of a place", () => {
    expect(fareQuery({ kind: "entry", place: "Nagoya Castle", city: "Nagoya" })).toBe("Nagoya Castle Nagoya adult admission price");
    expect(fareSearchUrl({ kind: "entry", place: "Osaka Castle" })).toBe("https://www.google.com/search?q=Osaka%20Castle%20adult%20admission%20price");
  });
});
