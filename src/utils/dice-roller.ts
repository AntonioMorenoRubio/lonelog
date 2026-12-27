/**
 * Dice Roller Utility
 * Handles parsing and rolling of standard RPG dice notation (ndm + mod)
 */

import { extractDiceNotationFromLine, formatDiceRollLine, rollDiceExpression } from "./dice-notation";

export interface RollDisplayPart {
	value: number;
	label: string;
	flags?: string[];
}

export interface RollGroupResult {
	total: number;
	parts: RollDisplayPart[];
	dropped?: boolean;
	success?: boolean;
	failure?: boolean;
	criticalSuccess?: boolean;
	criticalFailure?: boolean;
}

export interface RollResult {
	notation: string;
	total: number;
	rolls: number[];
	modifier: number;
	sides: number | "f";
	comparison?: {
		operator: string;
		target: number;
		success: boolean;
	};
	forceFlag?: "S" | "F";
	parts?: RollDisplayPart[];
	groups?: RollGroupResult[];
	hasComparePoint?: boolean;
	isPool?: boolean;
	description?: string;
}

/** Options for formatting a dice result into a line. */
export interface DiceFormatOptions {
	/** When true, show individual dice values instead of summing (e.g. 4d6=6,5,4,2) */
	detailMode?: boolean;
	/** Label for the highest individual die. Only shown when detailMode is true. Empty string = hide. */
	highLabel?: string;
	/** Whether to show the high annotation. Default: true. */
	showHigh?: boolean;
	/** Label for the lowest individual die. Only shown when detailMode is true. */
	lowLabel?: string;
	/** Whether to show the low annotation. Default: true. */
	showLow?: boolean;
	/** Optional roller function to use for individual segments. */
	roller?: (notation: string) => RollResult | null;
}

export class DiceRoller {
	/**
	 * Parse and roll a dice notation string
	 * Example: "2d6 + 4", "1d10 - 1", "d20"
	 */
	static roll(notation: string): RollResult | null {
		return rollDiceExpression(notation, () => DiceRoller.getRandom(), { simpleOnly: true });
	}

	/**
	 * Extracts a dice notation from a Lonelog line (d:, ?, tbl:, or gen:)
	 * Example: "d: 2d6 + 4 -> 10" returns "2d6+4"
	 * Example: "? Is it rain? (d6=6)" returns "d6"
	 * Example: "tbl: d100=42" returns "d100"
	 */
	static extractNotation(line: string): string | null {
		return extractDiceNotationFromLine(line);
	}

	/**
	 * Formats a roll result back into the line, replacing or appending the result.
	 *
	 * Standard mode  → "d: 2d6=9"
	 * Detail mode    → "d: 4d6=6,5,4,2  (High=6) (Low=2)"
	 *
	 * If detailMode labels are empty strings, that annotation is omitted.
	 * The previous result (everything after "=") is replaced if already present.
	 */
	static formatResult(
		line: string,
		result: RollResult | null,
		options: DiceFormatOptions & { tableOutcome?: string } = {}
	): string {
		return formatDiceRollLine(line, result, {
			...options,
			roller: options.roller ?? ((notation: string) => DiceRoller.roll(notation)),
		});
	}

	/**
	 * Cryptographically stronger random number generation if available
	 */
	private static getRandom(): number {
		if (typeof window !== "undefined" && window.crypto && typeof window.crypto.getRandomValues === "function") {
			const array = new Uint32Array(1);
			window.crypto.getRandomValues(array);
			const val = array[0];
			if (val !== undefined) {
				return val / (0xffffffff + 1);
			}
		}
		return Math.random();
	}
}
