import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { CustomLoginSettings } from "./custom-login-settings.ts";
import { ProviderCommand } from "./provider-command.ts";
import { ProviderRegistry } from "./provider-registry.ts";
import { ProviderSettingsCommand } from "./provider-settings-command.ts";
import { ProviderStore } from "./provider-store.ts";

export class CustomLoginExtension {
	register(pi: ExtensionAPI): void {
		const store = new ProviderStore(ProviderStore.agentDir());
		const registry = new ProviderRegistry(pi);
		registry.registerAll(store.all());
		new ProviderCommand(pi, store, registry).register();
		new ProviderSettingsCommand(pi, store, registry).register();
		new CustomLoginSettings().register(pi);
	}
}

export default function (pi: ExtensionAPI): void {
	new CustomLoginExtension().register(pi);
}
