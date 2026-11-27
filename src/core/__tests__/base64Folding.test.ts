import { describe, expect, it } from 'vitest';
import {
  countFoldableBase64Images,
  foldBase64Images,
  unfoldBase64Images,
} from '../base64Folding';

const SAMPLE_PAYLOAD = 'A'.repeat(120);
const SAMPLE_PNG = `data:image/png;base64,${SAMPLE_PAYLOAD}`;
const SAMPLE_SVG = `data:image/svg+xml;base64,${'B'.repeat(96)}`;

describe('base64Folding', () => {
  it('сворачивает длинные base64 data:image URI и разворачивает их без потерь', () => {
    const md = [
      '# Раздел 1',
      `![Схема архитектуры](${SAMPLE_PNG})`,
      'Текст между рисунками.',
      `![Диаграмма](${SAMPLE_SVG})`,
    ].join('\n');

    expect(countFoldableBase64Images(md)).toBe(2);

    const folded = foldBase64Images(md);
    expect(folded.foldedCount).toBe(2);
    expect(folded.displayText).not.toContain(SAMPLE_PAYLOAD);
    expect(folded.displayText).toContain('[[IMG_DATA_1:png:');
    expect(folded.displayText).toContain('[[IMG_DATA_2:svg:');

    const restored = unfoldBase64Images(folded.displayText, folded.tokenMap);
    expect(restored).toBe(md);
  });

  it('сохраняет исходный base64 при редактировании окружающего текста и подписей', () => {
    const md = `# 1 Обзор\n![Старая подпись](${SAMPLE_PNG})\nАбзац.`;
    const folded = foldBase64Images(md);

    const editedDisplay = folded.displayText
      .replace('Старая подпись', 'Новая подпись')
      .replace('Абзац.', 'Обновлённый абзац.');
    const unfolded = unfoldBase64Images(editedDisplay, folded.tokenMap);

    expect(unfolded).toBe(`# 1 Обзор\n![Новая подпись](${SAMPLE_PNG})\nОбновлённый абзац.`);
  });

  it('переиспользует токен при дублировании URI и не трогает короткие строки', () => {
    const shortUri = 'data:image/png;base64,iVBORw0K';
    const md = `![A](${shortUri})\n![B](${SAMPLE_PNG})\n![C](${SAMPLE_PNG})`;
    const folded = foldBase64Images(md);

    expect(countFoldableBase64Images(md)).toBe(2);
    expect(folded.tokenMap.size).toBe(1);
    expect(unfoldBase64Images(folded.displayText, folded.tokenMap)).toBe(md);
  });
});
