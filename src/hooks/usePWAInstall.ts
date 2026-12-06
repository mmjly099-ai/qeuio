import { useState, useEffect, useCallback } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(false);
  const [isIOS, setIsIOS] = useState<boolean>(false);
  const [isAndroid, setIsAndroid] = useState<boolean>(false);
  const [isWindows, setIsWindows] = useState<boolean>(false);
  const [isApple, setIsApple] = useState<boolean>(false);
  const [isMobile, setIsMobile] = useState<boolean>(false);
  const [platformName, setPlatformName] = useState<'android' | 'apple' | 'windows' | 'desktop'>('android');

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Check if running in standalone PWA mode
    const checkIsInstalled = () => {
      const isStandaloneMedia = window.matchMedia('(display-mode: standalone)').matches;
      const isIOSStandalone = (window.navigator as unknown as { standalone?: boolean }).standalone === true;
      return isStandaloneMedia || isIOSStandalone;
    };

    setIsInstalled(checkIsInstalled());

    // Comprehensive Cross-Platform Detection (Android, Apple iOS/macOS, Windows)
    const ua = window.navigator.userAgent.toLowerCase();
    const nav = window.navigator as any;
    const isIOSDevice = (/iphone|ipad|ipod/.test(ua) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1)) && !nav.MSStream;
    const isMacDevice = /macintosh|mac os x/.test(ua) && !isIOSDevice;
    const isAndroidDevice = /android/.test(ua);
    const isWindowsDevice = /windows|win32|win64/.test(ua);
    const isMobileDevice = isIOSDevice || isAndroidDevice || /mobile|blackberry|iemobile|opera mini/i.test(ua);

    setIsIOS(isIOSDevice);
    setIsApple(isIOSDevice || isMacDevice);
    setIsAndroid(isAndroidDevice);
    setIsWindows(isWindowsDevice);
    setIsMobile(isMobileDevice);

    if (isAndroidDevice) {
      setPlatformName('android');
    } else if (isIOSDevice || isMacDevice) {
      setPlatformName('apple');
    } else if (isWindowsDevice) {
      setPlatformName('windows');
    } else {
      setPlatformName('desktop');
    }

    // Listen for display-mode changes
    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayModeChange = (e: MediaQueryListEvent) => {
      setIsInstalled(e.matches);
    };
    mediaQuery.addEventListener('change', handleDisplayModeChange);

    // Intercept native beforeinstallprompt event
    const handleBeforeInstallPrompt = (e: Event) => {
      // Prevent browser default mini-infobar
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      mediaQuery.removeEventListener('change', handleDisplayModeChange);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = useCallback(async (): Promise<boolean> => {
    if (!deferredPrompt) {
      return false;
    }

    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setIsInstalled(true);
        setDeferredPrompt(null);
        return true;
      }
      return false;
    } catch (err) {
      console.warn('PWA install prompt error:', err);
      return false;
    }
  }, [deferredPrompt]);

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    isIOS,
    isApple,
    isAndroid,
    isWindows,
    isMobile,
    platformName,
    install,
    deferredPrompt,
  };
}
