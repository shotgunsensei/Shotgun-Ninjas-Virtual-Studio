import { roots, renderVoice } from "./synthLab";
import { readRecipe } from "./synthRecipe";
import { vaultWav } from "../creative/vault";

self.onmessage = ({ data }) => {
  const recipe = readRecipe(data.recipe);
  if (!recipe) throw Error("Invalid voice");
  const waves = (data.preview ? [60] : roots).map(key => vaultWav(renderVoice(recipe, key)));
  self.postMessage(waves, { transfer: waves });
};
