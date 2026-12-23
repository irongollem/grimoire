// Ask Grimoire: Generators that work in a screen of their own: Ask opens it with the request filled in.
// One module per group so the generators of one group can change without touching another's (#1270).
import type { AskGenerator } from "../askContract.ts";

export const SCREENS_GENERATORS: readonly AskGenerator[] = [
  { id: "quest_designer", action: "Design quest", noun: "quest", ending: "screen", describe: "Design a whole quest in conversation, in the Quest Designer.", inputs: {} },
  { id: "import_story", action: "Turn this into my canon", noun: "story", ending: "screen", describe: "Offered only in an interview with the DM (the conversation is about telling their campaign's story), and only once they have told enough to fill several parts of a campaign, or asked for it. The tome writes everything they told up as a finished story; the DM then files it into the campaign's canon.", inputs: {} },
  { id: "map_style", action: "Style map", noun: "map", ending: "screen", describe: "Restyle a Cartographer map, or paint a rolled town or land.", inputs: {
    preset: { type: "string", description: "The look: playable, explorer, isometric, tactical, tome or woodcut.", label: "Style", enum: ["playable", "explorer", "isometric", "tactical", "tome", "woodcut"], optionLabels: { playable: "Playable", explorer: "Explorer's Sketch", isometric: "Isometric", tactical: "Tactical Grid", tome: "Ancient Tome", woodcut: "Woodcut Print" } },
  }, target: ["location"] },
  { id: "complication", action: "Add a complication", noun: "encounter", ending: "screen", describe: "A complication or reinforcements in a fight being played.", inputs: {
    mode: { type: "string", description: "complication for a twist, reinforcements for more creatures arriving.", label: "Add", enum: ["complication", "reinforcements"], optionLabels: { complication: "A complication", reinforcements: "Reinforcements" } },
  }, target: ["encounter"] },
];
