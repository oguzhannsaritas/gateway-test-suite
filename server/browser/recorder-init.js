/** Install the recorder only in the main document. Iframe interactions need a
 * frame-aware step contract, so recording them as page-level actions is wrong. */
export function installRecorder() {
  if (window !== window.top || window.__e2eRecorderInstalled) return;
  window.__e2eRecorderInstalled = true;

  const TEXT_INPUT_TYPES = new Set([
    '',
    'text',
    'search',
    'email',
    'password',
    'tel',
    'url',
    'number',
  ]);

  const xpathLiteral = (value) => {
    const text = String(value);
    if (!text.includes("'")) return `'${text}'`;
    if (!text.includes('"')) return `"${text}"`;
    return `concat(${text.split("'").map((part, index) => `${index ? `, "'", ` : ''}'${part}'`).join('')})`;
  };

  const cleanText = (value) => String(value || '').replace(/\s+/gu, ' ').trim().slice(0, 160);
  const cssString = (value) => `"${String(value).replace(/\\/gu, '\\\\').replace(/"/gu, '\\"').replace(/[\n\r\f]/gu, ' ')}"`;

  const accessibleName = (element) => {
    const ariaLabel = cleanText(element.getAttribute?.('aria-label'));
    if (ariaLabel) return ariaLabel;
    const labelledBy = cleanText(element.getAttribute?.('aria-labelledby'));
    if (labelledBy) {
      const text = cleanText(labelledBy.split(/\s+/u).map((id) => document.getElementById(id)?.textContent).filter(Boolean).join(' '));
      if (text) return text;
    }
    const labelText = cleanText(Array.from(element.labels || []).map((label) => label.textContent).join(' '));
    if (labelText) return labelText;
    return cleanText(element.getAttribute?.('alt') || element.getAttribute?.('title') || element.getAttribute?.('placeholder') || element.innerText || element.textContent);
  };

  const implicitRole = (element) => {
    const explicit = cleanText(element.getAttribute?.('role'));
    if (explicit) return explicit.split(/\s+/u)[0];
    const tag = element.tagName?.toLowerCase();
    const type = cleanText(element.getAttribute?.('type')).toLowerCase();
    if (tag === 'button') return 'button';
    if (tag === 'a' && element.hasAttribute('href')) return 'link';
    if (tag === 'textarea') return 'textbox';
    if (element.isContentEditable) return 'textbox';
    if (tag === 'select') return element.multiple || Number(element.size) > 1 ? 'listbox' : 'combobox';
    if (tag === 'input' && ['button', 'submit', 'reset', 'image'].includes(type)) return 'button';
    if (tag === 'input' && type === 'checkbox') return 'checkbox';
    if (tag === 'input' && type === 'radio') return 'radio';
    if (tag === 'input' && type === 'search') return 'searchbox';
    if (tag === 'input' && type === 'number') return 'spinbutton';
    if (tag === 'input' && type === 'range') return 'slider';
    if (tag === 'input' && TEXT_INPUT_TYPES.has(type)) return 'textbox';
    return '';
  };

  const uniqueSelector = (selector) => {
    try { return document.querySelectorAll(selector).length === 1; } catch { return false; }
  };

  const pathSegment = (element) => {
    const tag = element.tagName.toLowerCase();
    const siblings = Array.from(element.parentElement?.children || [])
      .filter((sibling) => sibling.tagName === element.tagName);
    return `${tag}${siblings.length > 1 ? `[${siblings.indexOf(element) + 1}]` : ''}`;
  };

  const getElementXPath = (element) => {
    if (!(element instanceof Element)) return '';
    const parts = [];
    let current = element;
    while (current && current.nodeType === Node.ELEMENT_NODE) {
      const testId = current.getAttribute('data-testid');
      if (testId) {
        const anchor = `//*[@data-testid=${xpathLiteral(testId)}]`;
        return parts.length ? `${anchor}/${parts.join('/')}` : anchor;
      }
      if (current.id) {
        const anchor = `//*[@id=${xpathLiteral(current.id)}]`;
        return parts.length ? `${anchor}/${parts.join('/')}` : anchor;
      }
      if (current === document.body) {
        return parts.length ? `/html/body/${parts.join('/')}` : '/html/body';
      }
      parts.unshift(pathSegment(current));
      current = current.parentElement;
    }
    return parts.length ? `/${parts.join('/')}` : '';
  };

  const getLocatorCandidates = (element) => {
    if (!(element instanceof Element)) return [];
    const candidates = [];
    const seen = new Set();
    const add = (candidate) => {
      const key = JSON.stringify(candidate);
      if (!candidate?.selector || seen.has(key)) return;
      seen.add(key);
      candidates.push(candidate);
    };
    const tag = element.tagName.toLowerCase();
    const name = accessibleName(element);
    const role = implicitRole(element);
    if (role && name) {
      add({
        selector: `role=${role}[name=${JSON.stringify(name)}]`,
        strategy: 'role-name',
        role,
        name,
        exact: true,
      });
    }

    // Custom select options are often plain divs nested under a combobox root.
    // Keep the option's own text in the primary selector so a stale trigger
    // label can never become the recorded target.
    if (element.getAttribute('data-ui') === 'select-option' && name) {
      add({
        selector: `${tag}[data-ui=${cssString('select-option')}]:has-text(${cssString(name)})`,
        strategy: 'select-option-text',
      });
    }

    for (const attribute of ['data-testid', 'data-test', 'data-cy', 'data-qa']) {
      const value = cleanText(element.getAttribute(attribute));
      if (value) add({ selector: `[${attribute}=${cssString(value)}]`, strategy: attribute });
    }
    for (const attribute of ['data-ui', 'name', 'aria-label', 'title', 'placeholder']) {
      const value = cleanText(element.getAttribute(attribute));
      if (!value) continue;
      const selector = `${tag}[${attribute}=${cssString(value)}]`;
      add({ selector, ...(uniqueSelector(selector) || !name ? {} : { hasText: name }), strategy: attribute });
    }
    const id = cleanText(element.id);
    if (id) add({ selector: `#${CSS.escape(id)}`, strategy: 'id' });
    const xpath = getElementXPath(element);
    if (xpath) add({ selector: xpath, strategy: 'xpath' });
    const xpathCandidate = candidates.find((candidate) => candidate.strategy === 'xpath');
    if (!xpathCandidate) return candidates.slice(0, 8);
    return [
      ...candidates.filter((candidate) => candidate !== xpathCandidate).slice(0, 7),
      xpathCandidate,
    ];
  };

  const getClickableElement = (element) => {
    if (!(element instanceof Element)) return null;
    const customSelectOption = element.closest?.('[data-ui="select-option"]');
    if (customSelectOption) return customSelectOption;
    return element.closest?.([
      'button',
      'a[href]',
      'input[type="button"]',
      'input[type="submit"]',
      'input[type="reset"]',
      'input[type="image"]',
      '[role="button"]',
      '[role="link"]',
      '[role="checkbox"]',
      '[role="radio"]',
      '[role="switch"]',
      '[role="combobox"]',
      '[role="option"]',
      '[role="menuitem"]',
      '[role="tab"]',
      '[role="treeitem"]',
    ].join(',')) || element;
  };

  const getAssociatedControl = (element) => {
    if (!(element instanceof Element)) return null;
    const label = element.closest?.('label');
    if (label?.control instanceof Element) return label.control;

    let current = element;
    while (current && current !== document.body) {
      if (current.matches?.('input, textarea, select') || current.isContentEditable) return current;
      current = current.parentElement;
    }
    return null;
  };

  const inputType = (element) => cleanText(element?.getAttribute?.('type') || element?.type || 'text').toLowerCase();
  const isNativeCheckable = (element) => element?.tagName?.toLowerCase() === 'input'
    && ['checkbox', 'radio'].includes(inputType(element));
  const isNativeSelect = (element) => element?.tagName?.toLowerCase() === 'select';
  const isTextEditable = (element) => {
    if (!(element instanceof Element) || element.matches?.(':disabled')) return false;
    if (element.isContentEditable) return element.getAttribute('aria-disabled') !== 'true';
    const tag = element.tagName?.toLowerCase();
    if (tag === 'textarea') return !element.readOnly;
    return tag === 'input'
      && !element.readOnly
      && !element.hidden
      && element.getAttribute('aria-hidden') !== 'true'
      && TEXT_INPUT_TYPES.has(inputType(element));
  };
  const hasSpecializedRecorderAction = (element) => isNativeCheckable(element)
    || isNativeSelect(element)
    || isTextEditable(element);

  const emitForElement = (element, action) => {
    const locatorCandidates = getLocatorCandidates(element);
    const selector = locatorCandidates[0]?.selector || getElementXPath(element);
    if (selector) emit({ ...action, selector, locatorCandidates });
  };

  const emit = (action) => window.__e2eRecordAction({ ...action, timestamp: performance.now() });

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : event.target?.parentElement;
    const control = getAssociatedControl(target);
    // Native form controls are emitted from their semantic input/change event.
    // This also suppresses the synthetic input click caused by clicking a label.
    if (hasSpecializedRecorderAction(control)) return;
    const element = getClickableElement(target);
    if (element) emitForElement(element, { type: 'click' });
  }, true);

  document.addEventListener('input', (event) => {
    const element = getAssociatedControl(event.target);
    if (!isTextEditable(element)) return;
    const value = element.isContentEditable ? element.textContent : element.value;
    emitForElement(element, { type: 'fill', value: value ?? '' });
  }, true);

  // Enter submits a form without any click, so it has to be a step of its own
  // or the recorded login/search flow would stop one action short on replay.
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing || event.repeat) return;
    const element = getAssociatedControl(event.target);
    if (!element || element.tagName?.toLowerCase() === 'textarea' || element.isContentEditable) return;
    if (!isTextEditable(element)) return;
    emitForElement(element, { type: 'press', value: 'Enter' });
  }, true);

  document.addEventListener('change', (event) => {
    const element = getAssociatedControl(event.target);
    if (isNativeCheckable(element)) {
      const type = inputType(element);
      // Native radios only emit change when becoming checked; uncheck() is not
      // a valid user operation for a radio group.
      if (type === 'radio' && !element.checked) return;
      emitForElement(element, { type: element.checked ? 'check' : 'uncheck' });
      return;
    }
    if (isNativeSelect(element)) {
      const optionValues = Array.from(element.selectedOptions || [], (option) => String(option.value));
      emitForElement(element, {
        type: 'selectOption',
        value: optionValues[0] ?? '',
        optionValues,
        multiple: Boolean(element.multiple),
      });
    }
  }, true);
}

export default installRecorder;
