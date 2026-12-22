import { describe, expect, it } from "vitest";
import {
  REDACTED,
  redactBody,
  redactHeaders,
  redactString,
  redactUrl,
} from "../../src/server/discovery/capture/redact.ts";

// Assembled at runtime so secret scanners do not flag this file.
const fakeBrevoKey = ["xkeysib", "a1b2c3d4e5f6a1b2c3d4e5f6"].join("-");
const fakeJwt = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiIxIn0", "c2lnbmF0dXJl"].join(".");

describe("redaction", () => {
  it("drops header values except harmless ones, keeping names", () => {
    expect(
      redactHeaders({
        Cookie: "sid=abc",
        "X-Custom-Auth": "abc",
        "Content-Type": "application/json",
      }),
    ).toEqual({
      cookie: REDACTED,
      "x-custom-auth": REDACTED,
      "content-type": "application/json",
    });
  });

  it("removes keys and tokens wherever they appear in text", () => {
    const out = redactString(`key ${fakeBrevoKey} jwt ${fakeJwt}`);
    expect(out).not.toContain(fakeBrevoKey);
    expect(out).not.toContain("eyJ");
  });

  it("redacts nested secrets and real emails but keeps test emails and shape", () => {
    expect(
      redactBody(
        JSON.stringify({
          user: { email: "person@company.com", csrfToken: "x", id: 7 },
          contacts: [{ email: "eduardo@example.com", active: true }],
        }),
      ),
    ).toEqual({
      user: { email: "[EMAIL]", csrfToken: REDACTED, id: 7 },
      contacts: [{ email: "eduardo@example.com", active: true }],
    });
  });

  it("does not treat a lookalike domain as a test domain", () => {
    expect(redactString("a@notexample.com")).toBe("[EMAIL]");
  });

  it("redacts secrets in the query string and emails in the path", () => {
    const out = redactUrl(
      "https://app.brevo.com/contacts/person%40company.com?token=abc&page=2",
    );
    expect(out).not.toContain("person");
    expect(out).not.toContain("abc");
    expect(out).toContain("page=2");
  });

  it("never copies non-JSON bodies", () => {
    expect(redactBody("password=hunter2")).toBe("[non-JSON body, 16 chars]");
  });
});
