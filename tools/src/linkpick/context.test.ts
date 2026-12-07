import { describe, expect, it } from "bun:test";
import { parseBatchCheck } from "./context.ts";

describe("parseBatchCheck", () => {
  it("maps each commit input to its full sha and drops the rest", () => {
    const output = ["aaaaaaa1111 commit 200", "bbbbbbb^{commit} missing", "ccccccc^{commit} ambiguous", ""].join("\n");
    expect([...parseBatchCheck(["aaaaaaa", "bbbbbbb", "ccccccc"], output)]).toEqual([["aaaaaaa", "aaaaaaa1111"]]);
  });
});
