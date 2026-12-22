# Model-Relay

**Switch Claude Code between Anthropic's Claude models, OpenRouter models and local models from Hugging Face in LM Studio, or even OpenAI models from a dropdown, right above the prompt.**

Version 1.2.3 · MIT license · A Claude Code plugin by James Willis

Model-Relay lets you choose which model your **new** Claude Code sessions use: Anthropic's Claude models on your normal Claude login, or any model on [OpenRouter](https://openrouter.ai), free or paid. Search OpenRouter's catalog by name, model id or type (such as "coding"), add the models you like to the dropdown, and always see which one is active in the status line. It can also run your sessions on your own computer: it finds models on [Hugging Face](https://huggingface.co), checks that your computer can run them, and has [LM Studio](https://lmstudio.ai) download and run them, with no key.

```
Model for new sessions: Anthropic (Claude login) ▾ [ Add or remove models ]
```

## Quick start

**Only want models that run on your own computer?** You don't need a key: follow
[Local models from Hugging Face](#local-models-from-hugging-face) instead.

Four steps: get an OpenRouter key, install the plugin, hand it the key, pick a
model.

1. **Create an OpenRouter account and an API key.** OpenRouter is the service
   that provides every model here except Anthropic's own, and Model-Relay needs
   a key from it to reach them. An account is free, and free models don't need
   any payment details.

   - Sign up at [openrouter.ai/sign-in](https://openrouter.ai/sign-in).
   - Open [openrouter.ai/settings/keys](https://openrouter.ai/settings/keys)
     and create a new key.
   - Give it a name, such as `claude-code`, and **set a credit limit on it.**
     OpenRouter recommends a limit on every key: a key with no limit lets a
     leaked key spend your whole balance, auto top-ups included. A small
     limit is the safe default here, and you can raise it later on the key's
     own page.
   - Copy the key and keep it somewhere safe. You'll paste it in step 3. If it
     ever leaks, delete it on that same page and create another.

   **Free models** — the ones with ids ending in `:free` — work on a new
   account with no money on it, up to a cap on requests per day that rises
   once you've bought credits. **Paid models** spend credits, which you add at
   [openrouter.ai/settings/credits](https://openrouter.ai/settings/credits).

   Skip this step only if you want Model-Relay purely to switch back and forth
   between Anthropic's Claude models, which needs no key.

2. **Install the plugin.** This takes two commands — **run both, in this
   order.** Open the **Claude terminal** — that is the **Terminal** tab in
   the Claude desktop app, **not** the app's **Code** tab, which does not run
   plugin commands — and run:

   ```
   claude plugin marketplace add j12will12-gmail/model-relay
   claude plugin install model-relay@j12will12-gmail
   ```

   The first command tells Claude Code where to find the plugin; the second
   installs it. Neither does the job alone: the `@j12will12-gmail` in the
   second command names the marketplace that the first one registers, so on
   its own the second fails with `Plugin "model-relay" not found in
   marketplace "j12will12-gmail"`.

   Installing from a terminal puts it in the **user** scope, so it loads in
   every session afterwards, the desktop app's included.

   If you are already at a Claude Code prompt in a terminal, the same two steps
   are `/plugin marketplace add j12will12-gmail/model-relay` and
   `/plugin install model-relay@j12will12-gmail` — again, both of them.

3. **Give Model-Relay the key** from step 1. Run this and paste the key when it
   asks:

   ```
   claude plugin configure model-relay@j12will12-gmail
   ```

   At a Claude Code prompt in a terminal, the same step is
   `/plugin configure model-relay@j12will12-gmail`.

4. **Open the Claude Code desktop app**, then either **start a new session** or
   **click an existing session**. Model-Relay appears above the command prompt.
   **Pick a model** from that dropdown, then start a new session for it to
   take effect. Don't carry on in a session that was already running: Claude
   Code may send its next message to the new service without the new model.

## Contents

- [What you get](#what-you-get)
- [Requirements](#requirements)
- [Using Model-Relay](#using-model-relay)
- [OpenAI models through OpenRouter](#openai-models-through-openrouter)
  - [Add or remove OpenAI models](#add-or-remove-openai-models)
- [Local models from Hugging Face](#local-models-from-hugging-face)
- [Local models in LM Studio](#local-models-in-lm-studio)
- [Slash commands](#slash-commands)
- [Examples](#examples)
- [What it changes, sends and stores](#what-it-changes-sends-and-stores)
- [Troubleshooting](#troubleshooting)
- [Updating](#updating)
- [Uninstall](#uninstall)
- [Version history](#version-history)
- [Support](#support)
- [License](#license)

## What you get

- **A "Model for new sessions" dropdown** just above the prompt box, with:
  - Anthropic (your Claude login)
  - OpenRouter's free router (`openrouter/free`), which picks a different free model for each request
  - Nemotron 3 Ultra, a free coding model (`nvidia/nemotron-3-ultra-550b-a55b:free`)
  - Qwen3 Coder, a paid model (`qwen/qwen3-coder`)
  - GPT-6.1 Terra, a paid OpenAI model (`openai/gpt-6.1-terra`)
  - LM Studio (local model), whichever model [LM Studio](https://lmstudio.ai) has loaded on your own computer
  - any OpenRouter models, and local models from LM Studio, that you add
- **A search box** for OpenRouter's catalog. Search by name, model id, type (such as `coding`), or a mix (such as `free coding`).
- **A [ Show OpenAI models ] button** that lists OpenAI's current models, ready to add. See [OpenAI models through OpenRouter](#openai-models-through-openrouter).
- **A [ Show LM Studio models ] button** that lists every model LM Studio has on your computer, so you can add particular ones to the dropdown. See [Local models in LM Studio](#local-models-in-lm-studio).
- **+ Add or Remove Hugging Face Models**, in the dropdown: search Hugging Face, see which models your computer can run, and download or delete them. See [Local models from Hugging Face](#local-models-from-hugging-face).
- **The active model in the status line**, for example `Model: Qwen3 Coder (paid)`.
- **Slash commands** for everything in the dropdown.

Only OpenRouter models that can use tools are offered, because Claude Code can't work without them. The same goes for models from Hugging Face. LM Studio's own models are all listed, with a warning on those it doesn't mark as trained for tool use.

## Requirements

- **Claude Code**, recent enough to load plugin mods. Tested on Windows 11 with Claude Code 2.1.355.
- **An OpenRouter account and API key**, for OpenRouter models ([Quick start](#quick-start) step 1 sets one up). Free models don't need any credit on the account. You don't need a key to switch back to Anthropic or to search.
- **LM Studio**, for local models only, [installed and with its server running](#step-2-install-lm-studio-and-start-its-server). No account or key is needed. Tested with LM Studio 0.4.32 on Windows 11; adding Hugging Face models hasn't been tried on macOS or Linux yet.
- **An internet connection**, to search OpenRouter and Hugging Face and to download models. A local model you already have works without one.

## Using Model-Relay

### Switch models

Pick a model from the **Model for new sessions** dropdown, then start a new session.

- **In the desktop app:** click the dropdown.
- **In a terminal:** press **Ctrl+X**, then **Tab** to reach the dropdown. Use the arrow keys to choose, and press **Enter** to pick. **Esc** goes back to the prompt. A mouse click may open the list without picking anything.

### Add a model

Click **[ Add or remove models ]** (or pick **+ Add or remove models...** from the dropdown). A search box opens:

```
Add a model from OpenRouter (only models that can use tools are listed) or from LM Studio
Search: name, model id, or type (e.g. deepseek, qwen/qwen3-coder, coding)
[ Show OpenAI models ] [ Show LM Studio models ]
```

Type and press **Enter**:

- **A name or word:** `deepseek`, `llama`, `:free`
- **A model id:** `qwen/qwen3-coder-flash` adds that model straight away
- **A type:** `coding` lists OpenRouter's own top coding models, numbered in its ranking order
- **A mix:** `free coding`, `vision llama`

Then press **[ Add ]** next to the model you want. It appears in the dropdown.

```
OpenRouter's top coding models, in its ranking order, matching "free":
[ Add ]  #15 NVIDIA: Nemotron 3 Ultra (free)  nvidia/nemotron-3-ultra-550b-a55b:free  free
```

While a search runs, **[ Stop ]** ends it. A search also gives up by itself after 25 seconds.

**Types you can search for:** coding, roleplay, marketing, SEO, technology, science, translation, legal, finance, health, trivia and academia (OpenRouter's own use-case rankings), plus reasoning (models that think before answering) and vision (models that can read images). Words such as programming, developer, translate, law, medical and academic work too.

### Remove a model

In the same panel, the models you added are listed under **Models you added**, each with a **[ Remove ]** button. **[ Done ]** closes the panel.

## OpenAI models through OpenRouter

Model-Relay reaches OpenAI's models through OpenRouter. Claude Code can't call OpenAI's own API directly, because it speaks a different format, so there is no OpenAI key to give Model-Relay: the OpenRouter key you already use covers OpenAI's models too.

### Switch to an OpenAI model

1. **Set up OpenRouter and Model-Relay,** if you haven't yet: [Quick start](#quick-start) steps 1 to 3.
2. **Make sure you can pay for the model.** At the time of writing none of OpenAI's models is free on OpenRouter. Either add credits at [openrouter.ai/settings/credits](https://openrouter.ai/settings/credits), or [pay with your own OpenAI API key](#pay-with-your-own-openai-api-key).
3. **Choose the model.**
   - **GPT-6.1 Terra** is in the dropdown from the start: pick **GPT-6.1 Terra (OpenAI, paid)**, or type `/switchgpt`.
   - **For any other OpenAI model,** [add it to the dropdown](#add-or-remove-openai-models) first, then pick it there.
   - **If you know the model's id,** `/switchmodel openai/gpt-6-luna` switches to it in one step.
4. **Start a new session.** The status line shows the model, for example `Model: GPT-6.1 Terra (OpenAI, paid)`.

To go back to Claude, pick **Anthropic (Claude login)** from the dropdown or type `/switchback`, then start a new session.

### Add or remove OpenAI models

GPT-6.1 Terra is in the dropdown from the start. You can add OpenAI's other models beside it, and take them off again. Adding a model costs nothing: you pay only when a session uses it.

**The keys you need:**

| Key | Do you need it? | What it's for |
| --- | --- | --- |
| **OpenRouter API key** | Yes, always, to use an OpenAI model | It's what Claude Code signs in with. [Quick start](#quick-start) steps 1 and 3 set it up. |
| **OpenAI API key** | Only to be billed by OpenAI instead of OpenRouter | You give it to OpenRouter, not to Model-Relay. See [Pay with your own OpenAI API key](#pay-with-your-own-openai-api-key). |

Without an OpenAI key, OpenAI's models spend your OpenRouter credits. You can add and remove models without either key.

**To add one:**

1. Click **[ Add or remove models ]** next to the dropdown. In a terminal, press **Ctrl+X**, then **Tab**, to reach it.
2. Press **[ Show OpenAI models ]**. OpenAI's ten newest models that work with Claude Code are listed with their prices, for example:

   ```
   OpenAI's models on OpenRouter, newest first:
   [ Add ]  OpenAI: GPT-6.3 Astra (paid)  openai/gpt-6.3-astra  $8.00 in / $40.00 out per million tokens
   [ Add ]  OpenAI: GPT-6.2 Sol (paid)  openai/gpt-6.2-sol  $2.00 in / $10.00 out per million tokens
   ```

3. Press **[ Add ]** next to the model you want. The panel closes and the model is in the dropdown.
4. To use it, pick it from the dropdown and start a new session. Adding a model doesn't switch to it.

**If the model you want isn't listed,** type its name in the search box instead, such as `gpt-5`, and press **Enter**. If you know its id, `/addmodel openai/gpt-6.2-sol` adds it straight away. The list leaves out the `:batch` variants so that each model appears once; you can still add one by its id.

**To remove one:**

1. **If new sessions use that model, switch to another one first.** Removing a model only takes it off the dropdown: new sessions would keep using it, and keep costing you.
2. Click **[ Add or remove models ]**.
3. Find the model under **Models you added** and press **[ Remove ]**.
4. Press **[ Done ]** to close the panel.

Or type `/removemodel` with its id, such as `/removemodel openai/gpt-6.2-sol`.

Nothing is deleted from your OpenRouter or OpenAI account, and you can add the model again at any time. GPT-6.1 Terra is built in, so it can't be removed.

### Pay with your own OpenAI API key

By default OpenAI models spend your OpenRouter credits. To bill your OpenAI account instead, give your OpenAI key to OpenRouter:

1. **Get an OpenAI API key.** Sign in at [platform.openai.com/api-keys](https://platform.openai.com/api-keys), create a new secret key, and copy it straight away, because OpenAI shows it only once. Your OpenAI API account needs billing set up. A ChatGPT subscription doesn't cover API use; it's billed separately.
2. **Give the key to OpenRouter.** Open [openrouter.ai/settings/integrations](https://openrouter.ai/settings/integrations), find **OpenAI**, and add the key there. Don't paste it into Model-Relay or Claude Code: `claude plugin configure` is for your OpenRouter key.
3. **Keep using Model-Relay as before.** OpenRouter now tries your key first for OpenAI models.

If the key ever leaks, delete it on the same OpenAI page and create another.

Model-Relay never sees or stores your OpenAI key. Three things to know, from [OpenRouter's own page on this](https://openrouter.ai/docs/guides/overview/auth/byok):

- OpenRouter charges a fee for requests made on your own key: 5% of what the model would normally cost on OpenRouter, taken from your OpenRouter credits. Its page describes a monthly allowance before the fee applies; check there for the current terms.
- If your OpenAI key fails or hits a rate limit, OpenRouter falls back to its own capacity by default and spends your OpenRouter credits. To stop that, set the key's **Shared capacity fallback** to "Never use shared capacity for any model on this provider".
- You still need your OpenRouter key: it is what Claude Code signs in with.

## Local models from Hugging Face

[Hugging Face](https://huggingface.co) is a website where companies and individuals publish AI models you can download for free. Model-Relay finds one there, checks that your computer can run it, and has [LM Studio](https://lmstudio.ai) download and run it. You don't need an account or a key for either, and once the model is downloaded your sessions stay on your computer.

Here is everything, from nothing installed to a running session.

### Step 1: Check that you have what it takes

- **Memory (RAM).** This decides which models you can run. As a rough guide, a model needs its download size plus 10%, plus 2 GB. A model of about 9 GB is comfortable on a computer with 32 GB of memory.
- **A computer LM Studio supports.** It recommends at least 16 GB of memory.
  - **Windows:** a processor with AVX2, which most PCs from the last ten years have, or a Snapdragon X Elite.
  - **Mac:** Apple Silicon (M1 or newer) with macOS 14 or newer. Intel Macs aren't supported.
  - **Linux:** Ubuntu 20.04 or newer.

  LM Studio keeps the current list on its [system requirements page](https://lmstudio.ai/docs/app/system-requirements).
- **Disk space.** The size of the download, plus at least 5 GB to spare.
- **An internet connection**, for the download only.
- **Patience on an ordinary laptop.** Without a powerful graphics card, a local model is far slower than Claude. See [How fast it will be](#how-fast-it-will-be).

You don't have to work out what fits. Model-Relay does that in step 5.

### Step 2: Install LM Studio and start its server

LM Studio is the free app that runs the models. Claude Code talks to it through its **local server**, so LM Studio has to be running, with that server on, whenever you use a local model.

**Install it:**

1. Go to [lmstudio.ai/download](https://lmstudio.ai/download).
2. Under **Download LM Studio**, press the button for your system, such as **Download LM Studio for Windows**. The page may show another app, **LM Studio Bionic**, first; that isn't the one you need.
3. Open the file you downloaded and follow the installer. On a Mac, drag LM Studio into **Applications**. On Linux it is an AppImage: make the file executable, then open it.
4. **Open LM Studio.** Opening it once also sets up `lms`, the command Model-Relay uses to work with it. If LM Studio offers you a model to download, you can skip that: you'll choose one in step 5.

**Start its server:**

1. In LM Studio, open the **Developer** tab.
2. Turn on the **Start server** switch.
3. Check that it worked. Open a new terminal and run:

   ```
   lms server status
   ```

   It should answer `The server is running on port 1234.` The port must be 1234, which is LM Studio's default.

You can also start the server from a terminal with `lms server start`.

**Have it start by itself (optional).** In LM Studio's settings (**Ctrl+,** on Windows and Linux, **Cmd+,** on a Mac), check the box to run the LLM server on login. The server then starts with your computer, and closing LM Studio leaves it running in the background.

### Step 3: Install Model-Relay

Skip this if you already have it. Open a terminal and run both commands, in this order:

```
claude plugin marketplace add j12will12-gmail/model-relay
claude plugin install model-relay@j12will12-gmail
```

If you only want local models, you don't need the OpenRouter key from the [Quick start](#quick-start).

### Step 4: Open the Hugging Face panel

1. In a terminal, type `claude` and press **Enter**.
2. Press **Ctrl+X**, then **Tab**, to reach the **Model for new sessions** dropdown above the prompt.
3. Choose **+ Add or Remove Hugging Face Models** with the arrow keys and press **Enter**. Typing `/huggingface` at the prompt opens the same panel.

The panel starts by saying what your computer can do, for example:

```
This computer: Intel(R) Arc(TM) Graphics, 68 GB of memory, up to 39 GB for a model at full speed
```

### Step 5: Search for a model

Type in the search box and press **Enter**. You can search for:

- **a name:** `minicpm5`, `qwen3 coder`
- **an exact model:** `openbmb/MiniCPM5-15B-A2.5B-GGUF`
- **a link** copied from the model's page on huggingface.co

Each result shows the version that suits your computer best and whether it will run:

```
[ Add ]  openbmb/MiniCPM5-2B-GGUF  Q4_K_M, 1.6 GB, fits, roughly 17 tokens/sec
[ Add ]  openbmb/MiniCPM5-15B-A2.5B-GGUF  Q4_K_M, 9.1 GB, fits, roughly 18 tokens/sec
```

| What it says | What it means |
| --- | --- |
| `fits` | It runs at your computer's full speed. |
| `fits partly on the graphics chip, so slower` | It runs, with part of the model in ordinary memory. |
| `too big: needs about 51 GB of memory ...` | It won't run here, so there is no **[ Add ]** button. |
| `Q4_K_M` | How far the model is compressed. Model-Relay looks for `Q4_K_M` first, a good balance of quality and size. |
| `roughly 17 tokens/sec` | An estimate of how fast it writes. A token is about three quarters of a word. |

Models that can't work with Claude Code are left out: those that can't use tools, hold too little text at once, have no GGUF files (the kind LM Studio runs), or ask you to request access first. A search lists up to eight models.

**Which one to pick?** Prefer the model maker's own page over a stranger's copy. For a first try, choose a small one, so the download and the first answer are quick.

### Step 6: Download it

Press **[ Add ]** next to the model. Model-Relay checks your memory and free disk space again, and LM Studio starts the download. A line above the prompt shows how far it is:

```
Downloading openbmb/MiniCPM5-15B-A2.5B-GGUF (Q4_K_M): 50% of 9.1 GB
```

You can keep working. LM Studio carries on even if you close Claude Code, and your next session picks up from there. To cancel, open **Downloads** in LM Studio.

When it's done, Model-Relay says the model is ready and adds it to the dropdown, marked **(local)**.

### Step 7: Switch to it

Pick the model from the dropdown. Model-Relay has LM Studio load it, which can take a minute, with enough room for Claude Code (65,536 tokens of context, or 40,960 if that doesn't fit).

If another model is already loaded, you're asked first:

- **[ Unload it and switch ]** frees its memory. This is the right choice on most computers, but a session still using that model stops working.
- **[ Keep both loaded ]** needs enough memory for both.
- **[ Cancel ]** changes nothing.

### Step 8: Start a new session

**This matters:** the switch is for new sessions only. Don't carry on in the one you're in.

1. Type `/exit` to leave the session, then `claude` to start a new one.
2. Check the name at the top. It should be your model, not Claude. Go by that name rather than asking the model, because models often get it wrong.
3. Send something short first, such as "what is AI, in two sentences".

**The first answer is slow.** The model has to read Claude Code's instructions first, which can take several minutes on a laptop. Claude Code may say "Waiting for API response" or "check your network" meanwhile; nothing is wrong. Later answers in the same session come sooner.

Use a terminal for local models. Sessions in the Claude desktop app's **Code** tab may not follow the switch.

### Each time you use a local model

New sessions keep using your local model until you switch back, but **Model-Relay doesn't start LM Studio when a session starts**. If you've restarted your computer or closed LM Studio, do this first:

1. **Open LM Studio** and check that its server is on (step 2).
2. Start a session by typing `claude` in a terminal.
3. **Before your first message, load the model** by typing its command, for example:

   ```
   /lmstudio minicpm5-15b-a2.5b
   ```

   Typing `/lmstudio` alone lists your models with their ids. Use the command rather than the dropdown here: picking the model that is already selected does nothing.

If you skip step 3, LM Studio may load the model itself with too little room for Claude Code, and you'll get errors.

If you'd rather use Claude, type `/switchback` instead, then start a new session. That works even when LM Studio is closed.

### Go back to Claude

Pick **Anthropic (Claude login)** from the dropdown, or type `/switchback`, then start a new session. The model stays on your computer for next time.

### Remove a model

1. If new sessions use the model, switch to another one first.
2. Open the panel again (step 4). Models you have from Hugging Face are listed under **From Hugging Face on this computer**.
3. Press **[ Remove ]**, then **[ Delete ]**.

This deletes the model's files and frees the disk space. To use it again you'd have to download it again. Models from LM Studio's own catalog aren't listed here; remove those in LM Studio.

### How fast it will be

It depends mostly on your computer's memory or graphics card. As an example, these are times from one laptop with integrated graphics and 64 GB of memory. The job was to read a short file, write a three-slide web page and answer a question:

| Model | Download | Time for the job |
| --- | --- | --- |
| MiniCPM5-15B-A2.5B | 9.1 GB | 3 min 12 sec |
| Inkling 2 Mini | 18 GB | 5 min 21 sec |

Most of that was the first read of Claude Code's instructions. The smaller model was quicker, but its page had a bug, so check what a small model makes. Long pieces of work, such as a designed slide deck, can take a local model an hour; Claude or an OpenRouter model suits those better.

## Local models in LM Studio

This section covers models you already have in LM Studio, and what to expect from any local model. To find and download a new one, see [Local models from Hugging Face](#local-models-from-hugging-face).

[LM Studio](https://lmstudio.ai) runs models on your own computer. Its local server answers in the format Claude Code speaks, so Model-Relay points new sessions straight at it: no OpenRouter, no account, no key, and nothing leaves your computer.

### Switch to a local model

1. **Get LM Studio ready.** [Install it and start its server](#step-2-install-lm-studio-and-start-its-server), then download a model in it and **load the model** with at least 40,000 tokens of context. Model-Relay looks for the server at `http://localhost:1234`, LM Studio's default. If the server is off when you switch, Model-Relay tries to start it.
2. **Pick LM Studio (local model) from the dropdown,** or type `/switchlmstudio`. New sessions use whichever model LM Studio has loaded.
3. **Start a new session.** The dropdown and the status line name the model, for example `Model: LM Studio: thinkingmachines/inkling-2-mini`. Keep LM Studio's server running while you use it, and see [Each time you use a local model](#each-time-you-use-a-local-model) for what to do after a restart.

If LM Studio has several models loaded, one trained for tool use is chosen first. If it has none loaded, nothing is switched: Model-Relay lists LM Studio's models instead, so you can load one in LM Studio and run `/switchlmstudio`, or add one to the dropdown as described next.

To go back to Claude, pick **Anthropic (Claude login)** from the dropdown or type `/switchback`, then start a new session.

### Put a particular local model in the dropdown

The **LM Studio (local model)** entry follows whatever LM Studio has loaded. To keep a specific model in the dropdown under its own name:

1. Click **[ Add or remove models ]**, then **[ Show LM Studio models ]**:

   ```
   Models in LM Studio on this computer:
   [ Add ]  Inkling 2 Mini (local)  thinkingmachines/inkling-2-mini  loaded, 65,536 context
   [ Add ]  Qwen3 VL 4B (local)  qwen/qwen3-vl-4b  not loaded, up to 262,144 context
   [ Add ]  Gemma 3n E4B (local)  google/gemma-3n-e4b  not loaded, up to 32,768 context, not trained for tool use
   ```

2. **Press [ Add ]** next to the model you want, then pick it from the dropdown. If it isn't loaded, Model-Relay has LM Studio load it, and asks first when another model is loaded.

Or use a slash command: `/lmstudio` lists the models, and `/lmstudio qwen/qwen3-vl-4b` adds that model to the dropdown and switches to it. The command loads the model without asking, beside any other that is loaded.

### What a local session can and can't use

LM Studio can't load tools on demand the way Anthropic's service does, so every tool on offer goes with every request. A few MCP servers can add up to more than a local model's whole context. So in LM Studio sessions Model-Relay offers the model only Claude Code's core tools: reading, writing, editing and searching files, running commands, fetching web pages, skills, asking you questions and leaving plan mode.

**MCP servers and connectors, subagents, web search and scheduling aren't available in LM Studio sessions.** Your MCP servers and their settings aren't changed, and sessions on Anthropic or OpenRouter have everything as before.

### Choosing a local model that works

Claude Code asks a lot of a model, and many local models aren't up to it. Four things matter:

- **Tool use.** Claude Code works through tools (reading files, running commands). Models trained for tool use are listed first; the rest are marked "not trained for tool use" and may fail to do anything. LM Studio decides that mark, and it can be missing a model that does support tools: MiniCPM5-15B-A2.5B carries it and works.
- **Context length.** Claude Code's own instructions take up a lot of room. A model needs at least 40,000 tokens of context. When Model-Relay loads a model it takes care of that; when you load one yourself in LM Studio, set the context length there. A loaded model with less is marked "too little context for Claude Code". When you switch, Model-Relay tells Claude Code the context length the model is loaded with, so Claude Code sums up a long conversation before it overflows. LM Studio reports part of each prompt twice, which on its own would make Claude Code do that at half the context; Model-Relay corrects for it while the session runs. If you reload the model with a different context length, or load a different model, run `/switchlmstudio` so Claude Code learns the new size, then start a new session.
- **Thinking.** Claude Code asks for a lot of thinking, and a local model thinks as slowly as it writes. In LM Studio sessions Model-Relay asks for low effort instead, which can make answers less careful. To choose another level for models that support it, add `CLAUDE_CODE_EFFORT_LEVEL` (`medium`, `high` or `xhigh`) to `env` in your `settings.json`; it then applies to every session, and `/effort` has no effect while it is set or in LM Studio sessions.
- **Speed.** Claude Code sends several thousand tokens of instructions before your first word, and a local model has to read them all. On a modest machine the first answer of a session can take several minutes, with nothing on screen meanwhile; later answers come faster, because LM Studio remembers what it has read. Model-Relay sets Claude Code to wait up to 30 minutes for it instead of the usual 5.

Embedding models are left out of the list, because they can't hold a conversation.

### What Model-Relay doesn't do for LM Studio yet

- **A different address or port.** It only looks at `http://localhost:1234`. If your server uses another port, change it back to 1234 in LM Studio.
- **Require Authentication.** If that setting is on in LM Studio's server settings, turn it off: Model-Relay has no place to put an LM Studio API token.

## Slash commands

| Command | What it does |
| --- | --- |
| `/switchback` | New sessions use Anthropic's Claude models (your Claude login) |
| `/switchopenrouter` | New sessions use OpenRouter with the model you used last |
| `/switchfree` | New sessions use OpenRouter's free router |
| `/switchcoder` | New sessions use Nemotron 3 Ultra (free) |
| `/switchqwen` | New sessions use Qwen3 Coder (paid) |
| `/switchgpt` | New sessions use GPT-6.1 Terra, an OpenAI model (paid) |
| `/switchmodel <id>` | New sessions use any OpenRouter model by its id (checked with OpenRouter first) |
| `/switchlmstudio` | New sessions use the model LM Studio has loaded on this computer |
| `/lmstudio` | List the models in LM Studio on this computer |
| `/lmstudio <id>` | New sessions use that LM Studio model, which is also added to the dropdown |
| `/huggingface` | Open the Hugging Face panel |
| `/huggingface <words>` | Search Hugging Face for models this computer can run |
| `/huggingface add <owner/name>` | Download that model into LM Studio, if this computer can run it |
| `/findmodel <words>` | Search OpenRouter by type or name, such as `/findmodel coding` |
| `/addmodel <id>` | Add a model to the dropdown. With no id it opens the search box; with words it searches |
| `/removemodel <id>` | Take a model you added off the dropdown |
| `/claudemode` | Show which model new sessions will use |

## Examples

1. **Try a free coding model.** Click **[ Add or remove models ]**, type `free coding`, press Enter, then press **[ Add ]** next to a model. Pick it from the dropdown and start a new session.
2. **Run on a local model.** Load a model in LM Studio, pick **LM Studio (local model)** from the dropdown, then start a new session.
3. **Get a model from Hugging Face.** Pick **+ Add or Remove Hugging Face Models** from the dropdown, search for `minicpm5`, and press **[ Add ]** next to one that fits. When it's ready, pick it from the dropdown and start a new session.
4. **Go back to Claude.** Pick "Anthropic (Claude login)" from the dropdown, or type `/switchback`, then start a new session.
5. **Check what new sessions will use.** Type `/claudemode`, or look at the status line.

## What it changes, sends and stores

Model-Relay does exactly the following, and nothing else.

**Your Claude Code settings.** Switching edits the `env` block of Claude Code's user `settings.json` (`~/.claude/settings.json`, or the folder `CLAUDE_CONFIG_DIR` names). Switching to OpenRouter sets these nine entries: `ANTHROPIC_BASE_URL` (to `https://openrouter.ai/api`), `ANTHROPIC_AUTH_TOKEN` (your OpenRouter key), `ANTHROPIC_API_KEY` (empty), and `ANTHROPIC_MODEL`, `ANTHROPIC_DEFAULT_HAIKU_MODEL`, `ANTHROPIC_SMALL_FAST_MODEL`, `ANTHROPIC_DEFAULT_SONNET_MODEL`, `ANTHROPIC_DEFAULT_OPUS_MODEL` and `CLAUDE_CODE_SUBAGENT_MODEL` (all set to the chosen model). Switching to LM Studio sets the same nine, with `ANTHROPIC_BASE_URL` set to `http://localhost:1234` and `ANTHROPIC_AUTH_TOKEN` to the placeholder `lmstudio`, plus five more: `ENABLE_TOOL_SEARCH` (`false`, because LM Studio refuses requests that load tools on demand), `CLAUDE_CODE_ATTRIBUTION_HEADER` (set to `0`, as LM Studio's guide for Claude Code says), `CLAUDE_CODE_MAX_CONTEXT_TOKENS` (the model's context length; in a running LM Studio session, and only there, Model-Relay raises it to correct LM Studio's token count), and `CLAUDE_STREAM_IDLE_TIMEOUT_MS` (30 minutes) with `API_FORCE_IDLE_TIMEOUT` (`0`), which let Claude Code wait for a slow local model instead of giving up after 5 minutes of silence. Switching back to Anthropic removes those entries. It never changes anything else in the file, including permissions. If `settings.json` isn't valid JSON, it leaves the file alone and tells you.

**Where your sessions go.** While new sessions use OpenRouter, Claude Code sends everything a session normally sends to Anthropic to OpenRouter instead: your prompts, the files and command output Claude reads, and the conversation. OpenRouter passes it to the company that runs the model you picked. Their policies apply, not Anthropic's: see [OpenRouter's privacy policy](https://openrouter.ai/privacy) and [terms](https://openrouter.ai/terms). Paid models are billed to your OpenRouter account. Free models can be slow, rate-limited or retired. In OpenRouter mode, claude.ai connectors such as Gmail and Google Drive aren't available; switch back to Anthropic to use them.

While new sessions use LM Studio, Claude Code sends all of that to LM Studio's server on your own computer instead, and it goes no further. In LM Studio mode, too, claude.ai connectors aren't available.

**What the plugin itself sends.** Three kinds of request, none of which carries a key or anything about you or your work:

- When you search or add an OpenRouter model, it reads OpenRouter's public model list from `https://openrouter.ai/api/v1/models`.
- When you search or add a Hugging Face model, it sends your search words or the model's name to `https://huggingface.co/api/models`. Nothing about your computer is sent: the check of what fits happens on it. LM Studio does the download itself, from Hugging Face.
- To list, download, load and unload local models, it talks to LM Studio on your own computer, at `http://localhost:1234`.

**What it runs on your computer.** For local models only, LM Studio's `lms` tool: to start LM Studio's server, list its models, and read your graphics chip and amount of memory. On Windows it also asks PowerShell for your memory's speed and the free disk space; elsewhere it asks `df` for the disk space. It reads LM Studio's `settings.json` to learn where models are kept.

**What it deletes.** Only a Hugging Face model's files in LM Studio's models folder, and only after you press **[ Remove ]** and then **[ Delete ]**.

**What it stores.** Your OpenRouter key, in Claude Code's secure storage, plus in `settings.json` while OpenRouter is in use. The list of models you added (OpenRouter's and LM Studio's), the OpenRouter model you used last, Hugging Face downloads in progress, and whether LM Studio's token counts ran double, in the plugin's own storage on your computer. Model-Relay has no server, no analytics and no telemetry. See [PRIVACY.md](PRIVACY.md).

If your `settings.json` already holds an OpenRouter key from switching some other way, switching between OpenRouter models keeps that key even when you haven't given Model-Relay one.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| No dropdown above the prompt | Start a new session, or run `/reload-plugins`. Check it is enabled with `claude plugin list` in a terminal. |
| "Set your OpenRouter API key first" | Run `claude plugin configure model-relay@j12will12-gmail` in a terminal and paste your key. |
| The model didn't change | Switches apply to **new** sessions. Start a new one. |
| A note says the model "isn't described by this version's model catalog" | Expected for OpenRouter models: Claude Code doesn't know their context size, so it keeps conversations within 200k tokens. Nothing is wrong. |
| A model gives errors after switching | It may be rate-limited, retired, or out of credit on your OpenRouter account. Pick another model, or `/switchback`. |
| "Server error", retrying again and again, on a local model | The request may be larger than the model's context: LM Studio's log then says "exceeds the available context size". Start a new session after switching, and load the model with more context if it still happens. |
| A Hugging Face model says "too big" | It needs more memory than your computer can give it. Pick a smaller one. |
| "No model on Hugging Face matches ..." | Try fewer or different words. Models that can't use tools or have no GGUF files are left out, so try adding `gguf` to the name. |
| "Couldn't run LM Studio's lms tool" | Install LM Studio, open it once, then try again. |
| A download seems stuck, or you want to cancel it | Open **Downloads** in LM Studio. |
| "LM Studio couldn't load ..." | Usually too little free memory. Unload other models in LM Studio, close big programs, or pick a smaller model. |
| "Waiting for API response" or "check your network" on a local model | The model is still reading or thinking. Give it several minutes, longer on a slow computer. |
| A local session fails straight away, or worked yesterday and doesn't today | LM Studio is probably closed. See [Each time you use a local model](#each-time-you-use-a-local-model), or type `/switchback` and start a new session to use Claude. |
| "LM Studio isn't answering" | Model-Relay couldn't turn its server on. Open LM Studio and start its local server: the **Developer** tab, or `lms server start` in a terminal. It must be on port 1234. |
| "LM Studio's server asks for an API token" | Turn off **Require Authentication** in LM Studio's server settings. |
| A local model answers with errors, or does nothing useful | Pick a model trained for tool use, and load it in LM Studio with at least 40,000 tokens of context. See [Choosing a local model that works](#choosing-a-local-model-that-works). |
| `/context` shows a larger window than the model has | Expected in LM Studio sessions: the token count shown runs about double too, and the two cancel out. |
| "Autocompact is thrashing" | The model has too little context. Load it with at least 40,000 tokens, run `/switchlmstudio`, and start a new session. |
| A local model's first answer takes very long | The model has to read Claude Code's instructions first, and LM Studio may still be loading it. Load it in LM Studio beforehand, use a smaller or faster model, or wait. Run one local session at a time, as two share the same chip. |
| "LM Studio no longer has a model with the id ..." | The model was deleted or renamed in LM Studio. Remove it under **Models you added**, then add it again from **[ Show LM Studio models ]**. |
| "Search failed" | Check your internet connection. OpenRouter may also be down; try again in a moment. |
| "isn't valid JSON" | Fix the syntax error in the named `settings.json`; Model-Relay won't write to a file it can't read. |
| In a terminal, clicking a dropdown option does nothing | Press Ctrl+X then Tab to reach the dropdown, use the arrow keys, and press Enter. |

## Updating

Run this in Claude Code to get the latest version:

```
claude plugin marketplace update j12will12-gmail
```

Or have updates arrive automatically: at a Claude Code prompt in a terminal, run `/plugin`, go to **Marketplaces**, select **j12will12-gmail**, and select **Enable auto-update**.

## Uninstall

Switch back to Anthropic first (`/switchback`), then uninstall the plugin from `/plugin`, or run `claude plugin uninstall model-relay@j12will12-gmail` in a terminal. If you uninstall while OpenRouter or LM Studio is in use, remove the `env` entries listed above from your `settings.json` yourself, or new sessions keep going there.

## Version history

- **1.2.3** (December 22, 2026): the README now explains how to add and remove
  OpenAI models, which API keys they need, and how to get an OpenAI key. Nothing in the plugin itself changed.
- **1.2.2** (December 22, 2026): the README's opening line now mentions OpenAI
  models. Nothing in the plugin itself changed.
- **1.2.1** (December 22, 2026): the README now explains installing LM Studio
  step by step, starting its server and checking that it runs, and what to do
  after restarting your computer. Three of the plugin's messages said to pick
  a model again, which does nothing when it is already selected; they now say
  to run `/switchlmstudio`.
- **1.2.0** (December 22, 2026): added local models. **+ Add or Remove
  Hugging Face Models** searches Hugging Face, shows which models your
  computer can run, and has LM Studio download them. For a model you
  already have, pick
  **LM Studio (local model)** from the dropdown and new sessions run on
  the model LM Studio has loaded, with no key and nothing leaving your
  computer. A **[ Show LM Studio models ]** button and the `/lmstudio`
  command list its other models, to add by name. Claude Code is told
  the model's context length, so long conversations are summed up in time,
  and waits up to 30 minutes for a slow model's answer instead of 5. Local
  sessions are offered Claude Code's core tools only, so requests fit, and
  think less, so answers come sooner.
- **1.1.0** (November 10, 2026): added OpenAI models. GPT-6.1 Terra is in the
  dropdown with its own `/switchgpt` command, a **[ Show OpenAI models ]**
  button lists the rest, and the README explains how to reach OpenAI's models
  through OpenRouter and how to pay with your own OpenAI API key.
- **1.0.2** (November 9, 2026): rewrote the quick start so it begins with
  getting an OpenRouter key, spelled out that installing takes both
  commands, named the Claude desktop app's Terminal tab as the place to
  run them, and said where the dropdown appears once the plugin is
  installed.
- **1.0.1** (October 29, 2026): corrected the install instructions, which gave
  slash commands that the desktop app's Code tab refuses.
- **1.0.0** (October 9, 2026): first release.

## Support

Report problems and ask questions on this repository's [Issues](https://github.com/j12will12-gmail/model-relay/issues) page, or email James Willis at j12will12@gmail.com.

## License

MIT, © 2026 James Willis. See [LICENSE](LICENSE).

Model-Relay is an independent project, not made or endorsed by Anthropic, OpenRouter, Hugging Face or LM Studio.
