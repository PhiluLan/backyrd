import { createHmac, timingSafeEqual } from 'node:crypto';
import { bulkChange, SPOT_UUID, type BulkChange, type BulkExpected } from '../spotProfileOverview';
export type BulkTicket = {
    actor: string;
    operation: string;
    spot: string;
    change: BulkChange;
    expected: BulkExpected;
    expires: number;
};
function secret() { const key = process.env.SUPABASE_SERVICE_ROLE_KEY; if (!key)
    throw Error('Die Änderungsvorschau ist noch nicht eingerichtet.'); return key; }
export function signBulkTicket(ticket: BulkTicket): string {
    const data = Buffer.from(JSON.stringify(ticket)).toString('base64url');
    return `${data}.${createHmac('sha256', secret()).update('backyrd.admin-spot-bulk@1:' + data).digest('base64url')}`;
}
export function readBulkTicket(token: string, actor: string): BulkTicket {
    if (token.length > 100000)
        throw Error('Ungültige Vorschau.');
    const [data, signature, ...extra] = token.split('.');
    if (!data || !signature || extra.length)
        throw Error('Ungültige Vorschau.');
    const wanted = createHmac('sha256', secret()).update('backyrd.admin-spot-bulk@1:' + data).digest();
    const got = Buffer.from(signature, 'base64url');
    if (got.length !== wanted.length || !timingSafeEqual(wanted, got))
        throw Error('Die Vorschau wurde verändert. Bitte neu prüfen.');
    const t = JSON.parse(Buffer.from(data, 'base64url').toString()) as BulkTicket;
    if (t.actor !== actor || !SPOT_UUID.test(t.operation) || !SPOT_UUID.test(t.spot) || !Number.isFinite(t.expires) || t.expires < Date.now() || !t.expected)
        throw Error('Die Vorschau ist abgelaufen. Bitte neu prüfen.');
    return { ...t, change: bulkChange(t.change) };
}
