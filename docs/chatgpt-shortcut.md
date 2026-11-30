# Getting a plan back from ChatGPT

The New block sheet can hand the generation prompt to ChatGPT and take the reply back, with no OpenAI key. You can bring the reply back in three ways.

## Copy the reply (iPhone and Android)

1. Tap **Open in ChatGPT**. Titan opens `https://chatgpt.com/?q=<prompt>` and also copies the prompt, in case the ChatGPT app opens without it.
2. In ChatGPT, copy the JSON reply.
3. Switch back to Titan. The sheet offers to use what you copied.
   - **iPhone:** it asks **Copied ChatGPT's reply?** with the system **Paste** button. iOS asks before an app reads the clipboard; the Paste button reads it only when you tap it, so iOS doesn't ask.
   - **Android:** Titan reads the clipboard once you're back and asks **Use the plan you copied?** only when it holds a plan.

Titan checks the clipboard only after **Open in ChatGPT**, and stops once it has made an offer. On iPhone the **Paste** button stays until a plan comes in, so a reply copied later still works. Text that isn't a plan is ignored. **Not now** dismisses the offer.

## iPhone Shortcut (one-time setup)

The Shortcut asks ChatGPT and sends the reply straight back to Titan, so there's nothing to copy. It needs the ChatGPT app, signed in.

1. Open **Shortcuts**, tap **+**, and name the shortcut **Titan Plan**. The name must match exactly.
2. Add the ChatGPT app's **Ask ChatGPT** action. Set its message to **Shortcut Input** and turn on **Start new chat**.
3. Add **Stop and Output**, and set it to the reply from **Ask ChatGPT**.
4. In Titan, tap **Run iPhone Shortcut**. Allow Shortcuts to open Titan the first time it asks.

Titan runs `shortcuts://x-callback-url/run-shortcut?name=Titan%20Plan&input=text&text=<prompt>&x-success=<return URL>`. Shortcuts appends the shortcut's output to `x-success` as `result` ([Apple: Use x-callback-url](https://support.apple.com/guide/shortcuts/use-x-callback-url-apdcd7f20a6f/ios)). The return URL is `titan://import-plan`, which runs the same checks, preview and Accept as a paste.

OpenAI doesn't document the **Ask ChatGPT** action. These steps follow the action as third-party guides describe it: a message, **Start new chat**, and a reply that later actions can use. Check them on the phone.

## Paste by hand

**Paste plan from ChatGPT** takes the reply as bare JSON or in a code fence.

## Expo Go and builds

- **Return link:** Titan builds it with `Linking.createURL('import-plan')`.
  - In a development or production build, it is `titan://import-plan`.
  - In Expo Go, it is `exp://<dev server>/--/import-plan`. It works only while Expo Go can reach the dev server.
  - The `titan://` scheme exists only in a build.
- **Lost hand-off:** if the phone closes Titan while ChatGPT works, the sheet opens fresh when the reply arrives. The plan's own dates then stand, provided they start after this week and run 16 weeks or less.
