/**
 * Card Roller Utility
 * Handles parsing and generating card draws for Lonelog notation.
 *
 * The notation itself lives in ./card-notation; this class keeps the public
 * helper API used by widgets and commands.
 */

import {
	STANDARD_RANKS,
	STANDARD_SUITS,
	TAROT_MAJOR_NAMES,
	TAROT_MINOR_RANKS,
	TAROT_MINOR_SUITS,
	drawStandardCard,
	drawTarotCard,
	extractCardRequests,
	processCardLine,
	type CardDrawRequest,
	type CardRandom,
} from "./card-notation";

export class CardRoller {
	static readonly STANDARD_SUITS: Record<string, string> = { ...STANDARD_SUITS };
	static readonly STANDARD_RANKS: Record<string, string> = { ...STANDARD_RANKS };
	static readonly TAROT_MINOR_SUITS: Record<string, string> = { ...TAROT_MINOR_SUITS };
	static readonly TAROT_MINOR_RANKS: Record<string, string> = { ...TAROT_MINOR_RANKS };
	static readonly TAROT_MAJORS: string[] = [...TAROT_MAJOR_NAMES];

	/**
	 * Draws a standard playing card from the 52-card deck plus two jokers.
	 */
	static drawStandard(
		includeDescription: boolean = true,
		random: CardRandom = Math.random
	): string {
		return drawStandardCard(includeDescription, random);
	}

	/**
	 * Draws a tarot card.
	 */
	static drawTarot(
		includeDescription: boolean = true,
		random: CardRandom = Math.random
	): string {
		return drawTarotCard(includeDescription, random);
	}

	/**
	 * Checks if notation is a recognized card drawing command in base format
	 * e.g., "d: draw", "tbl: Past=tarot".
	 */
	static extractCardRequests(line: string): CardDrawRequest[] {
		return extractCardRequests(line);
	}

	/**
	 * Processes the line replacing unresolved draw/tarot placeholders with
	 * generated cards. Returns null when the line has no card request.
	 */
	static processLine(
		line: string,
		includeDescription: boolean = true,
		random: CardRandom = Math.random
	): string | null {
		return processCardLine(line, includeDescription, random);
	}
}
