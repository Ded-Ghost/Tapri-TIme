import { describe, expect, it } from "vitest";
import { interpretWithRules } from "./rules";

const bill = [
  { id: "chai", name: "Masala Chai", quantity: 5 },
  { id: "samosa", name: "Samosa Pav", quantity: 4 },
  { id: "sandwich", name: "Cheese Grill Sandwich", quantity: 1 },
  { id: "coffee", name: "Cold Coffee", quantity: 1 },
  { id: "momos", name: "Veg Momos", quantity: 2 },
];

describe("interpretWithRules", () => {
  it("understands the classic sentence", () => {
    const r = interpretWithRules("I had two chai, one samosa and half the sandwich", bill);
    expect(r.matches.map((m) => [m.itemId, m.mode, m.value])).toEqual([
      ["chai", "units", 200],
      ["samosa", "units", 100],
      ["sandwich", "units", 50],
    ]);
    expect(r.clarifications).toEqual([]);
  });

  it("handles shared dishes, digits, synonyms and typos", () => {
    const r = interpretWithRules("2 cutting tea + shared the momos, 1 cold cofee", bill);
    expect(r.matches.map((m) => [m.itemId, m.mode, m.value])).toEqual([
      ["chai", "units", 200],
      ["momos", "share", 100],
      ["coffee", "units", 100],
    ]);
  });

  it("asks instead of inventing", () => {
    const r = interpretWithRules("one pizza and 3 sandwiches", bill);
    expect(r.matches).toEqual([]);
    expect(r.clarifications).toHaveLength(2);
    expect(r.clarifications[0].question).toMatch(/couldn't find/i);
    expect(r.clarifications[1].question).toMatch(/only has 1/);
  });

  it("asks which one when two items fit equally", () => {
    const r = interpretWithRules("one coffee", [
      { id: "a", name: "Cold Coffee", quantity: 1 },
      { id: "b", name: "Hot Coffee", quantity: 1 },
    ]);
    expect(r.matches).toEqual([]);
    expect(r.clarifications[0].candidateItemIds).toEqual(["a", "b"]);
  });
});
