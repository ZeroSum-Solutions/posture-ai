/**
 * Reads an uncontrolled auth field when its form is submitted. Anything typed
 * or autofilled before the page hydrates never reaches React state, so a
 * controlled field would lose it.
 *
 * Fields are found by `id`. Do not give them a `name`: a form submitted before
 * hydration is a plain GET, which would put the password in the URL.
 */
export function formValue(form: HTMLFormElement, id: string): string {
  const field = form.elements.namedItem(id)
  return field instanceof HTMLInputElement ? field.value : ''
}
