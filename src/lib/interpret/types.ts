import type { ClaimMode } from "../types";

export interface InterpretItem {
  id: string;
  name: string;
  quantity: number;
}

export interface InterpretMatch {
  itemId: string;
  mode: ClaimMode;
  /** centi-units for "units", centi-weight for "share" */
  value: number;
  phrase: string;
  confidence: number;
}

export interface Clarification {
  phrase: string;
  question: string;
  candidateItemIds: string[];
}

export interface InterpretResult {
  matches: InterpretMatch[];
  clarifications: Clarification[];
  engine: "gemini" | "rules";
}
