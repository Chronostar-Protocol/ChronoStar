import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CreateStreamPage from "./stream/new/page";
import CreateVaultPage from "./vault/new/page";
import CreateDCAPage from "./dca/new/page";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  createStreamTx: vi.fn(),
  createDcaTx: vi.fn(),
  createSplitStreamTx: vi.fn(),
  createVaultTx: vi.fn(),
  query: new URLSearchParams(),
}));

vi.mock("@/lib/store", () => ({
  useWallet: () => ({
    address: "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H",
    isConnected: true,
  }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
  useSearchParams: () => mocks.query,
}));

vi.mock("@/lib/i18n", () => ({
  useI18n: () => ({ t: { toast: {
    pending: "Pending", success: "Success", error: "Error",
    viewExplorer: "View explorer", downloadReceipt: "Download receipt",
  } } }),
}));

vi.mock("@/lib/contracts", () => ({
  createStreamTx: mocks.createStreamTx,
  createDcaTx: mocks.createDcaTx,
  createSplitStreamTx: mocks.createSplitStreamTx,
  createVaultTx: mocks.createVaultTx,
}));

describe("create transaction forms", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.query = new URLSearchParams();
  });

  afterEach(() => {
    cleanup();
  });

  it("submits stream form values through createStreamTx and shows success with its hash", async () => {
    const hash = "ab".repeat(32);
    mocks.createStreamTx.mockResolvedValue({ hash });

    render(<CreateStreamPage />);
    fireEvent.change(screen.getByPlaceholderText("G..."), {
      target: { value: "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7" },
    });
    fireEvent.change(screen.getByPlaceholderText("C..."), {
      target: { value: "CA3D5KRYMCMCZVAC7OHQHGNO2QQ74YOGJGXRO2CX6PYYBCR4ACMO5SC6" },
    });
    fireEvent.change(screen.getByPlaceholderText("1000000"), {
      target: { value: "250000" },
    });
    fireEvent.change(screen.getByPlaceholderText("e.g. 1440 (~2 hrs)"), {
      target: { value: "1440" },
    });
    fireEvent.change(screen.getByPlaceholderText("Salary stream"), {
      target: { value: "Monthly stream" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Stream" }));

    await waitFor(() => {
      expect(mocks.createStreamTx).toHaveBeenCalledWith(
        "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H",
        {
          recipient: "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7",
          token: "CA3D5KRYMCMCZVAC7OHQHGNO2QQ74YOGJGXRO2CX6PYYBCR4ACMO5SC6",
          totalAmount: "250000",
          durationLedgers: "1440",
          label: "Monthly stream",
        },
      );
      expect(screen.getByText("Stream created!")).toBeTruthy();
    });
    expect(mocks.push).not.toHaveBeenCalled();
  });

  function completeStreamFields() {
    fireEvent.change(screen.getByPlaceholderText("C..."), { target: { value: "CA3D5KRYMCMCZVAC7OHQHGNO2QQ74YOGJGXRO2CX6PYYBCR4ACMO5SC6" } });
    fireEvent.change(screen.getByPlaceholderText("e.g. 1440 (~2 hrs)"), { target: { value: "1440" } });
  }

  function fillSplit(recipient: string) {
    fireEvent.click(screen.getByRole("button", { name: "Multi-Recipient Mode" }));
    fireEvent.click(screen.getByRole("button", { name: /Add Recipient/ }));
    fireEvent.change(screen.getByLabelText("Recipient 1 address"), { target: { value: "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7" } });
    fireEvent.change(screen.getByLabelText("Recipient 1 amount"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("Recipient 2 address"), { target: { value: recipient } });
    fireEvent.change(screen.getByLabelText("Recipient 2 amount"), { target: { value: "300" } });
    completeStreamFields();
  }

  it("passes every recipient and amount to a single split builder invocation", async () => {
    mocks.createSplitStreamTx.mockResolvedValue({ hash: "cd".repeat(32) });
    render(<CreateStreamPage />);
    fillSplit("GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H");
    expect(screen.getByText("Total Amount (Calculated): 400")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Create Stream" }));
    await waitFor(() => expect(mocks.createSplitStreamTx).toHaveBeenCalledWith(
      "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H",
      expect.objectContaining({ recipients: [
        { recipient: "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7", amount: "100" },
        { recipient: "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H", amount: "300" },
      ] }),
    ));
    expect(mocks.createSplitStreamTx).toHaveBeenCalledTimes(1);
    expect(mocks.createStreamTx).not.toHaveBeenCalled();
  });

  it("blocks duplicate or malformed split rows before signing", () => {
    render(<CreateStreamPage />);
    fillSplit("gaazi4tcr3ty5ojhctjc2a4qsy6cjwjh5iajtgkin2er7lbnvkoccwn7");
    fireEvent.click(screen.getByRole("button", { name: "Create Stream" }));
    expect(screen.getByText("This recipient is already listed.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Recipient 2 address"), { target: { value: "not-an-address" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Stream" }));
    expect(screen.getByText("Enter a valid G-address.")).toBeTruthy();
    expect(mocks.createSplitStreamTx).not.toHaveBeenCalled();
    expect(mocks.createStreamTx).not.toHaveBeenCalled();
  });

  it("prefills a duplicated vault exactly once and submits with a fresh release ledger", async () => {
    const recipient = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";
    const token = "CA3D5KRYMCMCZVAC7OHQHGNO2QQ74YOGJGXRO2CX6PYYBCR4ACMO5SC6";
    mocks.query = new URLSearchParams({ duplicate: "1", recipient, token, amount: "250", releaseLedger: "123" });
    mocks.createVaultTx.mockResolvedValue({ hash: "ef".repeat(32) });
    render(<CreateVaultPage />);
    expect(screen.getAllByTestId("token-address")).toHaveLength(1);
    expect(screen.getAllByTestId("release-ledger")).toHaveLength(1);
    expect((screen.getByTestId("recipient-address") as HTMLInputElement).value).toBe(recipient);
    expect((screen.getByTestId("release-ledger") as HTMLInputElement).value).toBe("");
    fireEvent.change(screen.getByTestId("release-ledger"), { target: { value: "3000000" } });
    fireEvent.click(screen.getByTestId("create-vault-submit"));
    await waitFor(() => expect(mocks.createVaultTx).toHaveBeenCalledWith(
      "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H",
      expect.objectContaining({ recipient, token, amount: "250", releaseLedger: "3000000" }),
    ));
    expect(mocks.createVaultTx).toHaveBeenCalledTimes(1);
  });

  it("blocks a vault whose expiry precedes release", () => {
    render(<CreateVaultPage />);
    fireEvent.change(screen.getByTestId("recipient-address"), { target: { value: "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7" } });
    fireEvent.change(screen.getByTestId("token-address"), { target: { value: "CA3D5KRYMCMCZVAC7OHQHGNO2QQ74YOGJGXRO2CX6PYYBCR4ACMO5SC6" } });
    fireEvent.change(screen.getByTestId("amount"), { target: { value: "250" } });
    fireEvent.change(screen.getByTestId("release-ledger"), { target: { value: "3000000" } });
    fireEvent.change(screen.getByTestId("expires-after-ledger"), { target: { value: "2000000" } });
    fireEvent.click(screen.getByTestId("create-vault-submit"));
    expect(screen.getByText("Expiry ledger must be greater than release ledger")).toBeTruthy();
    expect(mocks.createVaultTx).not.toHaveBeenCalled();
  });

  it("keeps the DCA form visible and reports an error when submission returns no hash", async () => {
    mocks.createDcaTx.mockResolvedValue({ hash: "" });

    render(<CreateDCAPage />);
    fireEvent.change(screen.getByPlaceholderText("C..."), {
      target: { value: "CA3D5KRYMCMCZVAC7OHQHGNO2QQ74YOGJGXRO2CX6PYYBCR4ACMO5SC6" },
    });
    fireEvent.change(screen.getByPlaceholderText("Contract or wallet address"), {
      target: { value: "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7" },
    });
    fireEvent.change(screen.getByPlaceholderText("1000000"), {
      target: { value: "250000" },
    });
    fireEvent.change(screen.getByPlaceholderText("100000"), {
      target: { value: "50000" },
    });
    fireEvent.change(screen.getByPlaceholderText("e.g. 1440"), {
      target: { value: "1440" },
    });
    fireEvent.change(screen.getByPlaceholderText("Weekly XLM DCA"), {
      target: { value: "Weekly DCA" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create DCA Policy" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Transaction submission did not return a hash",
    );
    expect(screen.getByRole("button", { name: "Create DCA Policy" })).toBeTruthy();
    expect(mocks.push).not.toHaveBeenCalled();
  });
});
