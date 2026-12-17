# The Rant Key

The website at https://therantkey.com.

## What's in here

| Path | What it is |
|---|---|
| `public/index.html` | The website visitors see |
| `public/admin.html` | Your private admin page (therantkey.com/admin.html) |
| `netlify/functions/` | Server code: rant list, visitor submissions, admin actions, AI voice, audio |
| `lib/` | Shared server code and the 14 sample rants |
| `netlify.toml`, `package.json`, `package-lock.json` | Settings Netlify reads when it builds the site |

## Settings to add in Netlify (Environment variables)

| Name | Required | What to put |
|---|---|---|
| `ADMIN_PASSWORD` | Yes | A long password (8+ characters) for the admin page |
| `ELEVENLABS_API_KEY` | Yes, for AI voice | Your ElevenLabs API key |
| `ELEVENLABS_VOICE_ID` | Optional | A voice ID from ElevenLabs' Voice Library. Defaults to the "Rachel" voice |
| `ELEVENLABS_MODEL` | Optional | Defaults to `eleven_v3` (the most dramatic). `eleven_multilingual_v2` is cheaper |
| `OPENAI_API_KEY` | Optional | Turns on an automatic filter that blocks hateful or threatening visitor rants before they reach your queue |


After adding or changing a setting, redeploy: Deploys, then Trigger deploy.

## Day to day

- Add your rants at therantkey.com/admin.html. The newest rant dated today or earlier is "today's rant". Give a future date to schedule one.
- Visitor rants wait in the admin queue until you approve them.
- "Approve + voice" and "Make voice" use ElevenLabs credits. The voice appears about a minute later.
- To change the site's design or text, edit the files here on GitHub; Netlify rebuilds the site automatically within a minute or two.
