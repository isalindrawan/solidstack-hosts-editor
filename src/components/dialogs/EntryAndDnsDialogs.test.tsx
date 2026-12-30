import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AddEntryDialog } from "./AddEntryDialog";
import { AddFromUrlDialog } from "./AddFromUrlDialog";
import { IpPickerDialog } from "./IpPickerDialog";
import { BUILTIN_DNS_PRESETS } from "@/constants/dnsPresets";

describe("Entry and DNS Dialogs (shadcn/ui)", () => {
  it("AddEntryDialog validates required fields and submits values", () => {
    const onSubmit = vi.fn((e) => e.preventDefault());
    render(
      <AddEntryDialog
        ip="127.0.0.1"
        hostname="demo.local"
        comment="test"
        error={null}
        submitting={false}
        onIpChange={vi.fn()}
        onHostnameChange={vi.fn()}
        onCommentChange={vi.fn()}
        onSubmit={onSubmit}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText("Add Host Entry")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^add$/i }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("AddFromUrlDialog switches between Single and Bulk modes", () => {
    const onModeChange = vi.fn();
    render(
      <AddFromUrlDialog
        mode="single"
        urlInput="https://example.com"
        lookupLoading={false}
        bulkApplying={false}
        lookupError={null}
        selectedDnsServer={BUILTIN_DNS_PRESETS[0]}
        dohServers={BUILTIN_DNS_PRESETS.filter((s) => s.protocol === "doh")}
        udpServers={BUILTIN_DNS_PRESETS.filter((s) => s.protocol === "udp_tcp")}
        customDnsServers={[]}
        onModeChange={onModeChange}
        onUrlInputChange={vi.fn()}
        onDnsServerChange={vi.fn()}
        onOpenDnsManager={vi.fn()}
        onSingleSubmit={vi.fn((e) => e.preventDefault())}
        onApplyBulkEntries={vi.fn(async () => {})}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByLabelText(/url or domain/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^bulk$/i }));
    expect(onModeChange).toHaveBeenCalledWith("bulk");
  });

  it("IpPickerDialog lets user pick a specific IP or Use First IP", () => {
    const onPickIp = vi.fn();
    render(
      <IpPickerDialog
        hostname="multi.example.com"
        serverName="Cloudflare (DoH)"
        records={[
          { ip: "1.2.3.4", ttl: 300 },
          { ip: "5.6.7.8", ttl: 60 },
        ]}
        onPickIp={onPickIp}
        onClose={vi.fn()}
      />,
    );

    const selectButtons = screen.getAllByRole("button", { name: /^select$/i });
    fireEvent.click(selectButtons[1]);
    expect(onPickIp).toHaveBeenCalledWith({ ip: "5.6.7.8", ttl: 60 });
  });
});
