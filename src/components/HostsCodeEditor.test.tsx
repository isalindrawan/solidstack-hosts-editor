import { render, screen } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { describe, expect, it, vi } from "vitest";
import { HostsCodeEditor } from "./HostsCodeEditor";

describe("HostsCodeEditor (CodeMirror 6)", () => {
  it("renders initial raw hosts text with line numbers and accessible textbox role", () => {
    const { container } = render(
      <HostsCodeEditor
        value={"# Header\n127.0.0.1 localhost\n"}
        onChange={vi.fn()}
        resolvedTheme="light"
        syntaxErrors={[]}
      />,
    );

    const textbox = screen.getByRole("textbox", {
      name: /raw hosts file content/i,
    });
    expect(textbox).toHaveTextContent("127.0.0.1 localhost");
    expect(container.querySelector(".cm-lineNumbers")).not.toBeNull();
  });

  it("propagates document edits to onChange", () => {
    const handleChange = vi.fn();
    render(
      <HostsCodeEditor
        value={"127.0.0.1 localhost"}
        onChange={handleChange}
        resolvedTheme="light"
        syntaxErrors={[]}
      />,
    );

    const textbox = screen.getByRole("textbox", {
      name: /raw hosts file content/i,
    });
    const view = EditorView.findFromDOM(textbox);
    expect(view).not.toBeNull();
    view!.dispatch({
      changes: {
        from: 0,
        to: view!.state.doc.length,
        insert: "10.0.0.1 updated.local",
      },
    });
    expect(handleChange).toHaveBeenCalledWith("10.0.0.1 updated.local");
  });

  it("highlights syntax error lines and exposes data-error-lines attribute", () => {
    const { container } = render(
      <HostsCodeEditor
        value={"127.0.0.1 localhost\nnot-an-ip bad\n"}
        onChange={vi.fn()}
        resolvedTheme="dark"
        syntaxErrors={[{ line: 2, message: "Invalid IP address 'not-an-ip'." }]}
      />,
    );

    const wrapper = container.querySelector("[data-error-lines]");
    expect(wrapper?.getAttribute("data-error-lines")).toBe("2");
    expect(container.querySelector(".cm-hosts-error-line")).not.toBeNull();
  });
});
