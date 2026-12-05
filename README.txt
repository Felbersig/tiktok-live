TIKTOK LIVE -> MINECRAFT
========================

Lets TikTok live viewers mess with my Minecraft game through RCON.

- Chat: typing a mob name (creeper, zombie...) spawns it on the player
- Gifts: each gift triggers an effect set in config.json (TNT, TNT rain,
  Warden, Wither, Ender Dragon...), with caps so the server doesn't die
- Likes: every X likes = 1 TNT. Follow = a creeper
- TTS: chat messages are read aloud with the Windows voice (tts.ps1)

table/ is a gift table I put as an overlay on the stream.


SETUP
-----
1. Minecraft Java server with RCON on
   (server.properties: enable-rcon=true, rcon.password=...)
2. Copy config.example.json to config.json and fill in tiktokUsername,
   target (Minecraft player name) and rcon.password
3. npm install
4. node bot.mjs   (or start-live.bat)

Chat comes from tiktok-live-connector, or from TikFinity if it's running
(ws://localhost:21213), or as a last resort from the live page in a
headless Chrome (set webChat.chromePath in config.json if needed).
No TikTok login is used.

Test mode (no TikTok username set): type commands in the console, e.g.
  chat creeper / gift rose 10 / gift galaxy / like 100 / follow

Console output and config comments are in French.
