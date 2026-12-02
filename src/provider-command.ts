/** The `/providers` command: add, remove, and list registrations. */

import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";

import { COMMAND_NAME, type ProviderEntry } from "./provider-config.ts";
import { ProviderRegistry } from "./provider-registry.ts";
import { ProviderStore } from "./provider-store.ts";

export class ProviderCommand {
	private readonly pi: ExtensionAPI;
	private readonly store: ProviderStore;
	private readonly registry: ProviderRegistry;

	constructor(pi: ExtensionAPI, store: ProviderStore, registry: ProviderRegistry) {
		this.pi = pi;
		this.store = store;
		this.registry = registry;
	}

	register(): void {
		this.pi.registerCommand(COMMAND_NAME, {
			description: "Add, remove, or list custom model providers",
			handler: (args, ctx) => this.run(args, ctx),
		});
	}

	private async run(args: string, ctx: ExtensionCommandContext): Promise<void> {
		const [action, id, baseUrl, ...extra] = args.trim().split(/\s+/).filter(Boolean);
		if (action === "add") {
			await this.add(id, baseUrl, extra, ctx);
			return;
		}
		if (action === "remove") {
			this.remove(id, ctx);
			return;
		}
		if (action === "list") {
			this.list(ctx);
			return;
		}
		ctx.ui.notify(`Usage: /${COMMAND_NAME} add <id> <baseUrl> | remove <id> | list`, "warning");
	}

	private async add(id: string | undefined, baseUrl: string | undefined, extra: string[], ctx: ExtensionCommandContext): Promise<void> {
		if (extra.length > 0) {
			ctx.ui.notify(`Keys are stored by /login <id>, not by /${COMMAND_NAME} add`, "warning");
			return;
		}
		const providerId = id ?? (await ctx.ui.input("Provider ID"));
		const url = baseUrl ?? (await ctx.ui.input("Base URL", "https://example.com/v1"));
		if (!providerId || !url) {
			ctx.ui.notify(`Usage: /${COMMAND_NAME} add <id> <baseUrl>`, "warning");
			return;
		}
		if (!ProviderCommand.validId(providerId)) {
			ctx.ui.notify("A provider id is lower-case letters, digits, dots, dashes and underscores", "warning");
			return;
		}
		if (!ProviderCommand.validUrl(url)) {
			ctx.ui.notify("The base URL must be an absolute http(s) URL with no credentials or query", "warning");
			return;
		}
		// A re-add changes the URL, not the model overrides already edited for the id.
		const existing = this.store.all()[providerId];
		// pi composes an extension provider over the one it already knows and
		// inherits its credentials, so a known id may only be re-added by the
		// registration that already owns it here; anything else would send that
		// provider's key to this URL.
		if (existing === undefined && ctx.modelRegistry.getProvider(providerId) !== undefined) {
			ctx.ui.notify(`${providerId} is a provider this pi build already has; choose another id`, "warning");
			return;
		}
		const entry: ProviderEntry = existing?.modelOverrides !== undefined
			? { baseUrl: url, modelOverrides: existing.modelOverrides }
			: { baseUrl: url };
		try {
			this.store.add(providerId, entry);
			this.registry.replace(providerId, entry);
		} catch (error) {
			ctx.ui.notify(`Could not register ${providerId}: ${error instanceof Error ? error.message : String(error)}`, "error");
			return;
		}
		ctx.ui.notify(`Added ${providerId}; run /login ${providerId} for its key, then /model`, "info");
	}

	private remove(id: string | undefined, ctx: ExtensionCommandContext): void {
		if (!id) {
			ctx.ui.notify(`Usage: /${COMMAND_NAME} remove <id>`, "warning");
			return;
		}
		this.store.remove(id);
		this.registry.remove(id);
		ctx.ui.notify(`Removed ${id}`, "info");
	}

	private list(ctx: ExtensionCommandContext): void {
		// The base URL is not printed: a pasted value must never be echoed.
		const lines = Object.keys(this.store.all());
		ctx.ui.notify(lines.length === 0 ? "No custom providers" : lines.join("\n"), "info");
	}

	/** A provider id is a plain slug, so a pasted key cannot become one. */
	private static validId(id: string): boolean {
		return /^[a-z0-9][a-z0-9._-]*$/i.test(id);
	}

	/** An absolute http(s) URL without embedded credentials or a query. */
	private static validUrl(value: string): boolean {
		let parsed: URL;
		try {
			parsed = new URL(value);
		} catch {
			return false;
		}
		return (
			(parsed.protocol === "http:" || parsed.protocol === "https:") &&
			parsed.hostname.length > 0 &&
			parsed.username === "" &&
			parsed.password === "" &&
			parsed.search === "" &&
			parsed.hash === ""
		);
	}
}
