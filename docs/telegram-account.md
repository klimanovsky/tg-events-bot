# Reading channels through your Telegram account

Telegram has two APIs:

- **Bot API**: a bot only sees chats it was added to, so it cannot read other people's channels.
- **Client API (MTProto)**: the API Telegram's own apps use. A program logged in as you sees what
  you see: every channel you are subscribed to, public or private, with full post text.

tg-events-bot uses the client API through [GramJS](https://www.npmjs.com/package/telegram)
to read channels, and the Bot API only to talk to you.

## One-time setup

1. Open <https://my.telegram.org>, log in with your phone number, go to **API development tools**
   and create an application (any name and short name; platform "Desktop" is fine).
2. Copy `api_id` and `api_hash` into `.env` as `TG_API_ID` and `TG_API_HASH`.
3. Run `pnpm run login` and enter the code Telegram sends to your app (and your 2FA password
   if you have one). This creates the session file set in `TG_SESSION_FILE`.
4. The session appears in Telegram under **Settings → Devices**. End it there to revoke access.

## Choosing channels

Either or both:

- **`channels.yaml`**: list channels as `@username`, `https://t.me/username`, an invite link
  (`https://t.me/+...`) or a numeric id. Your account must already be a member.
- **A chat folder**: create a folder in your Telegram app (for example "Афиша"), put the channels
  in it and set `TG_FOLDER=Афиша`. Whatever you add to the folder gets read.

Private channels that you joined by invite link or after admin approval work the same way as
public ones: your account is already a member, so the program can read them. Links to posts in
private channels (`https://t.me/c/...`) open only for members, which is you.

## Safety

- Read-only: the program never sends messages, joins or leaves chats, and ignores private chats.
- Reading a few channels every few hours is far below Telegram's rate limits.
- Keep the session file and `.env` private: anyone with the session file can use your account.
