import { afterEach, describe, expect, it } from 'vitest';
import { CORE_ICONS } from '../../.test-build/real/icons/core.js';
import { mountComponent } from '../harness/mountComponent.js';

const NBSP = ' ';

const part = (element: Element, selector: string): HTMLElement | null => element.shadowRoot?.querySelector(selector) ?? null;
const shown = (element: Element): string => part(element, '.value')?.textContent?.trim() ?? '';
const delta = (element: Element): string => part(element, '.delta')?.textContent?.trim() ?? '';
const trendPaths = (element: Element): string[] =>
    Array.from(part(element, '.glyph')?.querySelectorAll('svg:not([data-icon-alt]) path') ?? []).map((path) => path.getAttribute('d') ?? '');
const dataOf = (name: string): string[] => (CORE_ICONS[name]?.outline ?? []).map((path) => (typeof path === 'string' ? path : path.d));
const initials = (element: Element): string => part(element, '.initials')?.textContent?.trim() ?? '';

describe('stat in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should draw a boxed stat in a box of its own, and drop that box inside a card', () => {
        // Arrange
        const alone = mountComponent('stat', { _label: 'Volunteers', value: 42, appearance: 'boxed' });
        const card = mountComponent('card', { _title: 'Totals', children: { s: { component: 'stat', _label: 'Volunteers', value: 42, appearance: 'boxed' } } });
        const deep = (from: ParentNode): Element | undefined => {
            for (const candidate of Array.from(from.querySelectorAll('*'))) {
                if (candidate.localName === 'ui-stat') return candidate;
                const inner = candidate.shadowRoot ? deep(candidate.shadowRoot) : undefined;
                if (inner) return inner;
            }
            return undefined;
        };
        const inCard = deep(card.element.shadowRoot as ShadowRoot) as Element;
        const box = (element: Element): CSSStyleDeclaration => getComputedStyle(part(element, '.stat') as HTMLElement);

        // Assert
        expect(box(alone.element).borderTopStyle).toBe('solid');
        expect(box(alone.element).paddingTop).not.toBe('0px');
        expect(box(inCard).borderTopStyle).toBe('none');
        expect(box(inCard).paddingTop).toBe('0px');
    });

    it('should center a stat with align center alone, and start it inside a card', () => {
        // Arrange
        const alone = mountComponent('stat', { _label: 'Price', value: 42, align: 'center' });
        const card = mountComponent('card', { _title: 'Fern', children: { s: { component: 'stat', _label: 'Price', value: 42, align: 'center' } } });
        const deep = (from: ParentNode): Element | undefined => {
            for (const candidate of Array.from(from.querySelectorAll('*'))) {
                if (candidate.localName === 'ui-stat') return candidate;
                const inner = candidate.shadowRoot ? deep(candidate.shadowRoot) : undefined;
                if (inner) return inner;
            }
            return undefined;
        };
        const inCard = deep(card.element.shadowRoot as ShadowRoot) as Element;
        const align = (element: Element): string => getComputedStyle(part(element, '.stat') as HTMLElement).textAlign;

        // Assert
        expect(align(alone.element)).toBe('center');
        expect(align(inCard)).toBe('start');
    });

    it('should format a number in en and de', () => {
        // Arrange
        const en = mountComponent('stat', { value: 1234.5 });
        const de = mountComponent('stat', { value: 1234.5 }, { locale: 'de' });

        // Assert
        expect(shown(en.element)).toBe('1,234.5');
        expect(shown(de.element)).toBe('1.234,5');
    });

    it('should format a percent in en and de', () => {
        // Arrange
        const en = mountComponent('stat', { value: 0.5, format: 'percent' });
        const de = mountComponent('stat', { value: 0.5, format: 'percent' }, { locale: 'de' });

        // Assert
        expect(shown(en.element)).toBe('50%');
        expect(shown(de.element)).toBe(`50${NBSP}%`);
    });

    it('should format a currency in en and de', () => {
        // Arrange
        const en = mountComponent('stat', { value: 1234.5, format: 'currency', currency: 'EUR' });
        const de = mountComponent('stat', { value: 1234.5, format: 'currency', currency: 'EUR' }, { locale: 'de' });

        // Assert
        expect(shown(en.element)).toBe('€1,234.50');
        expect(shown(de.element)).toBe(`1.234,50${NBSP}€`);
    });

    it('should drop the cents with fractionDigits 0 and follow a change to it', async () => {
        // Arrange
        const mounted = mountComponent('stat', { value: 1299, format: 'currency', currency: 'USD', fractionDigits: 0 });
        const whole = shown(mounted.element);

        // Act
        mounted.store.set('$.app.fractionDigits', 2);
        await new Promise((resolve) => setTimeout(resolve, 0));

        // Assert
        expect(whole).toBe('$1,299');
        expect(shown(mounted.element)).toBe('$1,299.00');
    });

    it('should format a duration as m:ss and h:mm:ss in en and de', () => {
        // Arrange
        const minutes = mountComponent('stat', { value: 125, format: 'duration' });
        const hours = mountComponent('stat', { value: 3725, format: 'duration' }, { locale: 'de' });

        // Assert
        expect(shown(minutes.element)).toBe('2:05');
        expect(shown(hours.element)).toBe('1:02:05');
    });

    it('should reformat when the language is switched', () => {
        // Arrange
        const mounted = mountComponent('stat', { value: 1234.5 });

        // Act
        mounted.setLocale('de');

        // Assert
        expect(shown(mounted.element)).toBe('1.234,5');
    });

    it('should update when value linked to $.data changes', () => {
        // Arrange
        const mounted = mountComponent('stat', { '<-value': '$.data.total' }, { data: { total: 10 } });
        expect(shown(mounted.element)).toBe('10');

        // Act
        mounted.store.set('$.data.total', 2500);

        // Assert
        expect(shown(mounted.element)).toBe('2,500');
    });

    it('should show a dash when there is no value', () => {
        // Act
        const mounted = mountComponent('stat', {});

        // Assert
        expect(shown(mounted.element)).toBe('—');
    });

    it('should show the label and unit, and the German label', () => {
        // Arrange
        const mounted = mountComponent('stat', { value: 3, _unit: 'ms' });

        // Assert
        expect(part(mounted.element, '.label')?.textContent?.trim()).toBe('Label');
        expect(part(mounted.element, '.unit')?.textContent?.trim()).toBe('ms');

        // Act
        mounted.setLocale('de');

        // Assert
        expect(part(mounted.element, '.label')?.textContent?.trim()).toBe('Beschriftung');
    });

    it('should draw a different icon for up, down and flat beside a delta, and none without a trend', () => {
        // Arrange: a trend shows only with a delta beside it
        const mounted = mountComponent('stat', { value: 1, delta: 2 });
        expect(part(mounted.element, '.glyph')).toBeNull();

        // Act and Assert
        for (const [trend, icon] of [['up', 'chevron-up'], ['down', 'chevron-down'], ['flat', 'minus']] as const) {
            mounted.store.set('$.app.trend', trend);
            expect(trendPaths(mounted.element)).toEqual(dataOf(icon));
        }
    });

    it('should show the signed delta beside the trend', () => {
        // Act
        const mounted = mountComponent('stat', { value: 100, trend: 'up', delta: 0.125, format: 'percent' });

        // Assert
        expect(delta(mounted.element)).toBe('+12.5%');
    });

    it('should colour the trend only when tone is set', () => {
        // Arrange
        const plain = mountComponent('stat', { value: 1, trend: 'up', delta: 2 });
        const toned = mountComponent('stat', { value: 1, trend: 'up', delta: 2, tone: 'success' });
        const colour = (element: Element): string => getComputedStyle(part(element, '.change') as Element).color;

        // Assert
        expect(colour(toned.element)).not.toBe(colour(plain.element));
        expect(colour(plain.element)).toBe(getComputedStyle(part(plain.element, '.label') as Element).color);
    });

    it('should reject a currency format without a currency code', () => {
        // Assert
        expect(() => mountComponent('stat', { value: 1, format: 'currency' })).toThrow(/currency/);
    });

    it('should change colours with the dark overlay', () => {
        // Arrange
        const mounted = mountComponent('stat', { value: 1 });
        const colour = (): string => getComputedStyle(part(mounted.element, '.value') as Element).color;
        const light = colour();

        // Act
        mounted.setTheme('mode', 'dark');

        // Assert
        expect(colour()).not.toBe(light);
    });

    it('should show a skeleton for the value and set aria-busy on the host while loading', () => {
        // Arrange
        const mounted = mountComponent('stat', { value: 42, loading: true });

        // Assert
        expect(part(mounted.element, '.value-skeleton')).not.toBeNull();
        expect(part(mounted.element, '.value')).toBeNull();
        expect(mounted.element.getAttribute('aria-busy')).toBe('true');
    });

    it('should show the value and drop aria-busy when loading is off or turned off', () => {
        // Arrange
        const off = mountComponent('stat', { value: 42 });
        const mounted = mountComponent('stat', { value: 42, loading: true });

        // Act
        mounted.store.set('$.app.loading', false);

        // Assert
        expect(off.element.hasAttribute('aria-busy')).toBe(false);
        expect(part(off.element, '.value-skeleton')).toBeNull();
        expect(shown(off.element)).toBe('42');
        expect(mounted.element.hasAttribute('aria-busy')).toBe(false);
        expect(part(mounted.element, '.value-skeleton')).toBeNull();
        expect(shown(mounted.element)).toBe('42');
    });
});

