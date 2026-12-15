import { VAULT_ASSETS, vaultClip } from "./vault";

export const groups = ["Estuary","Ember","Porch","Relay","Velvet","Copper","Summit","Quarry"];
const sections = ["Intro", "Verse", "Answer", "Chorus", "Break", "Build", "Finale", "Outro"];
// Bits select drums, bass and melody. Each part is an ordinary editable clip.
// Preserve authored syncopation. Vary the density, register and dynamics.
const form = [4, 3, 7, 7, 5, 3, 7, 6];
export function ensemble(name: string, id: () => string) {
  const parts = VAULT_ASSETS.filter(x => x.id.startsWith(name.toLowerCase()+"-") && x.recipe.type === "audio-loop");
  if (!groups.includes(name) || parts.length !== 3) throw Error("Unknown ensemble.");
  return parts.map((asset, role) => {
    const clips = sections.flatMap((section,i) => {
      if (!(form[i] & (1 << role))) return [];
      const transpose = role === 2 && (i === 3 || i === 6) ? 12 : 0;
      const clip = vaultClip(asset,id(),i*8,transpose,true)!;
      const notes = clip.notes.filter(n => !(i === 7 && n.time >= 6) && !(i === 5 && n.time >= 7));
      if (role === 0 && i === 5) {
        for (let j=0; j<4; j++) notes.push({ note: j<2 ? "snare" : "tomLow", time:7+j/4,duration:.12,velocity:.52+j*.1 });
      }
      return [{ ...clip, name: name+" · "+section, notes: notes.map(n => ({
        ...n, velocity:n.velocity*(i === 0 || i === 7 ? .72 : i === 1 || i === 4 ? .85 : 1),
      })) }];
    });
    return { asset, clips };
  });
}
