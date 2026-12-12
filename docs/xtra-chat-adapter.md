# XTRA-CHAT Adapter API

XTRA-CHAT is the partner-facing integration boundary for Moya and future messaging providers. Provider webhooks are normalized and persisted here; customer identity, permissions and financial actions remain enforced by the XTRA-CASH API.

## Endpoints

- `POST /webhooks/v1/{provider}/inbound` — accept a normalized inbound text event.
- `POST /webhooks/v1/{provider}/outbound` — record a normalized outbound message sent by the connected bot/provider.
- `POST /webhooks/v1/{provider}/status` — accept an authenticated partner status callback when the provider supports it.
- `GET /admin/chat-integrations/overview` — admin-only channel connectivity and traffic metrics.
- `GET /admin/chat-integrations/conversations?source=LIVE|TEST|ALL&q=` — admin-only conversation search.
- `GET /admin/chat-integrations/conversations/{id}/messages` — admin-only conversation transcript.
- `POST /admin/chat-integrations/test` — save a labelled TEST event; this does not contact the provider.

`{provider}` is one of `moya`, `whatsapp`, `rapidpro`, `infobip`, `turn`, `voiceflow`, `botpress`, `azure`, or `lex`.

## Normalized inbound request

The initial adapter contract is:

```json
{
  "eventId": "provider-event-id",
  "from": "27720000000",
  "type": "text",
  "text": "I need help with my loan"
}
```

Also accepts the common nested form `{ "id", "message": { "from", "type", "text": { "body" } } }`. Provider-specific payload adapters should be added only after the partner confirms its schema and signature method.

Callbacks use `Authorization: Bearer <token>` or `X-Chat-Token: <token>`. Configure a unique high-entropy secret per provider using `XTRA_CHAT_{PROVIDER}_WEBHOOK_TOKEN`. Missing secrets fail closed. Never put partner tokens in callback URLs.

## Status callback

```json
{ "status": "ONLINE", "detail": "Messaging API operational" }
```

Allowed states: `ONLINE`, `DEGRADED`, `OFFLINE`. A provider that does not publish status callbacks remains `Awaiting status`; the back office separately reports inbound recency and adapter credential configuration. A status older than ten minutes is shown as stale.

## Operations notes

- `chat-api.xtra-cash.com` must be mapped to the API deployment before distributing these URLs.
- Moya must confirm whether it can call the XTRA-CHAT inbound callback directly. Its published RapidPro/TextIt bridge instead asks XTRA-CASH to provide RapidPro's received URL; that is a different topology and needs a provider-specific connector/configuration.
- The current normalized inbound endpoint records text and status events. Outbound delivery, attachments, provider receipt callbacks, and identity linking remain disabled until partner API details and credentials are provisioned.
- Conversation records can include personal information. Restrict back-office access, avoid logging webhook bodies in hosting logs, and set retention/deletion rules before enabling live traffic.
