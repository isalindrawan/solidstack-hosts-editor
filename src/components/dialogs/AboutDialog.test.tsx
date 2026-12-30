import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import pkg from "../../../package.json";
import { AboutDialog } from "./AboutDialog";

const { openUrlMock } = vi.hoisted(() => ({
  openUrlMock: vi.fn(),
}));

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: openUrlMock,
}));

describe("AboutDialog", () => {
  beforeEach(() => {
    openUrlMock.mockReset();
    openUrlMock.mockResolvedValue(undefined);
  });

  it("renders centered app icon, name, version, description, and metadata", () => {
    render(<AboutDialog onClose={vi.fn()} />);

    const icon = screen.getByRole("img", { name: /solidstack hosts editor icon/i });
    expect(icon).toBeInTheDocument();
    expect(icon).toHaveAttribute("width", "64");
    expect(icon).toHaveAttribute("height", "64");

    expect(
      screen.getByRole("heading", { name: "SolidStack Hosts Editor" }),
    ).toBeInTheDocument();
    expect(screen.getByText(`v${pkg.version}`)).toBeInTheDocument();
    expect(
      screen.getByText(
        /manage your windows hosts file with built-in dns-over-https lookup, duplicate and conflict cleanup, automatic backups, and one-click dns flushing\./i,
      ),
    ).toBeInTheDocument();

    expect(screen.getByText("Developer")).toBeInTheDocument();
    expect(screen.getByText("Faisal Indrawan")).toBeInTheDocument();
    expect(screen.getByText("GitHub")).toBeInTheDocument();
    expect(screen.getByText("github.com/isalindrawan")).toBeInTheDocument();
    expect(screen.getByText("License")).toBeInTheDocument();
    expect(screen.getByText("Open Source (MIT)")).toBeInTheDocument();
  });

  it("opens the GitHub profile via Tauri opener", async () => {
    render(<AboutDialog onClose={vi.fn()} />);

    fireEvent.click(
      screen.getByRole("button", { name: /github\.com\/isalindrawan/i }),
    );

    await waitFor(() => {
      expect(openUrlMock).toHaveBeenCalledWith("https://github.com/isalindrawan");
    });
  });

  it("falls back to window.open when Tauri opener fails", async () => {
    openUrlMock.mockRejectedValueOnce(new Error("opener unavailable"));
    const windowOpenSpy = vi
      .spyOn(window, "open")
      .mockImplementation(() => null);

    try {
      render(<AboutDialog onClose={vi.fn()} />);

      fireEvent.click(
        screen.getByRole("button", { name: /github\.com\/isalindrawan/i }),
      );

      await waitFor(() => {
        expect(windowOpenSpy).toHaveBeenCalledWith(
          "https://github.com/isalindrawan",
          "_blank",
          "noopener,noreferrer",
        );
      });
    } finally {
      windowOpenSpy.mockRestore();
    }
  });

  it("calls onClose when the Close button is clicked", () => {
    const onClose = vi.fn();
    render(<AboutDialog onClose={onClose} />);

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
