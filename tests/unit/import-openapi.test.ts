import { describe, expect, it } from "vitest";
import { classifyRisk, confirmationReason } from "../../src/server/catalog/risk.ts";
import { importOpenApi } from "../../src/server/discovery/public/import-openapi.ts";

const doc = {
  openapi: "3.0.1",
  servers: [{ url: "https://api.test/v1" }],
  paths: {
    "/lists": {
      get: { tags: ["Lists"], summary: "Get lists", responses: { 200: { description: "ok" } } },
      post: {
        tags: ["Lists"],
        summary: "Create a list",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/List" },
              example: { name: "A" },
            },
          },
        },
        responses: {
          201: { description: "Created" },
          400: { $ref: "#/components/responses/Bad" },
        },
      },
    },
    "/lists/{id}": {
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
      get: {
        tags: ["Lists"],
        summary: "Get a list",
        parameters: [
          { name: "fields", in: "query", explode: false, description: "Fields", schema: { type: "array" } },
        ],
        responses: {},
      },
    },
  },
  components: {
    responses: {
      Bad: {
        description: "bad request",
        content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
      },
    },
    schemas: {
      Error: { type: "object", properties: { code: { type: "string" } } },
      List: {
        type: "object",
        required: ["name"],
        properties: {
          name: { type: "string", nullable: true, description: "List name" },
          children: { type: "array", items: { $ref: "#/components/schemas/List" } },
        },
      },
    },
  },
};

const actions = importOpenApi(doc, { product: "test", sourceUrl: "https://api.test/spec" });
const byId = Object.fromEntries(actions.map((a) => [a.id, a]));

describe("importOpenApi", () => {
  it("creates readable IDs without operationId", () => {
    expect(Object.keys(byId)).toEqual([
      "lists.get_lists",
      "lists.create_a_list",
      "lists.get_a_list",
    ]);
  });

  it("keeps body detail, examples and error schemas", () => {
    const create = byId["lists.create_a_list"]!;
    const body = (create.request.inputSchema.properties as any).body;
    expect(body.properties.name).toEqual({
      type: "string",
      nullable: true,
      description: "List name",
    });
    expect(create.request.inputSchema.required).toEqual(["body"]);
    expect(create.request.examples).toEqual([{ name: "A" }]);
    expect(create.response.errors[0]).toMatchObject({
      status: "400",
      schema: { properties: { code: { type: "string" } } },
    });
  });

  it("terminates on recursive schemas", () => {
    expect(JSON.stringify(byId["lists.create_a_list"])).toContain("#/$defs/List");
  });

  it("keeps shared path parameters and query encoding hints", () => {
    const props = byId["lists.get_a_list"]!.request.inputSchema.properties as any;
    expect(props.path.required).toEqual(["id"]);
    expect(props.query.properties.fields).toMatchObject({ explode: false, description: "Fields" });
  });

  it("links IDs to their source and writes to their verification", () => {
    expect(byId["lists.get_a_list"]!.dependsOn).toEqual([
      { field: "path.id", actionId: "lists.get_lists" },
    ]);
    expect(byId["lists.create_a_list"]!.verifyWith).toBe("lists.get_a_list");
  });
});

describe("risk", () => {
  it.each([
    ["GET", "/contacts", "Get contacts", "read"],
    ["POST", "/contacts", "Create a contact", "write"],
    ["DELETE", "/contacts/{id}", "Delete a contact", "destructive"],
    ["POST", "/contacts/lists/{id}/contacts/remove", "Remove from list", "destructive"],
    ["POST", "/emailCampaigns/{id}/sendNow", "Send now", "sends"],
    ["PUT", "/emailCampaigns/{id}/status", "Update status", "sends"],
    ["POST", "/smtp/email", "Transactional email", "sends"],
    ["POST", "/organization/user/invitation/send", "Invite", "sends"],
    ["POST", "/corporate/subAccount/key", "Create an API key for a sub-account", "access"],
    ["POST", "/corporate/ssoToken", "Generate SSO token", "access"],
    ["POST", "/webhooks", "Create a webhook", "access"],
  ])("%s %s is %s", (method, path, title, expected) => {
    expect(classifyRisk({ method, path, title })).toBe(expected);
  });

  it("asks for confirmation when the input schedules a send", () => {
    const write = { risk: "write" as const };
    expect(confirmationReason(write, { body: { name: "x" } })).toBeNull();
    expect(confirmationReason(write, { body: { scheduledAt: "2027-01-01" } })).toContain("schedules");
  });
});
