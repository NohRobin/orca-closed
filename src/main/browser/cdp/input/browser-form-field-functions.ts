import { FILL_ELEMENT_FUNCTION } from './browser-element-functions'

// Page functions for a grouped form fill; `this` is the field resolved before anything was changed.
// As in browser-element-functions, a returned string is the reason the field was refused.

const FIELD_HELPERS = `
  const gone = () => (this.isConnected ? null : 'the page replaced it; take a new snapshot');
  const unavailable = () => gone() ?? (this.matches(':disabled') ? 'it is disabled' : null);
  const isToggle = () => this.localName === 'input' && (this.type === 'checkbox' || this.type === 'radio');
  const text = (value) => value.replace(/\\s+/g, ' ').trim();
  const label = (option) => text(option.label || option.text);
  const findOption = (wanted) => {
    const options = Array.from(this.options);
    const exact = options.filter((option) => option.value === wanted);
    const matches = exact.length > 0 ? exact : options.filter((option) => label(option) === text(wanted));
    if (matches.length === 0) {
      const known = options.slice(0, 10).map((option) => JSON.stringify(label(option).slice(0, 40))).join(', ');
      return 'it has no such option; it offers ' + (known || 'none') + (options.length > 10 ? ', …' : '');
    }
    if (exact.length === 0 && matches.length > 1) return 'several options have that label; pass the option value';
    const option = matches[0];
    return option.disabled || option.closest('optgroup')?.disabled ? 'that option is disabled' : option;
  };`

/** Decides, without changing anything, whether a field can take its step. */
export const CHECK_FORM_FIELD_FUNCTION = `function (op, value) {${FIELD_HELPERS}
  const blocked = unavailable();
  if (blocked) return blocked;
  if (op === 'select') {
    if (this.localName !== 'select') return 'it is not a <select>; click it and choose the option instead';
    if (this.multiple) return 'it takes several options; use select instead';
    const option = findOption(value);
    return typeof option === 'string' ? option : null;
  }
  if (op === 'check' || op === 'uncheck') {
    if (!isToggle()) return 'it is not a native checkbox or radio button; use check or click instead';
    return op === 'uncheck' && this.type === 'radio' ? 'a radio button cannot be unchecked' : null;
  }
  if (this.localName === 'select') return 'it is a <select>; use the select op';
  const editable =
    this.localName === 'textarea' ||
    (this.localName === 'input' && !/^(hidden|button|checkbox|radio|file|image|reset|submit)$/i.test(this.type)) ||
    this.isContentEditable ||
    this.getAttribute('role') === 'spinbutton';
  if (!editable) return 'it is not a text field or editable element';
  return this.readOnly ? 'it is read-only' : null;
}`

const SELECT_FORM_OPTION_FUNCTION = `function (value) {${FIELD_HELPERS}
  const blocked = unavailable();
  if (blocked) return blocked;
  const option = findOption(value);
  if (typeof option === 'string') return option;
  if (option.selected) return null;
  this.selectedIndex = option.index;
  this.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  this.dispatchEvent(new Event('change', { bubbles: true }));
  return null;
}`

const TOGGLE_FORM_FIELD_FUNCTION = `function (checked) {${FIELD_HELPERS}
  const blocked = unavailable();
  if (blocked) return blocked;
  if (this.checked !== checked) this.click();
  return null;
}`

const FILL_FORM_FIELD_FUNCTION = `function (value) {
  if (!this.isConnected) return 'the page replaced it; take a new snapshot';
  return (${FILL_ELEMENT_FUNCTION}).call(this, value);
}`

/** Whether a field still holds what its step set; never returns the value itself. */
export const FORM_FIELD_HOLDS_FUNCTION = `function (op, value) {${FIELD_HELPERS}
  if (gone()) return false;
  if (op === 'check' || op === 'uncheck') return this.checked === (op === 'check');
  if (op === 'select') {
    const option = findOption(value);
    return typeof option !== 'string' && option.selected;
  }
  const lines = (raw) => raw.replace(/\\r\\n?/g, '\\n');
  if (typeof this.value === 'string') return lines(this.value) === lines(value);
  // A spinbutton wrapper has no value of its own to compare.
  return this.isContentEditable ? text(this.innerText ?? '') === text(value) : true;
}`

export const FORM_FIELD_STEP_FUNCTIONS = {
  fill: FILL_FORM_FIELD_FUNCTION,
  select: SELECT_FORM_OPTION_FUNCTION,
  check: TOGGLE_FORM_FIELD_FUNCTION,
  uncheck: TOGGLE_FORM_FIELD_FUNCTION
} as const
