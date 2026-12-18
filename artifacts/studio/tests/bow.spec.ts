import { checkStudy } from "./recordedStudy";
import { checkOrchestralControls } from "./recordedOrchestra";

for (const [id, bank, demo, count, group] of [
  ["violin", "Solstice", "Ascending Glass", 90, "Silk"],
  ["viola", "Amber Row", "Paper Garden", 90, "Meadow"],
  ["cello", "Ember Row", "Tide Marks", 72, "Cinder"],
  ["bass", "Bedrock", "Quarry Walk", 55, "Foundation"],
] as const)
  checkStudy(id, bank, demo, count, group);

checkOrchestralControls("bow");
