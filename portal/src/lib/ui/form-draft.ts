/**
 * The values a form should show again after the server refused it.
 * Only the listed fields come back: never list a password or other secret field.
 */
export type FormDraft = Record<string, string>;

export function formDraft(form: FormData, names: readonly string[]): FormDraft {
  return Object.fromEntries(names.map((name) => [name, form.get(name)?.toString() ?? ""]));
}
