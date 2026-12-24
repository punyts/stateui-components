import { askRows, branchRows, mountRows, shareRows, sheetAct, sheetSaid } from './editorSheets.js';

const WORDS = {
    share_use: 'Use', share_view: 'View', share_openedOne: 'Opened once', share_opened: 'Opened {count} times', share_revokedLine: 'Revoked · {opened}',
    share_made: 'Link made', share_orgOpened: 'Open to the org', share_orgClosed: 'Closed to the org', share_revokeConfirm: 'Revoke this link?', share_loadFailed: 'Could not load',
    branch_revokeConfirm: 'Revoke this share?', mounts_someone: 'Someone', mounts_write: 'Write', mounts_read: 'Read', mounts_from: 'From {name}', mounts_own: 'Yours',
    mounts_ownNote: 'Your state', mounts_definition: 'The app', mounts_definitionNote: 'As made', mounts_moved: 'Moved', feedback_empty: 'Say what happened',
    feedback_sending: 'Sending', feedback_failed: 'Not sent', chat_requestRefused: 'Refused', connectionsPanel_askText: 'Show {connection} {endpoint}',
    connectionsPanel_none: 'No connections', connectionsPanel_off: 'Off', sharedPanel_askText: 'Show {dataset} of {name}', sharedPanel_by: 'By {name}', sharedPanel_none: 'None'
};

