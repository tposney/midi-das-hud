/**
 * An action economy pip (bar filters, party portraits, the strip's tooltip). The bonus action and the reaction take the icon
 * of midi's status effect for them (Bonus Action used, Reaction used) as a mask filled with the theme's colour; the action,
 * with no such icon, is a circle. A budget kind a module registered (legendary actions...) draws its own icon.
 */
import { economyIconOf } from "../adapter/engine.js";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

export function pipHtml(kind: string, { spent = false, label = "", img }: { spent?: boolean, label?: string, img?: string } = {}): string {
  const icon = img ?? (["action", "bonus", "reaction"].includes(kind) ? economyIconOf(kind as "action" | "bonus" | "reaction") : null);
  const classes = ["ddu-pip", `ddu-pip--${kind}`, icon ? "ddu-pip--icon" : "", spent ? "ddu-pip--spent" : ""].filter(Boolean).join(" ");
  // An absolute path: a url() in a custom property resolves against the stylesheet that uses it, not the page
  const src = icon && !/^(https?:|data:|\/)/.test(icon) ? foundry.utils.getRoute(icon) : icon;
  const style = src ? ` style="--ddu-pip-icon: url('${esc(src)}')"` : "";
  return `<span class="${classes}"${style}${label ? ` aria-label="${esc(label)}" data-tooltip="${esc(label)}"` : ""}></span>`;
}

/** The pips of the kinds a module registered, after midi's three */
export function extraPips(extra: { id: string, label: string, img?: string, left: boolean }[] | undefined): string {
  return (extra ?? []).map(k => pipHtml(k.id, { spent: !k.left, label: k.label, img: k.img })).join("");
}
