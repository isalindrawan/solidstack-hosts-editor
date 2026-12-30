import { useEffect, useRef } from "react";
import { Compartment, EditorState, RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  highlightActiveLine,
  keymap,
  lineNumbers,
  type DecorationSet,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { searchKeymap } from "@codemirror/search";
import {
  HighlightStyle,
  StreamLanguage,
  syntaxHighlighting,
} from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import type { RawSyntaxError } from "@/types/hostsApi";

export interface HostsCodeEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  resolvedTheme: "light" | "dark";
  syntaxErrors: RawSyntaxError[];
  readOnly?: boolean;
}

const hostsLanguage = StreamLanguage.define<{ seenIp: boolean }>({
  startState: () => ({ seenIp: false }),
  token(stream, state) {
    if (stream.sol()) {
      state.seenIp = false;
    }
    if (stream.eatSpace()) return null;
    if (stream.peek() === "#") {
      stream.skipToEnd();
      return "comment";
    }
    if (!state.seenIp) {
      state.seenIp = true;
      stream.match(/^[^\s#]+/);
      return "number";
    }
    stream.match(/^[^\s#]+/);
    return "string";
  },
});

const lightHighlight = HighlightStyle.define([
  { tag: t.comment, color: "#64748b", fontStyle: "italic" },
  { tag: t.number, color: "#2563eb", fontWeight: "600" },
  { tag: t.string, color: "#0f766e" },
]);

const darkHighlight = HighlightStyle.define([
  { tag: t.comment, color: "#94a3b8", fontStyle: "italic" },
  { tag: t.number, color: "#60a5fa", fontWeight: "600" },
  { tag: t.string, color: "#2dd4bf" },
]);

function buildThemeExtension(resolvedTheme: "light" | "dark") {
  const isDark = resolvedTheme === "dark";
  return [
    EditorView.theme(
      {
        "&": {
          height: "100%",
          minHeight: "420px",
          fontSize: "13px",
          fontFamily:
            'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
          backgroundColor: "var(--card)",
          color: "var(--foreground)",
        },
        ".cm-scroller": {
          overflow: "auto",
          fontFamily: "inherit",
        },
        ".cm-gutters": {
          backgroundColor: "var(--muted)",
          color: "var(--muted-foreground)",
          borderRight: "1px solid var(--border)",
        },
        ".cm-activeLine": {
          backgroundColor: isDark
            ? "rgba(255, 255, 255, 0.04)"
            : "rgba(15, 23, 42, 0.035)",
        },
        ".cm-content": {
          padding: "8px 0",
        },
        ".cm-cursor": {
          borderLeftColor: "var(--foreground)",
        },
      },
      { dark: isDark },
    ),
    syntaxHighlighting(isDark ? darkHighlight : lightHighlight),
  ];
}

function buildErrorDecorations(
  doc: EditorState["doc"],
  syntaxErrors: RawSyntaxError[],
): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const uniqueLines = Array.from(
    new Set(
      syntaxErrors
        .map((e) => e.line)
        .filter((line) => line >= 1 && line <= doc.lines),
    ),
  ).sort((a, b) => a - b);

  for (const lineNumber of uniqueLines) {
    const line = doc.line(lineNumber);
    builder.add(
      line.from,
      line.from,
      Decoration.line({ class: "cm-hosts-error-line" }),
    );
  }
  return builder.finish();
}

export function HostsCodeEditor({
  value,
  onChange,
  resolvedTheme,
  syntaxErrors,
  readOnly = false,
}: HostsCodeEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const themeCompartmentRef = useRef(new Compartment());
  const errorCompartmentRef = useRef(new Compartment());
  const readOnlyCompartmentRef = useRef(new Compartment());

  useEffect(() => {
    const parent = containerRef.current;
    if (!parent) return;

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
        hostsLanguage,
        EditorView.contentAttributes.of({
          "aria-label": "Raw hosts file content",
          role: "textbox",
          "aria-multiline": "true",
        }),
        themeCompartmentRef.current.of(buildThemeExtension(resolvedTheme)),
        readOnlyCompartmentRef.current.of(EditorState.readOnly.of(readOnly)),
        errorCompartmentRef.current.of(
          EditorView.decorations.of((view) =>
            buildErrorDecorations(view.state.doc, syntaxErrors),
          ),
        ),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Intentionally mount once; props sync via dedicated effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompartmentRef.current.reconfigure(
        buildThemeExtension(resolvedTheme),
      ),
    });
  }, [resolvedTheme]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: readOnlyCompartmentRef.current.reconfigure(
        EditorState.readOnly.of(readOnly),
      ),
    });
  }, [readOnly]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: errorCompartmentRef.current.reconfigure(
        EditorView.decorations.of((v) =>
          buildErrorDecorations(v.state.doc, syntaxErrors),
        ),
      ),
    });
  }, [syntaxErrors]);

  const errorLineAttr = Array.from(new Set(syntaxErrors.map((e) => e.line)))
    .sort((a, b) => a - b)
    .join(",");

  return (
    <div
      className="flex-1 overflow-hidden rounded-lg border bg-card shadow-xs"
      data-error-lines={errorLineAttr}
      data-theme-mode={resolvedTheme}
    >
      <div ref={containerRef} className="h-full min-h-[420px]" />
    </div>
  );
}
