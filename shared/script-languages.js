export const SCRIPT_LANGUAGES = Object.freeze([
  { value: 'javascript', label: 'JavaScript', extension: '.js' },
  { value: 'python', label: 'Python', extension: '.py' },
  { value: 'go', label: 'Go', extension: '_test.go' },
]);

export function scriptLanguage(value) {
  return SCRIPT_LANGUAGES.find((item) => item.value === value);
}
