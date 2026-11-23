/**
 * An action economy pip (bar filters, party portraits, the strip's tooltip). The bonus action and the reaction take the icon
 * of midi's status effect for them (Bonus Action used, Reaction used) as a mask filled with the theme's colour; the action,
 * with no such icon, is a circle.
 */
import { economyIconOf } from "../adapter/engine.js";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

export function pipHtml(kind: "action" | "bonus" | "reaction", { spent = false, label = "" }: { spent?: boolean, label?: string } = {}): string {
  const icon = economyIconOf(kind);
  const classes = ["ddu-pip", `ddu-pip--${kind}`, icon ? "ddu-pip--icon" : "", spent ? "ddu-pip--spent" : ""].filter(Boolean).join(" ");
  // An absolute path: a url() in a custom property resolves against the stylesheet that uses it, not the page
  const src = icon && !/^(https?:|data:|\/)/.test(icon) ? foundry.utils.getRoute(icon) : icon;
  const style = src ? ` style="--ddu-pip-icon: url('${esc(src)}')"` : "";
  return `<span class="${classes}"${style}${label ? ` aria-label="${esc(label)}"` : ""}></span>`;
}
