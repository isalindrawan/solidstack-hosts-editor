import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RemoveDuplicatesDialog } from "./RemoveDuplicatesDialog";
import { ResolveConflictsDialog } from "./ResolveConflictsDialog";
import { ImportHostsDialog } from "./ImportHostsDialog";
import type {
  ConflictsPreview,
  DuplicatesPreview,
  ImportHostsPreview,
} from "@/types/hostsApi";

describe("Cleanup and File Dialogs", () => {
  it("RemoveDuplicatesDialog displays duplicate groups and calls onConfirm", () => {
    const onConfirm = vi.fn();
    const preview: DuplicatesPreview = {
      totalRemoved: 1,
      document: { nodes: [] },
      groups: [
        {
          ip: "172.67.147.43",
          hostname: "en.example.com",
          survivor: {
            kind: "entry",
            id: "entry-2",
            enabled: true,
            ip: "172.67.147.43",
            hostname: "en.example.com",
            comment: "keep me",
          },
          removed: [
            {
              reason: "exact_duplicate",
              entry: {
                kind: "entry",
                id: "entry-1",
                enabled: true,
                ip: "172.67.147.43",
                hostname: "en.example.com",
                comment: "old",
              },
            },
          ],
        },
      ],
    };

    render(
      <RemoveDuplicatesDialog
        preview={preview}
        onConfirm={onConfirm}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText(/remove duplicates/i)).toBeInTheDocument();
    expect(screen.getByText("Keep")).toBeInTheDocument();
    expect(screen.getByText("Exact duplicate")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /remove 1 entry/i }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("ResolveConflictsDialog lets user pick an IP or Skip / Keep all with live removal counts", () => {
    const onResolve = vi.fn();
    const preview: ConflictsPreview = {
      totalConflictingEntries: 5,
      groups: [
        {
          groupKey: "app.local:ipv4",
          hostname: "app.local",
          ipFamily: "ipv4",
          defaultCanonicalIp: "2.2.2.2",
          options: [
            {
              canonicalIp: "1.1.1.1",
              entryIds: ["entry-1", "entry-2"],
              representative: {
                kind: "entry",
                id: "entry-2",
                enabled: true,
                ip: "1.1.1.1",
                hostname: "app.local",
                comment: "old",
              },
            },
            {
              canonicalIp: "2.2.2.2",
              entryIds: ["entry-3"],
              representative: {
                kind: "entry",
                id: "entry-3",
                enabled: true,
                ip: "2.2.2.2",
                hostname: "app.local",
                comment: "latest",
              },
            },
          ],
        },
        {
          groupKey: "api.local:ipv4",
          hostname: "api.local",
          ipFamily: "ipv4",
          defaultCanonicalIp: "10.0.0.2",
          options: [
            {
              canonicalIp: "10.0.0.1",
              entryIds: ["entry-4"],
              representative: {
                kind: "entry",
                id: "entry-4",
                enabled: true,
                ip: "10.0.0.1",
                hostname: "api.local",
                comment: null,
              },
            },
            {
              canonicalIp: "10.0.0.2",
              entryIds: ["entry-5"],
              representative: {
                kind: "entry",
                id: "entry-5",
                enabled: true,
                ip: "10.0.0.2",
                hostname: "api.local",
                comment: null,
              },
            },
          ],
        },
      ],
    };

    render(
      <ResolveConflictsDialog
        preview={preview}
        onResolve={onResolve}
        onClose={vi.fn()}
      />,
    );

    // Initially: app.local removes 2 (entry-1, entry-2), api.local removes 1 (entry-4) -> total 3
    expect(
      screen.getByRole("button", { name: /resolve conflicts \(remove 3\)/i }),
    ).toBeInTheDocument();

    // Pick 1.1.1.1 for app.local
    fireEvent.click(screen.getByLabelText(/1\.1\.1\.1/i));
    // Pick Skip / Keep all for api.local
    const skipRadios = screen.getAllByLabelText(/skip \/ keep all/i);
    fireEvent.click(skipRadios[1]);

    // Now only app.local resolves (removes 2: entry-1 + entry-3)
    const applyBtn = screen.getByRole("button", {
      name: /resolve conflicts \(remove 2\)/i,
    });
    fireEvent.click(applyBtn);

    expect(onResolve).toHaveBeenCalledWith([
      { groupKey: "app.local:ipv4", chosenCanonicalIp: "1.1.1.1" },
      { groupKey: "api.local:ipv4", chosenCanonicalIp: null },
    ]);
  });

  it("ImportHostsDialog displays entry count, malformed line warnings, and Merge/Replace actions", () => {
    const onMerge = vi.fn();
    const onReplace = vi.fn();
    const preview: ImportHostsPreview = {
      path: "D:\\backup\\extra_hosts.txt",
      entryCount: 12,
      document: { nodes: [] },
      errors: [{ line: 4, message: "Invalid IP address 'bad'." }],
    };

    render(
      <ImportHostsDialog
        preview={preview}
        onMerge={onMerge}
        onReplace={onReplace}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText(/12 entries/i)).toBeInTheDocument();
    expect(screen.getByText(/line 4: invalid ip address/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /merge/i }));
    expect(onMerge).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /replace/i }));
    expect(onReplace).toHaveBeenCalledTimes(1);
  });
});
