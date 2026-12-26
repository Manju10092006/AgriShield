/* Both browser workspaces use the same public prediction API configuration. */
(function () {
  'use strict';
  // Keep the implicit development fallback limited to the exact original hosts.
  const localPage = host => ['localhost', '127.0.0.1', '[::1]'].includes(host);
  function isLoopbackTarget(host) {
    // URL.hostname is canonical: IPv4 shorthand/hex and dotted IPv6 are
    // normalized by the URL parser before this check. This is not a DNS lookup.
    const name = host.toLowerCase().replace(/\.+$/, '');
    return name === 'localhost' || name.endsWith('.localhost') ||
      /^127(?:\.\d{1,3}){3}$/.test(name) || name === '[::1]' ||
      /^\[::(?:ffff:(?:0:)?)?7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/.test(name);
  }
  // Optional AI API is separate from prediction and has no automatic fallback.
  window.resolveAgriShieldAiOrigin = function () {
    const configured = window.AGRISHIELD_PUBLIC_AI_ORIGIN;
    if (typeof configured !== 'string' || !configured) return null;
    const local = localPage(window.location.hostname);
    try {
      const value = new URL(configured);
      if (value.origin !== configured) return null;
      if (value.protocol === 'https:' && (local || !isLoopbackTarget(value.hostname))) return value.origin;
      if (value.protocol === 'http:' && local && localPage(value.hostname)) return value.origin;
    } catch { /* fail closed */ }
    return null;
  };
  window.resolveAgriShieldAiBase = function () {
    const origin = window.resolveAgriShieldAiOrigin();
    return origin ? origin + '/ai' : null;
  };
  window.resolveAgriShieldApiOrigin = function () {
    const configured = window.AGRISHIELD_PUBLIC_API_ORIGIN;
    const local = localPage(window.location.hostname);
    // Only a developer explicitly serving a loopback page gets the local default.
    if (configured === undefined || configured === null || configured === '') {
      return local ? 'http://127.0.0.1:8000' : null;
    }
    if (typeof configured !== 'string') return null;
    try {
      const value = new URL(configured);
      if (value.origin !== configured) return null;
      if (value.protocol === 'https:' && (local || !isLoopbackTarget(value.hostname))) return value.origin;
      if (value.protocol === 'http:' && local && localPage(value.hostname)) return value.origin;
    } catch { /* invalid configuration must fail closed */ }
    return null;
  };
})();
