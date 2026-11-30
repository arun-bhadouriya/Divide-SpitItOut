import PostalMime from 'postal-mime';

export default {
  /**
   * Cloudflare Email Routing handler (Free tier: unlimited inbound, 100k req/day).
   * Route catch-all *@ingest.yourdomain.com -> this Worker.
   */
  async email(message, env, _ctx) {
    const recipient = (message.to || '').trim().toLowerCase();
    const alias = recipient.split('@')[0] || '';
    if (!alias.startsWith('div_')) {
      return;
    }

    const rawBuffer = await new Response(message.raw).arrayBuffer();
    const parser = new PostalMime();
    const parsed = await parser.parse(rawBuffer);

    const payload = {
      alias,
      from: message.from || parsed.from?.address || '',
      subject: parsed.subject || message.headers.get('subject') || '',
      textBody: (parsed.text || '').slice(0, 18000),
      htmlBody: parsed.text ? '' : (parsed.html || '').slice(0, 40000),
      messageId: parsed.messageId || message.headers.get('message-id') || '',
    };

    const endpoint = `${env.TRANSACTION_SERVICE_URL.replace(/\/+$/, '')}/api/transactions/ingest/email`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Email-Worker-Secret': env.EMAIL_WORKER_SECRET || '',
        'X-Email-Alias': alias,
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const bodyText = await res.text().catch(() => '');
      throw new Error(`Divide ingest failed (${res.status}): ${bodyText}`);
    }
  },
};
