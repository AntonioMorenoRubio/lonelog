/**
 * Lonelog Dice Notation Add-on v1.1.0 types.
 */

import type { RollDisplayPart, RollGroupResult } from "../dice-roller";

export type DiceRandom = () => number;

export interface DiceNotationOptions {
	/** Restrict evaluation to core Lonelog simple dice expressions. */
	simpleOnly?: boolean;
}

export class DiceNotationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "DiceNotationError";
	}
}

export type CompareOperator = "=" | "!=" | "<>" | "<" | ">" | "<=" | ">=";

export interface ComparePoint {
	operator: CompareOperator;
	value: number;
}

export type DiceModifier =
	| { kind: "min"; value: number }
	| { kind: "max"; value: number }
	| { kind: "explode"; compound: boolean; penetrating: boolean; compare?: ComparePoint }
	| { kind: "reroll"; once: boolean; compare?: ComparePoint }
	| { kind: "unique"; once: boolean; compare?: ComparePoint }
	| { kind: "keep"; mode: "h" | "l"; count: number }
	| { kind: "drop"; mode: "h" | "l"; count: number }
	| { kind: "targetSuccess"; compare: ComparePoint }
	| { kind: "targetFailure"; compare: ComparePoint }
	| { kind: "criticalSuccess"; compare?: ComparePoint }
	| { kind: "criticalFailure"; compare?: ComparePoint }
	| { kind: "sort"; direction: "a" | "d" };

export type DiceSidesNode =
	| { kind: "number"; value: number }
	| { kind: "expression"; expression: ExpressionNode }
	| { kind: "percent" }
	| { kind: "fate"; variant: 1 | 2 };

export type ExpressionNode =
	| { type: "number"; value: number }
	| { type: "unary"; operator: "+" | "-"; operand: ExpressionNode }
	| { type: "binary"; operator: "+" | "-" | "*" | "/" | "%" | "^"; left: ExpressionNode; right: ExpressionNode }
	| { type: "dice"; count: ExpressionNode; sides: DiceSidesNode; modifiers: DiceModifier[] }
	| { type: "group"; parts: ExpressionNode[]; modifiers: DiceModifier[] };

export interface ParsedExpression {
	root: ExpressionNode;
}

export interface ResolvedSides {
	kind: "standard" | "percent" | "fate";
	sides: number | "f";
	maxFace: number;
	minFace: number;
	variant?: 1 | 2;
}

export interface InternalPart {
	value: number;
	flags: Set<string>;
}

export interface InternalDie {
	parts: InternalPart[];
	total: number;
	dropped: boolean;
	success: boolean;
	failure: boolean;
	criticalSuccess: boolean;
	criticalFailure: boolean;
}

export interface EvaluationResult {
	total: number;
	parts: RollDisplayPart[];
	groups?: RollGroupResult[];
	rolls: number[];
	modifier: number;
	sides: number | "f";
	hasComparePoint: boolean;
	isPool?: boolean;
	isFate?: boolean;
}

export interface EvaluationContext {
	random: DiceRandom;
}

export const MAX_DICE_QUANTITY = 999;
export const MAX_MODIFIER_ITERATIONS = 1000;
