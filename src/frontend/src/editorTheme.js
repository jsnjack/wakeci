import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { oneDarkHighlightStyle, oneDarkTheme } from "@codemirror/theme-one-dark";
import { EditorView } from "@codemirror/view";

// The One Dark theme for the job editor, with its darkest colours lighter:
// keys, comments and line numbers had under 4.5:1 contrast with its background
const LIGHTER = { "#e06c75": "#f0919a", "#7d8799": "#a3acbc" };

export const darkEditor = [
    EditorView.theme({ ".cm-gutters": { color: "#a3acbc" } }, { dark: true }),
    oneDarkTheme,
    syntaxHighlighting(HighlightStyle.define(oneDarkHighlightStyle.specs.map((spec) => ({ ...spec, color: LIGHTER[spec.color] || spec.color })))),
];
