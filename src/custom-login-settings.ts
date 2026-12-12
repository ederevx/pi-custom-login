/** The declared fallback limits, their command, and the resolver both use. */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { DeclarationFile } from "../lib/settings-kit/declaration-file.ts";
import { SettingsPresenter } from "../lib/settings-kit/presenter.ts";
import { SettingResolver } from "../lib/settings-kit/resolver.ts";
import { SettingsStore } from "../lib/settings-kit/store.ts";

export const COMMAND_NAME = "custom-login-settings";

/** The two limits, under the piCustomLogin namespace, in one declaration. */
export const DECLARATIONS = DeclarationFile.load(
	new URL("../settings-declaration.json", import.meta.url));

export class CustomLoginSettings {
	readonly store: SettingsStore;
	readonly presenter: SettingsPresenter;

	constructor(store: SettingsStore = new SettingsStore(
		DECLARATIONS.namespace.key, DECLARATIONS.settings)) {
		this.store = store;
		this.presenter = new SettingsPresenter(DECLARATIONS, store);
	}

	/** The effective fallback limits: env pins a row, then the stored
	 *  override, then the declared default. An invalid or empty variable
	 *  is ignored, so it never loses the fallback. */
	limits(): { contextWindow: number; maxTokens: number } {
		const resolver = new SettingResolver(DECLARATIONS.settings);
		const value = (id: string): number => {
			const resolved = resolver.resolve(id, () => this.store.section()).value;
			return typeof resolved === "number" ? resolved : 0;
		};
		return {
			contextWindow: value("defaultContextWindow"),
			maxTokens: value("defaultMaxTokens"),
		};
	}

	register(pi: ExtensionAPI): void {
		pi.registerCommand(COMMAND_NAME, {
			description: "Edit custom-login fallback limits",
			handler: async (_args, ctx) => {
				await this.presenter.present(ctx.ui, ctx.mode,
					(id, value) => {
						const result = this.presenter.apply(id, value);
						if ("error" in result) {
							ctx.ui.notify(`pi-custom-login: ${result.error}`, "error");
							return;
						}
						ctx.ui.notify(
							`pi-custom-login: ${result.label} ${value} ` +
							"(saved; applies at the next catalog refresh)", "info");
					});
			},
		});
	}
}
