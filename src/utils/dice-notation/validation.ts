/**
 * Validation and input cleanup for the Lonelog Dice Notation Add-on v1.1.0.
 */

import { DiceNotationError, MAX_DICE_QUANTITY } from "./types";
import type { ExpressionNode } from "./types";
import { evaluateConstant, resolveSides } from "./evaluator";
import { parseDiceExpression } from "./parser";

export function nodeContainsDice(node: ExpressionNode): boolean {
	switch (node.type) {
		case "dice":
			return true;
		case "group":
			return node.parts.some(nodeContainsDice);
		case "unary":
			return nodeContainsDice(node.operand);
		case "binary":
			return nodeContainsDice(node.left) || nodeContainsDice(node.right);
		case "number":
			return false;
	}
}

export function nodeIsSimple(node: ExpressionNode): boolean {
	switch (node.type) {
		case "number":
			return true;
		case "unary":
			return node.operand.type === "number";
		case "binary":
			return (node.operator === "+" || node.operator === "-") && nodeIsSimple(node.left) && nodeIsSimple(node.right);
		case "dice":
			if (node.modifiers.length > 0) return false;
			if (node.count.type !== "number" || !Number.isInteger(node.count.value) || node.count.value < 1 || node.count.value > MAX_DICE_QUANTITY) {
				return false;
			}
			if (node.sides.kind === "number") {
				return Number.isInteger(node.sides.value) && node.sides.value > 0;
			}
			return node.sides.kind === "fate" && node.sides.variant === 2;
		case "group":
			return false;
	}
}

export function validateExpressionNode(node: ExpressionNode): void {
	switch (node.type) {
		case "number":
			return;
		case "unary":
			validateExpressionNode(node.operand);
			return;
		case "binary":
			validateExpressionNode(node.left);
			validateExpressionNode(node.right);
			return;
		case "group":
			for (const part of node.parts) validateExpressionNode(part);
			return;
		case "dice": {
			const count = evaluateConstant(node.count);
			if (!Number.isInteger(count) || count < 1 || count > MAX_DICE_QUANTITY) {
				throw new DiceNotationError(`Dice quantity must be between 1 and ${MAX_DICE_QUANTITY}`);
			}
			resolveSides(node.sides);
			return;
		}
	}
}
export function stripDescriptions(input: string): string {
	return input
		.replace(/\/\*[\s\S]*?\*\//g, " ")
		.replace(/\/\/.*$/gm, " ");
}

export function stripContextBrackets(input: string): string {
	return input.replace(/[+-]?\[[^\]]*\]/g, " ");
}

export function findExpressionStart(source: string): number {
	let inBracket = false;
	for (let index = 0; index < source.length; index++) {
		const char = source[index];
		const next = source[index + 1] ?? "";
		if (char === undefined) continue;
		if (inBracket) {
			if (char === "]") inBracket = false;
			continue;
		}
		if (char === "[") {
			inBracket = true;
			continue;
		}
		if (index > 0 && /[A-Za-z0-9_+-]/.test(source[index - 1] ?? "")) continue;
		const isCandidate =
			char === "{" ||
			char === "(" ||
			/[0-9]/.test(char) ||
			((char === "+" || char === "-") && (next === "{" || next === "(" || /[0-9]/.test(next) || next === "d" || next === "D")) ||
			((char === "d" || char === "D") && /^(?:\d|%|[fF](?:\.\d)?)/.test(source.slice(index + 1)));
		if (!isCandidate) continue;
		try {
			const parsed = parseDiceExpression(stripContextBrackets(source.slice(index)).trim());
			if (nodeContainsDice(parsed.root)) return index;
		} catch {
			// Try a later candidate when the label itself contains digits or d letters.
		}
	}
	return -1;
}
