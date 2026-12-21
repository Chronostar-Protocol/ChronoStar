import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_MAINNET_PASSPHRASE,
  DEFAULT_TESTNET_PASSPHRASE,
  resolveNetworkPassphrase,
} from "./config";

describe("resolveNetworkPassphrase", () => {
  it("defaults to testnet when nothing is set", () => {
    expect(resolveNetworkPassphrase({})).toBe(DEFAULT_TESTNET_PASSPHRASE);
    expect(resolveNetworkPassphrase({ NEXT_PUBLIC_ENVIRONMENT: "testnet" })).toBe(
      DEFAULT_TESTNET_PASSPHRASE,
    );
  });

  it("defaults to the public passphrase for mainnet / production", () => {
    expect(resolveNetworkPassphrase({ NEXT_PUBLIC_ENVIRONMENT: "mainnet" })).toBe(
      DEFAULT_MAINNET_PASSPHRASE,
    );
    expect(resolveNetworkPassphrase({ NEXT_PUBLIC_ENVIRONMENT: "production" })).toBe(
      DEFAULT_MAINNET_PASSPHRASE,
    );
    expect(resolveNetworkPassphrase({ NODE_ENV: "production" })).toBe(
      DEFAULT_MAINNET_PASSPHRASE,
    );
  });

  it("uses a custom canonical passphrase", () => {
    expect(
      resolveNetworkPassphrase({
        NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE: "Custom Network ; 2026",
        NEXT_PUBLIC_ENVIRONMENT: "mainnet",
      }),
    ).toBe("Custom Network ; 2026");
  });

  it("keeps the legacy alias working, with its previous precedence", () => {
    expect(
      resolveNetworkPassphrase({
        NEXT_PUBLIC_NETWORK_PASSPHRASE: "Legacy Network ; 2026",
      }),
    ).toBe("Legacy Network ; 2026");
    // Both set: legacy wins, matching the previous signing path.
    expect(
      resolveNetworkPassphrase({
        NEXT_PUBLIC_NETWORK_PASSPHRASE: "Legacy Network ; 2026",
        NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE: "Custom Network ; 2026",
      }),
    ).toBe("Legacy Network ; 2026");
  });

  it("treats blank values as unset", () => {
    expect(
      resolveNetworkPassphrase({
        NEXT_PUBLIC_NETWORK_PASSPHRASE: "  ",
        NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE: "",
      }),
    ).toBe(DEFAULT_TESTNET_PASSPHRASE);
  });
});

describe("NETWORK_PASSPHRASE (display) agrees with getNetworkPassphrase (signing)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function loadWithEnv(env: Record<string, string>) {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_NETWORK_PASSPHRASE", env.NEXT_PUBLIC_NETWORK_PASSPHRASE ?? "");
    vi.stubEnv(
      "NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE",
      env.NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE ?? "",
    );
    vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", env.NEXT_PUBLIC_ENVIRONMENT ?? "");
    vi.stubEnv("NODE_ENV", env.NODE_ENV ?? "test");
    const network = await import("./network");
    const config = await import("./config");
    return { network, config };
  }

  it.each<[string, Record<string, string>, string]>([
    ["testnet default", {}, DEFAULT_TESTNET_PASSPHRASE],
    [
      "public default",
      { NEXT_PUBLIC_ENVIRONMENT: "mainnet" },
      DEFAULT_MAINNET_PASSPHRASE,
    ],
    [
      "custom passphrase",
      { NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE: "Custom Network ; 2026" },
      "Custom Network ; 2026",
    ],
    [
      "legacy alias",
      { NEXT_PUBLIC_NETWORK_PASSPHRASE: "Legacy Network ; 2026" },
      "Legacy Network ; 2026",
    ],
  ])("%s", async (_label, env, expected) => {
    const { network, config } = await loadWithEnv(env);
    expect(network.NETWORK_PASSPHRASE).toBe(expected);
    expect(config.getNetworkPassphrase()).toBe(expected);
    expect(config.config.networkPassphrase).toBe(expected);
  });
});
