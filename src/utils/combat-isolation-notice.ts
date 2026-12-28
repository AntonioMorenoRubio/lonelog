import { t } from "../i18n/i18n";

/**
 * Center-screen transient feedback for the combat foe isolation toggle.
 * Removed automatically after one second.
 */
export function showCombatIsolationToast(isolated: boolean): void {
	const doc = window.activeDocument ?? document;
	doc.querySelectorAll(".lonelog-combat-isolation-toast").forEach((el) => el.remove());

	const toast = doc.createElement("div");
	toast.className = "lonelog-combat-isolation-toast";
	toast.setAttribute("role", "status");
	toast.textContent = t(isolated ? "notices.combat-isolation-on" : "notices.combat-isolation-off");
	doc.body.appendChild(toast);

	window.setTimeout(() => {
		toast.remove();
	}, 1000);
}
