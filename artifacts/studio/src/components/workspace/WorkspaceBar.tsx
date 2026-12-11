import { Command, PanelTop } from "lucide-react";
import "./workbench.css";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel,
  DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import type { LayoutPreset, WorkspaceLayout } from "../../lib/workspaceLayout";

export const WORKSPACES = [
  { id: "arrangement", label: "Arrangement" },
  { id: "vault", label: "Sound Vault" },
  { id: "beat", label: "Beat Forge" },
  { id: "vocal", label: "Vocal Lab" },
  { id: "amp", label: "Amp Arsenal" },
  { id: "mix", label: "Mix Chamber" },
  { id: "master", label: "Master Forge" },
  { id: "producer", label: "Ninja Producer" },
  { id: "sessions", label: "Dojo Sessions" },
] as const;

export type WorkspaceId = (typeof WORKSPACES)[number]["id"];

export function CommandButton({ onOpen }: { onOpen: (opener: HTMLElement) => void }) {
  return (
    <button
      className="workbench-icon"
      type="button"
      aria-label="Open command palette"
      aria-keyshortcuts="Control+k Meta+k"
      title="Open command palette (Ctrl/⌘ K)"
      onClick={(event) => onOpen(event.currentTarget)}
    >
      <Command size={14} aria-hidden="true" />
    </button>
  );
}

export function WorkspaceBar({
  active, onWorkspace, layout, onPreset, onDock, onSize, onCommands,
}: {
  active: WorkspaceId;
  onWorkspace: (workspace: WorkspaceId, opener: HTMLElement) => void;
  layout: WorkspaceLayout;
  onPreset: (preset: LayoutPreset) => void;
  onDock: () => void;
  onSize: () => void;
  onCommands: (opener: HTMLElement) => void;
}) {
  return (
    <div className="workbench-bar">
      <nav aria-label="Studio workspaces" className="workbench-nav">
        {WORKSPACES.map(({ id, label }) => {
          const dialog = id === "master" || id === "producer" || id === "sessions";
          return (
            <button type="button" key={id} aria-haspopup={dialog ? "dialog" : undefined}
              aria-pressed={dialog ? undefined : id === active} onClick={(event) => onWorkspace(id, event.currentTarget)}>
              {label}
            </button>
          );
        })}
      </nav>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className="workbench-icon" type="button" aria-label="Workspace layout" title="Workspace layout">
            <PanelTop size={15} aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>Layout presets</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => onPreset("compose")}>Compose layout</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onPreset("arrange")}>Arrangement focus</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onPreset("mix")}>Console layout</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem checked={layout.inspectorSide === "left"} onCheckedChange={onDock}>
            Dock inspector left
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem checked={layout.controlSize === "comfortable"} onCheckedChange={onSize}>
            Larger controls
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <CommandButton onOpen={onCommands} />
    </div>
  );
}
