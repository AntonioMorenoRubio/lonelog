/**
 * Pure text helpers for event and clock insertion commands.
 */

export interface TagTemplate {
	text: string;
	nameStart: number;
	nameEnd: number;
}

export function roomTagTemplate(): TagTemplate {
	return { text: "[R:1|status:active]", nameStart: 3, nameEnd: 4 };
}

export function eventTagTemplate(): TagTemplate {
	return { text: "[E:Name]", nameStart: 3, nameEnd: 7 };
}

export function clockTagTemplate(): TagTemplate {
	return { text: "[Clock:Name 0/6]", nameStart: 7, nameEnd: 11 };
}

/**
 * Returns the next absolute clock declaration for the last clock in content,
 * or null when there is no clock or the last one is already complete.
 */
export function nextClockText(content: string): string | null {
	const clockRegex = /\[Clock:([^\]]+?)\s+(\d+)\/(\d+)\]/g;
	let lastMatch: RegExpExecArray | null = null;
	let match: RegExpExecArray | null;

	while ((match = clockRegex.exec(content)) !== null) {
		lastMatch = match;
	}

	if (!lastMatch?.[1] || lastMatch[2] === undefined || lastMatch[3] === undefined) {
		return null;
	}

	const name = lastMatch[1];
	const current = parseInt(lastMatch[2], 10);
	const max = parseInt(lastMatch[3], 10);
	if (current >= max) return null;

	return `[Clock:${name} ${current + 1}/${max}]`;
}
