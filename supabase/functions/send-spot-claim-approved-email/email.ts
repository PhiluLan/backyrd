/** Transactional access confirmation. User-controlled labels are text, never HTML. */
export function ownerApprovalEmail(input: {
  spotId: string;
  spotName: string;
  claimantName?: string | null;
}) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      input.spotId,
    )
  )
    throw Error("invalid_spot_id");
  const escape = (value: string) =>
    value.replace(
      /[&<>"']/g,
      (char) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[char]!,
    );
  const url = `https://www.backyrd.ch/owner/spots/${input.spotId}`;
  const name = input.claimantName?.trim();
  const greeting = name ? `Hallo ${name}` : "Hallo";
  const subject = `Dein Zugang für ${input.spotName.replace(/[\r\n]+/g, " ").slice(0, 150)} ist freigegeben`;
  const text = `${greeting},\n\ndein Betreiberzugang für ${input.spotName} ist freigegeben.\n\nÖffne deinen Spot: ${url}\nMelde dich mit dem Backyrd-Konto an, mit dem du den Zugang angefragt hast.\n\nPrüfe deine Angaben und pflege die für deinen Zugang freigeschalteten Angebote. Deine bestehenden Angaben bleiben erhalten.\n\nDie Freigabe bestätigt deinen Betreiberzugang. Inhalte und Änderungen können weiterhin geprüft werden.\nFragen? hello@backyrd.ch`;
  const html = `<div style="margin:0;padding:30px 14px;background:#080809;color:#f6f0e8;font-family:Arial,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:auto;background:#151217;border:1px solid #3a303d;border-radius:24px"><tr><td style="padding:32px 28px"><p style="color:#ff79ab;font-size:13px;font-weight:bold;letter-spacing:2px">BACKYRD FÜR BETREIBER:INNEN</p><h1 style="color:#f6f0e8;font-size:30px;line-height:1.15;margin:24px 0">Dein Zugang ist freigegeben.</h1><p style="font-size:16px;line-height:1.65;color:#cfc3d1">${escape(greeting)}, dein Betreiberzugang für <strong>${escape(input.spotName)}</strong> ist jetzt freigegeben.</p><p style="font-size:16px;line-height:1.65;color:#cfc3d1">Prüfe deine Angaben und pflege die für deinen Zugang freigeschalteten Angebote.</p><p style="margin:30px 0"><a href="${url}" style="display:inline-block;background:#ff4f91;color:#120c10;text-decoration:none;font-weight:bold;padding:17px 24px;border-radius:14px">Deinen Spot öffnen →</a></p><p style="font-size:14px;line-height:1.65;color:#b6a9ba">Melde dich mit dem Backyrd-Konto an, mit dem du den Zugang angefragt hast. Du landest danach direkt bei deinem Spot.</p><p style="font-size:13px;line-height:1.65;color:#a699aa;border-top:1px solid #3a303d;padding-top:22px">Die Freigabe bestätigt deinen Betreiberzugang. Inhalte und Änderungen können weiterhin geprüft werden.</p><p style="font-size:14px;line-height:1.65"><a href="mailto:hello@backyrd.ch" style="color:#ff89b6">Fragen? Wir helfen dir.</a></p></td></tr></table></div>`;
  return { subject, html, text };
}
