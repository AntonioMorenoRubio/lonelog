import { RollResult } from "./dice-roller";
import { rollDiceExpression } from "./dice-notation";

export class AdvancedDiceRoller {
	/**
	 * Parse and roll a Lonelog Dice Notation Add-on expression.
	 */
	static roll(notation: string, random?: () => number): RollResult | null {
		return rollDiceExpression(notation, random);
	}
}
