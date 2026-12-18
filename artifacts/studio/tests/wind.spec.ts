import { checkStudy } from "./recordedStudy";
import { checkOrchestralControls } from "./recordedOrchestra";

for (const [id, bank, demo, count, group] of [
  ["flute", "Mistglass", "Blue Wren", 49, "Gossamer"],
  ["clarinet", "Blackwood", "Shade Path", 64, "Slate"],
  ["horn", "Ridgeline", "Bell Tower", 44, "Timber"],
  ["trumpet", "Signal Bell", "Cornice", 74, "Fanfare"],
  ["trombone", "Copper Slide", "Walking Span", 51, "Burnish"],
] as const)
  checkStudy(id, bank, demo, count, group);
checkOrchestralControls("wind");
