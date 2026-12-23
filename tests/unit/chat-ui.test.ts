import { describe, expect, it } from "vitest";
import { promptForRun, toolsForRun } from "../../src/server/agent/run.ts";
import { brevo } from "../../src/server/products/brevo.ts";

describe("chat visuals", () => {
  it("tells the agent to draw a real chart in the conversation", () => {
    expect(promptForRun(brevo)).toMatch(/generateSandboxedUi/);
    expect(promptForRun(brevo)).toMatch(/Do not fake a chart/);
  });

  it("keeps the catalog tools and adds the UI tool from the run", () => {
    const tools = toolsForRun(
      { product: brevo, threadId: "t", approve: async () => false },
      [{
        name: "generateSandboxedUi",
        description: "Draw a view in the conversation.",
        parameters: { type: "object", properties: { html: { type: "string" } } },
      }],
    );
    expect(Object.keys(tools)).toEqual(expect.arrayContaining([
      "search_catalog", "get_action", "execute_action", "generateSandboxedUi",
    ]));
  });

  it("appends the design guidance without dropping the catalog instructions", () => {
    const prompt = promptForRun(brevo, [{ description: "Design guidelines", value: "Use the dark ground." }]);
    expect(prompt.startsWith(promptForRun(brevo))).toBe(true);
    expect(prompt).toContain("Use the dark ground.");
  });
});
