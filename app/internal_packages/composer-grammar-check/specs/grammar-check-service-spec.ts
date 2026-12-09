import { MailspringAPIRequest } from 'mailspring-exports';
import { isDictionarySpellingRule, LanguageToolBackend } from '../lib/grammar-check-service';

function match(ruleId: string, offset: number, length: number) {
  return {
    message: `Message for ${ruleId}`,
    shortMessage: '',
    offset,
    length,
    replacements: [{ value: 'fix' }],
    context: { text: '', offset: 0, length: 0 },
    sentence: '',
    rule: {
      id: ruleId,
      description: '',
      // LanguageTool reports both spell checking and many grammar rules as misspellings.
      issueType: 'misspelling',
      category: { id: 'TYPOS', name: 'Possible Typo' },
    },
  };
}

describe('LanguageToolBackend', () => {
  describe('isDictionarySpellingRule', () => {
    it("matches each language's dictionary spell checker", () => {
      const ids = [
        'MORFOLOGIK_RULE_EN_US',
        'MORFOLOGIK_RULE_EN_GB',
        'MORFOLOGIK_RULE_PT_BR',
        'HUNSPELL_RULE',
        'HUNSPELL_NO_SUGGEST_RULE',
        'GERMAN_SPELLER_RULE',
        'SWISS_GERMAN_SPELLER_RULE',
        'FR_SPELLING_RULE',
      ];
      expect(ids.filter((id) => !isDictionarySpellingRule(id))).toEqual([]);
    });

    it('does not match grammar rules that LanguageTool labels as misspellings', () => {
      const ids = [
        'EN_A_VS_AN',
        'MODAL_OF',
        'YOUR_YOU_RE',
        'IT_IS',
        'SINCE_FOR',
        'EN_CONTRACTION_SPELLING',
        'LETS_LET',
        'OLD_SPELLING_RULE',
        'INF_VER_MOD_SPELLING_RULE',
        'ZAHL_IM_WORT_SPELLING_RULE',
        'IM_IHM_SPELLING_RULE',
      ];
      expect(ids.filter((id) => isDictionarySpellingRule(id))).toEqual([]);
    });
  });

  describe('check', () => {
    it('returns grammar matches and drops dictionary spelling matches', async () => {
      spyOn(MailspringAPIRequest, 'makeRequest').andCallFake(() =>
        Promise.resolve({
          matches: [
            match('MORFOLOGIK_RULE_EN_US', 0, 3),
            match('EN_A_VS_AN', 8, 1),
            match('MODAL_OF', 20, 8),
          ],
        })
      );

      const errors = await new LanguageToolBackend().check(
        'teh is a honest man, could of',
        'draft'
      );
      expect(errors.map((e) => e.ruleId)).toEqual(['EN_A_VS_AN', 'MODAL_OF']);
    });
  });
});
