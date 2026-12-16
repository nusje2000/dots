import { describe, expect, it } from "bun:test";
import { appUrl } from "./apps.ts";

describe("appUrl", () => {
  it.each([
    ["https://linear.app/riotbyte/issue/RIOT-741", "linear://riotbyte/issue/RIOT-741"],
    ["https://linear.app/riotbyte/issue/RIOT-741/some-title#comment-1", "linear://riotbyte/issue/RIOT-741/some-title#comment-1"],
    ["https://app.clickup.com/t/86c0abc", "clickup://app.clickup.com/t/86c0abc"],
    ["https://app.clickup.com/9012/v/l/6-123?pr=4", "clickup://app.clickup.com/9012/v/l/6-123?pr=4"],
  ])("sends %p to the app", (url, expected) => {
    expect(appUrl(url)).toBe(expected);
  });

  it.each([["https://github.com/o/r/pull/1"], ["http://linear.app/x"], ["https://clickup.com/t/1"], ["not a url"]])(
    "leaves %p to the browser",
    (url) => {
      expect(appUrl(url)).toBeNull();
    },
  );
});
