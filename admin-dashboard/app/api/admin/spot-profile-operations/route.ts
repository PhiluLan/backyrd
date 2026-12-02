import { NextResponse } from 'next/server';
import { authorizeAdminRequest } from '@/lib/server/adminAuthorization';
import { signBulkTicket, readBulkTicket } from '@/lib/server/spotBulkPreview';
import { SPOT_UUID, profileDetail, overviewRow, bulkChange, planBulkSpot, type CatalogueSpot } from '@/lib/spotProfileOverview';
export const runtime = 'nodejs';
export const maxDuration = 60;
const response = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
export async function POST(request: Request) {
    const auth = await authorizeAdminRequest(request);
    if (!auth.ok)
        return response({ error: auth.error }, auth.status);
    try {
        const raw = await request.text();
        if (raw.length > 300000)
            return response({ error: 'Die Auswahl ist zu groß.' }, 413);
        const body = JSON.parse(raw);
        if (!body || typeof body !== 'object' || Array.isArray(body))
            throw Error('Ungültige Aktion.');
        if (body.action === 'apply') {
            if (typeof body.token !== 'string')
                throw Error('Bitte zuerst die Vorschau prüfen.');
            const ticket = readBulkTicket(body.token, auth.userId);
            // Re-evaluate applicability immediately before the transactional drift check.
            const { data, error } = await auth.client.rpc('world_product_authoring_detail_v1', { p_spot_id: ticket.spot });
            if (error)
                throw Error('Das aktuelle Profil konnte nicht gelesen werden.');
            const { data: header, error: headerError } = await auth.client.from('spots').select('header_photo_path').eq('id', ticket.spot).single();
            if (headerError)
                throw Error('Das Titelbild konnte nicht geprüft werden.');
            const plan = planBulkSpot(profileDetail(data, ticket.spot), header.header_photo_path, ticket.change);
            // RPC owns idempotent replay and the exact preview comparison. A now-identical
            // value may be the result of a previously completed request, so still call it.
            if (plan.action === 'SKIP' && plan.reason.includes('passt nicht'))
                return response({ status: 'SKIPPED', message: plan.reason });
            const saved = await auth.client.rpc('admin_apply_spot_bulk_change_v1', { p_operation_id: ticket.operation, p_spot_id: ticket.spot, p_change: ticket.change, p_expected: ticket.expected });
            if (saved.error)
                return response({ error: 'Die Änderung konnte nicht bestätigt werden. Bitte aktualisieren und erneut prüfen.' }, 409);
            return response({ status: saved.data?.status, replayed: saved.data?.replayed === true, message: saved.data?.message });
        }
        if (!['status', 'preview'].includes(body.action) || !Array.isArray(body.ids) || body.ids.length === 0 || body.ids.length > 25 || !body.ids.every((id: unknown) => typeof id === 'string' && SPOT_UUID.test(id)) || new Set(body.ids).size !== body.ids.length)
            throw Error('Bitte 1 bis 25 eindeutige Spots pro Prüfung auswählen.');
        const ids = body.ids as string[];
        const change = body.action === 'preview' ? bulkChange(body.change) : null;
        if(change&&!process.env.SUPABASE_SERVICE_ROLE_KEY)return response({error:'Massenänderungen sind noch nicht eingerichtet. Die Profilübersicht bleibt verfügbar.'},503);
        if (change?.kind === 'IMAGE') {
            const bucket = auth.client.storage.from('spot-photos');
            if (!change.path.split('/')[1] || change.path.split('/')[1] !== auth.userId || change.url !== bucket.getPublicUrl(change.path).data.publicUrl)
                throw Error('Das ausgewählte Bild ist nicht gültig.');
            const folder = change.path.split('/').slice(0, -1).join('/'), name = change.path.split('/').at(-1)!;
            const asset = await bucket.list(folder, { search: name, limit: 2 });
            if (asset.error || !asset.data.some(a => a.name === name))
                throw Error('Das Bild wurde noch nicht hochgeladen.');
        }
        if (change && !SPOT_UUID.test(body.operation ?? ''))
            throw Error('Ungültige Änderungsvorschau.');
        const { data: spots, error: spotError } = await auth.client.from('spots').select('id,name,city,status,header_photo_path').in('id', ids);
        if (spotError)
            throw Error('Die Spots konnten nicht gelesen werden.');
        const results: unknown[] = new Array(ids.length);
        let cursor = 0;
        await Promise.all(Array.from({ length: Math.min(4, ids.length) }, async () => {
            while (cursor < ids.length) {
                const index = cursor++, id = ids[index], spot = spots.find(s => s.id === id);
                const catalogue: CatalogueSpot = { spot_id: id, name: spot?.name ?? 'Nicht verfügbar', city: spot?.city ?? null, status: spot?.status ?? null };
                try {
                    if (!spot)
                        throw Error('Spot nicht verfügbar.');
                    const { data, error } = await auth.client.rpc('world_product_authoring_detail_v1', { p_spot_id: id });
                    if (error)
                        throw error;
                    const detail = profileDetail(data, id);
                    if (!change) {
                        results[index] = overviewRow(catalogue, detail, spot.header_photo_path);
                        continue;
                    }
                    const plan = planBulkSpot(detail, spot.header_photo_path, change);
                    results[index] = { id, name: spot.name, action: plan.action, reason: plan.reason, before: plan.before, after: plan.after, ...(plan.action === 'APPLY' ? { token: signBulkTicket({ actor: auth.userId, operation: body.operation, spot: id, change, expected: plan.expected, expires: Date.now() + 30 * 60000 }) } : {}) };
                }
                catch {
                    results[index] = change ? { id, name: catalogue.name, action: 'SKIP', reason: 'Profil konnte nicht sicher geprüft werden.', before: 'Nicht geprüft', after: 'Keine Änderung' } : overviewRow(catalogue, null, spot?.header_photo_path);
                }
            }
        }));
        return response({ rows: results });
    }
    catch (error) {
        return response({ error: error instanceof Error ? error.message : 'Die Prüfung ist fehlgeschlagen.' }, 400);
    }
}
