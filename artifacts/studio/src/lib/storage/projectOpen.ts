// The durable last-project pointer is shared by all tabs. Keep an explicit
// choice on this navigation entry only, across the editor's full reset.
export function rememberProjectForReload(projectId: string) {
  history.replaceState(
    { studioOpenProjectId: projectId, previous: history.state },
    "",
  );
}

export function reloadIntoProject(projectId: string) {
  rememberProjectForReload(projectId);
  window.location.reload();
}

export function takeRequestedProjectId(): string | null {
  const state = history.state;
  if (typeof state?.studioOpenProjectId !== "string") return null;
  // Consume before the first async read. A later refresh must obey Settings
  // even if this project was deleted or its media could not be loaded.
  history.replaceState(state.previous, "");
  return state.studioOpenProjectId;
}
