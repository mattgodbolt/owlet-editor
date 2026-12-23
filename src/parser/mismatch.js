// Whether a problem is a "Type mismatch": the text reads as written, and BASIC stops only when it runs it.
export const isMismatch = problem => Boolean(problem.mismatch);
