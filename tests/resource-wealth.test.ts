import { NotationParser } from '../src/utils/parser';

describe('Resource Tracking 1.7.0 — wealth', () => {
	beforeEach(() => {
		NotationParser.clearCache();
	});

	test('keeps wealth per owner and reads legacy ownerless wealth', () => {
		const result = NotationParser.parse(`
			[Wealth:Kael|Gold 45|Silver 10]
			[Wealth:Kael|Gold+15|Silver-2]
			[Wealth:Mira|Gold 7]
			[Wealth:Owner2|Copper 3]
			[Wealth:Gold 99]
			[#Wealth:Kael|Gold 999]
		`);

		expect(result.wealthByOwner.get('Kael')?.get('Gold')).toBe('60');
		expect(result.wealthByOwner.get('Kael')?.get('Silver')).toBe('8');
		expect(result.wealthByOwner.get('Mira')?.get('Gold')).toBe('7');
		expect(result.wealthByOwner.get('Owner2')?.get('Copper')).toBe('3');
		expect(result.wealthByOwner.get('')?.get('Gold')).toBe('99');
		expect(result.wealth.get('Gold')).toBe('99');
	});
});
