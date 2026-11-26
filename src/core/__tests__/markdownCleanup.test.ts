import { describe, expect, it } from 'vitest';

import { stripEmbeddedImageSources } from '../markdownCleanup';

describe('stripEmbeddedImageSources', () => {
  it('удаляет SVG data URI с ) внутри rgba(...) целиком', () => {
    const markdown =
      '![Схема](data:image/svg+xml;utf8,<svg><rect fill="rgba(0,0,0,0.5)"/></svg>)';
    const result = stripEmbeddedImageSources(markdown);

    expect(result).toBe('![Схема](./images/illustration.png)');
    expect(result).not.toContain('rgba');
  });

  it('заменяет несколько картинок на разных строках', () => {
    const markdown = [
      '![A](data:image/png;base64,AAA)',
      '![B](data:image/svg+xml;base64,PHN2Zz4=)',
    ].join('\n');
    const result = stripEmbeddedImageSources(markdown);

    expect(result.split('\n')).toEqual([
      '![A](./images/illustration.png)',
      '![B](./images/illustration.png)',
    ]);
  });

  it('не склеивает две картинки в одну строку', () => {
    const markdown =
      '![A](data:image/png;base64,AAA) ![B](data:image/png;base64,BBB)';
    const result = stripEmbeddedImageSources(markdown);

    expect(result).toBe(
      '![A](./images/illustration.png) ![B](./images/illustration.png)'
    );
  });

  it('не трогает обычный Markdown с локальными картинками', () => {
    const markdown = '![A](./local.png)\n\nТекст.';
    expect(stripEmbeddedImageSources(markdown)).toBe(markdown);
  });
});
