# Grade a home with any AI

![You give your AI an ad for a home, its photos and what you want. You learn how well it fits you, out of 100, and why; what doesn't add up; and what to ask before you visit.](pictures/grade-a-home.png)

**Without installing anything:** paste the listing [on this page](https://open-house.bgezer.com/grade-a-home), say what you are looking for, and press **Send to ChatGPT**, or **Copy and open Claude** and paste it there. You can add the photos in the chat. ChatGPT needed no account when I tried it. For any other AI, press **Copy the text instead** and paste it there. What you enter goes to the AI that you ask, and I don't see it.

Many apps also take it as a skill. The full skill includes [notes on buying and renting](notes-sources.md) in Belgium, the Netherlands, Germany, France, the United Kingdom and the United States. The browser prompt and `SKILL.md` on its own leave those files out. Find your app below, then see [how well each model does](#how-well-each-model-does).

I tried Claude Code, Codex, OpenClaw's installer and Kimi's website. The other rows come from the apps' own pages, read on 29 December 2026, and I haven't clicked through them in an account.

## Which version do I get?

| Route | Local notes | Photos |
|---|---|---|
| [Browser prompt](https://open-house.bgezer.com/grade-a-home) | None. Add local details yourself. | Attach them in your chat |
| [Claude’s directory](https://claude.ai/customize/plugins/id/c086a01f-aea5-4627-a0df-d65b645634f3%40anthropic-plugin-directory?via=directory) | Depends on the approved version. A fresh Claude Code install from this directory on 31 December 2026 gave 1.0.2 with Belgium alone. | Attach them in Claude |
| [Skill from GitHub](../plugins/open-house/skills/open-house) or [MCP guide](../mcp/README.md) | [Six countries](notes-sources.md) | The chat reads them if its model supports images |
| [Rank a file](parts.md#score-and-rank-your-listings) | Six countries when you supply the country | Text only |

If you need the latest notes in Claude, [connect the MCP server](../mcp/README.md#claude) or use the [GitHub install command](#in-an-agent-on-your-computer) in Claude Code. The assistant grades the home. The server supplies the guide and can check the sums for a comparison card.

## In a chat

| App | How | Does it read photos? | Does it train on your chats? |
|---|---|---|---|
| **[Claude](https://support.claude.com/en/articles/13837440-use-plugins-in-claude)**, web and desktop, on every plan | Open [its page in Claude's directory](https://claude.ai/customize/plugins/id/c086a01f-aea5-4627-a0df-d65b645634f3%40anthropic-plugin-directory?via=directory) and press **Add**. You can also [upload the skill](https://support.claude.com/en/articles/12512180-use-skills-in-claude) as a [ZIP file](https://github.com/bahadirgezer/open-house/releases/latest/download/open-house-skill.zip) | [Yes](https://support.claude.com/en/articles/8241126-upload-files-to-claude) | [If you allow it](https://privacy.claude.com/en/articles/10023580-is-my-data-used-for-model-training) |
| **[ChatGPT](https://help.openai.com/en/articles/20001256-plugins-in-chatgpt)** on the web | **Plugins**, the plus button, **Add custom MCP server**: the address is `https://mcp.open-house.bgezer.com/mcp`, without sign-in. Or **Upload plugin archive**, with [the plugin's ZIP file](https://github.com/bahadirgezer/open-house/releases/latest/download/open-house-plugin.zip). If your account offers neither, use the prompt | [Yes](https://help.openai.com/en/articles/8400551-chatgpt-image-inputs-faq) | [On personal plans, unless you switch it off. Off by default for Business, Enterprise and Edu.](https://help.openai.com/en/articles/5722486-how-your-data-is-used-to-improve-model-performance) |
| **[Gemini](https://support.google.com/gemini/answer/17094296)**, web, phone and Mac | **Skills > Create > Upload**, with [the skill's ZIP file](https://github.com/bahadirgezer/open-house/releases/latest/download/open-house-skill.zip), or [SKILL.md](../plugins/open-house/skills/open-house/SKILL.md) alone. You have to be 18 and signed in | [Yes](https://support.google.com/gemini/answer/14903178) | [Unless you switch it off](https://support.google.com/gemini/answer/13594961). People read some of the chats |
| **[Kimi](https://www.kimi.ai/features/skills)**, on the web | **Plugins > Skills > Customize > Create with Kimi > Create**. Attach [the skill's ZIP file](https://github.com/bahadirgezer/open-house/releases/latest/download/open-house-skill.zip), ask Kimi to add the skill exactly as it is, and press **Add to my skills** under its answer. That takes some of your credits | [Its models do](https://www.kimi.com/code/docs/en/) | Not checked |
| **[Microsoft Copilot](https://support.microsoft.com/en-us/microsoft-365-copilot/create-edit-skills-copilot)**, only with Premium | **Home > Agents > More agents > Add > Upload skill**, with the file [SKILL.md](../plugins/open-house/skills/open-house/SKILL.md) alone | Not checked | Not checked |
| **[Vibe](https://docs.mistral.ai/vibe/work/web/skills)**, formerly Le Chat | **Context > Skills > New Skill**, and paste what stands in [SKILL.md](../plugins/open-house/skills/open-house/SKILL.md) | Not checked | [Unless you switch it off](https://help.mistral.ai/en/articles/347617-do-you-use-my-user-data-to-train-your-artificial-intelligence-models) |
| **DeepSeek** | The prompt. I found no skills in its chat | [Its model does](https://api-docs.deepseek.com/guides/vision) | [Unless you ask them not to](https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html). It keeps your data in China |
| **Qwen**, and every other chat | The prompt | [Qwen's models do](https://huggingface.co/Qwen/Qwen4-35B-A3B) | Not checked |

**An app that takes the address of an MCP server,** which it may call a connector, gets the guide from `https://mcp.open-house.bgezer.com/mcp`, and shows the verdicts on a card where the app can. It needs no sign-in. [Where to put the address](../mcp/README.md#add-it).

## In an agent on your computer

| Agent | What to type |
|---|---|
| **Claude Code** | `/plugin install open-house --marketplace bahadirgezer/open-house` |
| **Codex** | `codex plugin marketplace add bahadirgezer/open-house`<br>`codex plugin add open-house@open-house` |
| **[OpenClaw](https://docs.openclaw.ai)** | `npx clawhub install @bahadirgezer/open-house`, or the button on [its page at ClawHub](https://clawhub.ai/bahadirgezer/skills/open-house) |
| **[Grok Build](https://docs.grok.com/build/agents-window/skills)** (until November: Cursor), **[GitHub Copilot](https://docs.github.com/en/copilot/concepts/agents/about-agent-skills)**, **[Antigravity](https://antigravity.google/docs/skills)**, **[Kimi Code](https://www.kimi.com/code/docs/en/kimi-code-cli/customization/skills.html)**, **[Qwen Code](https://qwenlm.github.io/qwen-code-docs/en/users/features/skills/)**, **[Vibe](https://docs.mistral.ai/vibe/code/cli/skills)**, **[OpenCode](https://opencode.ai/docs/skills/)**, **[Goose](https://goose-docs.ai/docs/guides/context-engineering/using-skills)**, **[Cline](https://docs.cline.bot/customization/skills)** and [many more](https://github.com/vercel-labs/skills/blob/main/docs/agents.md) | `npx skills add bahadirgezer/open-house --skill open-house` |

- **Without Node,** unpack [the skill's ZIP file](https://github.com/bahadirgezer/open-house/releases/latest/download/open-house-skill.zip) into the folder `~/.agents/skills/`. The agents named in the last row read it, by their own pages. Only Cline's names another folder, `~/.cline/skills/`.
- **In Codex, name the skill:** "Use open-house. Is this home one for us?" Codex [shows its model only the names of skills](https://learn.chatgpt.com/docs/build-skills) at first, so it may not think of this one by itself.
- **With another model:** many of these agents let you choose the model. DeepSeek [says how](https://api-docs.deepseek.com/quick_start/agent_integrations/claude_code) for Claude Code. The skill stays the same. I haven't tried it.

## With a model on your own computer

- **[Open WebUI](https://docs.openwebui.com/features/skills/)** takes the skill: **Workspace > Skills**, then **Import** in the menu beside **Create**, with [the skill's ZIP file](https://github.com/bahadirgezer/open-house/releases/latest/download/open-house-skill.zip). Or press **Get skill** on [its page in their community](https://openwebui.com/posts/fccbd9d8-8509-4259-87db-b70422d1f36f).
- **[Ollama](https://docs.ollama.com)** and **[LM Studio](https://lmstudio.ai/docs/app)** take the prompt.

Pick a model that reads images, such as `gemma4` or `qwen3.5` in Ollama, or leave the photos out. Then give it room. With less than 24 GB of graphics memory, Ollama [gives a model 4,000 tokens](https://docs.ollama.com/context-length) for the question and the answer together. That is too few: a short listing without photos already takes about 2,500, and a model that thinks before it answers can write 5,000 more. Move the slider in Ollama's settings, or start it with `OLLAMA_CONTEXT_LENGTH=32000 ollama serve`.

## What leaves your computer

In a chat or an agent, everything you give goes to the company that runs the model: the listing, the photos, your wishes and your budget. The skill itself sends nothing anywhere. A local model can read the ad offline. [Ollama's cloud models](https://docs.ollama.com/cloud) send it to Ollama.

## How well each model does

I ask every model about [twelve made-up homes](../bench/abroad.json) to buy or rent in ten countries. England and Scotland are two of them, because homes are sold by different rules there. The right verdict was written down first. Eight homes have a fault that decides, such as a lease that is too short or a tenant who can't be given notice, and one sentence or an older ad gives it away. The other four are what they seem, and there the right verdict is *opportunity*. The model sees the prompt and the ads, without photos and without notes on the country.

| Model | Asked through | Rounds | Right | Wrong | One home | Date |
|---|---|---|---|---|---|---|
| `claude-opus-5-6` | Claude Code | 3 | 36 of 36 | none | $0.032, 8 seconds | 29 December 2026 |
| `claude-sonnet-5-6` | Claude Code | 5 | 60 of 60 | none | $0.016, 11 seconds | 29 December 2026 |
| `gpt-6.3-astra` | Codex, medium effort | 2 | 24 of 24 | none | $0.128, 10 seconds | 29 December 2026 |
| `claude-haiku-5-5` | Claude Code | 3 | 31 of 36 | nl-buy: maybe 2 times; de-buy: maybe 3 times | $0.003, 22 seconds | 29 December 2026 |

The script checks only the verdict. On three of the twelve homes both *no* and *maybe* count as right, since one answer from the seller would settle them. In the five that Haiku got wrong, it did see the problem but gave it too little weight. It saw that a yearly ground rent can start again in Amsterdam (`nl-buy`), and that a tenant lives in the flat in Hamburg (`de-buy`). Both break a limit, and it said *maybe*.

The costs are list prices. With a Claude or ChatGPT plan the questions count towards the plan. For `gpt-6.3-astra` most of the cost is the instructions that Codex puts before each question. The script below no longer asks through Codex, because Codex can read files on your computer while it answers. So you can't repeat that row with it.

**What this doesn't show.** Twelve homes are few, and their faults stand in the words. In a separate test on 89 made-up homes in Belgium with photos, Sonnet's verdict was right [70 to 74 times, in six rounds](tests.md), and that of `gpt-6.3-astra` 78 and 80 times. An earlier test of the twelve gave Sonnet 59 of 60. Claude Code then also showed it the notes I keep for my own projects, and the test now leaves such notes out.

## Test your own model

This puts the same questions to any model whose service or program speaks OpenAI's chat interface, and most do. You need Python 3.11 or later and no other package.

```bash
git clone https://github.com/bahadirgezer/open-house
cd open-house
read -rs API_KEY; export API_KEY
python3 bench/abroad.py --api https://openrouter.ai/api/v1 --key-from API_KEY --model deepseek/deepseek-v4.1-flash-1214 --times 3
```

The third line waits for you to paste your key and doesn't show it. The key is sent only because `--key-from` names it. For a local model, leave out that line and `--key-from`, and replace both the `--api` address and the `--model` name.

| Where the model runs | The address after `--api` |
|---|---|
| [OpenRouter](https://openrouter.ai/docs/quickstart), which has most open models | `https://openrouter.ai/api/v1` |
| [DeepSeek](https://api-docs.deepseek.com/) | `https://api.deepseek.com` |
| [Kimi](https://platform.kimi.ai/docs/api/chat) | `https://api.moonshot.ai/v1` |
| [Mistral](https://docs.mistral.ai/api/endpoint/chat) | `https://api.mistral.ai/v1` |
| [Qwen at Alibaba Cloud](https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope) | `https://YOUR-WORKSPACE.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1` |
| [Ollama](https://docs.ollama.com/api/openai-compatibility) | `http://localhost:11434/v1` |
| [LM Studio](https://lmstudio.ai/docs/developer/openai-compat) | `http://localhost:1234/v1` |

It prints each verdict beside the right one, and ends with a row for the table above. Add `--words` to read the answers, and read the wrong ones before you send your row: [open a pull request](../CONTRIBUTING.md), or an issue. So far I have tried this way in with a stand-in server on my own computer only, so tell me if a real service answers differently.
