import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ExplorerPage from "./page";

vi.mock("@/lib/sentry", () => ({
  addBreadcrumb: vi.fn(),
  captureException: vi.fn(),
}));

describe("Explorer request lifecycle", () => {
  const fetchMock = vi.fn<Parameters<typeof fetch>, ReturnType<typeof fetch>>();

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    window.history.replaceState({}, '', '/explorer');
  });

  it("leaves loading after a stalled request times out and can retry successfully", async () => {
    fetchMock.mockImplementationOnce(() => new Promise<Response>(() => {}));
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => [],
    } as unknown as Response);

    render(<ExplorerPage />);
    expect(screen.queryByText("No upcoming events.")).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });

    expect(screen.getByText("The request timed out. Please retry.")).toBeTruthy();
    const firstSignal = fetchMock.mock.calls[0][1]?.signal;
    expect(firstSignal?.aborted).toBe(true);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByText("No upcoming events.")).toBeTruthy();
    expect(screen.queryByText("Something went wrong")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("cancels the active fetch when the page unmounts", async () => {
    fetchMock.mockImplementation(() => new Promise<Response>(() => {}));
    const { unmount } = render(<ExplorerPage />);
    const signal = fetchMock.mock.calls[0][1]?.signal;
    expect(signal?.aborted).toBe(false);

    await act(async () => {
      unmount();
    });

    expect(signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("pages older and newer with the cursor persisted in the URL", async () => {
    const page = (start: number, count: number) =>
      Array.from({ length: count }, (_, i) => ({
        type: "vault",
        id: start + i,
        targetLedger: 1000 + start + i,
        remainingLedgers: 100 + start + i,
      }));
    fetchMock.mockImplementation(async (url: string) => ({
      ok: true,
      json: async () => (String(url).includes("cursor=20") ? page(21, 1) : page(1, 20)),
    }) as unknown as Response);

    render(<ExplorerPage />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByText("#1")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Previous" }) as HTMLButtonElement).disabled).toBe(true);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText("#21")).toBeTruthy();
    expect(window.location.search).toContain("cursor=20");
    expect(screen.getByText("End of results")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(true);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("cursor=20"))).toBe(true);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Previous" }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText("#1")).toBeTruthy();
    expect(window.location.search).not.toContain("cursor=");
  });

  it("restores the cursor from the URL on load and shows the exhausted state", async () => {
    window.history.replaceState({}, '', '/explorer?cursor=40');
    fetchMock.mockResolvedValue({ ok: true, json: async () => [] } as unknown as Response);

    render(<ExplorerPage />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });

    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("cursor=40"))).toBe(true);
    expect(screen.getByText(/reached the end/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Previous" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
