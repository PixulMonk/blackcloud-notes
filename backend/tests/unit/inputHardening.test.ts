import { buildRes } from "../../src/lib/testHelpers";
import {
  forgotPassword,
  getLoginMetadata,
  login,
  resendVerificationEmail,
  resetPassword,
  signup,
  verifyEmail,
} from "../../src/controllers/auth.controller";
import { User } from "../../src/models/user.model";
import { sendWelcomeEmail } from "../../src/mailer/emails";
import { emailClient } from "../../src/mailer/emailClient";
import { escapeHtml } from "../../src/utils/escapeHtml";
import { isVercelPreview } from "../../src/utils/isVercelPreview";

jest.mock("../../src/models/user.model");
jest.mock("../../src/mailer/emailClient");

const operator = { $gt: "" };
const flush = () => new Promise(setImmediate);

describe("database operators in place of text", () => {
  beforeEach(() => jest.clearAllMocks());

  it.each([
    ["login metadata", getLoginMetadata, { email: operator }],
    ["login", login, { email: operator, authToken: "a" }],
    ["verify email", verifyEmail, { code: operator }],
    ["forgot password", forgotPassword, { email: operator }],
    ["resend verification", resendVerificationEmail, { email: operator }],
    [
      "reset password",
      resetPassword,
      {
        newAuthToken: operator,
        newProtectedDEK: "d",
        newArgon2Salt: "s",
        argon2Params: {},
      },
    ],
    [
      "signup",
      signup,
      {
        name: "n",
        email: operator,
        authToken: "a",
        protectedDEK: "d",
        argon2Salt: "s",
        argon2Params: {},
      },
    ],
  ])("never reach a query: %s", async (_label, handler, body) => {
    const next = jest.fn();

    (handler as any)({ body, params: { token: "t" } }, buildRes(), next);
    await flush();

    expect(next).toHaveBeenCalledWith(expect.any(Error));
    expect(User.findOne).not.toHaveBeenCalled();
  });
});

describe("user text in emails", () => {
  it("escapes HTML", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;",
    );
  });

  it("escapes the name in a real template", async () => {
    await sendWelcomeEmail("<b>$&</b>", "a@example.com");

    const { html } = (emailClient.send as jest.Mock).mock.calls[0][0];
    expect(html).toContain("&lt;b&gt;$&amp;&lt;/b&gt;");
    expect(html).not.toContain("<b>$");
  });
});

describe("isVercelPreview", () => {
  it.each([
    "https://blackcloud-notes-frontend-4nl2cj000-pixulmonks-projects.vercel.app",
    "https://blackcloud-notes-frontend-git-staging-pixulmonks-projects.vercel.app",
    "https://blackcloud-notes-frontend-pixulmonks-projects.vercel.app",
  ])("allows our previews: %s", (origin) => {
    expect(isVercelPreview(origin)).toBe(true);
  });

  it.each([
    "https://blackcloud-notes-frontend-evil.vercel.app",
    "https://blackcloud-notes-frontend-x.example.com/.vercel.app",
    "http://blackcloud-notes-frontend-a-pixulmonks-projects.vercel.app",
    "https://blackcloud-notes-frontend-a-pixulmonks-projects.vercel.app.evil.com",
  ])("refuses others: %s", (origin) => {
    expect(isVercelPreview(origin)).toBe(false);
  });
});
