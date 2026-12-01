import { NO_RELABEL, type Relabeler } from "@shared/lib/custom-profiles";

/** Attributes people read: input hints, tooltips, screen-reader names. */
const ATTRIBUTES = ["placeholder", "title", "aria-label"];

/** Never rewritten: code, and anything a person types or edits. Mark any other element whose text
 * must stay exact (e.g. a raw value) with data-no-relabel. */
const SKIPPED_TAGS = new Set(["SCRIPT", "STYLE", "TEXTAREA", "CODE", "PRE"]);

function isSkipped(element: Element): boolean {
  return (
    SKIPPED_TAGS.has(element.tagName) ||
    element.hasAttribute("data-no-relabel") ||
    (element as HTMLElement).isContentEditable === true
  );
}

function insideSkipped(element: Element | null): boolean {
  for (let current = element; current; current = current.parentElement) {
    if (isSkipped(current)) return true;
  }
  return false;
}

/**
 * Shows a custom profile's own wording (shared/lib/custom-profiles.ts) on every screen without each
 * screen knowing about it: rewrites visible text once, then again whenever React renders new text.
 * Give it a softwareRelabeler, which only rewrites the software's own phrases, never data.
 * Idempotent (a replacement never contains its own usual word), so its own writes settle at once.
 * Returns a stop function; does nothing for a business without terms.
 */
export function startRelabeling(relabel: Relabeler, root: HTMLElement = document.body): () => void {
  if (relabel === NO_RELABEL) return () => {};

  function relabelText(node: Text): void {
    const next = relabel(node.data);
    if (next !== node.data) node.data = next;
  }

  function relabelAttributes(element: Element): void {
    for (const name of ATTRIBUTES) {
      const value = element.getAttribute(name);
      if (!value) continue;
      const next = relabel(value);
      if (next !== value) element.setAttribute(name, next);
    }
  }

  function walk(start: Node): void {
    if (start.nodeType === Node.TEXT_NODE) {
      if (!insideSkipped(start.parentElement)) relabelText(start as Text);
      return;
    }
    if (start.nodeType !== Node.ELEMENT_NODE || insideSkipped(start as Element)) return;
    relabelAttributes(start as Element);
    const walker = document.createTreeWalker(start, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (node) =>
        node.nodeType === Node.ELEMENT_NODE && isSkipped(node as Element) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    });
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === Node.TEXT_NODE) relabelText(node as Text);
      else relabelAttributes(node as Element);
    }
  }

  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "childList") record.addedNodes.forEach(walk);
      else if (record.type === "characterData") walk(record.target);
      else if (record.target.nodeType === Node.ELEMENT_NODE && !insideSkipped(record.target as Element)) {
        relabelAttributes(record.target as Element);
      }
    }
  });

  walk(root);
  observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES });
  return () => observer.disconnect();
}
