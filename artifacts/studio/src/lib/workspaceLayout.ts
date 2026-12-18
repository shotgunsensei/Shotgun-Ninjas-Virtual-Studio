export const paneLimits = {
  browser: [176, 352],
  inspector: [256, 464],
  editor: [160, 420],
} as const;

export type WorkspacePane = keyof typeof paneLimits;
export type LayoutPreset = "compose" | "arrange" | "mix";

export interface WorkspaceLayout {
  browser: number;
  inspector: number;
  editor: number;
  inspectorSide: "left" | "right";
  controlSize: "compact" | "comfortable";
  editorView: "mixer" | "instrument";
}

const KEY = "studio.workspace.layout.v1";
const defaults: WorkspaceLayout = {
  browser: 224,
  inspector: 320,
  editor: 260,
  inspectorSide: "right",
  controlSize: "compact",
  editorView: "mixer",
};

export function limitPane(pane: WorkspacePane, size: number) {
  const [min, max] = paneLimits[pane];
  return Math.max(min, Math.min(max, Math.round(size)));
}

export function readWorkspaceLayout(): WorkspaceLayout {
  try {
    const stored: Partial<WorkspaceLayout> = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
    const result = { ...defaults };
    // On high-resolution displays give the mixer room for its insert section.
    // Explicit sizes below always win, even when opening on another display.
    if (typeof window !== "undefined" && window.innerHeight > 1120) {
      result.editor = limitPane("editor", defaults.editor + (window.innerHeight - 1120) / 2);
    }
    for (const pane of ["browser", "inspector", "editor"] as const) {
      const size = stored[pane];
      if (typeof size === "number" && Number.isFinite(size)) result[pane] = limitPane(pane, size);
    }
    if (stored.inspectorSide === "left") result.inspectorSide = "left";
    if (stored.controlSize === "comfortable") result.controlSize = "comfortable";
    if (stored.editorView === "instrument") result.editorView = "instrument";
    return result;
  } catch {
    return { ...defaults };
  }
}

export function writeWorkspaceLayout(layout: WorkspaceLayout) {
  try {
    localStorage.setItem(KEY, JSON.stringify(layout));
  } catch {
    // Storage can be disabled in an embedded or private session.
  }
}
