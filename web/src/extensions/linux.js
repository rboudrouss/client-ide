const LINUX = 'Mozilla/5.0 (X11; Linux x86_64)';
if (navigator.userAgent.includes('Windows')) Object.defineProperty(navigator, 'userAgent', { value: navigator.userAgent.replace(/\(Windows[^)]*\)/, '(X11; Linux x86_64)') });