describe('editorSheets', () => {
    it('should make the links of the Share sheet with what each gives and whether it was revoked', () => {
        // Arrange
        const read = { grants: [{ id: 'g1', right: 'use', members: 1, url: 'https://x/l/1' }, { id: 'g2', right: 'view', members: 3, url: 'https://x/l/2', revoked: true }], org: { open: true } };

        // Act
        const shown = shareRows(read, WORDS);

        // Assert
        expect(shown.links['g1']).toEqual({ id: 'g1', title: 'Use', note: 'Opened once · https://x/l/1', url: 'https://x/l/1', revoked: false });
        expect(shown.links['g2']?.note).toBe('Revoked · Opened 3 times');
        expect(shown).toMatchObject({ notInOrg: false, orgOpen: true });
    });

    it('should say an app outside an org is not in one', () => {
        // Arrange
        const read = { grants: [], org: null };

        // Act
        const shown = shareRows(read, WORDS);

        // Assert
        expect(shown).toEqual({ links: {}, notInOrg: true, orgOpen: false });
    });

    it('should make the branch shares and the people to choose from, the first chosen', () => {
        // Arrange
        const read = { people: [{ id: 'u2', name: 'Ann' }, { id: 'u3' }], branches: [{ id: 'b1', personName: 'Ann', path: '$.data.notes', write: true }] };

        // Act
        const shown = branchRows(read, WORDS);

        // Assert
        expect(shown.branches).toEqual({ b1: { id: 'b1', title: 'Ann', note: '$.data.notes · Write' } });
        expect(shown.people).toEqual({ u2: { _label: 'Ann' }, u3: { _label: 'u3' } });
        expect(shown).toMatchObject({ first: 'u2', noPeople: false, hasPeople: true });
    });

    it('should make the layers of the Mounts sheet with the moves each may make', () => {
        // Arrange
        const read = {
            layers: [{ id: 'definition', kind: 'definition' }, { id: 'own', kind: 'own' }, { id: 'm1', kind: 'mount', ownerName: 'Bo', path: '$.data', write: false }],
            mountable: [{ grant: 'g9', ownerName: '', path: '$.data.x', write: true }]
        };

        // Act
        const shown = mountRows(read, WORDS);

        // Assert
        expect(shown.order).toEqual(['own', 'm1']);
        expect(shown.layers['definition']).toEqual({ id: 'definition', title: 'The app', note: 'As made', noUp: true, noDown: true, noRemove: true });
        expect(shown.layers['own']).toMatchObject({ title: 'Yours', noUp: true, noDown: false, noRemove: true });
        expect(shown.layers['m1']).toMatchObject({ title: 'From Bo', note: '$.data · Read', noUp: false, noDown: true, noRemove: false });
        expect(shown.mountable).toEqual({ g9: { id: 'g9', title: 'From Someone', note: '$.data.x · Write' } });
    });

    it('should make a row per endpoint of the connections, each with what it asks the agent', () => {
        // Arrange
        const read = { off: false, manage: '/settings/connections?w=w1', connections: [{ name: 'crm', host: 'api.crm.test', endpoints: [{ name: 'list', method: 'GET', path: '/people', params: ['q'] }] }] };

        // Act
        const shown = askRows(read, WORDS);

        // Assert
        expect(shown.rows).toEqual({ crm_list: { id: 'crm_list', title: 'crm · list', subtitle: 'GET api.crm.test/people · q', ask: 'Show crm list' } });
        expect(shown).toMatchObject({ status: '', noStatus: true, manage: '/settings/connections?w=w1', cannotManage: false });
    });

    it('should say there is no shared data once the panel is read', () => {
        // Arrange
        const read = { manage: null, datasets: [] };

        // Act
        const shown = askRows(read, WORDS);

        // Assert
        expect(shown).toEqual({ rows: {}, status: 'None', noStatus: false, manage: '', cannotManage: true });
    });

    it('should ask before a link is revoked, and revoke it once confirmed', () => {
        // Arrange
        const act = { do: 'linkRevoke', app: 'a1', row: 'g1', at: 5 };

        // Act
        const first = sheetAct(act, 0, WORDS);
        const confirmed = sheetAct(act, 5, WORDS);

        // Assert
        expect(first.ask).toEqual({ question: 'Revoke this link?', at: 5 });
        expect(first['linkRevoke']).toBeNull();
        expect(confirmed['linkRevoke']).toEqual({ app: 'a1', id: 'g1', at: 5 });
    });

    it('should swap a mount with the one above it', () => {
        // Arrange
        const act = { do: 'mountUp', app: 'a1', row: 'm1', order: ['own', 'm1', 'm2'], at: 7 };

        // Act
        const asked = sheetAct(act, 0, WORDS);

        // Assert
        expect(asked['mountOrder']).toEqual({ app: 'a1', keys: ['m1', 'own', 'm2'], at: 7 });
    });

    it('should say feedback needs words rather than send it empty', () => {
        // Arrange
        const act = { do: 'feedback', app: 'a1', text: '  ', kind: 'bug', at: 3 };

        // Act
        const asked = sheetAct(act, 0, WORDS);

        // Assert
        expect(asked['feedback']).toBeNull();
        expect(asked.note).toEqual({ sheet: 'feedback', text: 'Say what happened', at: 3 });
    });

    it('should leave for the editor over the team defaults', () => {
        // Arrange
        const act = { do: 'teamDefaults', app: 'a 1', on: true, at: 2 };

        // Act
        const asked = sheetAct(act, 0, WORDS);

        // Assert
        expect(asked.go).toEqual({ go: 'leave', value: '/edit/a%201?defaults=1', at: 2 });
    });

    it("should say the route's reason for a refusal on the sheet the write is on", () => {
        // Arrange
        const answered = { name: 'mountAdd', state: 'error', error: { reason: 'refused', status: 403, value: { message: 'Not yours.' } }, at: 9 };

        // Act
        const said = sheetSaid(answered, WORDS);

        // Assert
        expect(said).toEqual({ said: { sheet: 'mounts', text: 'Not yours.', at: 9 } });
    });

    it('should say whether the app is now open to the org', () => {
        // Arrange
        const answered = { name: 'orgOpen', state: 'ready', request: { app: 'a1', open: false, at: 4 }, at: 4 };

        // Act
        const said = sheetSaid(answered, WORDS);

        // Assert
        expect(said.said?.text).toBe('Closed to the org');
    });
});
