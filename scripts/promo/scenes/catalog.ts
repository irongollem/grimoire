import { circus } from "./circus.ts";
import { cupTown } from "./cup-town.ts";
import { innDawn } from "./inn-dawn.ts";
import { mimic } from "./mimic.ts";
import { ferry } from "./ferry.ts";
import { watch } from "./watch.ts";
import { mend } from "./mend.ts";
import { tavern } from "./tavern.ts";
import { fruit } from "./fruit.ts";
import { hollow } from "./hollow.ts";
import { hospice } from "./hospice.ts";
import { prisonCell } from "./prison-cell.ts";
import type { ReelScene } from "./reel.ts";

/** Every picture-book scene, by id: what film.ts can film and the scene page can draw. */
export const SCENES: ReelScene[] = [innDawn, cupTown, prisonCell, circus, mimic, ferry, watch, mend, tavern, fruit, hollow, hospice];
