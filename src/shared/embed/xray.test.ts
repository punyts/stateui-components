import { screenInfoOf } from '@punyts/stateui-app/document';
import { xrayView } from './xray.js';

const SHAPES = {
    panel: { layout: true, properties: {}, events: [] },
    text: { layout: false, properties: { _text: { type: 'string', kind: 'content' } }, events: [] },
    button: { layout: false, properties: {}, events: ['press'] },
    textField: { layout: false, properties: { value: { type: 'string' } }, events: ['change'] }
};

const DOCUMENT = {
    app: {},
    screens: {
        home: {
            root: {
                component: 'panel',
                layout: { type: 'column' },
                children: {
                    header: { component: 'panel', layout: { type: 'row' }, children: { title: { component: 'text', _text: 'Hi' } } },
                    name: { component: 'textField', '<-value': '$.data.name' },
                    save: { component: 'button', on: { press: { command: 'set', target: '$.data.saved', value: true } } }
                }
            }
        }
    }
};

function viewOf(kind: 'layout' | 'data' | 'logic', focus = '') {
    const info = screenInfoOf(DOCUMENT, 'home', SHAPES);
    if (info === undefined) throw new Error('no screen');
    return xrayView(info, kind, focus);
}

describe('xrayView', () => {
    it('should show the screen in Layout as its root with a card for each container and a row for each part', () => {
        // Arrange
        // Act
        const view = viewOf('layout');

        // Assert
        expect(view).toMatchObject({ path: '$.screens.home', flow: 'column', hideAdd: false, hideRemove: true });
        expect(Object.values(view.items).map((item) => [item.label, item.hideCard, item.hideAdd])).toEqual([
            ['header · row ›', false, false],
            ['name · textField', true, true],
            ['save · button', true, true]
        ]);
        expect(Object.values(view.items[`r0`]?.children ?? {}).map((child) => child.label)).toEqual(['title · text']);
        expect(view.hideChips).toBe(true);
    });

    it('should show a focused container with the crumbs to it and its own flow', () => {
        // Arrange
        // Act
        const view = viewOf('layout', '$.screens.home.children.header');

        // Assert
        expect(Object.values(view.crumbs).map((crumb) => [crumb.key, crumb.hideLink])).toEqual([['home', false], ['header', true]]);
        expect(view).toMatchObject({ path: '$.screens.home.children.header', flow: 'row', grow: true, hideRemove: false });
    });

    it('should list what each part links to in Data, and the paths the screen uses as chips', () => {
        // Arrange
        // Act
        const view = viewOf('data');

        // Assert
        const name = Object.values(view.items).find((item) => item.key === 'name');
        expect(Object.values(name?.lines ?? {}).map((line) => line.text)).toEqual(['value ⇄ $.data.name']);
        expect(Object.values(view.chips).map((chip) => chip.path)).toContain('$.data.name');
    });

    it('should list each handler in Logic and say so for a part that could have one', () => {
        // Arrange
        // Act
        const view = viewOf('logic');

        // Assert
        const items = Object.values(view.items);
        expect(Object.values(items.find((item) => item.key === 'save')?.lines ?? {}).map((line) => line.text)).toEqual(['press → set $.data.saved']);
        expect(items.find((item) => item.key === 'name')).toMatchObject({ hideNoHandler: false, dim: true });
    });
});
