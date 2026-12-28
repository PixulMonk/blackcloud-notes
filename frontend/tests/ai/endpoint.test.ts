import { describe, expect, it } from "vitest";
import {
  checkEndpoint,
  isLoopbackEndpoint,
  isLoopbackHostname,
} from "@/lib/ai/endpoint";

describe("isLoopbackHostname", () => {
  it.each([
    "localhost",
    "LOCALHOST",
    "ollama.localhost",
    "127.0.0.1",
    "127.5.6.7",
    "::1",
    "[::1]",
  ])("treats %s as loopback", (host) => {
    expect(isLoopbackHostname(host)).toBe(true);
  });

  it.each([
    "192.168.1.20",
    "10.0.0.5",
    "example.com",
    "localhost.evil.com",
    "127.0.0.1.evil.com",
    "128.0.0.1",
    "0.0.0.0",
  ])("does not treat %s as loopback", (host) => {
    expect(isLoopbackHostname(host)).toBe(false);
  });
});

describe("checkEndpoint", () => {
  it("accepts the default endpoint and normalizes to an origin", () => {
    const result = checkEndpoint(" http://localhost:11434/ ");
    expect(result).toMatchObject({
      ok: true,
      origin: "http://localhost:11434",
      loopback: true,
    });
  });

  it("flags non-loopback hosts without rejecting them", () => {
    const result = checkEndpoint("http://192.168.1.20:11434");
    expect(result).toMatchObject({ ok: true, loopback: false });
  });

  it("rejects empty, malformed, non-http, and credentialed values", () => {
    expect(checkEndpoint("")).toEqual({ ok: false, reason: "empty" });
    expect(checkEndpoint("localhost:11434")).toMatchObject({ ok: false });
    expect(checkEndpoint("not a url")).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(checkEndpoint("ftp://localhost")).toEqual({
      ok: false,
      reason: "protocol",
    });
    expect(checkEndpoint("http://user:pw@localhost:11434")).toEqual({
      ok: false,
      reason: "credentials",
    });
  });

  it("isLoopbackEndpoint is false for invalid input", () => {
    expect(isLoopbackEndpoint("nonsense")).toBe(false);
    expect(isLoopbackEndpoint("http://127.0.0.1:11434")).toBe(true);
  });
});
