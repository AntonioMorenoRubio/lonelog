import { Notice } from "obsidian";
import { t } from "../i18n/i18n";

export type EnableDiceNotationAddon = () => void | Promise<void>;

/**
 * Shown when the user tries to roll Dice Notation Add-on syntax while the
 * add-on is disabled. The button enables the add-on and optionally retries
 * the requested roll.
 */
export function showDiceAddonRequiredNotice(
	onEnable: EnableDiceNotationAddon,
	onEnabled?: () => void | Promise<void>
): void {
	const notice = new Notice(t("notices.dice-addon-required"), 0);
	const button = notice.messageEl.createEl("button", {
		text: t("notices.dice-addon-enable"),
		cls: "lonelog-notice-button",
	});
	button.addEventListener("click", (event) => {
		event.preventDefault();
		event.stopPropagation();
		void Promise.resolve(onEnable()).then(async () => {
			notice.hide();
			if (onEnabled) await onEnabled();
		});
	});
}
