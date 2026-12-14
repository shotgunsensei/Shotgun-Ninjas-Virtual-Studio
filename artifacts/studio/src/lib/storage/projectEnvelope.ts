import type { Project } from "../../types";
import { APP_NAME, APP_URL, APP_VERSION, CREATED_WITH } from "../version";
import type { ProjectExportMode, ProjectJsonV1 } from "./db";
import { projectWriteSchemaVersion } from "./migrate";

// Keep the size preview and writer on the same portable format.
export function projectEnvelope(
  project: Project,
  mode: ProjectExportMode,
  media: Pick<ProjectJsonV1["project"], "tracks" | "samples" | "chopLab">,
): ProjectJsonV1 {
  const now = Date.now();
  const schemaVersion = projectWriteSchemaVersion(project);
  return {
    format: "shotgun-ninjas-studio-project",
    version: 2,
    brand: {
      createdWith: CREATED_WITH,
      appName: APP_NAME,
      appUrl: APP_URL,
      appVersion: APP_VERSION,
      schemaVersion,
      exportedAt: now,
      exportMode: mode,
    },
    project: {
      ...project,
      schemaVersion,
      createdAt: project.createdAt ?? project.updatedAt ?? now,
      updatedAt: now,
      ...media,
    },
  };
}
