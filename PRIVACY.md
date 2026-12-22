# Model-Relay privacy policy

Last updated: December 22, 2026

Model-Relay is a Claude Code plugin that runs entirely on your computer. This policy explains what it collects, what it sends, and what it stores.

## What Model-Relay collects

Nothing. Model-Relay has no server, no accounts, no analytics and no telemetry. The developer receives no data from it.

## What Model-Relay sends, and where

Model-Relay itself makes three kinds of network request.

When you search for an OpenRouter model or add one, it reads OpenRouter's public model list from `https://openrouter.ai/api/v1/models`. The request carries no API key, and nothing about you, your conversations or your files. OpenRouter receives the request as it would from any web client, including your IP address.

When you search for a Hugging Face model or add one, it sends your search words or the model's name to `https://huggingface.co/api/models`. The request carries no key, and nothing about you, your computer, your conversations or your files. Hugging Face receives it as it would from any web client, including your IP address. When you add a model, LM Studio downloads it from Hugging Face. Their policy: https://huggingface.co/privacy

To list, download, load and unload local models, it talks to `http://localhost:1234`. That is LM Studio's server on your own computer; the requests don't leave it.

## What Claude Code sends after you switch

When you choose an OpenRouter model, Model-Relay points Claude Code at OpenRouter by editing Claude Code's `settings.json`. From the next session on, Claude Code sends your sessions to OpenRouter instead of Anthropic. That includes your prompts, the files and command output Claude reads, and the conversation. OpenRouter forwards them to the provider of the model you chose.

That traffic is governed by OpenRouter's policies and those of the model's provider, not by this policy or Anthropic's:

- OpenRouter privacy policy: https://openrouter.ai/privacy
- OpenRouter terms of service: https://openrouter.ai/terms

When you choose a model in LM Studio, Model-Relay points Claude Code at LM Studio's server on your own computer (`http://localhost:1234`) the same way. From the next session on, Claude Code sends your sessions to that server instead of Anthropic, and they stay on your computer. What LM Studio does with them is governed by LM Studio's own terms.

Switch back to Anthropic (`/switchback`) to stop sending new sessions to OpenRouter or LM Studio.

## What Model-Relay stores on your computer

- **Your OpenRouter API key**: in Claude Code's secure storage, which Claude Code manages. While new sessions use OpenRouter, the key is also in the `env` block of your Claude Code `settings.json`, because that's where Claude Code reads it. Switching back to Anthropic removes it from `settings.json`.
- **The models you added (OpenRouter's and local ones), the OpenRouter model you used last, Hugging Face downloads in progress, and whether LM Studio's token counts ran double**: in the plugin's own storage, which Claude Code keeps on your computer.

## What Model-Relay reads and deletes on your computer

Model-Relay doesn't read your conversations, Claude's memory, or your files, except Claude Code's `settings.json`. For local models it also reads LM Studio's settings and list of models, and your graphics chip, amount and speed of memory, and free disk space, to tell which models will run. None of that leaves your computer.

It deletes only the files of a Hugging Face model in LM Studio's models folder, and only after you choose to remove that model and confirm it.

## Retention and deletion

Model-Relay keeps nothing anywhere but your computer. To remove everything: switch back to Anthropic, then uninstall the plugin from `/plugin`. Models you downloaded stay in LM Studio; remove them first, or delete them there.

## Contact

Questions about this policy: email James Willis at j12will12@gmail.com, or open an issue at https://github.com/j12will12-gmail/model-relay/issues.
