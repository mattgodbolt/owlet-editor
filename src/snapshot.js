// The processor's flags, by the letter a saved state has for each.
const Flags = new Map([
    ["N", 0x80],
    ["V", 0x40],
    ["D", 0x08],
    ["I", 0x04],
    ["Z", 0x02],
    ["C", 0x01],
]);

export default class Snapshot {
    constructor() {}
    load(state, beeb) {
        const {memory} = beeb;
        const poke = (address, value) => memory.write(address, [value]);
        const data = window.atob(state.RAM);
        const registers = state.CPU6502;
        const flags = registers.F;

        memory.write(
            0x0000,
            Uint8Array.from({length: 0x8000}, (_, i) => data.charCodeAt(i)),
        );
        beeb.setRegisters({
            pc: registers.PC,
            a: registers.A,
            s: registers.S,
            x: registers.X,
            y: registers.Y,
            p: [...Flags].reduce((p, [flag, bit]) => (flags.includes(flag) ? p | bit : p), 0),
        });

        // write CRTC registers
        for (let r = 0; r < 17; r++) {
            poke(0xfe00, r);
            poke(0xfe01, state.CRTC[r]);
        }

        // write ULA control reg
        poke(0xfe20, state.ULAcontrol);

        // write ULA Palette - see https://beebwiki.mdfs.net/Video_ULA
        for (let p = 0; p < 16; p++) {
            poke(
                0xfe21,
                (p << 4) | (~state.ULApalette[p] & 0b00000111) | (state.ULApalette[p] & 0b00001000),
            );
        }
    }

    save(beeb) {
        const bytes = beeb.memory.peekRange(0x0000, 0x8000);
        const mem = Array.from(bytes, byte => String.fromCharCode(byte)).join("");
        const {pc, a, s, x, y, p} = beeb.registers();
        const {crtc, palette} = beeb.video.state();
        const state = {
            RAM: btoa(mem),
            CPU6502: {
                PC: pc,
                A: a,
                S: s,
                X: x,
                Y: y,
                F: [...Flags].flatMap(([flag, bit]) => (p & bit ? [flag] : [])).join(""),
            },
            CRTC: crtc.slice(0, 17),
            ULAcontrol: beeb.memory.peek(0x248),
            // See https://beebwiki.mdfs.net/Video_ULA
            ULApalette: palette.map(colour => (~colour & 0b00000111) | (colour & 0b00001000)),
        };

        return {
            state,
        };
    }
}
