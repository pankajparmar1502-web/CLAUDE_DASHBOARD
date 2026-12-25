/**
 * Talking to staff on Telegram.
 *
 * Telegram is free and two-way: a task can be sent out and closed from the
 * phone without a template, a verified number or a per-message charge. The
 * bot's token is the only secret, and it lives in the environment rather
 * than the database.
 *
 * Everything here fails quietly. A task that saves but cannot be announced
 * is still a saved task, and the screen should not break because a phone is
 * unreachable.
 */

const API = "https://api.telegram.org";

/** What Telegram said about the last refusal, so the screen can show it. */
let lastError = "";
export const telegramLastError = () => lastError;

export const telegramToken = () => (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();

/**
 * The secret Telegram sends back on every call, cleaned up.
 *
 * Telegram accepts only letters, digits, `_` and `-`, and refuses to set the
 * webhook at all over anything else — including a newline picked up when the
 * value was pasted. Both ends of the check read it through here, so whatever
 * is in the environment, the two sides agree.
 */
export const webhookSecret = () =>
  (process.env.TELEGRAM_WEBHOOK_SECRET ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 256);
export const telegramReady = () => telegramToken().length > 20;

type Button = { text: string; callback_data: string };

async function call<T>(method: string, body: unknown): Promise<T | null> {
  const token = telegramToken();
  if (!token) return null;
  try {
    const res = await fetch(`${API}/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    const json = (await res.json()) as { ok: boolean; result?: T; description?: string };
    if (!json.ok) {
      lastError = json.description ?? "refused";
      console.error(`telegram ${method}: ${lastError}`);
      return null;
    }
    return json.result ?? null;
  } catch (e) {
    lastError = e instanceof Error ? e.message : "could not reach Telegram";
    console.error(`telegram ${method}`, e);
    return null;
  }
}

/**
 * Telegram's own markup eats stray asterisks and underscores, and a product
 * code like `(I) 16 MM_100` is full of them. Sending as plain text with a
 * small amount of bold is safer than escaping every message by hand.
 */
export function sendMessage(chatId: string, text: string, buttons?: Button[][]) {
  return call<{ message_id: number }>("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    reply_markup: buttons ? { inline_keyboard: buttons } : undefined,
  });
}

/**
 * A message carrying the keyboard that asks for a location.
 *
 * Only a reply keyboard can ask for a location — an inline button cannot — so
 * punching needs its own kind of send. The keyboard stays on the phone until
 * it is taken away, which is what makes punching a single tap.
 */
export function sendLocationButton(chatId: string, text: string, label: string) {
  return call<{ message_id: number }>("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    reply_markup: {
      keyboard: [[{ text: label, request_location: true }]],
      resize_keyboard: true,
      is_persistent: true,
    },
  });
}

export function answerCallback(id: string, text: string) {
  return call("answerCallbackQuery", { callback_query_id: id, text });
}

/** Takes the buttons off a message once it has been acted on. */
export function clearButtons(chatId: string, messageId: number) {
  return call("editMessageReplyMarkup", {
    chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] },
  });
}

export function getMe() {
  return call<{ username: string; first_name: string }>("getMe", {});
}

export function setWebhook(url: string, secret: string) {
  lastError = "";
  return call<boolean>("setWebhook", {
    url,
    secret_token: secret,
    allowed_updates: ["message", "callback_query"],
    drop_pending_updates: true,
  });
}

export function webhookInfo() {
  return call<{ url: string; last_error_message?: string; pending_update_count: number }>("getWebhookInfo", {});
}

/** `<` and `&` would otherwise end the message early. */
export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** A six-character code, no look-alike letters, easy to read off a screen. */
export function linkCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return out;
}
