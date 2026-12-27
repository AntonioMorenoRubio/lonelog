import { clockTagTemplate, eventTagTemplate, nextClockText, roomTagTemplate } from '../src/commands/tag-insertion';

describe('event and clock insertion helpers', () => {
	test('provides canonical room tag template with room id selection', () => {
		expect(roomTagTemplate()).toEqual({
			text: '[R:1|status:active]',
			nameStart: 3,
			nameEnd: 4,
		});
	});

	test('provides canonical event and clock templates with name selection', () => {
		expect(eventTagTemplate()).toEqual({
			text: '[E:Name]',
			nameStart: 3,
			nameEnd: 7,
		});
		expect(clockTagTemplate()).toEqual({
			text: '[Clock:Name 0/6]',
			nameStart: 7,
			nameEnd: 11,
		});
	});

	test('increments the last incomplete clock and does not use legacy E clocks', () => {
		expect(nextClockText('[Clock:Ritual 2/6]')).toBe('[Clock:Ritual 3/6]');
		expect(nextClockText('[E:Alert 2/6]')).toBeNull();
		expect(nextClockText('[Clock:Ritual 6/6]')).toBeNull();
		expect(nextClockText('No clocks here')).toBeNull();
	});
});
