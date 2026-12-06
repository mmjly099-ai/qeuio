/**
 * Unified Site URL and Canonical Tracking Links for Darp Tracking System
 */

export const UNIFIED_SITE_URL = 'https://ais-pre-dryphgot3qasg7jhssafso-1222279717.europe-west2.run.app';

/**
 * Get the standardized canonical site URL.
 * Prefers the current browser origin if deployed, otherwise falls back to the official unified preview link.
 */
export const getUnifiedSiteUrl = (): string => {
  if (typeof window !== 'undefined' && window.location && window.location.origin) {
    const origin = window.location.origin;
    // If running in development local port or internal preview container (ais-dev),
    // always return the permanent public shared link (ais-pre) so shared links never break!
    if (
      origin.includes('localhost') ||
      origin.includes('127.0.0.1') ||
      origin.includes('ais-dev-')
    ) {
      return UNIFIED_SITE_URL;
    }
    return origin;
  }
  return UNIFIED_SITE_URL;
};

/**
 * Generate a clean, unified direct tracking link for a shipment.
 */
export const getUnifiedTrackingUrl = (trackingNumber: string, phone?: string): string => {
  const base = getUnifiedSiteUrl();
  const cleanTracking = encodeURIComponent(trackingNumber.trim());
  if (phone) {
    const cleanPhone = encodeURIComponent(phone.trim());
    return `${base}/?tracking=${cleanTracking}&phone=${cleanPhone}`;
  }
  return `${base}/?tracking=${cleanTracking}`;
};

/**
 * Copy text to clipboard safely.
 */
export const copyToClipboard = async (text: string): Promise<boolean> => {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    } else {
      const textArea = document.createElement('textarea');
      textArea.value = text;
      textArea.style.position = 'fixed';
      textArea.style.left = '-999999px';
      textArea.style.top = '-999999px';
      document.body.appendChild(textArea);
      textArea.focus();
      textArea.select();
      const successful = document.execCommand('copy');
      textArea.remove();
      return successful;
    }
  } catch {
    return false;
  }
};
