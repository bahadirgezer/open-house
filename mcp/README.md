# Open House in your AI chat

Paste a listing and say what you need. Open House checks the costs against your budget and helps you decide whether to visit.

This made-up Toronto condo costs $599,000. Your $610,000 limit leaves $11,000 for garage repairs. The older ad lists three payments of $6,200 and says the seller will pay all $18,600. The new ad says the buyer takes over any balance. You can cover one payment. Two would put you $1,400 over.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://github.com/bahadirgezer/open-house/raw/main/mcp/pictures/toronto-dark.png">
  <img src="pictures/toronto-light.png" width="680" alt="Toronto condo. Maybe. Only the older ad says the seller pays. With $11,000 left, you can cover one of three $6,200 payments. All three would bring the total to $617,600, or $7,600 over. Ask “How much of the garage repair bill would I owe after closing?”">
</picture>

On a phone, or just to try it: [check a home on this page](https://open-house.bgezer.com/grade-a-home), without adding anything.

## Add it

### Claude

1. Open [Open House in Claude’s directory](https://claude.ai/directory/open-house) and choose **Add**. You don’t need an Open House account.
2. In a new chat, write “Use Open House”, paste your listing, and say what you need and what you can pay. Add photos if you have them. Or [try a made-up listing](#try-a-made-up-listing).
3. If Claude asks whether it may use Open House, choose **Allow once**.

If Claude doesn’t use it, press **+** in the message box and look under **Connectors** or **Plugins**. Make sure Open House is on, then ask again.

On a Team or Enterprise plan you may see **Request** instead of **Add**. Your organization then has to add it first.

[Claude’s instructions](https://claude.com/docs/connectors/getting-started)

### ChatGPT

1. On the web, open [Plugins](https://chatgpt.com/plugins).
2. Choose **Add**, then **Add custom MCP server**.
3. Name it **Open House**, paste `https://mcp.open-house.bgezer.com/mcp` under **Connection**, and set **Authentication** to **No authentication**.
4. ChatGPT warns that a server can misuse what a chat shares with it. [What ours gets](#what-your-chat-shares) stands below. If that is fine, tick **I understand and want to continue**, choose **Create as a plugin**, then **Connect Open House**.
5. In a new chat, type `@Open House` and pick it from the list. Paste your listing, and say what you need and what you can pay. Most of the time ChatGPT also uses it when you don’t name it.

[ChatGPT’s instructions](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)

### Claude Code

To use Open House in every project, run

`claude mcp add --scope user --transport http open-house https://mcp.open-house.bgezer.com/mcp`

### Codex

`codex mcp add open-house --url https://mcp.open-house.bgezer.com/mcp`

### Other apps that support MCP

Enter this address. Open House needs no sign-in.

```text
https://mcp.open-house.bgezer.com/mcp
```

## Try a made-up listing

```text
Use Open House. We need two bedrooms in Portland and can pay at most $400,000 including parking. Should we visit?

Portland townhouse, $389,000. Two bedrooms. You must buy the garage for another $24,000.
```

Expect **No**. The total is $413,000, or $13,000 over your limit. [Five more examples](questions.md)

## What your chat shares

Your chat sends Open House the home’s country, because it has [notes](../plugins/open-house/skills/open-house/notes) on six: Belgium, France, Germany, the Netherlands, the United Kingdom and the United States. For a card it also sends the text, scores, costs and any firm limit covering those costs. Say **“text only”** to skip the card. In a terminal or code editor you get the answer in text.

Open House keeps no copy. Your chat provider may keep the conversation.

Compare up to three homes on a card. **Copy question** copies the question exactly as shown. **Draft message** asks your chat for a draft. Before sending either, check the prices and remove anything you want to keep private, including your budget.

Open House can’t verify a listing or replace a visit, a survey or a lawyer.

[Privacy](https://mcp.open-house.bgezer.com/privacy) · [Terms](https://mcp.open-house.bgezer.com/terms) · [How I tested the guide](../docs/tests.md) · [Run your own](run-your-own.md)
