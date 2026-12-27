/**
 * Public facade for the Lonelog Dice Notation Add-on v1.1.0.
 */

export type { DiceNotationOptions, DiceRandom } from "./types";
export { DiceNotationError } from "./types";
export {
	extractDiceNotationFromLine,
	formatDiceRollLine,
	isValidDiceExpression,
	isValidSimpleDiceExpression,
	rollDiceExpression,
} from "./line";
