# pi-custom-login

Register custom OpenAI-compatible providers in the [pi](https://pi.dev) coding
agent, and let each provider's `/models` catalog supply its model list. A
provider registered once appears in `/login` and `/model` and keeps working
across restarts; the model list is fetched by pi and cached, so it follows the
endpoint without editing this package.

## Install

```bash
pi install git:github.com/ederevx/pi-custom-login
```

Unpinned, it follows the default branch on `pi update --extensions`; append
`@<tag>` to pin a release tag, and install another tag to move the pin.

The package has no runtime dependencies; it uses the host-provided
`@earendil-works/pi-coding-agent`, `@earendil-works/pi-ai` and
`@earendil-works/pi-tui`.

## Register a provider

```
/providers add <id> <baseUrl>
/providers remove <id>
/providers list
```

`/providers add verboo https://code.verboo.ai/router/v1` records the provider
and registers it immediately; missing arguments are prompted for. Both
arguments are validated: the id must be a plain slug and the URL an absolute
http(s) URL without credentials or a query, so a pasted key is refused instead
of written to disk, and an id pi already provides is refused because pi would
give that provider's own credentials to the new URL.

The registration is stored in `<agent-dir>/custom-providers.json`
(`$PI_CODING_AGENT_DIR`, else `~/.pi/agent`) and replayed at every start.
Run `/login <id>` afterwards to store the key in pi's credential store, then
`/model` to pick a model from the catalog.

## Edit a model configuration

`/providers-settings` opens a menu that edits one model of one registered
provider. The following fields can be overridden:

| Field | Meaning |
| --- | --- |
| `name`, `reasoning` | Display name, and whether the model accepts a thinking level. |
| `thinkingLevelMap`, `compat` | pi's per-level and per-API request adaptations; see pi's `docs/models-configuration.md`. |
| `input`, `inputLimits` | Accepted modalities, and the request-size and image limits. |
| `cost` | USD per million tokens: `input`, `output`, `cacheRead`, `cacheWrite`, and request-wide `tiers` keyed by `inputTokensAbove`. |
| `promptCache` | Prompt-cache lifetimes in seconds. |
| `contextWindow`, `maxTokens` | Context and output limits. |
| `samplingParams`, `samplingParamsByThinkingLevel` | Extra request-body fields for OpenAI-compatible endpoints. |
| `headers` | Extra request headers. |

The menu is three screens - provider, model, and that model's fields - and
Escape steps back one screen at a time, leaving `/providers-settings` only from
the provider list. The model list narrows as you type, matching the search in
`/model`, and "Enter a model id" stays available for a model the catalog has
not returned yet. The fields screen lists every field with the value it
currently resolves to beside it, marks whether that value is the override or
the catalog's, and searches the same way; its `override` row clears the whole
model's override. A field's choices open the value to type, the modalities to
choose, and "Clear override" when that one field is stored.

The edit is stored under the provider in `custom-providers.json` and applied on
top of the catalog's own values on every refresh, online or offline; clearing a
model's override returns it to the catalog's values. An edit the catalog would
reject is refused and nothing is written. Object-valued fields merge field by
field over the model, as they do in pi's own `modelOverrides`, while arrays and
single values replace. Saved edits apply the next time the model list refreshes
(open `/model` or restart). A stored key outside the table above — such as the
`fallback` that 0.11 and earlier wrote — fails the refresh until it is removed
from `custom-providers.json`.

These overrides sit below pi's own `models.json` layer: a value in
`providers.<provider-id>.modelOverrides.<exact-model-id>` there still wins.

## Settings

`/custom-login-settings` edits the two default limits in pi's own settings
surface. Each row carries its unit and declared default:

| Row (`piCustomLogin`) | Default | Environment override |
| --- | --- | --- |
| `defaultContextWindow` — Default context window (tokens) | 131072 | `PI_CUSTOM_LOGIN_DEFAULT_CONTEXT_WINDOW` |
| `defaultMaxTokens` — Default max output tokens (tokens) | 131072 | `PI_CUSTOM_LOGIN_DEFAULT_MAX_TOKENS` |

The stored value lives under `piCustomLogin` in `settings.json`; the
environment wins and marks the row read-only. The last row restores both
defaults, leaving environment-pinned rows in place.

## How the model list is built

Every registered provider is an `openai-completions` provider with
`authHeader: true` and an empty initial model list. pi calls the provider's
`refreshModels` hook at startup, when `/model` opens, and after `/login`; the
hook requests `GET <baseUrl>/models` with the credential pi resolved, maps each
entry's `id`, `display_name`, `context_window`, `max_output_tokens`, `vision`, and
both its reasoning support and the thinking levels it publishes, and persists the
result for the next start. Offline
or without a credential the previously stored list is returned unchanged, and
a failed, malformed, or unusable response leaves it untouched rather than
emptying it. Re-adding an id replaces its registration.

Those field names are not universal, so each model-level fact is read from the
other shapes catalogs publish as well; the first one the entry carries wins,
and a value that is present but malformed fails the refresh whichever shape it
sits in:

| Fact | Read from |
| --- | --- |
| display name | `display_name`, then `name` |
| context window | `context_window`, then `limit.context`, `context_length`; `max_context_window` only stands in when none of those is present |
| output cap | `max_output_tokens`, then `limit.output`, `max_output_length`, `max_completion_tokens`, and `top_provider.max_completion_tokens` |
| image input | `vision`, then `input_modalities` or `modalities.input` (an entry naming `image` or an image MIME type) |
| reasoning | `reasoning` (a flag or an object), then `capabilities.reasoning`, then `supported_features`. An explicit negative flag, or a feature list that omits `reasoning`, means it does not |
| thinking levels | `effort_levels` or `effort` on the reasoning object the entry carries, then `supported_reasoning_levels` from the matching metadata; a positive flag with no published list keeps pi's default levels |
| cost | `pricing`, then `cost.text` (`input.price`, `output.price`, `input.cache.read`, `input.cache.write`) |

Shapes pi has no field for are left alone rather than guessed at: a context-length
`overrides` list or `cost.multipliers` beside a fixed price, `limit.input`,
`modalities.output`, and the pricing keys `image` and `request`. A shape is read
only when it is the one the entry actually supplies, so an unused and malformed
one never invalidates an explicit value.

The OpenCode Go catalog uses the second shape for every row: `limit.context`,
`limit.output`, `name`, `modalities.input`, `capabilities.reasoning`, and a
`cost.text` object whose prices are already USD per million tokens. Reka's uses
`context_length`, `max_output_length`, `name`, `input_modalities`, and
`supported_features`. The values read from the OpenCode Go payload are the ones
pi's own built-in catalog carries for those models.

Some endpoints keep that metadata outside the entries: Ollama Cloud's
`/v1/models` returns bare `data` entries beside a non-standard top-level
`models` array. `data` defines the model list and its order; a missing field
is filled from the top-level entry whose `slug` equals the id, and an explicit
data value always wins. Context comes from `context_window`, or from
`max_context_window` when that is absent; image support comes from
`input_modalities` containing `image`; reasoning support and its levels come from
`supported_reasoning_levels`, whose entries may be strings or objects carrying an
`effort` string. Models the endpoint hides stay listed. A malformed metadata list, an entry
without a slug, a duplicate slug, or a duplicate model id fails the refresh;
supplementary field values are validated when consumed, so an unused value
never overrides or invalidates an explicit data value. An empty `data` array
is a valid catalog and replaces the stored list.

A published level list limits pi to the levels it can represent. `none` maps to
`off`, and `ultra` maps to `max` where `max` is absent. Matching ignores case
and sends the published spelling, unlisted levels are hidden, and unknown names
are ignored rather than guessed at. A list with no recognised level above
`off` leaves thinking off, and a published default alone does not establish
which levels are available.

Model costs come from each data entry's OpenRouter-shaped `pricing` object:
`prompt`, `completion`, `input_cache_read`, and `input_cache_write` are
non-negative decimal strings in USD per token, converted to pi's USD per
million tokens. When an entry carries no `pricing`, its `cost.text` object is
read instead - `input.price`, `output.price`, `input.cache.read`, and
`input.cache.write` are non-negative numbers, already per million tokens and
taken as they are. Missing prices and the exact string `"-1"` (no fixed price)
default to zero; this does not mean the model is free. Other negative values
are invalid. A `cache.write` that names a rate per retention window rather
than one number - OpenCode's `{"30m": 0.125, "12h": 0.25}` - prices no single
rate, so `cacheWrite` is zero; a window map whose values are not non-negative
numbers is invalid. Malformed pricing objects or supported price fields fail the
refresh without replacing the stored list. Other pricing formats and
conditional pricing - including OpenCode's time-of-day `cost.multipliers` and
any `overrides` beside a price - are not interpreted. Its output limit uses
the data entry's `max_output_tokens`, then
`limit.output`, then `max_output_length`, then `max_completion_tokens`, then
the entry's `top_provider.max_completion_tokens`, then the supplementary
entry's `max_output_tokens`, then its `max_completion_tokens`. A null
`top_provider.max_completion_tokens` names no concrete limit and supplies
none. Only when all are absent does `defaultMaxTokens` apply.
A `truncation_policy` controls tool-output truncation and is never used as an
output cap.

Missing context and output limits fall back to `defaultContextWindow` and
`defaultMaxTokens`, each 131072 tokens by default. These settings are
independent. A published output limit wins over the fallback, including
when it is smaller.

When the catalog omits an output limit, pi uses `defaultMaxTokens` as
the model's output allowance and may reduce it to fit the remaining
context. The displayed value is then a configured assumption, not a
limit reported by the endpoint.

On endpoints that count reasoning tokens toward the output limit,
reasoning and the final answer share that allowance. Thinking effort
does not guarantee that the answer will fit. Use a model's `maxTokens`
override to supply a verified limit that its catalog omits.
`/custom-login-settings`
shows both settings with their units and environment variables, edits the
`piCustomLogin` section of pi's `settings.json`, and restores the defaults. An
environment variable still pins its row and wins; an invalid or empty variable
is ignored, so it neither replaces the stored or default value nor pins the
row. A saved limit applies at the next catalog refresh, since catalog entries
are built when pi reads the provider's model list. After changing a fallback
or upgrading to a release with a new default, open `/model` while
authenticated and online to refresh stored models.

## Limits

- Only the chat-completions shape is supported; an endpoint that speaks another
  API needs its own provider registration.
- A model list exists only after pi has fetched the catalog once; before that
  the provider is listed but has no models.
- Models are listed exactly as the endpoint reports them, including those the
  account cannot use yet.
- Zero cost can mean the catalog supplied no supported price; it does not
  establish that a model is free. Ollama's catalog currently supplies no
  prices. This package does not scrape pricing pages.
- Costs are catalog snapshots, not billing totals; conditional rates and
  non-token charges are not represented.
- Owner-maintained costs — and the other model fields — are edited with
  `/providers-settings`; the values live in `custom-providers.json` under the
  provider and are re-applied on every catalog refresh.
- On top of those, pi 1.4.0 also supports owner-maintained costs through
  `providers.<provider-id>.modelOverrides.<exact-model-id>.cost` in
  `<agent-dir>/models.json`, including refreshed extension models. Costs use
  USD per million tokens. Omitted cost fields retain their existing values;
  unknown model ids are ignored. A `models.json` value overrides this
  package's override for the same field.
- A model's `api` and `baseUrl` are not overridable here: the key this provider
  stores is only sent to the endpoint registered with `/providers add`. Register
  the other endpoint as its own provider instead.
- Requests go to the registered endpoint through pi's own `openai-completions`
  stream; this package neither retries a failed request nor routes it to
  another model.
- Every catalog model is built with `compat.supportsDeveloperRole: false`, so
  instructions go out as the standard `system` role rather than the
  OpenAI-specific `developer` role that pi otherwise guesses for an unknown
  base URL (which several OpenAI-compatible servers, DeepSeek included,
  reject). Set `compat.supportsDeveloperRole: true` in `models.json` to opt
  back in for a model that does accept it.
