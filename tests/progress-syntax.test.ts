import { parseProgressTag } from '../src/utils/progress-syntax';

describe('progress syntax', () => {
	test('parses absolute clocks, tracks and timers', () => {
		expect(parseProgressTag('[Clock:Ritual 5/12]')).toEqual({
			type: 'clock',
			name: 'Ritual',
			operation: { kind: 'set', current: 5, max: 12 },
		});
		expect(parseProgressTag('[Track:Escape 1.5/8]')).toEqual({
			type: 'track',
			name: 'Escape',
			operation: { kind: 'set', current: 1.5, max: 8 },
		});
		expect(parseProgressTag('[Timer:Dawn 3]')).toEqual({
			type: 'timer',
			name: 'Dawn',
			operation: { kind: 'set', current: 3 },
		});
	});

	test('parses canonical deltas with and without spaces', () => {
		expect(parseProgressTag('[Clock:Suspicion+1]')).toEqual({
			type: 'clock',
			name: 'Suspicion',
			operation: { kind: 'delta', amount: 1 },
		});
		expect(parseProgressTag("[Clock:Holt's Search +2]")).toEqual({
			type: 'clock',
			name: "Holt's Search",
			operation: { kind: 'delta', amount: 2 },
		});
		expect(parseProgressTag('[Track:Escape-0.5]')).toEqual({
			type: 'track',
			name: 'Escape',
			operation: { kind: 'delta', amount: -0.5 },
		});
		expect(parseProgressTag('[Timer:Dawn-1]')).toEqual({
			type: 'timer',
			name: 'Dawn',
			operation: { kind: 'delta', amount: -1 },
		});
	});

	test('keeps the legacy E clock and inline update syntax readable', () => {
		expect(parseProgressTag('[E:Alert 2/6]')).toEqual({
			type: 'clock',
			name: 'Alert',
			operation: { kind: 'set', current: 2, max: 6 },
		});
		expect(parseProgressTag('[Clock:Ritual 0/6 ->2/6]')).toEqual({
			type: 'clock',
			name: 'Ritual',
			operation: { kind: 'set', current: 2, max: 6 },
		});
		expect(parseProgressTag('[Track:Escape 2/8 ->5/8]')).toEqual({
			type: 'track',
			name: 'Escape',
			operation: { kind: 'set', current: 5, max: 8 },
		});
		expect(parseProgressTag('[Timer:Dawn 5 ->3]')).toEqual({
			type: 'timer',
			name: 'Dawn',
			operation: { kind: 'set', current: 3 },
		});
	});

	test('rejects track declarations without maximum while keeping deltas', () => {
		expect(parseProgressTag('[Track:Escape 3]')).toBeNull();
		expect(parseProgressTag('[Track:Escape 3/8]')).toEqual({
			type: 'track',
			name: 'Escape',
			operation: { kind: 'set', current: 3, max: 8 },
		});
		expect(parseProgressTag('[Track:Escape+2]')).toEqual({
			type: 'track',
			name: 'Escape',
			operation: { kind: 'delta', amount: 2 },
		});
	});

	test('does not treat bare events as progress or references as updates', () => {
		expect(parseProgressTag('[E:Bridge Collapse]')).toBeNull();
		expect(parseProgressTag('[#Clock:Alert]')).toBeNull();
	});
});
