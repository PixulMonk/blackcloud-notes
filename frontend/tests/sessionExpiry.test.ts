import { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { describe, expect, it } from "vitest";

import { axiosInstance } from "@/lib/axios";
import { getAuthActions, subscribeToUserId } from "@/store/useAuthStore";
import { getDataEncryptionKey, getVaultActions } from "@/store/useVaultStore";

// Stands in for the server: answers every request with the given status.
const respondWith = (status: number) => {
  axiosInstance.defaults.adapter = async (
    config: InternalAxiosRequestConfig,
  ) => {
    const response = {
      data: { user: { _id: "u1" } },
      status,
      statusText: "",
      headers: {},
      config,
    };
    if (status < 400) return response;
    throw new AxiosError("failed", undefined, config, null, response);
  };
};

const signIn = async () => {
  respondWith(200);
  const bytes = new Uint8Array(32).fill(1);
  await getAuthActions().signup("n", "e", bytes, "dek", bytes, {} as never);
  getVaultActions().setKeys(new Uint8Array(32), new Uint8Array(32).fill(1));
};

describe("a session the server no longer accepts", () => {
  it("signs the user out and drops the keys on a 401", async () => {
    const seen: (string | null)[] = [];
    await signIn();
    const stop = subscribeToUserId((id) => seen.push(id));

    respondWith(401);
    await expect(axiosInstance.patch("notes/1")).rejects.toThrow();

    expect(seen).toEqual([null]);
    expect(getDataEncryptionKey()).toBeFalsy();
    stop();
  });

  it("stays signed in after any other error", async () => {
    const seen: (string | null)[] = [];
    await signIn();
    const stop = subscribeToUserId((id) => seen.push(id));

    respondWith(500);
    await expect(axiosInstance.patch("notes/1")).rejects.toThrow();

    expect(seen).toEqual([]);
    expect(getDataEncryptionKey()).toBeTruthy();
    stop();
  });
});
