import {basicSaveAddresses} from "./disc-export";
import {makeUEF} from "./UEF";

export const TapeFileName = "TWEET";

/** The exported tape: the tokenised `program` as a real BASIC `SAVE` on `machine`'s machine would put it on tape. */
export function tapeImage(program, machine) {
    const {load, exec} = basicSaveAddresses(machine);
    return makeUEF(TapeFileName, load, exec, program);
}
