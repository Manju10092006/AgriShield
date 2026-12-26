/* Both browser workspaces use the same public prediction API configuration. */
(function () {
  'use strict';
  const loopback = host => ['localhost', '127.0.0.1', '[::1]'].includes(host);
  window.resolveAgriShieldApiOrigin = function () {
    const configured = window.AGRISHIELD_PUBLIC_API_ORIGIN;
    const local = loopback(window.location.hostname);
    // Only a developer explicitly serving a loopback page gets the local default.
    if (configured === undefined || configured === null || configured === '') {
      return local ? 'http://127.0.0.1:8000' : null;
    }
    if (typeof configured !== 'string') return null;
    try {
      const value = new URL(configured);
      if (value.origin !== configured) return null;
      if (value.protocol === 'https:' && (local || !loopback(value.hostname))) return value.origin;
      if (value.protocol === 'http:' && local && loopback(value.hostname)) return value.origin;
    } catch { /* invalid configuration must fail closed */ }
    return null;
  };
})();