describe('avatar in Chromium', () => {
    afterEach(() => {
        mountComponent.unmountAll();
    });

    it('should show two initials for two words and name the image role', () => {
        // Act
        const mounted = mountComponent('avatar', { _name: 'Ada Lovelace' });
        const box = part(mounted.element, '.avatar');

        // Assert
        expect(initials(mounted.element)).toBe('AL');
        expect(box?.getAttribute('role')).toBe('img');
        expect(box?.getAttribute('aria-label')).toBe('Ada Lovelace');
    });

    it('should show one initial for one word', () => {
        // Act
        const mounted = mountComponent('avatar', { _name: 'plato' });

        // Assert
        expect(initials(mounted.element)).toBe('P');
    });

    it('should use the first and last word for three words', () => {
        // Act
        const mounted = mountComponent('avatar', { _name: 'Mary Jane  Watson' });

        // Assert
        expect(initials(mounted.element)).toBe('MW');
    });

    it('should follow a name linked to $.data', () => {
        // Arrange
        const mounted = mountComponent('avatar', { '<-_name': '$.data.owner' }, { data: { owner: 'Grace Hopper' } });
        expect(initials(mounted.element)).toBe('GH');

        // Act
        mounted.store.set('$.data.owner', 'Alan Turing');

        // Assert
        expect(initials(mounted.element)).toBe('AT');
        expect(part(mounted.element, '.avatar')?.getAttribute('aria-label')).toBe('Alan Turing');
    });

    it('should show the image instead of the initials when src is set', () => {
        // Arrange
        const src = 'data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%271%27%20height=%271%27/%3E';
        const mounted = mountComponent('avatar', { _name: 'Ada Lovelace' });

        // Act
        mounted.store.set('$.app.src', src);

        // Assert
        expect(part(mounted.element, 'img')?.getAttribute('src')).toBe(src);
        expect(part(mounted.element, '.initials')).toBeNull();
    });

    it('should reject an http src', () => {
        // Assert
        expect(() => mountComponent('avatar', { src: 'http://example.com/a.png' })).toThrow(/src/);
    });

    it('should round a rounded avatar less than the default pill and size it', () => {
        // Arrange
        const round = mountComponent('avatar', { _name: 'A B' });
        const square = mountComponent('avatar', { _name: 'A B', corners: 'rounded', size: 'lg' });
        const radius = (element: Element): string => getComputedStyle(part(element, '.avatar') as Element).borderTopLeftRadius;
        const width = (element: Element): number => (part(element, '.avatar') as Element).getBoundingClientRect().width;

        // Assert
        expect(radius(square.element)).not.toBe(radius(round.element));
        expect(width(square.element)).toBeGreaterThan(width(round.element));
    });

    it('should translate the default name and change colours with the dark overlay', () => {
        // Arrange
        const mounted = mountComponent('avatar', {}, { locale: 'de' });
        const colour = (): string => getComputedStyle(part(mounted.element, '.avatar') as Element).backgroundColor;
        const light = colour();

        // Act
        mounted.setTheme('mode', 'dark');

        // Assert
        expect(part(mounted.element, '.avatar')?.getAttribute('aria-label')).toBe('Beispielname');
        expect(initials(mounted.element)).toBe('B');
        expect(colour()).not.toBe(light);
    });

    it('should draw no presence dot by default and name the presence in the label when it is set', () => {
        // Arrange
        const mounted = mountComponent('avatar', { _name: 'Dana Reyes', '<-presence': '$.data.presence' }, { data: { presence: 'none' } });
        const avatar = (): HTMLElement => part(mounted.element, '.avatar') as HTMLElement;
        expect(part(mounted.element, '.presence')).toBeNull();
        expect(avatar().getAttribute('aria-label')).toBe('Dana Reyes');

        // Act
        mounted.store.set('$.data.presence', 'online');

        // Assert
        expect(part(mounted.element, '.presence')).not.toBeNull();
        expect(avatar().getAttribute('aria-label')).toBe('Dana Reyes, online');
        mounted.store.set('$.data.presence', 'away');
        expect(avatar().getAttribute('aria-label')).toBe('Dana Reyes, away');
    });

    it('should fill online and away dots in different colours and draw offline as a ring at the lower end corner', () => {
        // Arrange
        const online = mountComponent('avatar', { _name: 'A B', presence: 'online' });
        const away = mountComponent('avatar', { _name: 'A B', presence: 'away' });
        const offline = mountComponent('avatar', { _name: 'A B', presence: 'offline' });
        const dot = (element: Element): HTMLElement => part(element, '.presence') as HTMLElement;
        const fill = (element: Element): string => getComputedStyle(dot(element)).backgroundColor;

        // Act
        const box = dot(online.element).getBoundingClientRect();
        const marker = (part(online.element, '.avatar') as HTMLElement).getBoundingClientRect();

        // Assert
        expect(fill(online.element)).not.toBe(fill(away.element));
        expect(getComputedStyle(dot(offline.element)).borderTopWidth).not.toBe('0px');
        expect(Math.round(box.right)).toBe(Math.round(marker.right));
        expect(Math.round(box.bottom)).toBe(Math.round(marker.bottom));
    });

    it('should name the presence in German', () => {
        // Arrange and Act
        const mounted = mountComponent('avatar', { _name: 'Dana Reyes', presence: 'away' }, { locale: 'de' });

        // Assert
        expect(part(mounted.element, '.avatar')?.getAttribute('aria-label')).toBe('Dana Reyes, abwesend');
    });

    it('should write a name holding replacement patterns as it is in the presence label', () => {
        // Arrange and Act
        const mounted = mountComponent('avatar', { _name: "Bob$' $&", presence: 'online' });

        // Assert
        expect(part(mounted.element, '.avatar')?.getAttribute('aria-label')).toBe("Bob$' $&, online");
    });
});
